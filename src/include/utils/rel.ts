import { TupleTableSlot } from '../executor/tuptable.ts';
import { RelFileLocator } from '../storage/relfilelocator.ts';
import { Arr, Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, fieldBox, memset, numbers, reserve, reserved, setArr, zeroArr } from '../../runtime/c.ts';
import type { IndexAmRoutine } from '../access/amapi.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { HeapTupleData } from '../access/htup.ts';
import type { TableAmRoutine } from '../access/tableam.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { RegProcedure, SubTransactionId, TransactionId } from '../c.ts';
import type { FormData_pg_class } from '../catalog/pg_class.ts';
import type { FormData_pg_index } from '../catalog/pg_index.ts';
import type { PublicationDesc } from '../catalog/pg_publication.ts';
import type { FmgrInfo } from '../fmgr.ts';
import type { FdwRoutine } from '../foreign/fdwapi.ts';
import type { Bitmapset } from '../nodes/bitmapset.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { NodeTag } from '../nodes/nodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { PartitionDescData } from '../partitioning/partdesc.ts';
import type { PgStat_TableStatus } from '../pgstat.ts';
import type { pg_ternary } from '../postgres.ts';
import type { Oid } from '../postgres_ext.ts';
import type { RuleLock } from '../rewrite/prs2lock.ts';
import type { RowSecurityDesc } from '../rewrite/rowsecurity.ts';
import type { ProcNumber } from '../storage/procnumber.ts';
import type { SMgrRelationData } from '../storage/smgr.ts';
import type { PartitionKeyData } from './partcache.ts';
import type { TriggerDesc } from './reltrigger.ts';

export const HEAP_DEFAULT_FILLFACTOR = 100;
export const HEAP_MIN_FILLFACTOR = 10;

/** StdRdOptions->vacuum_index_cleanup values */

export const STDRD_OPTION_VACUUM_INDEX_CLEANUP_AUTO: number = 0;
export const STDRD_OPTION_VACUUM_INDEX_CLEANUP_OFF: number = 1;
export const STDRD_OPTION_VACUUM_INDEX_CLEANUP_ON: number = 2;

/** ViewOptions->check_option values */

export const VIEW_OPTION_CHECK_OPTION_NOT_SET: number = 0;
export const VIEW_OPTION_CHECK_OPTION_LOCAL: number = 1;
export const VIEW_OPTION_CHECK_OPTION_CASCADED: number = 2;
export type StdRdOptIndexCleanup = number;
export type ViewOptCheckOption = number;

export class LockRelId extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** a relation identifier */
  get relId(): Oid { return this.$m.getU32(this.$o); }
  set relId(v: Oid) { this.$m.setU32(this.$o, v); }
  /** a database identifier */
  get dbId(): Oid { return this.$m.getU32(this.$o + 4); }
  set dbId(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): LockRelId { return p === null || p.constructor === LockRelId ? p : p.$m !== undefined ? new LockRelId(p.$m, p.$o) : asView(LockRelId, p); }
  static at(p: Ptr, i: number): LockRelId { return new LockRelId(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): LockRelId { return new LockRelId(p.$m, p.$o + n); }
  static alloc(n: number = 8): LockRelId { const o = reserve(n); return new LockRelId(reserved, o); }
  static palloc(n: number = 8): LockRelId { const o = allocator.take(allocator.current(), n); return new LockRelId(reserved, o); }
  static $size = 8;
}

export class LockInfoData extends Struct {
  lockRelId: LockRelId = LockRelId.alloc();
  $copy(s: any): void { this.lockRelId.$set(s.lockRelId); }
  $clear(): void { memset(this.lockRelId, 0, LockRelId.$size); }
  static at(p: LockInfoData, i: number): LockInfoData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["lockRelId", 0, "mem", 0, () => LockRelId]];
}

export class RelationData extends Struct {
  /** relation physical identifier */
  rd_locator: RelFileLocator = RelFileLocator.alloc();
  /** cached file handle, or NULL */
  rd_smgr: SMgrRelationData = null;
  /** a slot for the checks of unique indexes */
  checkSlot$: TupleTableSlot = null;
  /** reference count */
  rd_refcnt: number = 0;
  /** owning backend's proc number, if temp rel */
  rd_backend: ProcNumber = 0;
  /** rel is a temp rel of this session */
  rd_islocaltemp: boolean = false;
  /** rel is nailed in cache */
  rd_isnailed: boolean = false;
  /** relcache entry is valid */
  rd_isvalid: boolean = false;
  rd_indexvalid: boolean = false;
  /** is rd_statlist valid? */
  rd_statvalid: boolean = false;
  /** rel was created in current xact */
  rd_createSubid: SubTransactionId = 0;
  rd_newRelfilelocatorSubid: SubTransactionId = 0;
  rd_firstRelfilelocatorSubid: SubTransactionId = 0;
  /** dropped with another Subid set */
  rd_droppedSubid: SubTransactionId = 0;
  /** RELATION tuple */
  rd_rel: FormData_pg_class = null;
  /** tuple descriptor */
  rd_att: TupleDescData = null;
  /** relation's object id */
  rd_id$v: Oid = 0;
  rd_id$p: Arr<Oid> = null;
  get rd_id(): Oid { const p = this.rd_id$p; return p === null ? this.rd_id$v : p[0]; }
  set rd_id(v: Oid) { const p = this.rd_id$p; if (p === null) this.rd_id$v = v; else p[0] = v; }
  get rd_id$(): Arr<Oid> { return (this.rd_id$p ??= fieldBox(this.rd_id$v, "u32")); }
  /** lock mgr's info for locking relation */
  rd_lockInfo: LockInfoData = new LockInfoData();
  /** rewrite rules */
  rd_rules: RuleLock = null;
  /** private memory cxt for rd_rules, if any */
  rd_rulescxt: MemoryContextData = null;
  /** Trigger info, or NULL if rel has none */
  trigdesc: TriggerDesc = null;
  /** row security policies, or NULL */
  rd_rsdesc: RowSecurityDesc = null;
  /** list of ForeignKeyCacheInfo (see below) */
  rd_fkeylist: List = null;
  /** true if list has been computed */
  rd_fkeyvalid: boolean = false;
  /** partition key, or NULL */
  rd_partkey: PartitionKeyData = null;
  /** private context for rd_partkey, if any */
  rd_partkeycxt: MemoryContextData = null;
  /** partition descriptor, or NULL */
  rd_partdesc: PartitionDescData = null;
  /** private context for rd_partdesc, if any */
  rd_pdcxt: MemoryContextData = null;
  /** partdesc w/o detached parts */
  rd_partdesc_nodetached: PartitionDescData = null;
  /** for rd_partdesc_nodetached, if any */
  rd_pddcxt: MemoryContextData = null;
  rd_partdesc_nodetached_xmin: TransactionId = 0;
  /** partition CHECK quals */
  rd_partcheck: List = null;
  /** true if list has been computed */
  rd_partcheckvalid: boolean = false;
  /** private cxt for rd_partcheck, if any */
  rd_partcheckcxt: MemoryContextData = null;
  /** list of OIDs of indexes on relation */
  rd_indexlist: List = null;
  /** OID of (deferrable?) primary key, if any */
  rd_pkindex: Oid = 0;
  /** is rd_pkindex a deferrable PK? */
  rd_ispkdeferrable: boolean = false;
  /** OID of replica identity index, if any */
  rd_replidindex: Oid = 0;
  /** list of OIDs of extended stats */
  rd_statlist: List = null;
  /** are bitmaps of attrs valid? */
  rd_attrsvalid: boolean = false;
  /** cols that can be ref'd by foreign keys */
  rd_keyattr: Bitmapset = null;
  /** cols included in primary key */
  rd_pkattr: Bitmapset = null;
  /** included in replica identity index */
  rd_idattr: Bitmapset = null;
  /** cols blocking HOT update */
  rd_hotblockingattr: Bitmapset = null;
  /** cols indexed by summarizing indexes */
  rd_summarizedattr: Bitmapset = null;
  /** publication descriptor, or NULL */
  rd_pubdesc: PublicationDesc = null;
  /** parsed pg_class.reloptions */
  rd_options: Ptr = null;
  /** OID of index AM's handler function */
  rd_amhandler: Oid = 0;
  rd_tableam: TableAmRoutine = null;
  /** pg_index tuple describing this index */
  rd_index: FormData_pg_index = null;
  /** all of pg_index tuple */
  rd_indextuple: HeapTupleData = null;
  /** private memory cxt for this stuff */
  rd_indexcxt: MemoryContextData = null;
  /** index AM's API struct */
  rd_indam: IndexAmRoutine = null;
  /** OIDs of op families for each index col */
  rd_opfamily: Arr<Oid> = null;
  /** OIDs of opclass declared input data types */
  rd_opcintype: Arr<Oid> = null;
  /** OIDs of support procedures */
  rd_support: Arr<RegProcedure> = null;
  /** lookup info for support procedures */
  rd_supportinfo: FmgrInfo = null;
  /** per-column AM-specific flags */
  rd_indoption: Arr<number> = null;
  /** index expression trees, if any */
  rd_indexprs: List = null;
  /** index predicate tree, if any */
  rd_indpred: List = null;
  /** OIDs of exclusion operators, if any */
  rd_exclops: Arr<Oid> = null;
  /** OIDs of exclusion ops' procs, if any */
  rd_exclprocs: Arr<Oid> = null;
  /** exclusion ops' strategy numbers, if any */
  rd_exclstrats: Arr<number> = null;
  /** OIDs of index collations */
  rd_indcollation: Arr<Oid> = null;
  /** parsed opclass-specific options */
  rd_opcoptions: Arr<Ptr> = null;
  /** available for use by index/table AM */
  rd_amcache: any = null;
  /** cached function pointers, or NULL */
  rd_fdwroutine: FdwRoutine = null;
  /** Real TOAST table's OID, or InvalidOid */
  rd_toastoid: Oid = 0;
  /** should relation stats be counted */
  pgstat_enabled: boolean = false;
  /** statistics collection area */
  pgstat_info: PgStat_TableStatus = null;
  $copy(s: any): void { this.rd_locator.$set(s.rd_locator); this.rd_smgr = s.rd_smgr; this.rd_refcnt = s.rd_refcnt; this.rd_backend = s.rd_backend; this.rd_islocaltemp = s.rd_islocaltemp; this.rd_isnailed = s.rd_isnailed; this.rd_isvalid = s.rd_isvalid; this.rd_indexvalid = s.rd_indexvalid; this.rd_statvalid = s.rd_statvalid; this.rd_createSubid = s.rd_createSubid; this.rd_newRelfilelocatorSubid = s.rd_newRelfilelocatorSubid; this.rd_firstRelfilelocatorSubid = s.rd_firstRelfilelocatorSubid; this.rd_droppedSubid = s.rd_droppedSubid; this.rd_rel = s.rd_rel; this.rd_att = s.rd_att; this.rd_id = s.rd_id; this.rd_lockInfo.$set(s.rd_lockInfo); this.rd_rules = s.rd_rules; this.rd_rulescxt = s.rd_rulescxt; this.trigdesc = s.trigdesc; this.rd_rsdesc = s.rd_rsdesc; this.rd_fkeylist = s.rd_fkeylist; this.rd_fkeyvalid = s.rd_fkeyvalid; this.rd_partkey = s.rd_partkey; this.rd_partkeycxt = s.rd_partkeycxt; this.rd_partdesc = s.rd_partdesc; this.rd_pdcxt = s.rd_pdcxt; this.rd_partdesc_nodetached = s.rd_partdesc_nodetached; this.rd_pddcxt = s.rd_pddcxt; this.rd_partdesc_nodetached_xmin = s.rd_partdesc_nodetached_xmin; this.rd_partcheck = s.rd_partcheck; this.rd_partcheckvalid = s.rd_partcheckvalid; this.rd_partcheckcxt = s.rd_partcheckcxt; this.rd_indexlist = s.rd_indexlist; this.rd_pkindex = s.rd_pkindex; this.rd_ispkdeferrable = s.rd_ispkdeferrable; this.rd_replidindex = s.rd_replidindex; this.rd_statlist = s.rd_statlist; this.rd_attrsvalid = s.rd_attrsvalid; this.rd_keyattr = s.rd_keyattr; this.rd_pkattr = s.rd_pkattr; this.rd_idattr = s.rd_idattr; this.rd_hotblockingattr = s.rd_hotblockingattr; this.rd_summarizedattr = s.rd_summarizedattr; this.rd_pubdesc = s.rd_pubdesc; this.rd_options = s.rd_options; this.rd_amhandler = s.rd_amhandler; this.rd_tableam = s.rd_tableam; this.rd_index = s.rd_index; this.rd_indextuple = s.rd_indextuple; this.rd_indexcxt = s.rd_indexcxt; this.rd_indam = s.rd_indam; this.rd_opfamily = s.rd_opfamily; this.rd_opcintype = s.rd_opcintype; this.rd_support = s.rd_support; this.rd_supportinfo = s.rd_supportinfo; this.rd_indoption = s.rd_indoption; this.rd_indexprs = s.rd_indexprs; this.rd_indpred = s.rd_indpred; this.rd_exclops = s.rd_exclops; this.rd_exclprocs = s.rd_exclprocs; this.rd_exclstrats = s.rd_exclstrats; this.rd_indcollation = s.rd_indcollation; this.rd_opcoptions = s.rd_opcoptions; this.rd_amcache = s.rd_amcache; this.rd_fdwroutine = s.rd_fdwroutine; this.rd_toastoid = s.rd_toastoid; this.pgstat_enabled = s.pgstat_enabled; this.pgstat_info = s.pgstat_info; }
  $clear(): void { memset(this.rd_locator, 0, RelFileLocator.$size); this.rd_smgr = null; this.rd_refcnt = 0; this.rd_backend = 0; this.rd_islocaltemp = false; this.rd_isnailed = false; this.rd_isvalid = false; this.rd_indexvalid = false; this.rd_statvalid = false; this.rd_createSubid = 0; this.rd_newRelfilelocatorSubid = 0; this.rd_firstRelfilelocatorSubid = 0; this.rd_droppedSubid = 0; this.rd_rel = null; this.rd_att = null; this.rd_id = 0; this.rd_lockInfo.$zero(); this.rd_rules = null; this.rd_rulescxt = null; this.trigdesc = null; this.rd_rsdesc = null; this.rd_fkeylist = null; this.rd_fkeyvalid = false; this.rd_partkey = null; this.rd_partkeycxt = null; this.rd_partdesc = null; this.rd_pdcxt = null; this.rd_partdesc_nodetached = null; this.rd_pddcxt = null; this.rd_partdesc_nodetached_xmin = 0; this.rd_partcheck = null; this.rd_partcheckvalid = false; this.rd_partcheckcxt = null; this.rd_indexlist = null; this.rd_pkindex = 0; this.rd_ispkdeferrable = false; this.rd_replidindex = 0; this.rd_statlist = null; this.rd_attrsvalid = false; this.rd_keyattr = null; this.rd_pkattr = null; this.rd_idattr = null; this.rd_hotblockingattr = null; this.rd_summarizedattr = null; this.rd_pubdesc = null; this.rd_options = null; this.rd_amhandler = 0; this.rd_tableam = null; this.rd_index = null; this.rd_indextuple = null; this.rd_indexcxt = null; this.rd_indam = null; this.rd_opfamily = null; this.rd_opcintype = null; this.rd_support = null; this.rd_supportinfo = null; this.rd_indoption = null; this.rd_indexprs = null; this.rd_indpred = null; this.rd_exclops = null; this.rd_exclprocs = null; this.rd_exclstrats = null; this.rd_indcollation = null; this.rd_opcoptions = null; this.rd_amcache = null; this.rd_fdwroutine = null; this.rd_toastoid = 0; this.pgstat_enabled = false; this.pgstat_info = null; }
  static at(p: RelationData, i: number): RelationData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 488;
  static $layout: Layout = [["rd_locator", 0, "mem", 0, () => RelFileLocator], ["rd_smgr", 16, "ptr", 0], ["rd_refcnt", 24, "i32", 0], ["rd_backend", 28, "i32", 0], ["rd_islocaltemp", 32, "bool", 0], ["rd_isnailed", 33, "bool", 0], ["rd_isvalid", 34, "bool", 0], ["rd_indexvalid", 35, "bool", 0], ["rd_statvalid", 36, "bool", 0], ["rd_createSubid", 40, "u32", 0], ["rd_newRelfilelocatorSubid", 44, "u32", 0], ["rd_firstRelfilelocatorSubid", 48, "u32", 0], ["rd_droppedSubid", 52, "u32", 0], ["rd_rel", 56, "ptr", 0], ["rd_att", 64, "ptr", 0], ["rd_id", 72, "u32", 0], ["rd_lockInfo", 76, "obj", 0, () => LockInfoData], ["rd_rules", 88, "ptr", 0], ["rd_rulescxt", 96, "ptr", 0], ["trigdesc", 104, "ptr", 0], ["rd_rsdesc", 112, "ptr", 0], ["rd_fkeylist", 120, "ptr", 0], ["rd_fkeyvalid", 128, "bool", 0], ["rd_partkey", 136, "ptr", 0], ["rd_partkeycxt", 144, "ptr", 0], ["rd_partdesc", 152, "ptr", 0], ["rd_pdcxt", 160, "ptr", 0], ["rd_partdesc_nodetached", 168, "ptr", 0], ["rd_pddcxt", 176, "ptr", 0], ["rd_partdesc_nodetached_xmin", 184, "u32", 0], ["rd_partcheck", 192, "ptr", 0], ["rd_partcheckvalid", 200, "bool", 0], ["rd_partcheckcxt", 208, "ptr", 0], ["rd_indexlist", 216, "ptr", 0], ["rd_pkindex", 224, "u32", 0], ["rd_ispkdeferrable", 228, "bool", 0], ["rd_replidindex", 232, "u32", 0], ["rd_statlist", 240, "ptr", 0], ["rd_attrsvalid", 248, "bool", 0], ["rd_keyattr", 256, "ptr", 0], ["rd_pkattr", 264, "ptr", 0], ["rd_idattr", 272, "ptr", 0], ["rd_hotblockingattr", 280, "ptr", 0], ["rd_summarizedattr", 288, "ptr", 0], ["rd_pubdesc", 296, "ptr", 0], ["rd_options", 304, "ptr", 0], ["rd_amhandler", 312, "u32", 0], ["rd_tableam", 320, "ptr", 0], ["rd_index", 328, "ptr", 0], ["rd_indextuple", 336, "ptr", 0], ["rd_indexcxt", 344, "ptr", 0], ["rd_indam", 352, "ptr", 0], ["rd_opfamily", 360, "ptr", 0], ["rd_opcintype", 368, "ptr", 0], ["rd_support", 376, "ptr", 0], ["rd_supportinfo", 384, "ptr", 0], ["rd_indoption", 392, "ptr", 0], ["rd_indexprs", 400, "ptr", 0], ["rd_indpred", 408, "ptr", 0], ["rd_exclops", 416, "ptr", 0], ["rd_exclprocs", 424, "ptr", 0], ["rd_exclstrats", 432, "ptr", 0], ["rd_indcollation", 440, "ptr", 0], ["rd_opcoptions", 448, "ptr", 0], ["rd_amcache", 456, "ptr", 0], ["rd_fdwroutine", 464, "ptr", 0], ["rd_toastoid", 472, "u32", 0], ["pgstat_enabled", 476, "bool", 0], ["pgstat_info", 480, "ptr", 0]];
}

/**
 * ForeignKeyCacheInfo
 *   Information the relcache can cache about foreign key constraints
 *
 * This is basically just an image of relevant columns from pg_constraint.
 * We make it a subclass of Node so that copyObject() can be used on a list
 * of these, but we also ensure it is a "flat" object without substructure,
 * so that list_free_deep() is sufficient to free such a list.
 * The per-FK-column arrays can be fixed-size because we allow at most
 * INDEX_MAX_KEYS columns in a foreign key constraint.
 *
 * Currently, we mostly cache fields of interest to the planner, but the set
 * of fields has already grown the constraint OID for other uses.
 */
export class ForeignKeyCacheInfo extends Struct {
  type: NodeTag = 0;
  conoid: Oid = 0;
  conrelid: Oid = 0;
  confrelid: Oid = 0;
  nkeys$v: number = 0;
  nkeys$p: Arr<number> = null;
  get nkeys(): number { const p = this.nkeys$p; return p === null ? this.nkeys$v : p[0]; }
  set nkeys(v: number) { const p = this.nkeys$p; if (p === null) this.nkeys$v = v; else p[0] = v; }
  get nkeys$(): Arr<number> { return (this.nkeys$p ??= fieldBox(this.nkeys$v, "i32")); }
  conenforced: boolean = false;
  conkey: Arr<AttrNumber> = new Int16Array(32);
  confkey: Arr<AttrNumber> = new Int16Array(32);
  conpfeqop: Arr<Oid> = numbers(Uint32Array, 32);
  $copy(s: any): void { this.type = s.type; this.conoid = s.conoid; this.conrelid = s.conrelid; this.confrelid = s.confrelid; this.nkeys = s.nkeys; this.conenforced = s.conenforced; setArr(this.conkey, s.conkey, 32); setArr(this.confkey, s.confkey, 32); setArr(this.conpfeqop, s.conpfeqop, 32); }
  $clear(): void { this.type = 0; this.conoid = 0; this.conrelid = 0; this.confrelid = 0; this.nkeys = 0; this.conenforced = false; zeroArr(this.conkey, "i16", 32, null); zeroArr(this.confkey, "i16", 32, null); zeroArr(this.conpfeqop, "u32", 32, null); }
  static at(p: ForeignKeyCacheInfo, i: number): ForeignKeyCacheInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 280;
  static $layout: Layout = [["type", 0, "e32", 0], ["conoid", 4, "u32", 0], ["conrelid", 8, "u32", 0], ["confrelid", 12, "u32", 0], ["nkeys", 16, "i32", 0], ["conenforced", 20, "bool", 0], ["conkey", 22, "i16[]", 32], ["confkey", 86, "i16[]", 32], ["conpfeqop", 152, "u32[]", 32]];
}

/** autovacuum-related reloptions. */
export class AutoVacOpts extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get enabled(): boolean { return this.$m.getBool(this.$o); }
  set enabled(v: boolean) { this.$m.setBool(this.$o, v); }
  get autovacuum_parallel_workers(): number { return this.$m.getI32(this.$o + 4); }
  set autovacuum_parallel_workers(v: number) { this.$m.setI32(this.$o + 4, v); }
  get vacuum_threshold(): number { return this.$m.getI32(this.$o + 8); }
  set vacuum_threshold(v: number) { this.$m.setI32(this.$o + 8, v); }
  get vacuum_max_threshold(): number { return this.$m.getI32(this.$o + 12); }
  set vacuum_max_threshold(v: number) { this.$m.setI32(this.$o + 12, v); }
  get vacuum_ins_threshold(): number { return this.$m.getI32(this.$o + 16); }
  set vacuum_ins_threshold(v: number) { this.$m.setI32(this.$o + 16, v); }
  get analyze_threshold(): number { return this.$m.getI32(this.$o + 20); }
  set analyze_threshold(v: number) { this.$m.setI32(this.$o + 20, v); }
  get vacuum_cost_limit(): number { return this.$m.getI32(this.$o + 24); }
  set vacuum_cost_limit(v: number) { this.$m.setI32(this.$o + 24, v); }
  get freeze_min_age(): number { return this.$m.getI32(this.$o + 28); }
  set freeze_min_age(v: number) { this.$m.setI32(this.$o + 28, v); }
  get freeze_max_age(): number { return this.$m.getI32(this.$o + 32); }
  set freeze_max_age(v: number) { this.$m.setI32(this.$o + 32, v); }
  get freeze_table_age(): number { return this.$m.getI32(this.$o + 36); }
  set freeze_table_age(v: number) { this.$m.setI32(this.$o + 36, v); }
  get multixact_freeze_min_age(): number { return this.$m.getI32(this.$o + 40); }
  set multixact_freeze_min_age(v: number) { this.$m.setI32(this.$o + 40, v); }
  get multixact_freeze_max_age(): number { return this.$m.getI32(this.$o + 44); }
  set multixact_freeze_max_age(v: number) { this.$m.setI32(this.$o + 44, v); }
  get multixact_freeze_table_age(): number { return this.$m.getI32(this.$o + 48); }
  set multixact_freeze_table_age(v: number) { this.$m.setI32(this.$o + 48, v); }
  get log_vacuum_min_duration(): number { return this.$m.getI32(this.$o + 52); }
  set log_vacuum_min_duration(v: number) { this.$m.setI32(this.$o + 52, v); }
  get log_analyze_min_duration(): number { return this.$m.getI32(this.$o + 56); }
  set log_analyze_min_duration(v: number) { this.$m.setI32(this.$o + 56, v); }
  get vacuum_cost_delay(): number { return this.$m.getF64(this.$o + 64); }
  set vacuum_cost_delay(v: number) { this.$m.setF64(this.$o + 64, v); }
  get vacuum_scale_factor(): number { return this.$m.getF64(this.$o + 72); }
  set vacuum_scale_factor(v: number) { this.$m.setF64(this.$o + 72, v); }
  get vacuum_ins_scale_factor(): number { return this.$m.getF64(this.$o + 80); }
  set vacuum_ins_scale_factor(v: number) { this.$m.setF64(this.$o + 80, v); }
  get analyze_scale_factor(): number { return this.$m.getF64(this.$o + 88); }
  set analyze_scale_factor(v: number) { this.$m.setF64(this.$o + 88, v); }
  static of(p: any): AutoVacOpts { return p === null || p.constructor === AutoVacOpts ? p : p.$m !== undefined ? new AutoVacOpts(p.$m, p.$o) : asView(AutoVacOpts, p); }
  static at(p: Ptr, i: number): AutoVacOpts { return new AutoVacOpts(p.$m, p.$o + i * 96); }
  static from(p: Ptr, n: number): AutoVacOpts { return new AutoVacOpts(p.$m, p.$o + n); }
  static alloc(n: number = 96): AutoVacOpts { const o = reserve(n); return new AutoVacOpts(reserved, o); }
  static palloc(n: number = 96): AutoVacOpts { const o = allocator.take(allocator.current(), n); return new AutoVacOpts(reserved, o); }
  static $size = 96;
}

export class StdRdOptions extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** page fill factor in percent (0..100) */
  get fillfactor(): number { return this.$m.getI32(this.$o + 4); }
  set fillfactor(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** target for tuple toasting */
  get toast_tuple_target(): number { return this.$m.getI32(this.$o + 8); }
  set toast_tuple_target(v: number) { this.$m.setI32(this.$o + 8, v); }
  /** autovacuum-related options */
  get autovacuum(): AutoVacOpts { return new AutoVacOpts(this.$m, this.$o + 16); }
  set autovacuum(v: AutoVacOpts) { this.autovacuum.$set(v); }
  /** use as an additional catalog relation */
  get user_catalog_table(): boolean { return this.$m.getBool(this.$o + 112); }
  set user_catalog_table(v: boolean) { this.$m.setBool(this.$o + 112, v); }
  /** max number of parallel workers */
  get parallel_workers(): number { return this.$m.getI32(this.$o + 116); }
  set parallel_workers(v: number) { this.$m.setI32(this.$o + 116, v); }
  /** controls index vacuuming */
  get vacuum_index_cleanup(): StdRdOptIndexCleanup { return this.$m.getI32(this.$o + 120); }
  set vacuum_index_cleanup(v: StdRdOptIndexCleanup) { this.$m.setI32(this.$o + 120, v); }
  /** enables vacuum to truncate a relation */
  get vacuum_truncate(): pg_ternary { return this.$m.getI32(this.$o + 124); }
  set vacuum_truncate(v: pg_ternary) { this.$m.setI32(this.$o + 124, v); }
  get vacuum_max_eager_freeze_failure_rate(): number { return this.$m.getF64(this.$o + 128); }
  set vacuum_max_eager_freeze_failure_rate(v: number) { this.$m.setF64(this.$o + 128, v); }
  static of(p: any): StdRdOptions { return p === null || p.constructor === StdRdOptions ? p : p.$m !== undefined ? new StdRdOptions(p.$m, p.$o) : asView(StdRdOptions, p); }
  static at(p: Ptr, i: number): StdRdOptions { return new StdRdOptions(p.$m, p.$o + i * 136); }
  static from(p: Ptr, n: number): StdRdOptions { return new StdRdOptions(p.$m, p.$o + n); }
  static alloc(n: number = 136): StdRdOptions { const o = reserve(n); return new StdRdOptions(reserved, o); }
  static palloc(n: number = 136): StdRdOptions { const o = allocator.take(allocator.current(), n); return new StdRdOptions(reserved, o); }
  static $size = 136;
}

/**
 * ViewOptions
 *   Contents of rd_options for views
 */
export class ViewOptions extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  get security_barrier(): boolean { return this.$m.getBool(this.$o + 4); }
  set security_barrier(v: boolean) { this.$m.setBool(this.$o + 4, v); }
  get security_invoker(): boolean { return this.$m.getBool(this.$o + 5); }
  set security_invoker(v: boolean) { this.$m.setBool(this.$o + 5, v); }
  get check_option(): ViewOptCheckOption { return this.$m.getI32(this.$o + 8); }
  set check_option(v: ViewOptCheckOption) { this.$m.setI32(this.$o + 8, v); }
  static of(p: any): ViewOptions { return p === null || p.constructor === ViewOptions ? p : p.$m !== undefined ? new ViewOptions(p.$m, p.$o) : asView(ViewOptions, p); }
  static at(p: Ptr, i: number): ViewOptions { return new ViewOptions(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): ViewOptions { return new ViewOptions(p.$m, p.$o + n); }
  static alloc(n: number = 12): ViewOptions { const o = reserve(n); return new ViewOptions(reserved, o); }
  static palloc(n: number = 12): ViewOptions { const o = allocator.take(allocator.current(), n); return new ViewOptions(reserved, o); }
  static $size = 12;
}
