import { FmgrInfo } from '../fmgr.ts';
import { MemoryContextCallback } from './palloc.ts';
import { Layout, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { DomainConstraintCache, TypeCacheEnumData } from '../../backend/utils/cache/typcache.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Oid } from '../postgres_ext.ts';
import type { Arr } from '../../runtime/c.ts';

export const TYPECACHE_CMP_PROC_FINFO = 64;
export const TYPECACHE_LT_OPR = 2;
export const TYPECACHE_GT_OPR = 4;
export const TYPECACHE_CMP_PROC = 8;
export const TYPECACHE_TUPDESC = 256;
export const TYPECACHE_DOMAIN_BASE_INFO = 4096;
export const TYPECACHE_EQ_OPR_FINFO = 32;
export const TYPECACHE_HASH_PROC = 16;
export const TYPECACHE_EQ_OPR = 1;
export const TYPECACHE_BTREE_OPFAMILY = 512;
export const TYPECACHE_HASH_PROC_FINFO = 128;
export const TYPECACHE_HASH_EXTENDED_PROC_FINFO = 32768;
export const TYPECACHE_MULTIRANGE_INFO = 65536;
export const TYPECACHE_RANGE_INFO = 2048;
export const INVALID_TUPLEDESC_IDENTIFIER = 1;
export const TYPECACHE_HASH_OPFAMILY = 1024;
export const TYPECACHE_HASH_EXTENDED_PROC = 16384;
export const TYPECACHE_DOMAIN_CONSTR_INFO = 8192;

export class TypeCacheEntry extends Struct {
  /** OID of the data type */
  type_id: Oid = 0;
  /** hashed value of the OID */
  type_id_hash: number = 0;
  typlen: number = 0;
  typbyval: boolean = false;
  typalign: number = 0;
  typstorage: number = 0;
  typtype: number = 0;
  typrelid$v: Oid = 0;
  typrelid$p: Arr<Oid> = null;
  get typrelid(): Oid { const p = this.typrelid$p; return p === null ? this.typrelid$v : p[0]; }
  set typrelid(v: Oid) { const p = this.typrelid$p; if (p === null) this.typrelid$v = v; else p[0] = v; }
  get typrelid$(): Arr<Oid> { return (this.typrelid$p ??= fieldBox(this.typrelid$v, "u32")); }
  typsubscript: Oid = 0;
  typelem: Oid = 0;
  typarray: Oid = 0;
  typcollation: Oid = 0;
  /** the default btree opclass' family */
  btree_opf: Oid = 0;
  /** the default btree opclass' opcintype */
  btree_opintype: Oid = 0;
  /** the default hash opclass' family */
  hash_opf: Oid = 0;
  /** the default hash opclass' opcintype */
  hash_opintype: Oid = 0;
  /** the equality operator */
  eq_opr: Oid = 0;
  /** the less-than operator */
  lt_opr: Oid = 0;
  /** the greater-than operator */
  gt_opr: Oid = 0;
  /** the btree comparison function */
  cmp_proc: Oid = 0;
  /** the hash calculation function */
  hash_proc: Oid = 0;
  /** the extended hash calculation function */
  hash_extended_proc: Oid = 0;
  eq_opr_finfo: FmgrInfo = new FmgrInfo();
  cmp_proc_finfo: FmgrInfo = new FmgrInfo();
  hash_proc_finfo: FmgrInfo = new FmgrInfo();
  hash_extended_proc_finfo: FmgrInfo = new FmgrInfo();
  tupDesc: TupleDescData = null;
  tupDesc_identifier: bigint = 0n;
  /** range's element type */
  rngelemtype: TypeCacheEntry = null;
  /** opfamily to use for range comparisons */
  rng_opfamily: Oid = 0;
  /** collation for comparisons, if any */
  rng_collation: Oid = 0;
  /** comparison function */
  rng_cmp_proc_finfo: FmgrInfo = new FmgrInfo();
  /** canonicalization function, if any */
  rng_canonical_finfo: FmgrInfo = new FmgrInfo();
  /** difference function, if any */
  rng_subdiff_finfo: FmgrInfo = new FmgrInfo();
  /** multirange's range underlying type */
  rngtype: TypeCacheEntry = null;
  domainBaseType: Oid = 0;
  domainBaseTypmod$v: number = 0;
  domainBaseTypmod$p: Arr<number> = null;
  get domainBaseTypmod(): number { const p = this.domainBaseTypmod$p; return p === null ? this.domainBaseTypmod$v : p[0]; }
  set domainBaseTypmod(v: number) { const p = this.domainBaseTypmod$p; if (p === null) this.domainBaseTypmod$v = v; else p[0] = v; }
  get domainBaseTypmod$(): Arr<number> { return (this.domainBaseTypmod$p ??= fieldBox(this.domainBaseTypmod$v, "i32")); }
  domainData: DomainConstraintCache = null;
  /** flags about what we've computed */
  flags: number = 0;
  enumData: TypeCacheEnumData = null;
  nextDomain: TypeCacheEntry = null;
  $copy(s: any): void { this.type_id = s.type_id; this.type_id_hash = s.type_id_hash; this.typlen = s.typlen; this.typbyval = s.typbyval; this.typalign = s.typalign; this.typstorage = s.typstorage; this.typtype = s.typtype; this.typrelid = s.typrelid; this.typsubscript = s.typsubscript; this.typelem = s.typelem; this.typarray = s.typarray; this.typcollation = s.typcollation; this.btree_opf = s.btree_opf; this.btree_opintype = s.btree_opintype; this.hash_opf = s.hash_opf; this.hash_opintype = s.hash_opintype; this.eq_opr = s.eq_opr; this.lt_opr = s.lt_opr; this.gt_opr = s.gt_opr; this.cmp_proc = s.cmp_proc; this.hash_proc = s.hash_proc; this.hash_extended_proc = s.hash_extended_proc; this.eq_opr_finfo.$set(s.eq_opr_finfo); this.cmp_proc_finfo.$set(s.cmp_proc_finfo); this.hash_proc_finfo.$set(s.hash_proc_finfo); this.hash_extended_proc_finfo.$set(s.hash_extended_proc_finfo); this.tupDesc = s.tupDesc; this.tupDesc_identifier = s.tupDesc_identifier; this.rngelemtype = s.rngelemtype; this.rng_opfamily = s.rng_opfamily; this.rng_collation = s.rng_collation; this.rng_cmp_proc_finfo.$set(s.rng_cmp_proc_finfo); this.rng_canonical_finfo.$set(s.rng_canonical_finfo); this.rng_subdiff_finfo.$set(s.rng_subdiff_finfo); this.rngtype = s.rngtype; this.domainBaseType = s.domainBaseType; this.domainBaseTypmod = s.domainBaseTypmod; this.domainData = s.domainData; this.flags = s.flags; this.enumData = s.enumData; this.nextDomain = s.nextDomain; }
  $clear(): void { this.type_id = 0; this.type_id_hash = 0; this.typlen = 0; this.typbyval = false; this.typalign = 0; this.typstorage = 0; this.typtype = 0; this.typrelid = 0; this.typsubscript = 0; this.typelem = 0; this.typarray = 0; this.typcollation = 0; this.btree_opf = 0; this.btree_opintype = 0; this.hash_opf = 0; this.hash_opintype = 0; this.eq_opr = 0; this.lt_opr = 0; this.gt_opr = 0; this.cmp_proc = 0; this.hash_proc = 0; this.hash_extended_proc = 0; this.eq_opr_finfo.$zero(); this.cmp_proc_finfo.$zero(); this.hash_proc_finfo.$zero(); this.hash_extended_proc_finfo.$zero(); this.tupDesc = null; this.tupDesc_identifier = 0n; this.rngelemtype = null; this.rng_opfamily = 0; this.rng_collation = 0; this.rng_cmp_proc_finfo.$zero(); this.rng_canonical_finfo.$zero(); this.rng_subdiff_finfo.$zero(); this.rngtype = null; this.domainBaseType = 0; this.domainBaseTypmod = 0; this.domainData = null; this.flags = 0; this.enumData = null; this.nextDomain = null; }
  static at(p: TypeCacheEntry, i: number): TypeCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 496;
  static $layout: Layout = [["type_id", 0, "u32", 0], ["type_id_hash", 4, "u32", 0], ["typlen", 8, "i16", 0], ["typbyval", 10, "bool", 0], ["typalign", 11, "i8", 0], ["typstorage", 12, "i8", 0], ["typtype", 13, "i8", 0], ["typrelid", 16, "u32", 0], ["typsubscript", 20, "u32", 0], ["typelem", 24, "u32", 0], ["typarray", 28, "u32", 0], ["typcollation", 32, "u32", 0], ["btree_opf", 36, "u32", 0], ["btree_opintype", 40, "u32", 0], ["hash_opf", 44, "u32", 0], ["hash_opintype", 48, "u32", 0], ["eq_opr", 52, "u32", 0], ["lt_opr", 56, "u32", 0], ["gt_opr", 60, "u32", 0], ["cmp_proc", 64, "u32", 0], ["hash_proc", 68, "u32", 0], ["hash_extended_proc", 72, "u32", 0], ["eq_opr_finfo", 80, "obj", 0, () => FmgrInfo], ["cmp_proc_finfo", 128, "obj", 0, () => FmgrInfo], ["hash_proc_finfo", 176, "obj", 0, () => FmgrInfo], ["hash_extended_proc_finfo", 224, "obj", 0, () => FmgrInfo], ["tupDesc", 272, "ptr", 0], ["tupDesc_identifier", 280, "u64", 0], ["rngelemtype", 288, "ptr", 0], ["rng_opfamily", 296, "u32", 0], ["rng_collation", 300, "u32", 0], ["rng_cmp_proc_finfo", 304, "obj", 0, () => FmgrInfo], ["rng_canonical_finfo", 352, "obj", 0, () => FmgrInfo], ["rng_subdiff_finfo", 400, "obj", 0, () => FmgrInfo], ["rngtype", 448, "ptr", 0], ["domainBaseType", 456, "u32", 0], ["domainBaseTypmod", 460, "i32", 0], ["domainData", 464, "ptr", 0], ["flags", 472, "i32", 0], ["enumData", 480, "ptr", 0], ["nextDomain", 488, "ptr", 0]];
}

/**
 * Callers wishing to maintain a long-lived reference to a domain's constraint
 * set must store it in one of these.  Use InitDomainConstraintRef() and
 * UpdateDomainConstraintRef() to manage it.  Note: DomainConstraintState is
 * considered an executable expression type, so it's defined in execnodes.h.
 */
export class DomainConstraintRef extends Struct {
  /** list of DomainConstraintState nodes */
  constraints: List = null;
  /** context holding DomainConstraintRef */
  refctx: MemoryContextData = null;
  /** typcache entry for domain type */
  tcache: TypeCacheEntry = null;
  /** does caller need check_exprstate? */
  need_exprstate: boolean = false;
  /** current constraints, or NULL if none */
  dcc: DomainConstraintCache = null;
  /** used to release refcount when done */
  callback: MemoryContextCallback = new MemoryContextCallback();
  $copy(s: any): void { this.constraints = s.constraints; this.refctx = s.refctx; this.tcache = s.tcache; this.need_exprstate = s.need_exprstate; this.dcc = s.dcc; this.callback.$set(s.callback); }
  $clear(): void { this.constraints = null; this.refctx = null; this.tcache = null; this.need_exprstate = false; this.dcc = null; this.callback.$zero(); }
  static at(p: DomainConstraintRef, i: number): DomainConstraintRef { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["constraints", 0, "ptr", 0], ["refctx", 8, "ptr", 0], ["tcache", 16, "ptr", 0], ["need_exprstate", 24, "bool", 0], ["dcc", 32, "ptr", 0], ["callback", 40, "obj", 0, () => MemoryContextCallback]];
}
