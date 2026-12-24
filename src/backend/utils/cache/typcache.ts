// typcache.c
//   POSTGRES type cache code
//
// The type cache exists to speed lookup of certain information about data
// types that is not directly available from a type's pg_type row.  For
// example, we use a type's default btree opclass, or the default hash
// opclass if no btree opclass exists, to determine which operators should
// be used for grouping and sorting the type (GROUP BY, ORDER BY ASC/DESC).
//
// Several seemingly-odd choices have been made to support use of the type
// cache by generic array and record handling routines, such as array_eq(),
// record_cmp(), and hash_array().  Because those routines are used as index
// support operations, they cannot leak memory.  To allow them to execute
// efficiently, all information that they would like to re-use across calls
// is kept in the type cache.
//
// Once created, a type cache entry lives as long as the backend does, so
// there is no need for a call to release a cache entry.  If the type is
// dropped, the cache entry simply becomes wasted storage.  This is not
// expected to happen often, and assuming that typcache entries are good
// permanently allows caching pointers to them in long-lived places.
//
// We have some provisions for updating cache entries if the stored data
// becomes obsolete.  Core data extracted from the pg_type row is updated
// when we detect updates to pg_type.  Information dependent on opclasses is
// cleared if we detect updates to pg_opclass.  We also support clearing the
// tuple descriptor and operator/function parts of a rowtype's cache entry,
// since those may need to change as a consequence of ALTER TABLE.  Domain
// constraint changes are also tracked properly.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/cache/typcache.c
import { relation_close, relation_open } from '../../access/common/relation.ts';
import { ScanKeyInit } from '../../access/common/scankey.ts';
import { CurrentSession } from '../../access/common/session.ts';
import { CreateTemplateTupleDesc, CreateTupleDescCopy, CreateTupleDescCopyConstr, DecrTupleDescRefCount, FreeTupleDesc, IncrTupleDescRefCount, TupleDescFinalize, equalRowTypes, hashRowType, populate_compact_attribute } from '../../access/common/tupdesc.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../../access/index/genam.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { GetDefaultOpClass } from '../../commands/indexcmds.ts';
import { ExecInitExpr } from '../../executor/execExpr.ts';
import { dshash_attach, dshash_create, dshash_delete_entry, dshash_detach, dshash_find, dshash_find_or_insert_extended, dshash_get_hash_table_handle, dshash_memcmp, dshash_memcpy, dshash_memhash, dshash_release_lock } from '../../lib/dshash.ts';
import { bms_add_member, bms_copy, bms_free, bms_is_member, bms_make_singleton } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { lappend, lcons } from '../../nodes/list.ts';
import { stringToNode } from '../../nodes/read.ts';
import { expression_planner } from '../../optimizer/plan/planner.ts';
import { contain_volatile_functions } from '../../optimizer/util/clauses.ts';
import { on_dsm_detach } from '../../storage/ipc/dsm.ts';
import { format_type_be } from '../adt/format_type.ts';
import { text_to_cstring } from '../adt/varlena.ts';
import { CreateCacheMemoryContext } from './catcache.ts';
import { CacheRegisterRelcacheCallback, CacheRegisterSyscacheCallback } from './inval.ts';
import { getBaseTypeAndTypmod, get_base_element_type, get_multirange_range, get_opclass_family, get_opclass_input_type, get_opcode, get_opfamily_member, get_opfamily_proc } from './lsyscache.ts';
import { GetSysCacheHashValue, ReleaseSysCache, SearchSysCache1 } from './syscache.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { fmgr_info_cxt } from '../fmgr/fmgr.ts';
import { InjectionPointRun } from '../misc/injection_point.ts';
import { dsa_allocate_extended, dsa_free, dsa_get_address } from '../mmgr/dsa.ts';
import { CacheMemoryContext, CurrentMemoryContext, MemoryContextDelete, MemoryContextRegisterResetCallback, MemoryContextSetParent, TopMemoryContext, mul_size, pstrdup } from '../mmgr/mcxt.ts';
import { HASHEXTENDED_PROC, HASHSTANDARD_PROC } from '../../../include/access/hash.ts';
import { GETSTRUCT, fastgetattr } from '../../../include/access/htup_details.inline.ts';
import { BTORDER_PROC } from '../../../include/access/nbtree.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber, BTGreaterStrategyNumber, BTLessStrategyNumber, HTEqualStrategyNumber } from '../../../include/access/stratnum.ts';
import { TupleDescData } from '../../../include/access/tupdesc.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { BTREE_AM_OID, HASH_AM_OID } from '../../../include/catalog/pg_am_d.ts';
import { ATTRIBUTE_FIXED_PART_SIZE, FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import { FormData_pg_constraint } from '../../../include/catalog/pg_constraint.ts';
import { Anum_pg_constraint_conbin, Anum_pg_constraint_contypid, CONSTRAINT_CHECK, ConstraintRelationId, ConstraintTypidIndexId } from '../../../include/catalog/pg_constraint_d.ts';
import { FormData_pg_enum } from '../../../include/catalog/pg_enum.ts';
import { Anum_pg_enum_enumtypid, EnumRelationId, EnumTypIdLabelIndexId } from '../../../include/catalog/pg_enum_d.ts';
import { ARRAY_EQ_OP, ARRAY_GT_OP, ARRAY_LT_OP, RECORD_EQ_OP, RECORD_GT_OP, RECORD_LT_OP } from '../../../include/catalog/pg_operator_d.ts';
import { FormData_pg_range } from '../../../include/catalog/pg_range.ts';
import { FormData_pg_type } from '../../../include/catalog/pg_type.ts';
import { RECORDOID, TYPTYPE_COMPOSITE, TYPTYPE_DOMAIN, TYPTYPE_ENUM, TYPTYPE_MULTIRANGE, TYPTYPE_RANGE } from '../../../include/catalog/pg_type_d.ts';
import { CLAOID, CONSTROID, RANGETYPE, TYPEOID } from '../../../include/catalog/syscache_ids.ts';
import { pg_cmp_u32 } from '../../../include/common/int.inline.ts';
import { dshash_parameters } from '../../../include/lib/dshash.ts';
import { DOM_CONSTRAINT_CHECK, DOM_CONSTRAINT_NOTNULL, DomainConstraintState } from '../../../include/nodes/execnodes.ts';
import { T_DomainConstraintState } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { pg_atomic_uint32 } from '../../../include/port/atomics.ts';
import { pg_nextpower2_32 } from '../../../include/port/pg_bitutils.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { LWTRANCHE_PER_SESSION_RECORD_TYPE, LWTRANCHE_PER_SESSION_RECORD_TYPMOD } from '../../../include/storage/lwlock.ts';
import { INT_MAX } from '../../../include/system.ts';
import { F_BTARRAYCMP, F_BTRECORDCMP, F_HASH_ARRAY, F_HASH_ARRAY_EXTENDED, F_HASH_MULTIRANGE, F_HASH_MULTIRANGE_EXTENDED, F_HASH_RANGE, F_HASH_RANGE_EXTENDED, F_HASH_RECORD, F_HASH_RECORD_EXTENDED, F_OIDEQ } from '../../../include/utils/fmgroids.ts';
import { HASHCTL, HASH_BLOBS, HASH_COMPARE, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_FUNCTION, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { INVALID_TUPLEDESC_IDENTIFIER, TYPECACHE_BTREE_OPFAMILY, TYPECACHE_CMP_PROC, TYPECACHE_CMP_PROC_FINFO, TYPECACHE_DOMAIN_BASE_INFO, TYPECACHE_DOMAIN_CONSTR_INFO, TYPECACHE_EQ_OPR, TYPECACHE_EQ_OPR_FINFO, TYPECACHE_GT_OPR, TYPECACHE_HASH_EXTENDED_PROC, TYPECACHE_HASH_EXTENDED_PROC_FINFO, TYPECACHE_HASH_OPFAMILY, TYPECACHE_HASH_PROC, TYPECACHE_HASH_PROC_FINFO, TYPECACHE_LT_OPR, TYPECACHE_MULTIRANGE_INFO, TYPECACHE_RANGE_INFO, TYPECACHE_TUPDESC, TypeCacheEntry } from '../../../include/utils/typcache.ts';
import { pg_atomic_fetch_add_u32, pg_atomic_init_u32 } from '../../../runtime/atomics.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, allocArray, allocObjs, allocOf, allocator, arrAt, asArr, asView, bare, copyAs, elemAt, fieldBox, firstOf, getPtr, intPtr, makeNode, memcpy, newArray, reallocArr, reallocOf, reserve, reserved, scalarBox, setPtr, sizeof, struct, typed } from '../../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { get_hash_value, hash_create, hash_search, hash_seq_init, hash_seq_init_with_hash_value, hash_seq_search } from '../../../runtime/hash.ts';
import { bsearch, strcmp } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import { testing } from '../../../runtime/testing.ts';
import type { dshash_table } from '../../lib/dshash.ts';
import type { dsm_segment } from '../../storage/ipc/dsm.ts';
import type { dsa_area } from '../mmgr/dsa.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysScanDescData } from '../../../include/access/relscan.ts';
import type { SysCacheIdentifier } from '../../../include/catalog/syscache_ids.ts';
import type { dshash_table_handle } from '../../../include/lib/dshash.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Expr } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { dsa_pointer } from '../../../include/utils/dsa.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { DomainConstraintRef } from '../../../include/utils/typcache.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const TCFLAGS_HAVE_PG_TYPE_DATA = 1;
export const TCFLAGS_CHECKED_BTREE_OPCLASS = 2;
export const TCFLAGS_CHECKED_EQ_OPR = 8;
export const TCFLAGS_CHECKED_LT_OPR = 16;
export const TCFLAGS_CHECKED_GT_OPR = 32;
export const TCFLAGS_CHECKED_CMP_PROC = 64;
export const TCFLAGS_CHECKED_HASH_OPCLASS = 4;
export const TCFLAGS_CHECKED_HASH_PROC = 128;
export const TCFLAGS_CHECKED_HASH_EXTENDED_PROC = 256;
export const TCFLAGS_CHECKED_DOMAIN_CONSTRAINTS = 524288;
export const TCFLAGS_CHECKED_ELEM_PROPERTIES = 512;
export const TCFLAGS_HAVE_ELEM_EQUALITY = 1024;
export const TCFLAGS_HAVE_ELEM_COMPARE = 2048;
export const TCFLAGS_HAVE_ELEM_HASHING = 4096;
export const TCFLAGS_HAVE_ELEM_EXTENDED_HASHING = 8192;
export const TCFLAGS_CHECKED_FIELD_PROPERTIES = 16384;
export const TCFLAGS_HAVE_FIELD_EQUALITY = 32768;
export const TCFLAGS_HAVE_FIELD_COMPARE = 65536;
export const TCFLAGS_HAVE_FIELD_HASHING = 131072;
export const TCFLAGS_HAVE_FIELD_EXTENDED_HASHING = 262144;
export const TCFLAGS_DOMAIN_BASE_IS_COMPOSITE = 1048576;
export const TCFLAGS_OPERATOR_FLAGS = -1572866;

export class RelIdToTypeIdCacheEntry extends Struct {
  /** OID of the relation */
  relid: Oid = 0;
  /** OID of the relation's composite type */
  composite_typid$v: Oid = 0;
  composite_typid$p: Arr<Oid> = null;
  get composite_typid(): Oid { const p = this.composite_typid$p; return p === null ? this.composite_typid$v : p[0]; }
  set composite_typid(v: Oid) { const p = this.composite_typid$p; if (p === null) this.composite_typid$v = v; else p[0] = v; }
  get composite_typid$(): Arr<Oid> { return (this.composite_typid$p ??= fieldBox(this.composite_typid$v, "u32")); }
  $copy(s: any): void { this.relid = s.relid; this.composite_typid = s.composite_typid; }
  $clear(): void { this.relid = 0; this.composite_typid = 0; }
  static at(p: RelIdToTypeIdCacheEntry, i: number): RelIdToTypeIdCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["relid", 0, "u32", 0], ["composite_typid", 4, "u32", 0]];
}

/**
 * Data stored about a domain type's constraints.  Note that we do not create
 * this struct for the common case of a constraint-less domain; we just set
 * domainData to NULL to indicate that.
 *
 * Within a DomainConstraintCache, we store expression plan trees, but the
 * check_exprstate fields of the DomainConstraintState nodes are just NULL.
 * When needed, expression evaluation nodes are built by flat-copying the
 * DomainConstraintState nodes and applying ExecInitExpr to check_expr.
 * Such a node tree is not part of the DomainConstraintCache, but is
 * considered to belong to a DomainConstraintRef.
 */
export class DomainConstraintCache extends Struct {
  /** list of DomainConstraintState nodes */
  constraints: List = null;
  /** memory context holding all associated data */
  dccContext: MemoryContextData = null;
  /** number of references to this struct */
  dccRefCount: number = 0;
  $copy(s: any): void { this.constraints = s.constraints; this.dccContext = s.dccContext; this.dccRefCount = s.dccRefCount; }
  $clear(): void { this.constraints = null; this.dccContext = null; this.dccRefCount = 0; }
  static at(p: DomainConstraintCache, i: number): DomainConstraintCache { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["constraints", 0, "ptr", 0], ["dccContext", 8, "ptr", 0], ["dccRefCount", 16, "n64", 0]];
}

/** Private information to support comparisons of enum values */
export class EnumItem extends Struct {
  /** OID of one enum value */
  enum_oid: Oid = 0;
  /** its sort position */
  sort_order: number = 0;
  $copy(s: any): void { this.enum_oid = s.enum_oid; this.sort_order = s.sort_order; }
  $clear(): void { this.enum_oid = 0; this.sort_order = 0; }
  static at(p: EnumItem, i: number): EnumItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["enum_oid", 0, "u32", 0], ["sort_order", 4, "f32", 0]];
}

export class TypeCacheEnumData extends Struct {
  /** OID corresponding to bit 0 of bitmapset */
  bitmap_base: Oid = 0;
  /** Set of OIDs known to be in order */
  sorted_values: Bitmapset = null;
  /** total number of values in enum */
  num_values: number = 0;
  enum_values: EnumItem[] = null;
  $copy(s: any): void { this.bitmap_base = s.bitmap_base; this.sorted_values = s.sorted_values; this.num_values = s.num_values; }
  $clear(): void { this.bitmap_base = 0; this.sorted_values = null; this.num_values = 0; }
  static at(p: TypeCacheEnumData, i: number): TypeCacheEnumData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["bitmap_base", 0, "u32", 0], ["sorted_values", 8, "ptr", 0], ["num_values", 16, "i32", 0], ["enum_values", 20, "obj[]", -1, () => EnumItem]];
}

export class RecordCacheEntry extends Struct {
  tupdesc: TupleDescData = null;
  $copy(s: any): void { this.tupdesc = s.tupdesc; }
  $clear(): void { this.tupdesc = null; }
  static at(p: RecordCacheEntry, i: number): RecordCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["tupdesc", 0, "ptr", 0]];
}

/**
 * To deal with non-anonymous record types that are exchanged by backends
 * involved in a parallel query, we also need a shared version of the above.
 */
export class SharedRecordTypmodRegistry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get record_table_handle(): dshash_table_handle { return this.$m.getU32(this.$o); }
  set record_table_handle(v: dshash_table_handle) { this.$m.setU32(this.$o, v); }
  get typmod_table_handle(): dshash_table_handle { return this.$m.getU32(this.$o + 4); }
  set typmod_table_handle(v: dshash_table_handle) { this.$m.setU32(this.$o + 4, v); }
  get next_typmod(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 8); }
  set next_typmod(v: pg_atomic_uint32) { this.next_typmod.$set(v); }
  static of(p: any): SharedRecordTypmodRegistry { return p === null || p.constructor === SharedRecordTypmodRegistry ? p : p.$m !== undefined ? new SharedRecordTypmodRegistry(p.$m, p.$o) : asView(SharedRecordTypmodRegistry, p); }
  static at(p: Ptr, i: number): SharedRecordTypmodRegistry { return new SharedRecordTypmodRegistry(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): SharedRecordTypmodRegistry { return new SharedRecordTypmodRegistry(p.$m, p.$o + n); }
  static alloc(n: number = 12): SharedRecordTypmodRegistry { const o = reserve(n); return new SharedRecordTypmodRegistry(reserved, o); }
  static palloc(n: number = 12): SharedRecordTypmodRegistry { const o = allocator.take(allocator.current(), n); return new SharedRecordTypmodRegistry(reserved, o); }
  static $size = 12;
}

/**
 * When using shared tuple descriptors as hash table keys we need a way to be
 * able to search for an equal shared TupleDesc using a backend-local
 * TupleDesc.  So we use this type which can hold either, and hash and compare
 * functions that know how to handle both.
 */
export class SharedRecordTableKey extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get u(): SharedRecordTableKey_u { return new SharedRecordTableKey_u(this.$m, this.$o); }
  set u(v: SharedRecordTableKey_u) { this.u.$set(v); }
  get shared(): boolean { return this.$m.getBool(this.$o + 8); }
  set shared(v: boolean) { this.$m.setBool(this.$o + 8, v); }
  static of(p: any): SharedRecordTableKey { return p === null || p.constructor === SharedRecordTableKey ? p : p.$m !== undefined ? new SharedRecordTableKey(p.$m, p.$o) : asView(SharedRecordTableKey, p); }
  static at(p: Ptr, i: number): SharedRecordTableKey { return new SharedRecordTableKey(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): SharedRecordTableKey { return new SharedRecordTableKey(p.$m, p.$o + n); }
  static alloc(n: number = 16): SharedRecordTableKey { const o = reserve(n); return new SharedRecordTableKey(reserved, o); }
  static palloc(n: number = 16): SharedRecordTableKey { const o = allocator.take(allocator.current(), n); return new SharedRecordTableKey(reserved, o); }
  static $size = 16;
}

/**
 * When using shared tuple descriptors as hash table keys we need a way to be
 * able to search for an equal shared TupleDesc using a backend-local
 * TupleDesc.  So we use this type which can hold either, and hash and compare
 * functions that know how to handle both.
 */
export class SharedRecordTableKey_u extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get local_tupdesc(): TupleDescData { return getPtr(this.$m, this.$o, TupleDescData) as any; }
  set local_tupdesc(v: TupleDescData) { setPtr(this.$m, this.$o, v); }
  get shared_tupdesc(): dsa_pointer { return this.$m.getU32(this.$o); }
  set shared_tupdesc(v: dsa_pointer) { this.$m.setU32(this.$o, v); }
  static of(p: any): SharedRecordTableKey_u { return p === null || p.constructor === SharedRecordTableKey_u ? p : p.$m !== undefined ? new SharedRecordTableKey_u(p.$m, p.$o) : asView(SharedRecordTableKey_u, p); }
  static at(p: Ptr, i: number): SharedRecordTableKey_u { return new SharedRecordTableKey_u(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SharedRecordTableKey_u { return new SharedRecordTableKey_u(p.$m, p.$o + n); }
  static alloc(n: number = 8): SharedRecordTableKey_u { const o = reserve(n); return new SharedRecordTableKey_u(reserved, o); }
  static palloc(n: number = 8): SharedRecordTableKey_u { const o = allocator.take(allocator.current(), n); return new SharedRecordTableKey_u(reserved, o); }
  static $size = 8;
}

/**
 * The shared version of RecordCacheEntry.  This lets us look up a typmod
 * using a TupleDesc which may be in local or shared memory.
 */
export class SharedRecordTableEntry extends bare(SharedRecordTableKey) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }

  static of(p: any): SharedRecordTableEntry { return p === null || p.constructor === SharedRecordTableEntry ? p : p.$m !== undefined ? new SharedRecordTableEntry(p.$m, p.$o) : asView(SharedRecordTableEntry, p); }
  static at(p: Ptr, i: number): SharedRecordTableEntry { return new SharedRecordTableEntry(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): SharedRecordTableEntry { return new SharedRecordTableEntry(p.$m, p.$o + n); }
  static alloc(n: number = 16): SharedRecordTableEntry { const o = reserve(n); return new SharedRecordTableEntry(reserved, o); }
  static palloc(n: number = 16): SharedRecordTableEntry { const o = allocator.take(allocator.current(), n); return new SharedRecordTableEntry(reserved, o); }
  static $size = 16;
}

/**
 * An entry in SharedRecordTypmodRegistry's typmod table.  This lets us look
 * up a TupleDesc in shared memory using a typmod.
 */
export class SharedTypmodTableEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get typmod(): number { return this.$m.getU32(this.$o); }
  set typmod(v: number) { this.$m.setU32(this.$o, v); }
  get shared_tupdesc(): dsa_pointer { return this.$m.getU32(this.$o + 4); }
  set shared_tupdesc(v: dsa_pointer) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): SharedTypmodTableEntry { return p === null || p.constructor === SharedTypmodTableEntry ? p : p.$m !== undefined ? new SharedTypmodTableEntry(p.$m, p.$o) : asView(SharedTypmodTableEntry, p); }
  static at(p: Ptr, i: number): SharedTypmodTableEntry { return new SharedTypmodTableEntry(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SharedTypmodTableEntry { return new SharedTypmodTableEntry(p.$m, p.$o + n); }
  static alloc(n: number = 8): SharedTypmodTableEntry { const o = reserve(n); return new SharedTypmodTableEntry(reserved, o); }
  static palloc(n: number = 8): SharedTypmodTableEntry { const o = allocator.take(allocator.current(), n); return new SharedTypmodTableEntry(reserved, o); }
  static $size = 8;
}

export class RecordCacheArrayEntry extends Struct {
  id: bigint = 0n;
  tupdesc: TupleDescData = null;
  $copy(s: any): void { this.id = s.id; this.tupdesc = s.tupdesc; }
  $clear(): void { this.id = 0n; this.tupdesc = null; }
  static at(p: RecordCacheArrayEntry, i: number): RecordCacheArrayEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["id", 0, "u64", 0], ["tupdesc", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'typcache.c';

// The main type cache hashtable searched by lookup_type_cache
export let TypeCacheHash: HTAB = null;
export function set_TypeCacheHash(v: HTAB): HTAB { return (TypeCacheHash = v); }

// Mapping from pg_type.typrelid to pg_type.oid, for composite types only. We
// never delete entries from this hash table, so any code that uses it must
// account for the possibility of entries that no longer match TypeCacheHash.
// We do overwrite entries in this hash table when needed, for example when a
// relation OID is reused. See comments in InvalidateCompositeTypeCacheEntry.
export let RelIdToTypeIdCacheHash: HTAB = null;
export function set_RelIdToTypeIdCacheHash(v: HTAB): HTAB { return (RelIdToTypeIdCacheHash = v); }

// OID of the relation
// OID of the relation's composite type
// List of type cache entries for domain types
export let firstDomainTypeEntry: TypeCacheEntry = null;
export function set_firstDomainTypeEntry(v: TypeCacheEntry): TypeCacheEntry { return (firstDomainTypeEntry = v); }

// Private flag bits in the TypeCacheEntry.flags field

// The flags associated with equality/comparison/hashing are all but these:

// Data stored about a domain type's constraints.  Note that we do not create
// this struct for the common case of a constraint-less domain; we just set
// domainData to NULL to indicate that.
//
// Within a DomainConstraintCache, we store expression plan trees, but the
// check_exprstate fields of the DomainConstraintState nodes are just NULL.
// When needed, expression evaluation nodes are built by flat-copying the
// DomainConstraintState nodes and applying ExecInitExpr to check_expr.
// Such a node tree is not part of the DomainConstraintCache, but is
// considered to belong to a DomainConstraintRef.

// list of DomainConstraintState nodes

// memory context holding all associated data

// number of references to this struct

// Private information to support comparisons of enum values

// OID of one enum value

// its sort position

// OID corresponding to bit 0 of bitmapset

// Set of OIDs known to be in order

// total number of values in enum

// We use a separate table for storing the definitions of non-anonymous
// record types.  Once defined, a record type will be remembered for the
// life of the backend.  Subsequent uses of the "same" record type (where
// sameness means equalRowTypes) will refer to the existing table entry.
//
// Stored record types are remembered in a linear array of TupleDescs,
// which can be indexed quickly with the assigned typmod.  There is also
// a hash table to speed searches for matching TupleDescs.

// To deal with non-anonymous record types that are exchanged by backends
// involved in a parallel query, we also need a shared version of the above.

// A hash table for finding a matching TupleDesc.

// A hash table for finding a TupleDesc by typmod.

// A source of new record typmod numbers.

// When using shared tuple descriptors as hash table keys we need a way to be
// able to search for an equal shared TupleDesc using a backend-local
// TupleDesc.  So we use this type which can hold either, and hash and compare
// functions that know how to handle both.

// The shared version of RecordCacheEntry.  This lets us look up a typmod
// using a TupleDesc which may be in local or shared memory.

// An entry in SharedRecordTypmodRegistry's typmod table.  This lets us look
// up a TupleDesc in shared memory using a typmod.

/** A comparator function for SharedRecordTableKey. */
export function shared_record_table_compare(a: any, b: any, size: number, arg: any): number {
  const area: dsa_area = arg;
  const k1: SharedRecordTableKey = SharedRecordTableKey.of(a);
  const k2: SharedRecordTableKey = SharedRecordTableKey.of(b);
  let t1: TupleDescData = null;
  let t2: TupleDescData = null;
  if (k1.shared) {
    t1 = shared_tupledesc(area, k1.$m.getU32(k1.$o /* u.shared_tupdesc */), CurrentMemoryContext);
  } else {
    t1 = k1.u.local_tupdesc;
  }
  if (k2.shared) {
    t2 = shared_tupledesc(area, k2.$m.getU32(k2.$o /* u.shared_tupdesc */), CurrentMemoryContext);
  } else {
    t2 = k2.u.local_tupdesc;
  }
  return equalRowTypes(t1, t2) ? 0 : 1;
}

/** A hash function for SharedRecordTableKey. */
export function shared_record_table_hash(a: any, size: number, arg: any): number {
  const area: dsa_area = arg;
  const k: SharedRecordTableKey = SharedRecordTableKey.of(a);
  let t: TupleDescData = null;
  if (k.shared) {
    t = shared_tupledesc(area, k.$m.getU32(k.$o /* u.shared_tupdesc */), CurrentMemoryContext);
  } else {
    t = k.u.local_tupdesc;
  }
  return hashRowType(t);
}

// Parameters for SharedRecordTypmodRegistry's TupleDesc table.
export const srtr_record_table_params: dshash_parameters = struct(dshash_parameters, { key_size: SharedRecordTableKey.$size, entry_size: sizeof(SharedRecordTableEntry), compare_function: shared_record_table_compare, hash_function: shared_record_table_hash, copy_function: dshash_memcpy, tranche_id: LWTRANCHE_PER_SESSION_RECORD_TYPE });

// unused
// Parameters for SharedRecordTypmodRegistry's typmod hash table.
export const srtr_typmod_table_params: dshash_parameters = struct(dshash_parameters, { key_size: 4, entry_size: SharedTypmodTableEntry.$size, compare_function: dshash_memcmp, hash_function: dshash_memhash, copy_function: dshash_memcpy, tranche_id: LWTRANCHE_PER_SESSION_RECORD_TYPMOD });

// hashtable for recognizing registered record types
export let RecordCacheHash: HTAB = null;
export function set_RecordCacheHash(v: HTAB): HTAB { return (RecordCacheHash = v); }

// array of info about registered record types, indexed by assigned typmod
export let RecordCacheArray: RecordCacheArrayEntry = null;
export function set_RecordCacheArray(v: RecordCacheArrayEntry): RecordCacheArrayEntry { return (RecordCacheArray = v); }

export let RecordCacheArrayLen: number = 0; // allocated length of above array
export function set_RecordCacheArrayLen(v: number): number { return (RecordCacheArrayLen = v); }

export let NextRecordTypmod: number = 0; // number of entries used
export function set_NextRecordTypmod(v: number): number { return (NextRecordTypmod = v); }

// Process-wide counter for generating unique tupledesc identifiers.
// Zero and one (INVALID_TUPLEDESC_IDENTIFIER) aren't allowed to be chosen
// as identifiers, so we start the counter at INVALID_TUPLEDESC_IDENTIFIER.
export let tupledesc_id_counter: bigint = 1n;
export function set_tupledesc_id_counter(v: bigint): bigint { return (tupledesc_id_counter = v); }

/** A descriptor made from the bytes that share_tupledesc() left. */
export function shared_tupledesc(area: dsa_area, shared_dp: dsa_pointer, context: MemoryContextData): TupleDescData {
  const bytes: Ptr = dsa_get_address(area, shared_dp);
  const head: Arr<number> = arrAt(bytes, "i32");
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(context);
  const tupdesc: TupleDescData = CreateTemplateTupleDesc(head[0]);
  MemoryContextSwitchTo(oldcontext);
  tupdesc.tdtypeid = head[1] >>> 0;
  tupdesc.tdtypmod = head[2];
  for (let i: number = 0; i < tupdesc.natts; i++) {
    memcpy(TupleDescAttr(tupdesc, i), bytes.$add(16 + (i * FormData_pg_attribute.$size)), ATTRIBUTE_FIXED_PART_SIZE);
    populate_compact_attribute(tupdesc, i);
  }
  TupleDescFinalize(tupdesc);
  return tupdesc;
}

/** Hash function compatible with one-arg system cache hash function. */
export function type_cache_syshash(key: any, keysize: number): number {
  return GetSysCacheHashValue(TYPEOID, ObjectIdGetDatum(asArr(key, "u32")[0]), 0, 0, 0);
}

/**
 * lookup_type_cache
 *
 * Fetch the type cache entry for the specified datatype, and make sure that
 * all the fields requested by bits in 'flags' are valid.
 *
 * The result is never NULL --- we will ereport() if the passed type OID is
 * invalid.  Note however that we may fail to find one or more of the
 * values requested by 'flags'; the caller needs to check whether the fields
 * are InvalidOid or not.
 *
 * Note that while filling TypeCacheEntry we might process concurrent
 * invalidation messages, causing our not-yet-filled TypeCacheEntry to be
 * invalidated.  In this case, we typically only clear flags while values are
 * still available for the caller.  It's expected that the caller holds
 * enough locks on type-depending objects that the values are still relevant.
 * It's also important that the tupdesc is filled after all other
 * TypeCacheEntry items for TYPTYPE_COMPOSITE.  So, tupdesc can't get
 * invalidated during the lookup_type_cache() call.
 */
export function lookup_type_cache(type_id_in: Oid, flags: number): TypeCacheEntry {
  const type_id = scalarBox("u32", type_id_in);
  let typentry: TypeCacheEntry = null;
  const found = [false];
  if (RelIdToTypeIdCacheHash === null) {
    // First time through: initialize the hash table
    const ctl = new HASHCTL();
    if (TypeCacheHash === null) {
      ctl.keysize = 4;
      ctl.entrysize = TypeCacheEntry.$size, ctl.$entry = TypeCacheEntry;
      // TypeCacheEntry takes hash value from the system cache. For
      // TypeCacheHash we use the same hash in order to speedup search
      // by hash value. This is used by hash_seq_init_with_hash_value().
      ctl.hash = type_cache_syshash;
      TypeCacheHash = hash_create($("Type information cache"), 64n, ctl, HASH_ELEM | HASH_FUNCTION);
    }
    // Also make sure CacheMemoryContext exists
    if (CacheMemoryContext === null) {
      CreateCacheMemoryContext();
    }
    ctl.keysize = 4;
    ctl.entrysize = RelIdToTypeIdCacheEntry.$size, ctl.$entry = RelIdToTypeIdCacheEntry;
    RelIdToTypeIdCacheHash = hash_create($("Map from relid to OID of cached composite type"), 64n, ctl, HASH_ELEM | HASH_BLOBS);
    // Set up callbacks for SI invalidations.  These steps are done last,
    // once all the other initializations are done, and can fail only with
    // a FATAL error.
    CacheRegisterRelcacheCallback(TypeCacheRelCallback, 0);
    CacheRegisterSyscacheCallback(TYPEOID, TypeCacheTypCallback, 0);
    CacheRegisterSyscacheCallback(CLAOID, TypeCacheOpcCallback, 0);
    CacheRegisterSyscacheCallback(CONSTROID, TypeCacheConstrCallback, 0);
  }
  // Try to look up an existing entry
  typentry = hash_search(TypeCacheHash, typed(type_id, "u32"), HASH_FIND, null);
  if (typentry === null) {
    // If we didn't find one, we want to make one.  But first look up the
    // pg_type row, just to make sure we don't make a cache entry for an
    // invalid type OID.  If the type OID is not valid, present a
    // user-facing error, since some code paths such as domain_in() allow
    // this function to be reached with a user-supplied OID.
    let tp: HeapTupleData = null;
    let typtup: FormData_pg_type = null;
    tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(type_id[0]));
    if (tp === null) {
      throw ereport(21, $c, 452, 'lookup_type_cache')(errcode(67137668), errmsg("type with OID %u does not exist", type_id[0]));
    }
    typtup = FormData_pg_type.of(GETSTRUCT(tp));
    if (!typtup.typisdefined) {
      throw ereport(21, $c, 457, 'lookup_type_cache')(errcode(67137668), errmsg("type \"%s\" is only a shell", typtup.typname.data));
    }
    // Now make the typcache entry
    typentry = hash_search(TypeCacheHash, typed(type_id, "u32"), HASH_ENTER, found); // it wasn't there a moment ago
    typentry.$zero();
    // These fields can never change, by definition
    typentry.type_id = type_id[0];
    typentry.type_id_hash = get_hash_value(TypeCacheHash, typed(type_id, "u32"));
    // Keep this part in sync with the code below
    typentry.typlen = typtup.typlen;
    typentry.typbyval = typtup.typbyval;
    typentry.typalign = typtup.typalign;
    typentry.typstorage = typtup.typstorage;
    typentry.typtype = typtup.typtype;
    typentry.typrelid = typtup.typrelid;
    typentry.typsubscript = typtup.typsubscript;
    typentry.typelem = typtup.typelem;
    typentry.typarray = typtup.typarray;
    typentry.typcollation = typtup.typcollation;
    // Add an entry to RelIdToTypeIdCacheHash, if needed, before setting
    // TCFLAGS_HAVE_PG_TYPE_DATA, so that if it fails, the next call to
    // this function for this type_id will try again to insert it.
    insert_rel_type_cache_if_needed(typentry);
    typentry.flags |= TCFLAGS_HAVE_PG_TYPE_DATA;
    // If it's a domain, immediately thread it into the domain cache list
    if (typentry.typtype === TYPTYPE_DOMAIN) {
      typentry.nextDomain = firstDomainTypeEntry;
      firstDomainTypeEntry = typentry;
    }
    ReleaseSysCache(tp);
  } else if ((typentry.flags & TCFLAGS_HAVE_PG_TYPE_DATA) === 0) {
    // We have an entry, but its pg_type row got changed, so reload the
    // data obtained directly from pg_type.
    let tp: HeapTupleData = null;
    let typtup: FormData_pg_type = null;
    tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(type_id[0]));
    if (tp === null) {
      throw ereport(21, $c, 514, 'lookup_type_cache')(errcode(67137668), errmsg("type with OID %u does not exist", type_id[0]));
    }
    typtup = FormData_pg_type.of(GETSTRUCT(tp));
    if (!typtup.typisdefined) {
      throw ereport(21, $c, 519, 'lookup_type_cache')(errcode(67137668), errmsg("type \"%s\" is only a shell", typtup.typname.data));
    }
    // Keep this part in sync with the code above.  Many of these fields
    // shouldn't ever change, particularly typtype, but copy 'em anyway.
    typentry.typlen = typtup.typlen;
    typentry.typbyval = typtup.typbyval;
    typentry.typalign = typtup.typalign;
    typentry.typstorage = typtup.typstorage;
    typentry.typtype = typtup.typtype;
    typentry.typrelid = typtup.typrelid;
    typentry.typsubscript = typtup.typsubscript;
    typentry.typelem = typtup.typelem;
    typentry.typarray = typtup.typarray;
    typentry.typcollation = typtup.typcollation;
    // Add an entry to RelIdToTypeIdCacheHash, if needed, before setting
    // TCFLAGS_HAVE_PG_TYPE_DATA, so that if it fails, the next call to
    // this function for this type_id will try again to insert it.
    insert_rel_type_cache_if_needed(typentry);
    typentry.flags |= TCFLAGS_HAVE_PG_TYPE_DATA;
    ReleaseSysCache(tp);
  }
  // Look up opclasses if we haven't already and any dependent info is
  // requested.
  if ((flags & (TYPECACHE_EQ_OPR | TYPECACHE_LT_OPR | TYPECACHE_GT_OPR | TYPECACHE_CMP_PROC | TYPECACHE_EQ_OPR_FINFO | TYPECACHE_CMP_PROC_FINFO | TYPECACHE_BTREE_OPFAMILY)) !== 0 && (typentry.flags & TCFLAGS_CHECKED_BTREE_OPCLASS) === 0) {
    let opclass: Oid = 0;
    opclass = GetDefaultOpClass(type_id[0], BTREE_AM_OID);
    if (opclass !== 0) {
      typentry.btree_opf = get_opclass_family(opclass);
      typentry.btree_opintype = get_opclass_input_type(opclass);
    } else {
      typentry.btree_opf = typentry.btree_opintype = InvalidOid;
    }
    // Reset information derived from btree opclass.  Note in particular
    // that we'll redetermine the eq_opr even if we previously found one;
    // this matters in case a btree opclass has been added to a type that
    // previously had only a hash opclass.
    typentry.flags &= -121;
    typentry.flags |= TCFLAGS_CHECKED_BTREE_OPCLASS;
  }
  // If we need to look up equality operator, and there's no btree opclass,
  // force lookup of hash opclass.
  if ((flags & (TYPECACHE_EQ_OPR | TYPECACHE_EQ_OPR_FINFO)) !== 0 && (typentry.flags & TCFLAGS_CHECKED_EQ_OPR) === 0 && typentry.btree_opf === InvalidOid) {
    flags |= TYPECACHE_HASH_OPFAMILY;
  }
  if ((flags & (TYPECACHE_HASH_PROC | TYPECACHE_HASH_PROC_FINFO | TYPECACHE_HASH_EXTENDED_PROC | TYPECACHE_HASH_EXTENDED_PROC_FINFO | TYPECACHE_HASH_OPFAMILY)) !== 0 && (typentry.flags & TCFLAGS_CHECKED_HASH_OPCLASS) === 0) {
    let opclass: Oid = 0;
    opclass = GetDefaultOpClass(type_id[0], HASH_AM_OID);
    if (opclass !== 0) {
      typentry.hash_opf = get_opclass_family(opclass);
      typentry.hash_opintype = get_opclass_input_type(opclass);
    } else {
      typentry.hash_opf = typentry.hash_opintype = InvalidOid;
    }
    // Reset information derived from hash opclass.  We do *not* reset the
    // eq_opr; if we already found one from the btree opclass, that
    // decision is still good.
    typentry.flags &= -385;
    typentry.flags |= TCFLAGS_CHECKED_HASH_OPCLASS;
  }
  // Look for requested operators and functions, if we haven't already.
  if ((flags & (TYPECACHE_EQ_OPR | TYPECACHE_EQ_OPR_FINFO)) !== 0 && (typentry.flags & TCFLAGS_CHECKED_EQ_OPR) === 0) {
    let eq_opr: Oid = InvalidOid;
    if (typentry.btree_opf !== InvalidOid) {
      eq_opr = get_opfamily_member(typentry.btree_opf, typentry.btree_opintype, typentry.btree_opintype, BTEqualStrategyNumber);
    }
    if (eq_opr === InvalidOid && typentry.hash_opf !== InvalidOid) {
      eq_opr = get_opfamily_member(typentry.hash_opf, typentry.hash_opintype, typentry.hash_opintype, HTEqualStrategyNumber);
    }
    // If the proposed equality operator is array_eq or record_eq, check
    // to see if the element type or column types support equality.  If
    // not, array_eq or record_eq would fail at runtime, so we don't want
    // to report that the type has equality.  (We can omit similar
    // checking for ranges and multiranges because ranges can't be created
    // in the first place unless their subtypes support equality.)
    if (eq_opr === ARRAY_EQ_OP && !array_element_has_equality(typentry)) {
      eq_opr = InvalidOid;
    } else if (eq_opr === RECORD_EQ_OP && !record_fields_have_equality(typentry)) {
      eq_opr = InvalidOid;
    }
    // Force update of eq_opr_finfo only if we're changing state
    if (typentry.eq_opr !== eq_opr) {
      typentry.eq_opr_finfo.fn_oid = InvalidOid;
    }
    typentry.eq_opr = eq_opr;
    // Reset info about hash functions whenever we pick up new info about
    // equality operator.  This is so we can ensure that the hash
    // functions match the operator.
    typentry.flags &= -385;
    typentry.flags |= TCFLAGS_CHECKED_EQ_OPR;
  }
  if ((flags & TYPECACHE_LT_OPR) !== 0 && (typentry.flags & TCFLAGS_CHECKED_LT_OPR) === 0) {
    let lt_opr: Oid = InvalidOid;
    if (typentry.btree_opf !== InvalidOid) {
      lt_opr = get_opfamily_member(typentry.btree_opf, typentry.btree_opintype, typentry.btree_opintype, BTLessStrategyNumber);
    }
    // As above, make sure array_cmp or record_cmp will succeed; but again
    // we need no special check for ranges or multiranges.
    if (lt_opr === ARRAY_LT_OP && !array_element_has_compare(typentry)) {
      lt_opr = InvalidOid;
    } else if (lt_opr === RECORD_LT_OP && !record_fields_have_compare(typentry)) {
      lt_opr = InvalidOid;
    }
    typentry.lt_opr = lt_opr;
    typentry.flags |= TCFLAGS_CHECKED_LT_OPR;
  }
  if ((flags & TYPECACHE_GT_OPR) !== 0 && (typentry.flags & TCFLAGS_CHECKED_GT_OPR) === 0) {
    let gt_opr: Oid = InvalidOid;
    if (typentry.btree_opf !== InvalidOid) {
      gt_opr = get_opfamily_member(typentry.btree_opf, typentry.btree_opintype, typentry.btree_opintype, BTGreaterStrategyNumber);
    }
    // As above, make sure array_cmp or record_cmp will succeed; but again
    // we need no special check for ranges or multiranges.
    if (gt_opr === ARRAY_GT_OP && !array_element_has_compare(typentry)) {
      gt_opr = InvalidOid;
    } else if (gt_opr === RECORD_GT_OP && !record_fields_have_compare(typentry)) {
      gt_opr = InvalidOid;
    }
    typentry.gt_opr = gt_opr;
    typentry.flags |= TCFLAGS_CHECKED_GT_OPR;
  }
  if ((flags & (TYPECACHE_CMP_PROC | TYPECACHE_CMP_PROC_FINFO)) !== 0 && (typentry.flags & TCFLAGS_CHECKED_CMP_PROC) === 0) {
    let cmp_proc: Oid = InvalidOid;
    if (typentry.btree_opf !== InvalidOid) {
      cmp_proc = get_opfamily_proc(typentry.btree_opf, typentry.btree_opintype, typentry.btree_opintype, BTORDER_PROC);
    }
    // As above, make sure array_cmp or record_cmp will succeed; but again
    // we need no special check for ranges or multiranges.
    if (cmp_proc === F_BTARRAYCMP && !array_element_has_compare(typentry)) {
      cmp_proc = InvalidOid;
    } else if (cmp_proc === F_BTRECORDCMP && !record_fields_have_compare(typentry)) {
      cmp_proc = InvalidOid;
    }
    // Force update of cmp_proc_finfo only if we're changing state
    if (typentry.cmp_proc !== cmp_proc) {
      typentry.cmp_proc_finfo.fn_oid = InvalidOid;
    }
    typentry.cmp_proc = cmp_proc;
    typentry.flags |= TCFLAGS_CHECKED_CMP_PROC;
  }
  if ((flags & (TYPECACHE_HASH_PROC | TYPECACHE_HASH_PROC_FINFO)) !== 0 && (typentry.flags & TCFLAGS_CHECKED_HASH_PROC) === 0) {
    let hash_proc: Oid = InvalidOid;
    // We insist that the eq_opr, if one has been determined, match the
    // hash opclass; else report there is no hash function.
    if (typentry.hash_opf !== InvalidOid && (typentry.eq_opr === 0 || typentry.eq_opr === get_opfamily_member(typentry.hash_opf, typentry.hash_opintype, typentry.hash_opintype, HTEqualStrategyNumber))) {
      hash_proc = get_opfamily_proc(typentry.hash_opf, typentry.hash_opintype, typentry.hash_opintype, HASHSTANDARD_PROC);
    }
    // As above, make sure hash_array, hash_record, hash_range, or
    // hash_multirange will succeed.  Here we do need to check the range
    // cases.
    if (hash_proc === F_HASH_ARRAY && !array_element_has_hashing(typentry)) {
      hash_proc = InvalidOid;
    } else if (hash_proc === F_HASH_RECORD && !record_fields_have_hashing(typentry)) {
      hash_proc = InvalidOid;
    } else if (hash_proc === F_HASH_RANGE && !range_element_has_hashing(typentry)) {
      hash_proc = InvalidOid;
    } else if (hash_proc === F_HASH_MULTIRANGE && !multirange_element_has_hashing(typentry)) {
      hash_proc = InvalidOid;
    }
    // Force update of hash_proc_finfo only if we're changing state
    if (typentry.hash_proc !== hash_proc) {
      typentry.hash_proc_finfo.fn_oid = InvalidOid;
    }
    typentry.hash_proc = hash_proc;
    typentry.flags |= TCFLAGS_CHECKED_HASH_PROC;
  }
  if ((flags & (TYPECACHE_HASH_EXTENDED_PROC | TYPECACHE_HASH_EXTENDED_PROC_FINFO)) !== 0 && (typentry.flags & TCFLAGS_CHECKED_HASH_EXTENDED_PROC) === 0) {
    let hash_extended_proc: Oid = InvalidOid;
    // We insist that the eq_opr, if one has been determined, match the
    // hash opclass; else report there is no hash function.
    if (typentry.hash_opf !== InvalidOid && (typentry.eq_opr === 0 || typentry.eq_opr === get_opfamily_member(typentry.hash_opf, typentry.hash_opintype, typentry.hash_opintype, HTEqualStrategyNumber))) {
      hash_extended_proc = get_opfamily_proc(typentry.hash_opf, typentry.hash_opintype, typentry.hash_opintype, HASHEXTENDED_PROC);
    }
    // As above, make sure hash_array_extended, hash_record_extended,
    // hash_range_extended, or hash_multirange_extended will succeed.
    if (hash_extended_proc === F_HASH_ARRAY_EXTENDED && !array_element_has_extended_hashing(typentry)) {
      hash_extended_proc = InvalidOid;
    } else if (hash_extended_proc === F_HASH_RECORD_EXTENDED && !record_fields_have_extended_hashing(typentry)) {
      hash_extended_proc = InvalidOid;
    } else if (hash_extended_proc === F_HASH_RANGE_EXTENDED && !range_element_has_extended_hashing(typentry)) {
      hash_extended_proc = InvalidOid;
    } else if (hash_extended_proc === F_HASH_MULTIRANGE_EXTENDED && !multirange_element_has_extended_hashing(typentry)) {
      hash_extended_proc = InvalidOid;
    }
    // Force update of proc finfo only if we're changing state
    if (typentry.hash_extended_proc !== hash_extended_proc) {
      typentry.hash_extended_proc_finfo.fn_oid = InvalidOid;
    }
    typentry.hash_extended_proc = hash_extended_proc;
    typentry.flags |= TCFLAGS_CHECKED_HASH_EXTENDED_PROC;
  }
  // Set up fmgr lookup info as requested
  //
  // Note: we tell fmgr the finfo structures live in CacheMemoryContext,
  // which is not quite right (they're really in the hash table's private
  // memory context) but this will do for our purposes.
  //
  // Note: the code above avoids invalidating the finfo structs unless the
  // referenced operator/function OID actually changes.  This is to prevent
  // unnecessary leakage of any subsidiary data attached to an finfo, since
  // that would cause session-lifespan memory leaks.
  if ((flags & TYPECACHE_EQ_OPR_FINFO) !== 0 && typentry.eq_opr_finfo.fn_oid === InvalidOid && typentry.eq_opr !== InvalidOid) {
    let eq_opr_func: Oid = 0;
    eq_opr_func = get_opcode(typentry.eq_opr);
    if (eq_opr_func !== InvalidOid) {
      fmgr_info_cxt(eq_opr_func, typentry.eq_opr_finfo, CacheMemoryContext);
    }
  }
  if ((flags & TYPECACHE_CMP_PROC_FINFO) !== 0 && typentry.cmp_proc_finfo.fn_oid === InvalidOid && typentry.cmp_proc !== InvalidOid) {
    fmgr_info_cxt(typentry.cmp_proc, typentry.cmp_proc_finfo, CacheMemoryContext);
  }
  if ((flags & TYPECACHE_HASH_PROC_FINFO) !== 0 && typentry.hash_proc_finfo.fn_oid === InvalidOid && typentry.hash_proc !== InvalidOid) {
    fmgr_info_cxt(typentry.hash_proc, typentry.hash_proc_finfo, CacheMemoryContext);
  }
  if ((flags & TYPECACHE_HASH_EXTENDED_PROC_FINFO) !== 0 && typentry.hash_extended_proc_finfo.fn_oid === InvalidOid && typentry.hash_extended_proc !== InvalidOid) {
    fmgr_info_cxt(typentry.hash_extended_proc, typentry.hash_extended_proc_finfo, CacheMemoryContext);
  }
  // If it's a composite type (row type), get tupdesc if requested
  if ((flags & TYPECACHE_TUPDESC) !== 0 && typentry.tupDesc === null && typentry.typtype === TYPTYPE_COMPOSITE) {
    load_typcache_tupdesc(typentry);
  }
  // If requested, get information about a range type
  //
  // This includes making sure that the basic info about the range element
  // type is up-to-date.
  if ((flags & TYPECACHE_RANGE_INFO) !== 0 && typentry.typtype === TYPTYPE_RANGE) {
    if (typentry.rngelemtype === null) {
      load_rangetype_info(typentry);
    } else if ((typentry.rngelemtype.flags & TCFLAGS_HAVE_PG_TYPE_DATA) === 0) {
      lookup_type_cache(typentry.rngelemtype.type_id, 0);
    }
  }
  // If requested, get information about a multirange type
  if ((flags & TYPECACHE_MULTIRANGE_INFO) !== 0 && typentry.rngtype === null && typentry.typtype === TYPTYPE_MULTIRANGE) {
    load_multirangetype_info(typentry);
  }
  // If requested, get information about a domain type
  if ((flags & TYPECACHE_DOMAIN_BASE_INFO) !== 0 && typentry.domainBaseType === InvalidOid && typentry.typtype === TYPTYPE_DOMAIN) {
    typentry.domainBaseTypmod = -1;
    typentry.domainBaseType = getBaseTypeAndTypmod(type_id[0], typentry.domainBaseTypmod$);
  }
  if ((flags & TYPECACHE_DOMAIN_CONSTR_INFO) !== 0 && (typentry.flags & TCFLAGS_CHECKED_DOMAIN_CONSTRAINTS) === 0 && typentry.typtype === TYPTYPE_DOMAIN) {
    load_domaintype_info(typentry);
  }
  return typentry;
}

/** load_typcache_tupdesc --- helper routine to set up composite type's tupDesc */
export function load_typcache_tupdesc(typentry: TypeCacheEntry): void {
  let rel: RelationData = null;
  if (typentry.typrelid === 0) { // should not happen
    throw elog(21, $c, 955, 'load_typcache_tupdesc')("invalid typrelid for composite type %u", typentry.type_id);
  }
  rel = relation_open(typentry.typrelid, AccessShareLock);
  // Link to the tupdesc and increment its refcount (we assert it's a
  // refcounted descriptor).  We don't use IncrTupleDescRefCount() for this,
  // because the reference mustn't be entered in the current resource owner;
  // it can outlive the current query.
  typentry.tupDesc = rel.rd_att;
  typentry.tupDesc.tdrefcount++;
  // In future, we could take some pains to not change tupDesc_identifier if
  // the tupdesc didn't really change; but for now it's not worth it.
  typentry.tupDesc_identifier = ++tupledesc_id_counter;
  relation_close(rel, AccessShareLock);
}

/** load_rangetype_info --- helper routine to set up range type information */
export function load_rangetype_info(typentry: TypeCacheEntry): void {
  let pg_range: FormData_pg_range = null;
  let tup: HeapTupleData = null;
  let subtypeOid: Oid = 0;
  let opclassOid: Oid = 0;
  let canonicalOid: Oid = 0;
  let subdiffOid: Oid = 0;
  let opfamilyOid: Oid = 0;
  let opcintype: Oid = 0;
  let cmpFnOid: Oid = 0;
  // get information from pg_range
  tup = SearchSysCache1(RANGETYPE, ObjectIdGetDatum(typentry.type_id));
  // should not fail, since we already checked typtype ...
  if (tup === null) {
    throw elog(21, $c, 1000, 'load_rangetype_info')("cache lookup failed for range type %u", typentry.type_id);
  }
  pg_range = FormData_pg_range.of(GETSTRUCT(tup));
  subtypeOid = pg_range.rngsubtype;
  typentry.rng_collation = pg_range.rngcollation;
  opclassOid = pg_range.rngsubopc;
  canonicalOid = pg_range.rngcanonical;
  subdiffOid = pg_range.rngsubdiff;
  ReleaseSysCache(tup);
  // get opclass properties and look up the comparison function
  opfamilyOid = get_opclass_family(opclassOid);
  opcintype = get_opclass_input_type(opclassOid);
  typentry.rng_opfamily = opfamilyOid;
  cmpFnOid = get_opfamily_proc(opfamilyOid, opcintype, opcintype, BTORDER_PROC);
  if (cmpFnOid === 0) {
    throw elog(21, $c, 1020, 'load_rangetype_info')("missing support function %d(%u,%u) in opfamily %u", 1, opcintype, opcintype, opfamilyOid);
  }
  // set up cached fmgrinfo structs
  fmgr_info_cxt(cmpFnOid, typentry.rng_cmp_proc_finfo, CacheMemoryContext);
  if (canonicalOid !== 0) {
    fmgr_info_cxt(canonicalOid, typentry.rng_canonical_finfo, CacheMemoryContext);
  }
  if (subdiffOid !== 0) {
    fmgr_info_cxt(subdiffOid, typentry.rng_subdiff_finfo, CacheMemoryContext);
  }
  // Lastly, set up link to the element type --- this marks data valid
  typentry.rngelemtype = lookup_type_cache(subtypeOid, 0);
}

/**
 * load_multirangetype_info --- helper routine to set up multirange type
 * information
 */
export function load_multirangetype_info(typentry: TypeCacheEntry): void {
  let rangetypeOid: Oid = 0;
  rangetypeOid = get_multirange_range(typentry.type_id);
  if (rangetypeOid === 0) {
    throw elog(21, $c, 1048, 'load_multirangetype_info')("cache lookup failed for multirange type %u", typentry.type_id);
  }
  typentry.rngtype = lookup_type_cache(rangetypeOid, TYPECACHE_RANGE_INFO);
}

/**
 * load_domaintype_info --- helper routine to set up domain constraint info
 *
 * Note: we assume we're called in a relatively short-lived context, so it's
 * okay to leak data into the current context while scanning pg_constraint.
 * We build the new DomainConstraintCache data in a context underneath
 * CurrentMemoryContext, and reparent it under CacheMemoryContext when
 * complete.
 */
export function load_domaintype_info(typentry: TypeCacheEntry): void {
  let typeOid: Oid = typentry.type_id;
  let dcc: DomainConstraintCache = null;
  let notNull: boolean = false;
  let ccons: Arr<DomainConstraintState> = null;
  let cconslen: number = 0;
  let conRel: RelationData = null;
  let oldcxt: MemoryContextData = null;
  // If we're here, any existing constraint info is stale, so release it.
  // For safety, be sure to null the link before trying to delete the data.
  if (typentry.domainData) {
    dcc = typentry.domainData;
    typentry.domainData = null;
    decr_dcc_refcount(dcc);
  }
  // We try to optimize the common case of no domain constraints, so don't
  // create the dcc object and context until we find a constraint.  Likewise
  // for the temp sorting array.
  dcc = null;
  ccons = null;
  cconslen = 0;
  // Scan pg_constraint for relevant constraints.  We want to find
  // constraints for not just this domain, but any ancestor domains, so the
  // outer loop crawls up the domain stack.
  conRel = table_open(ConstraintRelationId, AccessShareLock);
  for (;;) {
    let tup: HeapTupleData = null;
    let conTup: HeapTupleData = null;
    let typTup: FormData_pg_type = null;
    let nccons: number = 0;
    let scan: SysScanDescData = null;
    tup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typeOid));
    if (tup === null) {
      throw elog(21, $c, 1112, 'load_domaintype_info')("cache lookup failed for type %u", typeOid);
    }
    typTup = FormData_pg_type.of(GETSTRUCT(tup));
    if (typTup.typtype !== TYPTYPE_DOMAIN) {
      // Not a domain, so done
      ReleaseSysCache(tup);
      break;
    }
    // Test for NOT NULL Constraint
    if (typTup.typnotnull) {
      notNull = true;
    }
    const key = allocArray(ScanKeyData, 1);
    // Look for CHECK Constraints on this domain
    ScanKeyInit(key[0], Anum_pg_constraint_contypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(typeOid));
    scan = systable_beginscan(conRel, ConstraintTypidIndexId, true, null, 1, firstOf(key));
    while ((conTup = systable_getnext(scan)) !== null) {
      const c: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(conTup));
      let val: Datum = 0;
      const isNull = [false];
      let constring: Ptr = null;
      let check_expr: Expr = null;
      let r: DomainConstraintState = null;
      // Ignore non-CHECK constraints
      if (c.contype !== CONSTRAINT_CHECK) {
        continue;
      }
      // Not expecting conbin to be NULL, but we'll test for it anyway
      val = fastgetattr(conTup, Anum_pg_constraint_conbin, conRel.rd_att, isNull);
      if (isNull[0]) {
        throw elog(21, $c, 1152, 'load_domaintype_info')("domain \"%s\" constraint \"%s\" has NULL conbin", typTup.typname.data, c.conname.data);
      }
      // Create the DomainConstraintCache object and context if needed
      if (dcc === null) {
        let cxt: MemoryContextData = null;
        cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("Domain constraints"), 0, 1024, 8192);
        dcc = new DomainConstraintCache();
        dcc.constraints = null;
        dcc.dccContext = cxt;
        dcc.dccRefCount = 0;
      }
      // Convert conbin to a node tree, still in caller's context
      constring = text_to_cstring(DatumGetPointer(val));
      check_expr = stringToNode(constring);
      // Plan the expression, since ExecInitExpr will expect that.
      //
      // Note: caching the result of expression_planner() is not very
      // good practice.  Ideally we'd use a CachedExpression here so
      // that we would react promptly to, eg, changes in inlined
      // functions.  However, because we don't support mutable domain
      // CHECK constraints, it's not really clear that it's worth the
      // extra overhead to do that.
      check_expr = expression_planner(check_expr);
      // Create only the minimally needed stuff in dccContext
      oldcxt = MemoryContextSwitchTo(dcc.dccContext);
      r = makeNode(DomainConstraintState, T_DomainConstraintState);
      r.constrainttype = DOM_CONSTRAINT_CHECK;
      r.name = pstrdup(c.conname.data);
      r.check_expr = copyObjectImpl(check_expr);
      r.check_exprstate = null;
      MemoryContextSwitchTo(oldcxt);
      // Accumulate constraints in an array, for sorting below
      if (ccons === null) {
        cconslen = 8;
        ccons = newArray(cconslen, null);
      } else if (nccons >= cconslen) {
        cconslen = cconslen * 2;
        ccons = reallocArr(ccons, "ptr", cconslen * 8);
      }
      ccons[nccons++] = r;
    }
    systable_endscan(scan);
    if (nccons > 0) {
      // Sort the items for this domain, so that CHECKs are applied in a
      // deterministic order.
      if (nccons > 1) {
        pg_qsort(ccons, nccons, 8, dcs_cmp);
      }
      // Now attach them to the overall list.  Use lcons() here because
      // constraints of parent domains should be applied earlier.
      oldcxt = MemoryContextSwitchTo(dcc.dccContext);
      while (nccons > 0) {
        dcc.constraints = lcons(ccons[--nccons], dcc.constraints);
      }
      MemoryContextSwitchTo(oldcxt);
    }
    // loop to next domain in stack
    typeOid = typTup.typbasetype;
    ReleaseSysCache(tup);
  }
  table_close(conRel, AccessShareLock);
  // Only need to add one NOT NULL check regardless of how many domains in
  // the stack request it.
  if (notNull) {
    let r: DomainConstraintState = null;
    // Create the DomainConstraintCache object and context if needed
    if (dcc === null) {
      let cxt: MemoryContextData = null;
      cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("Domain constraints"), 0, 1024, 8192);
      dcc = new DomainConstraintCache();
      dcc.constraints = null;
      dcc.dccContext = cxt;
      dcc.dccRefCount = 0;
    }
    // Create node trees in DomainConstraintCache's context
    oldcxt = MemoryContextSwitchTo(dcc.dccContext);
    r = makeNode(DomainConstraintState, T_DomainConstraintState);
    r.constrainttype = DOM_CONSTRAINT_NOTNULL;
    r.name = pstrdup($("NOT NULL"));
    r.check_expr = null;
    r.check_exprstate = null;
    // lcons to apply the nullness check FIRST
    dcc.constraints = lcons(r, dcc.constraints);
    MemoryContextSwitchTo(oldcxt);
  }
  // If we made a constraint object, move it into CacheMemoryContext and
  // attach it to the typcache entry.
  if (dcc) {
    MemoryContextSetParent(dcc.dccContext, CacheMemoryContext);
    typentry.domainData = dcc;
    dcc.dccRefCount++; // count the typcache's reference
  }
  // Either way, the typcache entry's domain data is now valid.
  typentry.flags |= TCFLAGS_CHECKED_DOMAIN_CONSTRAINTS;
}

/** qsort comparator to sort DomainConstraintState pointers by name */
export function dcs_cmp(a: any, b: any): number {
  const ca: Arr<DomainConstraintState> = a;
  const cb: Arr<DomainConstraintState> = b;
  return strcmp(ca[0].name, cb[0].name);
}

/**
 * decr_dcc_refcount --- decrement a DomainConstraintCache's refcount,
 * and free it if no references remain
 */
export function decr_dcc_refcount(dcc: DomainConstraintCache): void {
  if (--dcc.dccRefCount <= 0) {
    MemoryContextDelete(dcc.dccContext);
  }
}

/** Context reset/delete callback for a DomainConstraintRef */
export function dccref_deletion_callback(arg: any): void {
  const ref: DomainConstraintRef = arg;
  const dcc: DomainConstraintCache = ref.dcc;
  // Paranoia --- be sure link is nulled before trying to release
  if (dcc) {
    ref.constraints = null;
    ref.dcc = null;
    decr_dcc_refcount(dcc);
  }
}

/**
 * prep_domain_constraints --- prepare domain constraints for execution
 *
 * The expression trees stored in the DomainConstraintCache's list are
 * converted to executable expression state trees stored in execctx.
 */
export function prep_domain_constraints(constraints: List, execctx: MemoryContextData): List {
  let result: List = null;
  let oldcxt: MemoryContextData = null;
  let lc: ListCell = null;
  oldcxt = MemoryContextSwitchTo(execctx);
  for (let lc__state = { l: constraints, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const r: DomainConstraintState = lc.ptr_value;
    let newr: DomainConstraintState = null;
    newr = makeNode(DomainConstraintState, T_DomainConstraintState);
    newr.constrainttype = r.constrainttype;
    newr.name = r.name;
    newr.check_expr = r.check_expr;
    newr.check_exprstate = ExecInitExpr(r.check_expr, null);
    result = lappend(result, newr);
  }
  MemoryContextSwitchTo(oldcxt);
  return result;
}

/**
 * InitDomainConstraintRef --- initialize a DomainConstraintRef struct
 *
 * Caller must tell us the MemoryContext in which the DomainConstraintRef
 * lives.  The ref will be cleaned up when that context is reset/deleted.
 *
 * Caller must also tell us whether it wants check_exprstate fields to be
 * computed in the DomainConstraintState nodes attached to this ref.
 * If it doesn't, we need not make a copy of the DomainConstraintState list.
 */
export function InitDomainConstraintRef(type_id: Oid, ref: DomainConstraintRef, refctx: MemoryContextData, need_exprstate: boolean): void {
  // Look up the typcache entry --- we assume it survives indefinitely
  ref.tcache = lookup_type_cache(type_id, TYPECACHE_DOMAIN_CONSTR_INFO);
  ref.need_exprstate = need_exprstate;
  // For safety, establish the callback before acquiring a refcount
  ref.refctx = refctx;
  ref.dcc = null;
  ref.callback.func = dccref_deletion_callback;
  ref.callback.arg = ref;
  MemoryContextRegisterResetCallback(refctx, ref.callback);
  // Acquire refcount if there are constraints, and set up exported list
  if (ref.tcache.domainData) {
    ref.dcc = ref.tcache.domainData;
    ref.dcc.dccRefCount++;
    if (ref.need_exprstate) {
      ref.constraints = prep_domain_constraints(ref.dcc.constraints, ref.refctx);
    } else {
      ref.constraints = ref.dcc.constraints;
    }
  } else {
    ref.constraints = null;
  }
}

/**
 * UpdateDomainConstraintRef --- recheck validity of domain constraint info
 *
 * If the domain's constraint set changed, ref->constraints is updated to
 * point at a new list of cached constraints.
 *
 * In the normal case where nothing happened to the domain, this is cheap
 * enough that it's reasonable (and expected) to check before *each* use
 * of the constraint info.
 */
export function UpdateDomainConstraintRef(ref: DomainConstraintRef): void {
  const typentry: TypeCacheEntry = ref.tcache;
  // Make sure typcache entry's data is up to date
  if ((typentry.flags & TCFLAGS_CHECKED_DOMAIN_CONSTRAINTS) === 0 && typentry.typtype === TYPTYPE_DOMAIN) {
    load_domaintype_info(typentry);
  }
  // Transfer to ref object if there's new info, adjusting refcounts
  if (ref.dcc !== typentry.domainData) {
    // Paranoia --- be sure link is nulled before trying to release
    let dcc: DomainConstraintCache = ref.dcc;
    if (dcc) {
      // Note: we just leak the previous list of executable domain
      // constraints.  Alternatively, we could keep those in a child
      // context of ref->refctx and free that context at this point.
      // However, in practice this code path will be taken so seldom
      // that the extra bookkeeping for a child context doesn't seem
      // worthwhile; we'll just allow a leak for the lifespan of refctx.
      ref.constraints = null;
      ref.dcc = null;
      decr_dcc_refcount(dcc);
    }
    dcc = typentry.domainData;
    if (dcc) {
      ref.dcc = dcc;
      dcc.dccRefCount++;
      if (ref.need_exprstate) {
        ref.constraints = prep_domain_constraints(dcc.constraints, ref.refctx);
      } else {
        ref.constraints = dcc.constraints;
      }
    }
  }
}

/**
 * DomainHasConstraints --- utility routine to check if a domain has constraints
 *
 * Returns true if the domain has any constraints at all.  If has_volatile
 * is not NULL, also checks whether any CHECK constraint contains a volatile
 * expression and sets *has_volatile accordingly.
 *
 * This is defined to return false, not fail, if type is not a domain.
 */
export function DomainHasConstraints(type_id: Oid, has_volatile: Arr<boolean>): boolean {
  let typentry: TypeCacheEntry = null;
  // Note: a side effect is to cause the typcache's domain data to become
  // valid.  This is fine since we'll likely need it soon if there is any.
  typentry = lookup_type_cache(type_id, TYPECACHE_DOMAIN_CONSTR_INFO);
  if (typentry.domainData === null) {
    return false;
  }
  if (has_volatile) {
    has_volatile[0] = false;
    {
      let constrstate: DomainConstraintState = null;
      let constrstate__outerloop: DomainConstraintState = intPtr(1);
      for (; constrstate__outerloop; constrstate__outerloop = null) {
        for (let constrstate__state = { l: typentry.domainData.constraints, i: 0 } as ForEachState; constrstate__state.l !== null && constrstate__state.i < constrstate__state.l.length && (constrstate = ListCell.at(constrstate__state.l.elements, constrstate__state.i).ptr_value, true); constrstate__state.i++) {
          if (constrstate.constrainttype === DOM_CONSTRAINT_CHECK && contain_volatile_functions(constrstate.check_expr as any as Node)) {
            has_volatile[0] = true;
            break;
          }
        }
      }
    }
  }
  return true;
}

/**
 * array_element_has_equality and friends are helper routines to check
 * whether we should believe that array_eq and related functions will work
 * on the given array type or composite type.
 *
 * The logic above may call these repeatedly on the same type entry, so we
 * make use of the typentry->flags field to cache the results once known.
 * Also, we assume that we'll probably want all these facts about the type
 * if we want any, so we cache them all using only one lookup of the
 * component datatype(s).
 */
export function array_element_has_equality(typentry: TypeCacheEntry): boolean {
  if ((typentry.flags & TCFLAGS_CHECKED_ELEM_PROPERTIES) === 0) {
    cache_array_element_properties(typentry);
  }
  return (typentry.flags & TCFLAGS_HAVE_ELEM_EQUALITY) !== 0;
}

export function array_element_has_compare(typentry: TypeCacheEntry): boolean {
  if ((typentry.flags & TCFLAGS_CHECKED_ELEM_PROPERTIES) === 0) {
    cache_array_element_properties(typentry);
  }
  return (typentry.flags & TCFLAGS_HAVE_ELEM_COMPARE) !== 0;
}

export function array_element_has_hashing(typentry: TypeCacheEntry): boolean {
  if ((typentry.flags & TCFLAGS_CHECKED_ELEM_PROPERTIES) === 0) {
    cache_array_element_properties(typentry);
  }
  return (typentry.flags & TCFLAGS_HAVE_ELEM_HASHING) !== 0;
}

export function array_element_has_extended_hashing(typentry: TypeCacheEntry): boolean {
  if ((typentry.flags & TCFLAGS_CHECKED_ELEM_PROPERTIES) === 0) {
    cache_array_element_properties(typentry);
  }
  return (typentry.flags & TCFLAGS_HAVE_ELEM_EXTENDED_HASHING) !== 0;
}

export function cache_array_element_properties(typentry: TypeCacheEntry): void {
  const elem_type: Oid = get_base_element_type(typentry.type_id);
  if (elem_type !== 0) {
    let elementry: TypeCacheEntry = null;
    elementry = lookup_type_cache(elem_type, TYPECACHE_EQ_OPR | TYPECACHE_CMP_PROC | TYPECACHE_HASH_PROC | TYPECACHE_HASH_EXTENDED_PROC);
    if (elementry.eq_opr !== 0) {
      typentry.flags |= TCFLAGS_HAVE_ELEM_EQUALITY;
    }
    if (elementry.cmp_proc !== 0) {
      typentry.flags |= TCFLAGS_HAVE_ELEM_COMPARE;
    }
    if (elementry.hash_proc !== 0) {
      typentry.flags |= TCFLAGS_HAVE_ELEM_HASHING;
    }
    if (elementry.hash_extended_proc !== 0) {
      typentry.flags |= TCFLAGS_HAVE_ELEM_EXTENDED_HASHING;
    }
  }
  typentry.flags |= TCFLAGS_CHECKED_ELEM_PROPERTIES;
}

/** Likewise, some helper functions for composite types. */
export function record_fields_have_equality(typentry: TypeCacheEntry): boolean {
  if ((typentry.flags & TCFLAGS_CHECKED_FIELD_PROPERTIES) === 0) {
    cache_record_field_properties(typentry);
  }
  return (typentry.flags & TCFLAGS_HAVE_FIELD_EQUALITY) !== 0;
}

export function record_fields_have_compare(typentry: TypeCacheEntry): boolean {
  if ((typentry.flags & TCFLAGS_CHECKED_FIELD_PROPERTIES) === 0) {
    cache_record_field_properties(typentry);
  }
  return (typentry.flags & TCFLAGS_HAVE_FIELD_COMPARE) !== 0;
}

export function record_fields_have_hashing(typentry: TypeCacheEntry): boolean {
  if ((typentry.flags & TCFLAGS_CHECKED_FIELD_PROPERTIES) === 0) {
    cache_record_field_properties(typentry);
  }
  return (typentry.flags & TCFLAGS_HAVE_FIELD_HASHING) !== 0;
}

export function record_fields_have_extended_hashing(typentry: TypeCacheEntry): boolean {
  if ((typentry.flags & TCFLAGS_CHECKED_FIELD_PROPERTIES) === 0) {
    cache_record_field_properties(typentry);
  }
  return (typentry.flags & TCFLAGS_HAVE_FIELD_EXTENDED_HASHING) !== 0;
}

export function cache_record_field_properties(typentry: TypeCacheEntry): void {
  // For type RECORD, we can't really tell what will work, since we don't
  // have access here to the specific anonymous type.  Just assume that
  // equality and comparison will (we may get a failure at runtime).  We
  // could also claim that hashing works, but then if code that has the
  // option between a comparison-based (sort-based) and a hash-based plan
  // chooses hashing, stuff could fail that would otherwise work if it chose
  // a comparison-based plan.  In practice more types support comparison
  // than hashing.
  if (typentry.type_id === RECORDOID) {
    typentry.flags |= TCFLAGS_HAVE_FIELD_EQUALITY | TCFLAGS_HAVE_FIELD_COMPARE;
  } else if (typentry.typtype === TYPTYPE_COMPOSITE) {
    let tupdesc: TupleDescData = null;
    let newflags: number = 0;
    let i: number = 0;
    // Fetch composite type's tupdesc if we don't have it already
    if (typentry.tupDesc === null) {
      load_typcache_tupdesc(typentry);
    }
    tupdesc = typentry.tupDesc;
    // Must bump the refcount while we do additional catalog lookups
    IncrTupleDescRefCount(tupdesc);
    // Have each property if all non-dropped fields have the property
    newflags = TCFLAGS_HAVE_FIELD_EQUALITY | TCFLAGS_HAVE_FIELD_COMPARE | TCFLAGS_HAVE_FIELD_HASHING | TCFLAGS_HAVE_FIELD_EXTENDED_HASHING;
    for (i = 0; i < tupdesc.natts; i++) {
      let fieldentry: TypeCacheEntry = null;
      const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
      if (attr.attisdropped) {
        continue;
      }
      fieldentry = lookup_type_cache(attr.atttypid, TYPECACHE_EQ_OPR | TYPECACHE_CMP_PROC | TYPECACHE_HASH_PROC | TYPECACHE_HASH_EXTENDED_PROC);
      if (fieldentry.eq_opr === 0) {
        newflags &= ~TCFLAGS_HAVE_FIELD_EQUALITY;
      }
      if (fieldentry.cmp_proc === 0) {
        newflags &= ~TCFLAGS_HAVE_FIELD_COMPARE;
      }
      if (fieldentry.hash_proc === 0) {
        newflags &= ~TCFLAGS_HAVE_FIELD_HASHING;
      }
      if (fieldentry.hash_extended_proc === 0) {
        newflags &= ~TCFLAGS_HAVE_FIELD_EXTENDED_HASHING;
      }
      // We can drop out of the loop once we disprove all bits
      if (newflags === 0) {
        break;
      }
    }
    typentry.flags |= newflags;
    DecrTupleDescRefCount(tupdesc);
  } else if (typentry.typtype === TYPTYPE_DOMAIN) {
    // If it's domain over composite, copy base type's properties
    let baseentry: TypeCacheEntry = null;
    // load up basetype info if we didn't already
    if (typentry.domainBaseType === InvalidOid) {
      typentry.domainBaseTypmod = -1;
      typentry.domainBaseType = getBaseTypeAndTypmod(typentry.type_id, typentry.domainBaseTypmod$);
    }
    baseentry = lookup_type_cache(typentry.domainBaseType, TYPECACHE_EQ_OPR | TYPECACHE_CMP_PROC | TYPECACHE_HASH_PROC | TYPECACHE_HASH_EXTENDED_PROC);
    if (baseentry.typtype === TYPTYPE_COMPOSITE) {
      typentry.flags |= TCFLAGS_DOMAIN_BASE_IS_COMPOSITE;
      typentry.flags |= baseentry.flags & (TCFLAGS_HAVE_FIELD_EQUALITY | TCFLAGS_HAVE_FIELD_COMPARE | TCFLAGS_HAVE_FIELD_HASHING | TCFLAGS_HAVE_FIELD_EXTENDED_HASHING);
    }
  }
  typentry.flags |= TCFLAGS_CHECKED_FIELD_PROPERTIES;
}

/**
 * Likewise, some helper functions for range and multirange types.
 *
 * We can borrow the flag bits for array element properties to use for range
 * element properties, since those flag bits otherwise have no use in a
 * range or multirange type's typcache entry.
 */
export function range_element_has_hashing(typentry: TypeCacheEntry): boolean {
  if ((typentry.flags & TCFLAGS_CHECKED_ELEM_PROPERTIES) === 0) {
    cache_range_element_properties(typentry);
  }
  return (typentry.flags & TCFLAGS_HAVE_ELEM_HASHING) !== 0;
}

export function range_element_has_extended_hashing(typentry: TypeCacheEntry): boolean {
  if ((typentry.flags & TCFLAGS_CHECKED_ELEM_PROPERTIES) === 0) {
    cache_range_element_properties(typentry);
  }
  return (typentry.flags & TCFLAGS_HAVE_ELEM_EXTENDED_HASHING) !== 0;
}

export function cache_range_element_properties(typentry: TypeCacheEntry): void {
  // load up subtype link if we didn't already
  if (typentry.rngelemtype === null && typentry.typtype === TYPTYPE_RANGE) {
    load_rangetype_info(typentry);
  }
  if (typentry.rngelemtype !== null) {
    let elementry: TypeCacheEntry = null;
    // might need to calculate subtype's hash function properties
    elementry = lookup_type_cache(typentry.rngelemtype.type_id, TYPECACHE_HASH_PROC | TYPECACHE_HASH_EXTENDED_PROC);
    if (elementry.hash_proc !== 0) {
      typentry.flags |= TCFLAGS_HAVE_ELEM_HASHING;
    }
    if (elementry.hash_extended_proc !== 0) {
      typentry.flags |= TCFLAGS_HAVE_ELEM_EXTENDED_HASHING;
    }
  }
  typentry.flags |= TCFLAGS_CHECKED_ELEM_PROPERTIES;
}

export function multirange_element_has_hashing(typentry: TypeCacheEntry): boolean {
  if ((typentry.flags & TCFLAGS_CHECKED_ELEM_PROPERTIES) === 0) {
    cache_multirange_element_properties(typentry);
  }
  return (typentry.flags & TCFLAGS_HAVE_ELEM_HASHING) !== 0;
}

export function multirange_element_has_extended_hashing(typentry: TypeCacheEntry): boolean {
  if ((typentry.flags & TCFLAGS_CHECKED_ELEM_PROPERTIES) === 0) {
    cache_multirange_element_properties(typentry);
  }
  return (typentry.flags & TCFLAGS_HAVE_ELEM_EXTENDED_HASHING) !== 0;
}

export function cache_multirange_element_properties(typentry: TypeCacheEntry): void {
  // load up range link if we didn't already
  if (typentry.rngtype === null && typentry.typtype === TYPTYPE_MULTIRANGE) {
    load_multirangetype_info(typentry);
  }
  if (typentry.rngtype !== null && typentry.rngtype.rngelemtype !== null) {
    let elementry: TypeCacheEntry = null;
    // might need to calculate subtype's hash function properties
    elementry = lookup_type_cache(typentry.rngtype.rngelemtype.type_id, TYPECACHE_HASH_PROC | TYPECACHE_HASH_EXTENDED_PROC);
    if (elementry.hash_proc !== 0) {
      typentry.flags |= TCFLAGS_HAVE_ELEM_HASHING;
    }
    if (elementry.hash_extended_proc !== 0) {
      typentry.flags |= TCFLAGS_HAVE_ELEM_EXTENDED_HASHING;
    }
  }
  typentry.flags |= TCFLAGS_CHECKED_ELEM_PROPERTIES;
}

/**
 * Make sure that RecordCacheArray and RecordIdentifierArray are large enough
 * to store 'typmod'.
 */
export function ensure_record_cache_typmod_slot_exists(typmod: number): void {
  if (RecordCacheArray === null) {
    RecordCacheArray = allocObjs(RecordCacheArrayEntry, 64);
    RecordCacheArrayLen = 64;
  }
  if (typmod >= RecordCacheArrayLen) {
    const newlen: number = pg_nextpower2_32(typmod + 1 >>> 0) | 0;
    RecordCacheArray = reallocOf(RecordCacheArray, RecordCacheArrayEntry, mul_size(RecordCacheArrayEntry.$size, newlen));
    RecordCacheArrayLen = newlen;
  }
}

/**
 * lookup_rowtype_tupdesc_internal --- internal routine to lookup a rowtype
 *
 * Same API as lookup_rowtype_tupdesc_noerror, but the returned tupdesc
 * hasn't had its refcount bumped.
 */
export function lookup_rowtype_tupdesc_internal(type_id: Oid, typmod_in: number, noError: boolean): TupleDescData {
  const typmod = scalarBox("i32", typmod_in);
  if (type_id !== RECORDOID) {
    // It's a named composite type, so use the regular typcache.
    let typentry: TypeCacheEntry = null;
    typentry = lookup_type_cache(type_id, TYPECACHE_TUPDESC);
    if (typentry.tupDesc === null && !noError) {
      throw ereport(21, $c, 1842, 'lookup_rowtype_tupdesc_internal')(errcode(151027844), errmsg("type %s is not composite", format_type_be(type_id)));
    }
    return typentry.tupDesc;
  } else {
    // It's a transient record type, so look in our record-type table.
    if (typmod[0] >= 0) {
      // It is already in our local cache?
      if (typmod[0] < RecordCacheArrayLen && RecordCacheArrayEntry.at(RecordCacheArray, typmod[0]).tupdesc !== null) {
        return RecordCacheArrayEntry.at(RecordCacheArray, typmod[0]).tupdesc;
      }
      // Are we attached to a shared record typmod registry?
      if (CurrentSession.shared_typmod_registry !== null) {
        let entry: SharedTypmodTableEntry = null;
        // Try to find it in the shared typmod index.
        entry = SharedTypmodTableEntry.of(dshash_find(CurrentSession.shared_typmod_table, typed(typmod, "i32"), false));
        if (entry !== null) {
          let tupdesc: TupleDescData = null;
          tupdesc = shared_tupledesc(CurrentSession.area, entry.shared_tupdesc, CacheMemoryContext);
          // We may need to extend the local RecordCacheArray.
          ensure_record_cache_typmod_slot_exists(typmod[0]);
          // Our local array can now point directly to the TupleDesc
          // in shared memory, which is non-reference-counted.
          RecordCacheArrayEntry.at(RecordCacheArray, typmod[0]).tupdesc = tupdesc;
          // We don't share tupdesc identifiers across processes, so
          // assign one locally.
          RecordCacheArrayEntry.at(RecordCacheArray, typmod[0]).id = ++tupledesc_id_counter;
          dshash_release_lock(CurrentSession.shared_typmod_table, entry);
          return RecordCacheArrayEntry.at(RecordCacheArray, typmod[0]).tupdesc;
        }
      }
    }
    if (!noError) {
      throw ereport(21, $c, 1902, 'lookup_rowtype_tupdesc_internal')(errcode(151027844), errmsg("record type has not been registered"));
    }
    return null;
  }
}

/**
 * lookup_rowtype_tupdesc
 *
 * Given a typeid/typmod that should describe a known composite type,
 * return the tuple descriptor for the type.  Will ereport on failure.
 * (Use ereport because this is reachable with user-specified OIDs,
 * for example from record_in().)
 *
 * Note: on success, we increment the refcount of the returned TupleDesc,
 * and log the reference in CurrentResourceOwner.  Caller must call
 * ReleaseTupleDesc when done using the tupdesc.  (There are some
 * cases in which the returned tupdesc is not refcounted, in which
 * case PinTupleDesc/ReleaseTupleDesc are no-ops; but in these cases
 * the tupdesc is guaranteed to live till process exit.)
 */
export function lookup_rowtype_tupdesc(type_id: Oid, typmod: number): TupleDescData {
  let tupDesc: TupleDescData = null;
  tupDesc = lookup_rowtype_tupdesc_internal(type_id, typmod, false);
  if (tupDesc.tdrefcount >= 0) {
    IncrTupleDescRefCount(tupDesc);
  }
  return tupDesc;
}

/**
 * lookup_rowtype_tupdesc_noerror
 *
 * As above, but if the type is not a known composite type and noError
 * is true, returns NULL instead of ereport'ing.  (Note that if a bogus
 * type_id is passed, you'll get an ereport anyway.)
 */
export function lookup_rowtype_tupdesc_noerror(type_id: Oid, typmod: number, noError: boolean): TupleDescData {
  let tupDesc: TupleDescData = null;
  tupDesc = lookup_rowtype_tupdesc_internal(type_id, typmod, noError);
  if (tupDesc !== null) {
    if (tupDesc.tdrefcount >= 0) {
      IncrTupleDescRefCount(tupDesc);
    }
  }
  return tupDesc;
}

/**
 * lookup_rowtype_tupdesc_copy
 *
 * Like lookup_rowtype_tupdesc(), but the returned TupleDesc has been
 * copied into the CurrentMemoryContext and is not reference-counted.
 */
export function lookup_rowtype_tupdesc_copy(type_id: Oid, typmod: number): TupleDescData {
  let tmp: TupleDescData = null;
  tmp = lookup_rowtype_tupdesc_internal(type_id, typmod, false);
  return CreateTupleDescCopyConstr(tmp);
}

/**
 * lookup_rowtype_tupdesc_domain
 *
 * Same as lookup_rowtype_tupdesc_noerror(), except that the type can also be
 * a domain over a named composite type; so this is effectively equivalent to
 * lookup_rowtype_tupdesc_noerror(getBaseType(type_id), typmod, noError)
 * except for being a tad faster.
 *
 * Note: the reason we don't fold the look-through-domain behavior into plain
 * lookup_rowtype_tupdesc() is that we want callers to know they might be
 * dealing with a domain.  Otherwise they might construct a tuple that should
 * be of the domain type, but not apply domain constraints.
 */
export function lookup_rowtype_tupdesc_domain(type_id: Oid, typmod: number, noError: boolean): TupleDescData {
  let tupDesc: TupleDescData = null;
  if (type_id !== RECORDOID) {
    // Check for domain or named composite type.  We might as well load
    // whichever data is needed.
    let typentry: TypeCacheEntry = null;
    typentry = lookup_type_cache(type_id, TYPECACHE_TUPDESC | TYPECACHE_DOMAIN_BASE_INFO);
    if (typentry.typtype === TYPTYPE_DOMAIN) {
      return lookup_rowtype_tupdesc_noerror(typentry.domainBaseType, typentry.domainBaseTypmod, noError);
    }
    if (typentry.tupDesc === null && !noError) {
      throw ereport(21, $c, 2001, 'lookup_rowtype_tupdesc_domain')(errcode(151027844), errmsg("type %s is not composite", format_type_be(type_id)));
    }
    tupDesc = typentry.tupDesc;
  } else {
    tupDesc = lookup_rowtype_tupdesc_internal(type_id, typmod, noError);
  }
  if (tupDesc !== null) {
    if (tupDesc.tdrefcount >= 0) {
      IncrTupleDescRefCount(tupDesc);
    }
  }
  return tupDesc;
}

/** Hash function for the hash table of RecordCacheEntry. */
export function record_type_typmod_hash(data: any, size: number): number {
  return hashRowType(data[0]);
}

/** Match function for the hash table of RecordCacheEntry. */
export function record_type_typmod_compare(a: any, b: any, size: number): number {
  return equalRowTypes(a[0], b[0]) ? 0 : 1;
}

/**
 * assign_record_type_typmod
 *
 * Given a tuple descriptor for a RECORD type, find or create a cache entry
 * for the type, and set the tupdesc's tdtypmod field to a value that will
 * identify this cache entry to lookup_rowtype_tupdesc.
 */
export function assign_record_type_typmod(tupDesc_in: TupleDescData): void {
  const tupDesc = [tupDesc_in];
  let recentry: RecordCacheEntry = null;
  let entDesc: TupleDescData = null;
  const found = [false];
  let oldcxt: MemoryContextData = null;
  if (RecordCacheHash === null) {
    // First time through: initialize the hash table
    const ctl = new HASHCTL();
    ctl.keysize = 8; // just the pointer
    ctl.entrysize = RecordCacheEntry.$size, ctl.$entry = RecordCacheEntry;
    ctl.hash = record_type_typmod_hash;
    ctl.match = record_type_typmod_compare;
    RecordCacheHash = hash_create($("Record information cache"), 64n, ctl, HASH_ELEM | HASH_FUNCTION | HASH_COMPARE);
    // Also make sure CacheMemoryContext exists
    if (CacheMemoryContext === null) {
      CreateCacheMemoryContext();
    }
  }
  // Find a hashtable entry for this tuple descriptor. We don't use
  // HASH_ENTER yet, because if it's missing, we need to make sure that all
  // the allocations succeed before we create the new entry.
  recentry = hash_search(RecordCacheHash, tupDesc, HASH_FIND, found);
  if (found[0] && recentry.tupdesc !== null) {
    tupDesc[0].tdtypmod = recentry.tupdesc.tdtypmod;
    return;
  }
  // Not present, so need to manufacture an entry
  oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
  // Look in the SharedRecordTypmodRegistry, if attached
  entDesc = find_or_make_matching_shared_tupledesc(tupDesc[0]);
  if (entDesc === null) {
    // Make sure we have room before we CreateTupleDescCopy() or advance
    // NextRecordTypmod.
    ensure_record_cache_typmod_slot_exists(NextRecordTypmod);
    // Reference-counted local cache only.
    entDesc = CreateTupleDescCopy(tupDesc[0]);
    entDesc.tdrefcount = 1;
    entDesc.tdtypmod = NextRecordTypmod++;
  } else {
    ensure_record_cache_typmod_slot_exists(entDesc.tdtypmod);
  }
  RecordCacheArrayEntry.at(RecordCacheArray, entDesc.tdtypmod).tupdesc = entDesc;
  // Assign a unique tupdesc identifier, too.
  RecordCacheArrayEntry.at(RecordCacheArray, entDesc.tdtypmod).id = ++tupledesc_id_counter;
  // Fully initialized; create the hash table entry
  recentry = hash_search(RecordCacheHash, tupDesc, HASH_ENTER, null);
  recentry.tupdesc = entDesc;
  // Update the caller's tuple descriptor.
  tupDesc[0].tdtypmod = entDesc.tdtypmod;
  MemoryContextSwitchTo(oldcxt);
}

/**
 * assign_record_type_identifier
 *
 * Get an identifier, which will be unique over the lifespan of this backend
 * process, for the current tuple descriptor of the specified composite type.
 * For named composite types, the value is guaranteed to change if the type's
 * definition does.  For registered RECORD types, the value will not change
 * once assigned, since the registered type won't either.  If an anonymous
 * RECORD type is specified, we return a new identifier on each call.
 */
export function assign_record_type_identifier(type_id: Oid, typmod: number): bigint {
  if (type_id !== RECORDOID) {
    // It's a named composite type, so use the regular typcache.
    let typentry: TypeCacheEntry = null;
    typentry = lookup_type_cache(type_id, TYPECACHE_TUPDESC);
    if (typentry.tupDesc === null) {
      throw ereport(21, $c, 2148, 'assign_record_type_identifier')(errcode(151027844), errmsg("type %s is not composite", format_type_be(type_id)));
    }
    return typentry.tupDesc_identifier;
  } else {
    // It's a transient record type, so look in our record-type table.
    if (typmod >= 0 && typmod < RecordCacheArrayLen && RecordCacheArrayEntry.at(RecordCacheArray, typmod).tupdesc !== null) {
      return RecordCacheArrayEntry.at(RecordCacheArray, typmod).id;
    }
    // For anonymous or unrecognized record type, generate a new ID
    return ++tupledesc_id_counter;
  }
}

/**
 * Return the amount of shmem required to hold a SharedRecordTypmodRegistry.
 * This exists only to avoid exposing private innards of
 * SharedRecordTypmodRegistry in a header.
 */
export function SharedRecordTypmodRegistryEstimate(): number {
  return SharedRecordTypmodRegistry.$size;
}

/**
 * Initialize 'registry' in a pre-existing shared memory region, which must be
 * maximally aligned and have space for SharedRecordTypmodRegistryEstimate()
 * bytes.
 *
 * 'area' will be used to allocate shared memory space as required for the
 * typemod registration.  The current process, expected to be a leader process
 * in a parallel query, will be attached automatically and its current record
 * types will be loaded into *registry.  While attached, all calls to
 * assign_record_type_typmod will use the shared registry.  Worker backends
 * will need to attach explicitly.
 *
 * Note that this function takes 'area' and 'segment' as arguments rather than
 * accessing them via CurrentSession, because they aren't installed there
 * until after this function runs.
 */
export function SharedRecordTypmodRegistryInit(registry: SharedRecordTypmodRegistry, segment: dsm_segment, area: dsa_area): void {
  let old_context: MemoryContextData = null;
  let record_table: dshash_table = null;
  let typmod_table: dshash_table = null;
  let typmod: number = 0;
  // We can't already be attached to a shared registry.
  old_context = MemoryContextSwitchTo(TopMemoryContext);
  // Create the hash table of tuple descriptors indexed by themselves.
  record_table = dshash_create(area, srtr_record_table_params, area);
  // Create the hash table of tuple descriptors indexed by typmod.
  typmod_table = dshash_create(area, srtr_typmod_table_params, null);
  MemoryContextSwitchTo(old_context);
  // Initialize the SharedRecordTypmodRegistry.
  registry.record_table_handle = dshash_get_hash_table_handle(record_table);
  registry.typmod_table_handle = dshash_get_hash_table_handle(typmod_table);
  pg_atomic_init_u32(registry.next_typmod, NextRecordTypmod >>> 0);
  // Copy all entries from this backend's private registry into the shared
  // registry.
  for (typmod = 0; typmod < NextRecordTypmod; ++typmod) {
    let typmod_table_entry: SharedTypmodTableEntry = null;
    let record_table_entry: SharedRecordTableEntry = null;
    let shared_dp: dsa_pointer = 0;
    let tupdesc: TupleDescData = null;
    const found = [false];
    tupdesc = RecordCacheArrayEntry.at(RecordCacheArray, typmod).tupdesc;
    if (tupdesc === null) {
      continue;
    }
    // Copy the TupleDesc into shared memory.
    shared_dp = share_tupledesc(area, tupdesc, typmod >>> 0);
    // Insert into the typmod table.
    typmod_table_entry = SharedTypmodTableEntry.of(dshash_find_or_insert_extended(typmod_table, typed(tupdesc.tdtypmod$, "i32"), found, 0));
    if (found[0]) {
      throw elog(21, $c, 2256, 'SharedRecordTypmodRegistryInit')("cannot create duplicate shared record typmod");
    }
    typmod_table_entry.typmod = tupdesc.tdtypmod >>> 0;
    typmod_table_entry.shared_tupdesc = shared_dp;
    dshash_release_lock(typmod_table, typmod_table_entry);
    const record_table_key = SharedRecordTableKey.alloc();
    // Insert into the record table.
    record_table_key.shared = false;
    record_table_key.u.local_tupdesc = tupdesc;
    record_table_entry = SharedRecordTableEntry.of(dshash_find_or_insert_extended(record_table, record_table_key, found, 0));
    if (!found[0]) {
      record_table_entry.$m.setBool(record_table_entry.$o + 8 /* key.shared */, true);
      record_table_entry.$m.setU32(record_table_entry.$o /* key.u.shared_tupdesc */, shared_dp);
    }
    dshash_release_lock(record_table, record_table_entry);
  }
  // Set up the global state that will tell assign_record_type_typmod and
  // lookup_rowtype_tupdesc_internal about the shared registry.
  CurrentSession.shared_record_table = record_table;
  CurrentSession.shared_typmod_table = typmod_table;
  CurrentSession.shared_typmod_registry = registry;
  // We install a detach hook in the leader, but only to handle cleanup on
  // failure during GetSessionDsmHandle().  Once GetSessionDsmHandle() pins
  // the memory, the leader process will use a shared registry until it
  // exits.
  on_dsm_detach(segment, shared_record_typmod_registry_detach, 0);
}

/**
 * Attach to 'registry', which must have been initialized already by another
 * backend.  Future calls to assign_record_type_typmod and
 * lookup_rowtype_tupdesc_internal will use the shared registry until the
 * current session is detached.
 */
export function SharedRecordTypmodRegistryAttach(registry: SharedRecordTypmodRegistry): void {
  let old_context: MemoryContextData = null;
  let record_table: dshash_table = null;
  let typmod_table: dshash_table = null;
  // We can't already be attached to a shared registry.
  // We can't already have typmods in our local cache, because they'd clash
  // with those imported by SharedRecordTypmodRegistryInit.  This should be
  // a freshly started parallel worker.  If we ever support worker
  // recycling, a worker would need to zap its local cache in between
  // servicing different queries, in order to be able to call this and
  // synchronize typmods with a new leader; but that's problematic because
  // we can't be very sure that record-typmod-related state hasn't escaped
  // to anywhere else in the process.
  old_context = MemoryContextSwitchTo(TopMemoryContext);
  // Attach to the two hash tables.
  record_table = dshash_attach(CurrentSession.area, srtr_record_table_params, registry.record_table_handle, CurrentSession.area);
  typmod_table = dshash_attach(CurrentSession.area, srtr_typmod_table_params, registry.typmod_table_handle, null);
  MemoryContextSwitchTo(old_context);
  // Set up detach hook to run at worker exit.  Currently this is the same
  // as the leader's detach hook, but in future they might need to be
  // different.
  on_dsm_detach(CurrentSession.segment, shared_record_typmod_registry_detach, registry ?? 0);
  // Set up the session state that will tell assign_record_type_typmod and
  // lookup_rowtype_tupdesc_internal about the shared registry.
  CurrentSession.shared_typmod_registry = registry;
  CurrentSession.shared_record_table = record_table;
  CurrentSession.shared_typmod_table = typmod_table;
}

/**
 * InvalidateCompositeTypeCacheEntry
 *   Invalidate particular TypeCacheEntry on Relcache inval callback
 *
 * Delete the cached tuple descriptor (if any) for the given composite
 * type, and reset whatever info we have cached about the composite type's
 * comparability.
 */
export function InvalidateCompositeTypeCacheEntry(typentry: TypeCacheEntry): void {
  // Delete tupdesc if we have it
  if (typentry.tupDesc !== null) {
    // Release our refcount and free the tupdesc if none remain. We can't
    // use DecrTupleDescRefCount here because this reference is not logged
    // by the current resource owner.
    if (--typentry.tupDesc.tdrefcount === 0) {
      FreeTupleDesc(typentry.tupDesc);
    }
    typentry.tupDesc = null;
    // Also clear tupDesc_identifier, so that anyone watching it will
    // realize that the tupdesc has changed.
    typentry.tupDesc_identifier = 0n;
  }
  // Reset equality/comparison/hashing validity information
  typentry.flags &= ~TCFLAGS_OPERATOR_FLAGS;
  // Do not delete from RelIdToTypeIdCacheHash here! We can't be certain
  // that the relation OID -> type OID mapping stored there is still valid
  // until the next time we look up the pg_type row, but if it is still
  // valid and if there is a call to lookup_type_cache() on the call stack
  // for this same type OID, then removing the hash table entry here would
  // lead to that call returning without a RelIdToTypeIdCacheHash entry in
  // place. That, in turn, could lead to a future invalidation event on the
  // relevant relation OID being ignored.
  //
  // But what about the reverse scenario, where the relation OID -> type OID
  // mapping stored in RelIdToTypeIdCacheHash is no longer valid? That can
  // happen if the type OID is reused, or if a manual update to pg_type is
  // performed. The leftover hash table entry isn't a problem, because we'll
  // just ignore it, but you might fear that failing to immediately create a
  // replacement mapping for the new relation OID could lead to missing an
  // invalidation message in some other scenario. For that to happen, we've
  // got to be processing invalidation messages here from the middle of a
  // lookup_type_cache() call for the same OID that is being invalidated;
  // otherwise, the next call to lookup_type_cache() will establish the
  // proper mapping before returning the TypeCacheEntry.
  //
  // In the first scenario, where a pg_type OID is reused, the old type has
  // to be dropped before a new one can be created, and so invalidation
  // processing for the old type will have to complete prior to the first
  // lookup of the new type. In the second scenario, things will also be
  // fine as long as the manual catalog updates are happening at the top
  // level. If the user somehow manages to put a catalog update someplace
  // where it executes in the middle of a lookup_type_cache() call, they
  // might miss an invalidation, but it's unclear that this is even
  // possible, and the superuser has easier ways to break the system.
}

/**
 * TypeCacheRelCallback
 *   Relcache inval callback function
 *
 * Delete the cached tuple descriptor (if any) for the given rel's composite
 * type, or for all composite types if relid == InvalidOid.  Also reset
 * whatever info we have cached about the composite type's comparability.
 *
 * This is called when a relcache invalidation event occurs for the given
 * relid.  We can't use syscache to find a type corresponding to the given
 * relation because the code can be called outside of transaction. Thus, we
 * use the RelIdToTypeIdCacheHash map to locate appropriate typcache entry.
 */
export function TypeCacheRelCallback(arg: Datum, relid_in: Oid): void {
  const relid = scalarBox("u32", relid_in);
  let typentry: TypeCacheEntry = null;
  // RelIdToTypeIdCacheHash and TypeCacheHash should exist, otherwise this
  // callback wouldn't be registered
  if (relid[0] !== 0) {
    let relentry: RelIdToTypeIdCacheEntry = null;
    // If this relation OID is for a composite type,
    // RelIdToTypeIdCacheHash will give us the type OID whose
    // TypeCacheEntry must be invalidated.
    relentry = hash_search(RelIdToTypeIdCacheHash, typed(relid, "u32"), HASH_FIND, null);
    if (relentry !== null) {
      typentry = hash_search(TypeCacheHash, typed(relentry.composite_typid$, "u32"), HASH_FIND, null);
      // If the RelIdToTypeIdCacheHash entry isn't stale, invalidate the
      // corresponding type. Don't try to clean up stale entries here;
      // see comments in InvalidateCompositeTypeCacheEntry.
      if (typentry !== null && typentry.typtype === TYPTYPE_COMPOSITE && typentry.typrelid === relid[0]) {
        InvalidateCompositeTypeCacheEntry(typentry);
      }
    }
    // Visit all the domain types sequentially.  Typically, this shouldn't
    // affect performance since domain types are less tended to bloat.
    // Domain types are created manually, unlike composite types which are
    // automatically created for every temporary table.
    for (typentry = firstDomainTypeEntry; typentry !== null; typentry = typentry.nextDomain) {
      // If it's domain over composite, reset flags.  (We don't bother
      // trying to determine whether the specific base type needs a
      // reset.)  Note that if we haven't determined whether the base
      // type is composite, we don't need to reset anything.
      if (typentry.flags & TCFLAGS_DOMAIN_BASE_IS_COMPOSITE) {
        typentry.flags &= ~TCFLAGS_OPERATOR_FLAGS;
      }
    }
  } else {
    const status = new HASH_SEQ_STATUS();
    // Relid is invalid. By convention, we need to reset all composite
    // types in cache. Also, we should reset flags for domain types, and
    // we loop over all entries in hash, so, do it in a single scan.
    hash_seq_init(status, TypeCacheHash);
    while ((typentry = hash_seq_search(status)) !== null) {
      if (typentry.typtype === TYPTYPE_COMPOSITE) {
        InvalidateCompositeTypeCacheEntry(typentry);
      } else if (typentry.typtype === TYPTYPE_DOMAIN) {
        // If it's domain over composite, reset flags.  (We don't
        // bother trying to determine whether the specific base type
        // needs a reset.)  Note that if we haven't determined whether
        // the base type is composite, we don't need to reset
        // anything.
        if (typentry.flags & TCFLAGS_DOMAIN_BASE_IS_COMPOSITE) {
          typentry.flags &= ~TCFLAGS_OPERATOR_FLAGS;
        }
      }
    }
  }
}

/**
 * TypeCacheTypCallback
 *   Syscache inval callback function
 *
 * This is called when a syscache invalidation event occurs for any
 * pg_type row.  If we have information cached about that type, mark
 * it as needing to be reloaded.
 */
export function TypeCacheTypCallback(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  let typentry: TypeCacheEntry = null;
  const status = new HASH_SEQ_STATUS();
  // TypeCacheHash must exist, else this callback wouldn't be registered
  // By convention, zero hash value is passed to the callback as a sign that
  // it's time to invalidate the whole cache. See sinval.c, inval.c and
  // InvalidateSystemCachesExtended().
  if (hashvalue === 0) {
    hash_seq_init(status, TypeCacheHash);
  } else {
    hash_seq_init_with_hash_value(status, TypeCacheHash, hashvalue);
  }
  while ((typentry = hash_seq_search(status)) !== null) {
    // Mark the data obtained directly from pg_type as invalid.  Also, if
    // it's a domain, typnotnull might've changed, so we'll need to
    // recalculate its constraints.
    typentry.flags &= -524290;
  }
}

/**
 * TypeCacheOpcCallback
 *   Syscache inval callback function
 *
 * This is called when a syscache invalidation event occurs for any pg_opclass
 * row.  In principle we could probably just invalidate data dependent on the
 * particular opclass, but since updates on pg_opclass are rare in production
 * it doesn't seem worth a lot of complication: we just mark all cached data
 * invalid.
 *
 * Note that we don't bother watching for updates on pg_amop or pg_amproc.
 * This should be safe because ALTER OPERATOR FAMILY ADD/DROP OPERATOR/FUNCTION
 * is not allowed to be used to add/drop the primary operators and functions
 * of an opclass, only cross-type members of a family; and the latter sorts
 * of members are not going to get cached here.
 */
export function TypeCacheOpcCallback(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  let typentry: TypeCacheEntry = null;
  const status = new HASH_SEQ_STATUS();
  // TypeCacheHash must exist, else this callback wouldn't be registered
  hash_seq_init(status, TypeCacheHash);
  while ((typentry = hash_seq_search(status)) !== null) {
    // Reset equality/comparison/hashing validity information
    typentry.flags &= ~TCFLAGS_OPERATOR_FLAGS;
  }
}

/**
 * TypeCacheConstrCallback
 *   Syscache inval callback function
 *
 * This is called when a syscache invalidation event occurs for any
 * pg_constraint row.  We flush information about domain constraints
 * when this happens.
 *
 * It's slightly annoying that we can't tell whether the inval event was for
 * a domain constraint record or not; there's usually more update traffic
 * for table constraints than domain constraints, so we'll do a lot of
 * useless flushes.  Still, this is better than the old no-caching-at-all
 * approach to domain constraints.
 */
export function TypeCacheConstrCallback(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  let typentry: TypeCacheEntry = null;
  // Because this is called very frequently, and typically very few of the
  // typcache entries are for domains, we don't use hash_seq_search here.
  // Instead we thread all the domain-type entries together so that we can
  // visit them cheaply.
  for (typentry = firstDomainTypeEntry; typentry !== null; typentry = typentry.nextDomain) {
    // Reset domain constraint validity information
    typentry.flags &= ~TCFLAGS_CHECKED_DOMAIN_CONSTRAINTS;
  }
}

/** Check if given OID is part of the subset that's sortable by comparisons */
export function enum_known_sorted(enumdata: TypeCacheEnumData, arg: Oid): boolean {
  let offset: Oid = 0;
  if (arg < enumdata.bitmap_base) {
    return false;
  }
  offset = (arg - enumdata.bitmap_base) >>> 0;
  if (offset > INT_MAX) {
    return false;
  }
  return bms_is_member(offset | 0, enumdata.sorted_values);
}

/**
 * compare_values_of_enum
 *   Compare two members of an enum type.
 *   Return <0, 0, or >0 according as arg1 <, =, or > arg2.
 *
 * Note: currently, the enumData cache is refreshed only if we are asked
 * to compare an enum value that is not already in the cache.  This is okay
 * because there is no support for re-ordering existing values, so comparisons
 * of previously cached values will return the right answer even if other
 * values have been added since we last loaded the cache.
 *
 * Note: the enum logic has a special-case rule about even-numbered versus
 * odd-numbered OIDs, but we take no account of that rule here; this
 * routine shouldn't even get called when that rule applies.
 */
export function compare_values_of_enum(tcache: TypeCacheEntry, arg1: Oid, arg2: Oid): number {
  let enumdata: TypeCacheEnumData = null;
  let item1: EnumItem = null;
  let item2: EnumItem = null;
  // Equal OIDs are certainly equal --- this case was probably handled by
  // our caller, but we may as well check.
  if (arg1 === arg2) {
    return 0;
  }
  // Load up the cache if first time through
  if (tcache.enumData === null) {
    load_enum_cache_data(tcache);
  }
  enumdata = tcache.enumData;
  // If both OIDs are known-sorted, we can just compare them directly.
  if (enum_known_sorted(enumdata, arg1) && enum_known_sorted(enumdata, arg2)) {
    if (arg1 < arg2) {
      return -1;
    } else {
      return 1;
    }
  }
  // Slow path: we have to identify their actual sort-order positions.
  item1 = find_enumitem(enumdata, arg1);
  item2 = find_enumitem(enumdata, arg2);
  if (item1 === null || item2 === null) {
    // We couldn't find one or both values.  That means the enum has
    // changed under us, so re-initialize the cache and try again. We
    // don't bother retrying the known-sorted case in this path.
    load_enum_cache_data(tcache);
    enumdata = tcache.enumData;
    item1 = find_enumitem(enumdata, arg1);
    item2 = find_enumitem(enumdata, arg2);
    // If we still can't find the values, complain: we must have corrupt
    // data.
    if (item1 === null) {
      throw elog(21, $c, 2727, 'compare_values_of_enum')("enum value %u not found in cache for enum %s", arg1, format_type_be(tcache.type_id));
    }
    if (item2 === null) {
      throw elog(21, $c, 2730, 'compare_values_of_enum')("enum value %u not found in cache for enum %s", arg2, format_type_be(tcache.type_id));
    }
  }
  if (item1.sort_order < item2.sort_order) {
    return -1;
  } else if (item1.sort_order > item2.sort_order) {
    return 1;
  } else {
    return 0;
  }
}

/** Load (or re-load) the enumData member of the typcache entry. */
export function load_enum_cache_data(tcache: TypeCacheEntry): void {
  let enumdata: TypeCacheEnumData = null;
  let enum_rel: RelationData = null;
  let enum_scan: SysScanDescData = null;
  let enum_tuple: HeapTupleData = null;
  let items: EnumItem = null;
  let numitems: number = 0;
  let maxitems: number = 0;
  let bitmap_base: Oid = 0;
  let bitmap: Bitmapset = null;
  let oldcxt: MemoryContextData = null;
  let bm_size: number = 0;
  let start_pos: number = 0;
  // Check that this is actually an enum
  if (tcache.typtype !== TYPTYPE_ENUM) {
    throw ereport(21, $c, 2764, 'load_enum_cache_data')(errcode(151027844), errmsg("%s is not an enum", format_type_be(tcache.type_id)));
  }
  // Read all the information for members of the enum type.  We collect the
  // info in working memory in the caller's context, and then transfer it to
  // permanent memory in CacheMemoryContext.  This minimizes the risk of
  // leaking memory from CacheMemoryContext in the event of an error partway
  // through.
  maxitems = 64;
  items = allocObjs(EnumItem, maxitems);
  numitems = 0;
  const skey = new ScanKeyData();
  // Scan pg_enum for the members of the target enum type.
  ScanKeyInit(skey, Anum_pg_enum_enumtypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(tcache.type_id));
  enum_rel = table_open(EnumRelationId, AccessShareLock);
  enum_scan = systable_beginscan(enum_rel, EnumTypIdLabelIndexId, true, null, 1, skey);
  while ((enum_tuple = systable_getnext(enum_scan)) !== null) {
    const en: FormData_pg_enum = FormData_pg_enum.of(GETSTRUCT(enum_tuple));
    if (numitems >= maxitems) {
      maxitems = maxitems * 2;
      items = reallocOf(items, EnumItem, EnumItem.$size * maxitems);
    }
    EnumItem.at(items, numitems).enum_oid = en.oid;
    EnumItem.at(items, numitems).sort_order = en.enumsortorder;
    numitems++;
  }
  systable_endscan(enum_scan);
  table_close(enum_rel, AccessShareLock);
  // Sort the items into OID order
  pg_qsort(items, numitems, EnumItem.$size, enum_oid_cmp);
  // Here, we create a bitmap listing a subset of the enum's OIDs that are
  // known to be in order and can thus be compared with just OID comparison.
  //
  // The point of this is that the enum's initial OIDs were certainly in
  // order, so there is some subset that can be compared via OID comparison;
  // and we'd rather not do binary searches unnecessarily.
  //
  // This is somewhat heuristic, and might identify a subset of OIDs that
  // isn't exactly what the type started with.  That's okay as long as the
  // subset is correctly sorted.
  bitmap_base = InvalidOid;
  bitmap = null;
  bm_size = 1; // only save sets of at least 2 OIDs
  for (start_pos = 0; start_pos < numitems - 1; start_pos++) {
    // Identify longest sorted subsequence starting at start_pos
    let this_bitmap: Bitmapset = bms_make_singleton(0);
    let this_bm_size: number = 1;
    const start_oid: Oid = EnumItem.at(items, start_pos).enum_oid;
    let prev_order: number = EnumItem.at(items, start_pos).sort_order;
    let i: number = 0;
    for (i = start_pos + 1; i < numitems; i++) {
      let offset: Oid = 0;
      offset = (EnumItem.at(items, i).enum_oid - start_oid) >>> 0;
      // quit if bitmap would be too large; cutoff is arbitrary
      if (offset >= 8192) {
        break;
      }
      // include the item if it's in-order
      if (EnumItem.at(items, i).sort_order > prev_order) {
        prev_order = EnumItem.at(items, i).sort_order;
        this_bitmap = bms_add_member(this_bitmap, offset | 0);
        this_bm_size++;
      }
    }
    // Remember it if larger than previous best
    if (this_bm_size > bm_size) {
      bms_free(bitmap);
      bitmap_base = start_oid;
      bitmap = this_bitmap;
      bm_size = this_bm_size;
    } else {
      bms_free(this_bitmap);
    }
    // Done if it's not possible to find a longer sequence in the rest of
    // the list.  In typical cases this will happen on the first
    // iteration, which is why we create the bitmaps on the fly instead of
    // doing a second pass over the list.
    if (bm_size >= numitems - start_pos - 1) {
      break;
    }
  }
  // OK, copy the data into CacheMemoryContext
  oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
  enumdata = allocOf(TypeCacheEnumData, 20 /* enum_values */ + numitems * EnumItem.$size);
  enumdata.bitmap_base = bitmap_base;
  enumdata.sorted_values = bms_copy(bitmap);
  enumdata.num_values = numitems;
  copyAs(firstOf(enumdata.enum_values), "obj", items, "obj", numitems * EnumItem.$size);
  MemoryContextSwitchTo(oldcxt);
  pfree(items);
  bms_free(bitmap);
  // And link the finished cache struct into the typcache
  if (tcache.enumData !== null) {
    pfree(tcache.enumData);
  }
  tcache.enumData = enumdata;
}

/** Locate the EnumItem with the given OID, if present */
export function find_enumitem(enumdata: TypeCacheEnumData, arg: Oid): EnumItem {
  // On some versions of Solaris, bsearch of zero items dumps core
  if (enumdata.num_values <= 0) {
    return null;
  }
  const srch = new EnumItem();
  srch.enum_oid = arg;
  return bsearch(srch, firstOf(enumdata.enum_values), enumdata.num_values, EnumItem.$size, enum_oid_cmp);
}

/** qsort comparison function for OID-ordered EnumItems */
export function enum_oid_cmp(left: any, right: any): number {
  const l: EnumItem = left;
  const r: EnumItem = right;
  return pg_cmp_u32(l.enum_oid, r.enum_oid);
}

/**
 * Copy 'tupdesc' into newly allocated shared memory in 'area', set its typmod
 * to the given value and return a dsa_pointer.
 */
export function share_tupledesc(area: dsa_area, tupdesc: TupleDescData, typmod: number): dsa_pointer {
  const shared_dp: dsa_pointer = dsa_allocate_extended(area, 16 + tupdesc.natts * FormData_pg_attribute.$size, 0);
  const bytes: Ptr = dsa_get_address(area, shared_dp);
  const head: Arr<number> = arrAt(bytes, "i32");
  head[0] = tupdesc.natts;
  head[1] = tupdesc.tdtypeid | 0;
  head[2] = typmod | 0;
  for (let i: number = 0; i < tupdesc.natts; i++) {
    const att: FormData_pg_attribute = FormData_pg_attribute.from(bytes, 16 + (i * FormData_pg_attribute.$size));
    memcpy(att, TupleDescAttr(tupdesc, i), ATTRIBUTE_FIXED_PART_SIZE);
    att.attnotnull = false;
    att.atthasdef = false;
    att.atthasmissing = false;
    att.attidentity = 0 /* \x0 */;
    att.attgenerated = 0 /* \x0 */;
  }
  return shared_dp;
}

/**
 * If we are attached to a SharedRecordTypmodRegistry, use it to find or
 * create a shared TupleDesc that matches 'tupdesc'.  Otherwise return NULL.
 * Tuple descriptors returned by this function are not reference counted, and
 * will exist at least as long as the current backend remained attached to the
 * current session.
 */
export function find_or_make_matching_shared_tupledesc(tupdesc: TupleDescData): TupleDescData {
  let result: TupleDescData = null;
  let record_table_entry: SharedRecordTableEntry = null;
  let typmod_table_entry: SharedTypmodTableEntry = null;
  let shared_dp: dsa_pointer = 0;
  const found = [false];
  const typmod = scalarBox("u32", 0);
  // If not even attached, nothing to do.
  if (CurrentSession.shared_typmod_registry === null) {
    return null;
  }
  const key = SharedRecordTableKey.alloc();
  // Try to find a matching tuple descriptor in the record table.
  key.shared = false;
  key.u.local_tupdesc = tupdesc;
  record_table_entry = SharedRecordTableEntry.of(dshash_find(CurrentSession.shared_record_table, key, false));
  if (record_table_entry) {
    dshash_release_lock(CurrentSession.shared_record_table, record_table_entry);
    result = shared_tupledesc(CurrentSession.area, record_table_entry.$m.getU32(record_table_entry.$o /* key.u.shared_tupdesc */), CacheMemoryContext);
    return result;
  }
  // Allocate a new typmod number.  This will be wasted if we error out.
  typmod[0] = (pg_atomic_fetch_add_u32(CurrentSession.shared_typmod_registry.next_typmod, 1) | 0) >>> 0;
  // Copy the TupleDesc into shared memory.
  shared_dp = share_tupledesc(CurrentSession.area, tupdesc, typmod[0]);
  // Create an entry in the typmod table so that others will understand this
  // typmod number.
  const $ctx1 = tryStart();
  try {
    {
      typmod_table_entry = SharedTypmodTableEntry.of(dshash_find_or_insert_extended(CurrentSession.shared_typmod_table, typed(typmod, "u32"), found, 0));
      if (found[0]) {
        throw elog(21, $c, 3003, 'find_or_make_matching_shared_tupledesc')("cannot create duplicate shared record typmod");
      }
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      dsa_free(CurrentSession.area, shared_dp);
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  typmod_table_entry.typmod = typmod[0];
  typmod_table_entry.shared_tupdesc = shared_dp;
  // Finally create an entry in the record table so others with matching
  // tuple descriptors can reuse the typmod.
  //
  // Note that we're still holding the lock on typmod_table_entry.  Any code
  // that needs both locks must acquire them in this order.
  record_table_entry = SharedRecordTableEntry.of(dshash_find_or_insert_extended(CurrentSession.shared_record_table, key, found, 0));
  if (found[0]) {
    // Someone concurrently inserted a matching tuple descriptor since the
    // first time we checked.  Use that one instead.
    dshash_release_lock(CurrentSession.shared_record_table, record_table_entry);
    // In general, it's unsafe to delete a TupleDesc once it's referenced
    // from either hash table, because other backends might already be
    // accessing it.  However, since we haven't released the lock on
    // typmod_table_entry, no one can have seen it yet, and thus no one
    // can have a pointer to shared_dp.
    dshash_delete_entry(CurrentSession.shared_typmod_table, typmod_table_entry);
    dsa_free(CurrentSession.area, shared_dp);
    // Return the one we found.
    result = shared_tupledesc(CurrentSession.area, record_table_entry.$m.getU32(record_table_entry.$o /* key.u.shared_tupdesc */), CacheMemoryContext);
    return result;
  }
  // Store it and return it.
  record_table_entry.$m.setBool(record_table_entry.$o + 8 /* key.shared */, true);
  record_table_entry.$m.setU32(record_table_entry.$o /* key.u.shared_tupdesc */, shared_dp);
  dshash_release_lock(CurrentSession.shared_record_table, record_table_entry);
  dshash_release_lock(CurrentSession.shared_typmod_table, typmod_table_entry);
  result = shared_tupledesc(CurrentSession.area, shared_dp, CacheMemoryContext);
  return result;
}

/**
 * On-DSM-detach hook to forget about the current shared record typmod
 * infrastructure.  This is currently used by both leader and workers.
 */
export function shared_record_typmod_registry_detach(segment: dsm_segment, datum: Datum): void {
  // Be cautious here: maybe we didn't finish initializing.
  if (CurrentSession.shared_record_table !== null) {
    dshash_detach(CurrentSession.shared_record_table);
    CurrentSession.shared_record_table = null;
  }
  if (CurrentSession.shared_typmod_table !== null) {
    dshash_detach(CurrentSession.shared_typmod_table);
    CurrentSession.shared_typmod_table = null;
  }
  CurrentSession.shared_typmod_registry = null;
}

/** Insert RelIdToTypeIdCacheHash entry if needed. */
export function insert_rel_type_cache_if_needed(typentry: TypeCacheEntry): void {
  let relentry: RelIdToTypeIdCacheEntry = null;
  const found = [false];
  // Immediately quit for non-composite types
  if (typentry.typtype !== TYPTYPE_COMPOSITE) {
    return;
  }
  // typrelid should be given for composite types
  if (testing) {
    InjectionPointRun($("typecache-before-rel-type-cache-insert"), null);
  }
  relentry = hash_search(RelIdToTypeIdCacheHash, typed(typentry.typrelid$, "u32"), HASH_ENTER, found);
  relentry.relid = typentry.typrelid;
  relentry.composite_typid = typentry.type_id;
}

export function AtEOXact_TypeCache(): void {

}

export function AtEOSubXact_TypeCache(): void {

}
