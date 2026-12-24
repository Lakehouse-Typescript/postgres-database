// catcache.c
//   System catalog cache for tuples matching a key.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/cache/catcache.c
import { heap_freetuple } from '../../access/common/heaptuple.ts';
import { CreateTupleDescCopyConstr } from '../../access/common/tupdesc.ts';
import { hashoidvector, hashtext } from '../../access/hash/hashfunc.ts';
import { toast_flatten_tuple } from '../../access/heap/heaptoast.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../../access/index/genam.ts';
import { index_close, index_open } from '../../access/index/indexam.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { lappend } from '../../nodes/list.ts';
import { LockRelationOid, UnlockRelationOid } from '../../storage/lmgr/lmgr.ts';
import { ItemPointerEquals } from '../../storage/page/itemptr.ts';
import { datumCopy } from '../adt/datum.ts';
import { namestrcpy } from '../adt/name.ts';
import { oidvectoreq } from '../adt/oid.ts';
import { texteq } from '../adt/varlena.ts';
import { CallSyscacheCallbacks } from './inval.ts';
import { criticalRelcachesBuilt, criticalSharedRelcachesBuilt } from './relcache.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall2Coll, fmgr_info_cxt } from '../fmgr/fmgr.ts';
import { MyDatabaseId } from '../init/globals.ts';
import { Mode } from '../init/miscinit.ts';
import { InjectionPointRun } from '../misc/injection_point.ts';
import { CacheMemoryContext, TopMemoryContext, pstrdup, set_CacheMemoryContext } from '../mmgr/mcxt.ts';
import { CurrentResourceOwner, ResourceOwnerEnlarge, ResourceOwnerForget, ResourceOwnerRemember } from '../resowner/resowner.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { HeapTupleHeaderData } from '../../../include/access/htup_details.ts';
import { HeapTupleHasExternal, fastgetattr, heap_getattr } from '../../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../../include/access/stratnum.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { NameData } from '../../../include/c.ts';
import { C_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { BOOLOID, CHAROID, INT2OID, INT4OID, NAMEOID, OIDOID, OIDVECTOROID, REGCLASSOID, REGCOLLATIONOID, REGCONFIGOID, REGDATABASEOID, REGDICTIONARYOID, REGNAMESPACEOID, REGOPERATOROID, REGOPEROID, REGPROCEDUREOID, REGPROCOID, REGROLEOID, REGTYPEOID, TEXTOID } from '../../../include/catalog/pg_type_d.ts';
import { AMNAME, AMOID, AUTHMEMMEMROLE, AUTHNAME, AUTHOID, DATABASEOID, INDEXRELID, PARAMETERACLNAME, PARAMETERACLOID } from '../../../include/catalog/syscache_ids.ts';
import { murmurhash32 } from '../../../include/common/hashfn.inline.ts';
import { dlist_head, dlist_iter, dlist_mutable_iter, slist_iter } from '../../../include/lib/ilist.ts';
import { dlist_delete, dlist_move_head, dlist_push_head, dlist_push_tail, slist_init, slist_push_head } from '../../../include/lib/ilist.inline.ts';
import { BootstrapProcessing } from '../../../include/miscadmin.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length } from '../../../include/nodes/pg_list.inline.ts';
import { NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { pg_rotate_left32 } from '../../../include/port/pg_bitutils.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { CL_MAGIC, CT_MAGIC, CatCList, CatCTup, CatCache, CatCacheHeader } from '../../../include/utils/catcache.ts';
import { F_BOOLEQ, F_CHAREQ, F_INT2EQ, F_INT4EQ, F_NAMEEQ, F_OIDEQ, F_OIDVECTOREQ, F_TEXTEQ } from '../../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { RELEASE_PRIO_CATCACHE_LIST_REFS, RELEASE_PRIO_CATCACHE_REFS, RESOURCE_RELEASE_AFTER_LOCKS, ResourceOwnerDesc } from '../../../include/utils/resowner.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocArray, allocObjs, allocOf, asObj, containerOf, copyAs, elemAt, firstOf, memcpy, newArray, rawOf, samePtr, setPlain, sizeof, struct, subArr, toInt16 } from '../../../runtime/c.ts';
import { DatumGetBool, DatumGetCString, DatumGetChar, DatumGetInt16, DatumGetInt32, DatumGetName, DatumGetPointer, NameGetDatum } from '../../../runtime/datum.ts';
import { catchError, elog, finallyError, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { strlen, strncmp } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { hash_bytes } from '../../../runtime/sums.ts';
import { testing } from '../../../runtime/testing.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysScanDescData } from '../../../include/access/relscan.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { Index, RegProcedure } from '../../../include/c.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { CCFastEqualFN, CCHashFN } from '../../../include/utils/catcache.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';

/**
 * If a catcache invalidation is processed while we are in the middle of
 * creating a catcache entry (or list), it might apply to the entry we're
 * creating, making it invalid before it's been inserted to the catcache.  To
 * catch such cases, we have a stack of "create-in-progress" entries.  Cache
 * invalidation marks any matching entries in the stack as dead, in addition
 * to the actual CatCTup and CatCList entries.
 */
export class CatCInProgress extends Struct {
  /** cache that the entry belongs to */
  cache: CatCache = null;
  /** hash of the entry; ignored for lists */
  hash_value: number = 0;
  /** is it a list entry? */
  list: boolean = false;
  /** set when the entry is invalidated */
  dead: boolean = false;
  next: CatCInProgress = null;
  $copy(s: any): void { this.cache = s.cache; this.hash_value = s.hash_value; this.list = s.list; this.dead = s.dead; this.next = s.next; }
  $clear(): void { this.cache = null; this.hash_value = 0; this.list = false; this.dead = false; this.next = null; }
  static at(p: CatCInProgress, i: number): CatCInProgress { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["cache", 0, "ptr", 0], ["hash_value", 8, "u32", 0], ["list", 12, "bool", 0], ["dead", 13, "bool", 0], ["next", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'catcache.c';

// If a catcache invalidation is processed while we are in the middle of
// creating a catcache entry (or list), it might apply to the entry we're
// creating, making it invalid before it's been inserted to the catcache.  To
// catch such cases, we have a stack of "create-in-progress" entries.  Cache
// invalidation marks any matching entries in the stack as dead, in addition
// to the actual CatCTup and CatCList entries.
// cache that the entry belongs to
// hash of the entry; ignored for lists
// is it a list entry?
// set when the entry is invalidated
export let catcache_in_progress_stack: CatCInProgress = null;
export function set_catcache_in_progress_stack(v: CatCInProgress): CatCInProgress { return (catcache_in_progress_stack = v); }

// #define CACHEDEBUG
// turns DEBUG elogs on
// Given a hash value and the size of the hash table, find the bucket
// in which the hash value belongs. Since the hash table must contain
// a power-of-2 number of elements, this is a simple bitmask.
// variables, macros and other stuff
// Cache management header --- pointer is NULL until created
export let CacheHdr: CatCacheHeader = null;
export function set_CacheHdr(v: CatCacheHeader): CatCacheHeader { return (CacheHdr = v); }

// internal support functions
// ResourceOwner callbacks to hold catcache references
export const catcache_resowner_desc: ResourceOwnerDesc = struct(ResourceOwnerDesc, { name: $("catcache reference"), release_phase: RESOURCE_RELEASE_AFTER_LOCKS, release_priority: RELEASE_PRIO_CATCACHE_REFS, ReleaseResource: ResOwnerReleaseCatCache, DebugPrint: ResOwnerPrintCatCache });

// catcache references
export const catlistref_resowner_desc: ResourceOwnerDesc = struct(ResourceOwnerDesc, { name: $("catcache list reference"), release_phase: RESOURCE_RELEASE_AFTER_LOCKS, release_priority: RELEASE_PRIO_CATCACHE_LIST_REFS, ReleaseResource: ResOwnerReleaseCatCacheList, DebugPrint: ResOwnerPrintCatCacheList });

// catcache-list pins

/** Convenience wrappers over ResourceOwnerRemember/Forget */
export function ResourceOwnerRememberCatCacheRef(owner: ResourceOwnerData, tuple: HeapTupleData): void {
  ResourceOwnerRemember(owner, tuple ?? 0, catcache_resowner_desc);
}

export function ResourceOwnerForgetCatCacheRef(owner: ResourceOwnerData, tuple: HeapTupleData): void {
  ResourceOwnerForget(owner, tuple ?? 0, catcache_resowner_desc);
}

export function ResourceOwnerRememberCatCacheListRef(owner: ResourceOwnerData, list: CatCList): void {
  ResourceOwnerRemember(owner, list ?? 0, catlistref_resowner_desc);
}

export function ResourceOwnerForgetCatCacheListRef(owner: ResourceOwnerData, list: CatCList): void {
  ResourceOwnerForget(owner, list ?? 0, catlistref_resowner_desc);
}

/**
 * Hash and equality functions for system types that are used as cache key
 * fields.  In some cases, we just call the regular SQL-callable functions for
 * the appropriate data type, but that tends to be a little slow, and the
 * speed of these functions is performance-critical.  Therefore, for data
 * types that frequently occur as catcache keys, we hard-code the logic here.
 * Avoiding the overhead of DirectFunctionCallN(...) is a substantial win, and
 * in certain cases (like int4) we can adopt a faster hash algorithm as well.
 */
export function chareqfast(a: Datum, b: Datum): boolean {
  return DatumGetChar(a) === DatumGetChar(b);
}

export function charhashfast(datum: Datum): number {
  return murmurhash32(DatumGetChar(datum) >>> 0);
}

export function nameeqfast(a: Datum, b: Datum): boolean {
  const ca: Ptr = DatumGetName(a).data;
  const cb: Ptr = DatumGetName(b).data;
  // Catalogs only use deterministic collations, so ignore column collation
  // and use fast path.
  return strncmp(ca, cb, NAMEDATALEN) === 0;
}

export function namehashfast(datum: Datum): number {
  const key: Ptr = DatumGetName(datum).data;
  // Catalogs only use deterministic collations, so ignore column collation
  // and use fast path.
  return hash_bytes(key, strlen(key) | 0);
}

export function int2eqfast(a: Datum, b: Datum): boolean {
  return DatumGetInt16(a) === DatumGetInt16(b);
}

export function int2hashfast(datum: Datum): number {
  return murmurhash32(DatumGetInt16(datum) >>> 0);
}

export function int4eqfast(a: Datum, b: Datum): boolean {
  return DatumGetInt32(a) === DatumGetInt32(b);
}

export function int4hashfast(datum: Datum): number {
  return murmurhash32(DatumGetInt32(datum) >>> 0);
}

export function texteqfast(a: Datum, b: Datum): boolean {
  // Catalogs only use deterministic collations, so ignore column collation
  // and use "C" locale for efficiency.
  return DatumGetBool(DirectFunctionCall2Coll(texteq, C_COLLATION_OID, a, b));
}

export function texthashfast(datum: Datum): number {
  // Catalogs only use deterministic collations, so ignore column collation
  // and use "C" locale for efficiency.
  return DatumGetInt32(DirectFunctionCall1Coll(hashtext, C_COLLATION_OID, datum)) >>> 0;
}

export function oidvectoreqfast(a: Datum, b: Datum): boolean {
  return DatumGetBool(DirectFunctionCall2Coll(oidvectoreq, 0, a, b));
}

export function oidvectorhashfast(datum: Datum): number {
  return DatumGetInt32(DirectFunctionCall1Coll(hashoidvector, 0, datum)) >>> 0;
}

/** Lookup support functions for a type. */
export function GetCCHashEqFuncs(keytype: Oid, hashfunc: Arr<CCHashFN>, eqfunc: Arr<RegProcedure>, fasteqfunc: Arr<CCFastEqualFN>): void {
  switch (keytype) {
    case BOOLOID:
      hashfunc[0] = charhashfast;
      fasteqfunc[0] = chareqfast;
      eqfunc[0] = F_BOOLEQ;
      break;
    case CHAROID:
      hashfunc[0] = charhashfast;
      fasteqfunc[0] = chareqfast;
      eqfunc[0] = F_CHAREQ;
      break;
    case NAMEOID:
      hashfunc[0] = namehashfast;
      fasteqfunc[0] = nameeqfast;
      eqfunc[0] = F_NAMEEQ;
      break;
    case INT2OID:
      hashfunc[0] = int2hashfast;
      fasteqfunc[0] = int2eqfast;
      eqfunc[0] = F_INT2EQ;
      break;
    case INT4OID:
      hashfunc[0] = int4hashfast;
      fasteqfunc[0] = int4eqfast;
      eqfunc[0] = F_INT4EQ;
      break;
    case TEXTOID:
      hashfunc[0] = texthashfast;
      fasteqfunc[0] = texteqfast;
      eqfunc[0] = F_TEXTEQ;
      break;
    case OIDOID:
    case REGPROCOID:
    case REGPROCEDUREOID:
    case REGOPEROID:
    case REGOPERATOROID:
    case REGCLASSOID:
    case REGTYPEOID:
    case REGCOLLATIONOID:
    case REGCONFIGOID:
    case REGDICTIONARYOID:
    case REGROLEOID:
    case REGNAMESPACEOID:
    case REGDATABASEOID:
      hashfunc[0] = int4hashfast;
      fasteqfunc[0] = int4eqfast;
      eqfunc[0] = F_OIDEQ;
      break;
    case OIDVECTOROID:
      hashfunc[0] = oidvectorhashfast;
      fasteqfunc[0] = oidvectoreqfast;
      eqfunc[0] = F_OIDVECTOREQ;
      break;
    default:
      throw elog(22, $c, 342, 'GetCCHashEqFuncs')("type %u not supported as catcache key", keytype);
      hashfunc[0] = null; // keep compiler quiet
      eqfunc[0] = InvalidOid;
      break;
  }
}

/**
 *   CatalogCacheComputeHashValue
 *
 * Compute the hash value associated with a given set of lookup keys
 */
export function CatalogCacheComputeHashValue(cache: CatCache, nkeys: number, v1: Datum, v2: Datum, v3: Datum, v4: Datum): number {
  let hashValue: number = 0;
  let oneHash: number = 0;
  const cc_hashfunc: Arr<CCHashFN> = cache.cc_hashfunc;
  switch (nkeys) {
    case 4:
      oneHash = cc_hashfunc[3](v4);
      hashValue = (hashValue ^ pg_rotate_left32(oneHash, 24)) >>> 0;
    case 3:
      oneHash = cc_hashfunc[2](v3);
      hashValue = (hashValue ^ pg_rotate_left32(oneHash, 16)) >>> 0;
    case 2:
      oneHash = cc_hashfunc[1](v2);
      hashValue = (hashValue ^ pg_rotate_left32(oneHash, 8)) >>> 0;
    case 1:
      oneHash = cc_hashfunc[0](v1);
      hashValue = (hashValue ^ oneHash) >>> 0;
      break;
    default:
      throw elog(22, $c, 385, 'CatalogCacheComputeHashValue')("wrong number of hash keys: %d", nkeys);
      break;
  }
  return hashValue;
}

/**
 *   CatalogCacheComputeTupleHashValue
 *
 * Compute the hash value associated with a given tuple to be cached
 */
export function CatalogCacheComputeTupleHashValue(cache: CatCache, nkeys: number, tuple: HeapTupleData): number {
  let v1: Datum = 0;
  let v2: Datum = 0;
  let v3: Datum = 0;
  let v4: Datum = 0;
  const isNull = [false];
  const cc_keyno: Arr<number> = cache.cc_keyno;
  const cc_tupdesc: TupleDescData = cache.cc_tupdesc;
  // Now extract key fields from tuple, insert into scankey
  switch (nkeys) {
    case 4:
      v4 = fastgetattr(tuple, cc_keyno[3], cc_tupdesc, isNull);
    case 3:
      v3 = fastgetattr(tuple, cc_keyno[2], cc_tupdesc, isNull);
    case 2:
      v2 = fastgetattr(tuple, cc_keyno[1], cc_tupdesc, isNull);
    case 1:
      v1 = fastgetattr(tuple, cc_keyno[0], cc_tupdesc, isNull);
      break;
    default:
      throw elog(22, $c, 440, 'CatalogCacheComputeTupleHashValue')("wrong number of hash keys: %d", nkeys);
      break;
  }
  return CatalogCacheComputeHashValue(cache, nkeys, v1, v2, v3, v4);
}

/**
 *   CatalogCacheCompareTuple
 *
 * Compare a tuple to the passed arguments.
 */
export function CatalogCacheCompareTuple(cache: CatCache, nkeys: number, cachekeys: Arr<Datum>, searchkeys: Arr<Datum>): boolean {
  const cc_fastequal: Arr<CCFastEqualFN> = cache.cc_fastequal;
  let i: number = 0;
  for (i = 0; i < nkeys; i++) {
    if (!cc_fastequal[i](cachekeys[i], searchkeys[i])) {
      return false;
    }
  }
  return true;
}

// CATCACHE_STATS

/**
 *   CatCacheRemoveCTup
 *
 * Unlink and delete the given cache entry
 *
 * NB: if it is a member of a CatCList, the CatCList is deleted too.
 * Both the cache entry and the list had better have zero refcount.
 */
export function CatCacheRemoveCTup(cache: CatCache, ct: CatCTup): void {
  if (ct.c_list) {
    // The cleanest way to handle this is to call CatCacheRemoveCList,
    // which will recurse back to me, and the recursive call will do the
    // work.  Set the "dead" flag to make sure it does recurse.
    ct.dead = true;
    CatCacheRemoveCList(cache, ct.c_list);
    return; // nothing left to do
  }
  // delink from linked list
  dlist_delete(ct.cache_elem);
  // Free keys when we're dealing with a negative entry, normal entries just
  // point into tuple, allocated together with the CatCTup.
  if (ct.negative) {
    CatCacheFreeKeys(cache.cc_tupdesc, cache.cc_nkeys, cache.cc_keyno, ct.keys);
  }
  pfree(ct);
  --cache.cc_ntup;
  --CacheHdr.ch_ntup;
}

/**
 *   CatCacheRemoveCList
 *
 * Unlink and delete the given cache list entry
 *
 * NB: any dead member entries that become unreferenced are deleted too.
 */
export function CatCacheRemoveCList(cache: CatCache, cl: CatCList): void {
  let i: number = 0;
  // delink from member tuples
  for (i = cl.n_members; --i >= 0; ) {
    const ct: CatCTup = cl.members[i];
    ct.c_list = null;
    // if the member is dead and now has no references, remove it
    if (ct.dead && ct.refcount === 0) {
      CatCacheRemoveCTup(cache, ct);
    }
  }
  // delink from linked list
  dlist_delete(cl.cache_elem);
  // free associated column data
  CatCacheFreeKeys(cache.cc_tupdesc, cl.nkeys, cache.cc_keyno, cl.keys);
  pfree(cl);
  --cache.cc_nlist;
}

/**
 * CatCacheInvalidate
 *
 * Invalidate entries in the specified cache, given a hash value.
 *
 * We delete cache entries that match the hash value, whether positive
 * or negative.  We don't care whether the invalidation is the result
 * of a tuple insertion or a deletion.
 *
 * We used to try to match positive cache entries by TID, but that is
 * unsafe after a VACUUM FULL on a system catalog: an inval event could
 * be queued before VACUUM FULL, and then processed afterwards, when the
 * target tuple that has to be invalidated has a different TID than it
 * did when the event was created.  So now we just compare hash values and
 * accept the small risk of unnecessary invalidations due to false matches.
 *
 * This routine is only quasi-public: it should only be used by inval.c.
 */
export function CatCacheInvalidate(cache: CatCache, hashValue: number): void {
  let hashIndex: Index = 0;
  const iter = new dlist_mutable_iter();
  // We don't bother to check whether the cache has finished initialization
  // yet; if not, there will be no entries in it so no problem.
  // Invalidate *all* CatCLists in this cache; it's too hard to tell which
  // searches might still be correct, so just zap 'em all.
  for (let i: number = 0; i < cache.cc_nlbuckets; i++) {
    const bucket: dlist_head = dlist_head.at(cache.cc_lbucket, i);
    for (iter.end = bucket, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
      const cl: CatCList = containerOf(iter.cur, CatCList, 0);
      if (cl.refcount > 0) {
        cl.dead = true;
      } else {
        CatCacheRemoveCList(cache, cl);
      }
    }
  }
  // inspect the proper hash bucket for tuple matches
  hashIndex = (hashValue & cache.cc_nbuckets - 1 >>> 0) >>> 0;
  for (iter.end = dlist_head.at(cache.cc_bucket, hashIndex), iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const ct: CatCTup = containerOf(iter.cur, CatCTup, 0);
    if (hashValue === ct.hash_value) {
      if (ct.refcount > 0 || ct.c_list !== null && ct.c_list.refcount > 0) {
        ct.dead = true;
        // list, if any, was marked dead above
      } else {
        CatCacheRemoveCTup(cache, ct);
      }
      // could be multiple matches, so keep looking!
    }
  }
  // Also invalidate any entries that are being built
  for (let e: CatCInProgress = catcache_in_progress_stack; e !== null; e = e.next) {
    if (e.cache === cache) {
      if (e.list || e.hash_value === hashValue) {
        e.dead = true;
      }
    }
  }
}

// public functions

/**
 * Standard routine for creating cache context if it doesn't exist yet
 *
 * There are a lot of places (probably far more than necessary) that check
 * whether CacheMemoryContext exists yet and want to create it if not.
 * We centralize knowledge of exactly how to create it here.
 */
export function CreateCacheMemoryContext(): void {
  // Purely for paranoia, check that context doesn't exist; caller probably
  // did so already.
  if (CacheMemoryContext === null) {
    set_CacheMemoryContext(AllocSetContextCreateInternal(TopMemoryContext, $("CacheMemoryContext"), 0, 8192, 8388608));
  }
}

/**
 *   ResetCatalogCache
 *
 * Reset one catalog cache to empty.
 *
 * This is not very efficient if the target cache is nearly empty.
 * However, it shouldn't need to be efficient; we don't invoke it often.
 *
 * If 'debug_discard' is true, we are being called as part of
 * debug_discard_caches.  In that case, the cache is not reset for
 * correctness, but just to get more testing of cache invalidation.  We skip
 * resetting in-progress build entries in that case, or we'd never make any
 * progress.
 */
export function ResetCatalogCache(cache: CatCache, debug_discard: boolean): void {
  let i: number = 0;
  const iter = new dlist_mutable_iter();
  // Remove each list in this cache, or at least mark it dead
  for (i = 0; i < cache.cc_nlbuckets; i++) {
    const bucket: dlist_head = dlist_head.at(cache.cc_lbucket, i);
    for (iter.end = bucket, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
      const cl: CatCList = containerOf(iter.cur, CatCList, 0);
      if (cl.refcount > 0) {
        cl.dead = true;
      } else {
        CatCacheRemoveCList(cache, cl);
      }
    }
  }
  // Remove each tuple in this cache, or at least mark it dead
  for (i = 0; i < cache.cc_nbuckets; i++) {
    const bucket: dlist_head = dlist_head.at(cache.cc_bucket, i);
    for (iter.end = bucket, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
      const ct: CatCTup = containerOf(iter.cur, CatCTup, 0);
      if (ct.refcount > 0 || ct.c_list !== null && ct.c_list.refcount > 0) {
        ct.dead = true;
        // list, if any, was marked dead above
      } else {
        CatCacheRemoveCTup(cache, ct);
      }
    }
  }
  // Also invalidate any entries that are being built
  if (!debug_discard) {
    for (let e: CatCInProgress = catcache_in_progress_stack; e !== null; e = e.next) {
      if (e.cache === cache) {
        e.dead = true;
      }
    }
  }
}

/**
 *   ResetCatalogCaches
 *
 * Reset all caches when a shared cache inval event forces it
 */
export function ResetCatalogCaches(): void {
  ResetCatalogCachesExt(false);
}

export function ResetCatalogCachesExt(debug_discard: boolean): void {
  const iter = new slist_iter();
  for (iter.cur = CacheHdr.ch_caches.next; iter.cur !== null; iter.cur = iter.cur.next) {
    const cache: CatCache = containerOf(iter.cur, CatCache, 152);
    ResetCatalogCache(cache, debug_discard);
  }
}

/**
 *   CatalogCacheFlushCatalog
 *
 * Flush all catcache entries that came from the specified system catalog.
 * This is needed after VACUUM FULL/CLUSTER on the catalog, since the
 * tuples very likely now have different TIDs than before.  (At one point
 * we also tried to force re-execution of CatalogCacheInitializeCache for
 * the cache(s) on that catalog.  This is a bad idea since it leads to all
 * kinds of trouble if a cache flush occurs while loading cache entries.
 * We now avoid the need to do it by copying cc_tupdesc out of the relcache,
 * rather than relying on the relcache to keep a tupdesc for us.  Of course
 * this assumes the tupdesc of a cacheable system table will not change...)
 */
export function CatalogCacheFlushCatalog(catId: Oid): void {
  const iter = new slist_iter();
  for (iter.cur = CacheHdr.ch_caches.next; iter.cur !== null; iter.cur = iter.cur.next) {
    const cache: CatCache = containerOf(iter.cur, CatCache, 152);
    // Does this cache store tuples of the target catalog?
    if (cache.cc_reloid === catId) {
      // Yes, so flush all its contents
      ResetCatalogCache(cache, false);
      // Tell inval.c to call syscache callbacks for this cache
      CallSyscacheCallbacks(cache.id >>> 0, 0);
    }
  }
}

/**
 *   InitCatCache
 *
 * This allocates and initializes a cache for a system catalog relation.
 * Actually, the cache is only partially initialized to avoid opening the
 * relation.  The relation will be opened and the rest of the cache
 * structure initialized on the first access.
 */
export function InitCatCache(id: number, reloid: Oid, indexoid: Oid, nkeys: number, key: Arr<number>, nbuckets: number): CatCache {
  let cp: CatCache = null;
  let oldcxt: MemoryContextData = null;
  let i: number = 0;
  // nbuckets is the initial number of hash buckets to use in this catcache.
  // It will be enlarged later if it becomes too full.
  //
  // nbuckets must be a power of two.  We check this via Assert rather than
  // a full runtime check because the values will be coming from constant
  // tables.
  //
  // If you're confused by the power-of-two check, see comments in
  // bitmapset.c for an explanation.
  // first switch to the cache context so our allocations do not vanish at
  // the end of a transaction
  if (CacheMemoryContext === null) {
    CreateCacheMemoryContext();
  }
  oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
  // if first time through, initialize the cache group header
  if (CacheHdr === null) {
    CacheHdr = new CatCacheHeader();
    slist_init(CacheHdr.ch_caches);
    CacheHdr.ch_ntup = 0;
  }
  // Allocate a new cache structure, aligning to a cacheline boundary
  //
  // Note: we rely on zeroing to initialize all the dlist headers correctly
  cp = new CatCache();
  cp.cc_bucket = allocObjs(dlist_head, nbuckets);
  // Many catcaches never receive any list searches.  Therefore, we don't
  // allocate the cc_lbuckets till we get a list search.
  cp.cc_lbucket = null;
  // initialize the cache's relation information for the relation
  // corresponding to this cache, and initialize some of the new cache's
  // other internal fields.  But don't open the relation yet.
  cp.id = id;
  cp.cc_relname = $("(not known yet)");
  cp.cc_reloid = reloid;
  cp.cc_indexoid = indexoid;
  cp.cc_relisshared = false; // temporary
  cp.cc_tupdesc = null;
  cp.cc_ntup = 0;
  cp.cc_nlist = 0;
  cp.cc_nbuckets = nbuckets;
  cp.cc_nlbuckets = 0;
  cp.cc_nkeys = nkeys;
  for (i = 0; i < nkeys; ++i) {
    cp.cc_keyno[i] = key[i];
  }
  // new cache is initialized as far as we can go for now. print some
  // debugging information, if appropriate.
  // add completed cache to top of group header's list
  slist_push_head(CacheHdr.ch_caches, cp.cc_next);
  // back to the old context before we return...
  MemoryContextSwitchTo(oldcxt);
  return cp;
}

/** Enlarge a catcache, doubling the number of buckets. */
export function RehashCatCache(cp: CatCache): void {
  let newbucket: dlist_head = null;
  let newnbuckets: number = 0;
  let i: number = 0;
  elog(14, $c, 1009, 'RehashCatCache')?.("rehashing catalog cache id %d for %s; %d tups, %d buckets", cp.id, cp.cc_relname, cp.cc_ntup, cp.cc_nbuckets);
  // Allocate a new, larger, hash table.
  newnbuckets = cp.cc_nbuckets * 2;
  newbucket = allocObjs(dlist_head, newnbuckets);
  // Move all entries from old hash table to new.
  for (i = 0; i < cp.cc_nbuckets; i++) {
    const iter = new dlist_mutable_iter();
    for (iter.end = dlist_head.at(cp.cc_bucket, i), iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
      const ct: CatCTup = containerOf(iter.cur, CatCTup, 0);
      const hashIndex: number = (ct.hash_value & newnbuckets - 1 >>> 0) >>> 0 | 0;
      dlist_delete(iter.cur);
      // Note that each item is pushed at the tail of the new bucket,
      // not its head.  This is consistent with the SearchCatCache*()
      // routines, where matching entries are moved at the front of the
      // list to speed subsequent searches.
      dlist_push_tail(dlist_head.at(newbucket, hashIndex), ct.cache_elem);
    }
  }
  // Switch to the new array.
  pfree(cp.cc_bucket);
  cp.cc_nbuckets = newnbuckets;
  cp.cc_bucket = newbucket;
}

/** Enlarge a catcache's list storage, doubling the number of buckets. */
export function RehashCatCacheLists(cp: CatCache): void {
  let newbucket: dlist_head = null;
  let newnbuckets: number = 0;
  let i: number = 0;
  elog(14, $c, 1054, 'RehashCatCacheLists')?.("rehashing catalog cache id %d for %s; %d lists, %d buckets", cp.id, cp.cc_relname, cp.cc_nlist, cp.cc_nlbuckets);
  // Allocate a new, larger, hash table.
  newnbuckets = cp.cc_nlbuckets * 2;
  newbucket = allocObjs(dlist_head, newnbuckets);
  // Move all entries from old hash table to new.
  for (i = 0; i < cp.cc_nlbuckets; i++) {
    const iter = new dlist_mutable_iter();
    for (iter.end = dlist_head.at(cp.cc_lbucket, i), iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
      const cl: CatCList = containerOf(iter.cur, CatCList, 0);
      const hashIndex: number = (cl.hash_value & newnbuckets - 1 >>> 0) >>> 0 | 0;
      dlist_delete(iter.cur);
      // Note that each item is pushed at the tail of the new bucket,
      // not its head.  This is consistent with the SearchCatCache*()
      // routines, where matching entries are moved at the front of the
      // list to speed subsequent searches.
      dlist_push_tail(dlist_head.at(newbucket, hashIndex), cl.cache_elem);
    }
  }
  // Switch to the new array.
  pfree(cp.cc_lbucket);
  cp.cc_nlbuckets = newnbuckets;
  cp.cc_lbucket = newbucket;
}

/**
 *   ConditionalCatalogCacheInitializeCache
 *
 * Call CatalogCacheInitializeCache() if not yet done.
 */
export function ConditionalCatalogCacheInitializeCache(cache: CatCache): void {
  if (cache.cc_tupdesc === null) {
    CatalogCacheInitializeCache(cache);
  }
}

/**
 *   CatalogCacheInitializeCache
 *
 * This function does final initialization of a catcache: obtain the tuple
 * descriptor and set up the hash and equality function links.
 */
export function CatalogCacheInitializeCache(cache: CatCache): void {
  let relation: RelationData = null;
  let oldcxt: MemoryContextData = null;
  let tupdesc: TupleDescData = null;
  let i: number = 0;
  relation = table_open(cache.cc_reloid, AccessShareLock);
  // switch to the cache context so our allocations do not vanish at the end
  // of a transaction
  oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
  // copy the relcache's tuple descriptor to permanent cache storage
  tupdesc = CreateTupleDescCopyConstr(relation.rd_att);
  // save the relation's name and relisshared flag, too (cc_relname is used
  // only for debugging purposes)
  cache.cc_relname = pstrdup(relation.rd_rel.relname.data);
  cache.cc_relisshared = relation.rd_rel.relisshared;
  // return to the caller's memory context and close the rel
  MemoryContextSwitchTo(oldcxt);
  table_close(relation, AccessShareLock);
  // initialize cache's key information
  for (i = 0; i < cache.cc_nkeys; ++i) {
    let keytype: Oid = 0;
    const eqfunc = [0];
    if (cache.cc_keyno[i] > 0) {
      const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, cache.cc_keyno[i] - 1);
      keytype = attr.atttypid;
      // cache key columns should always be NOT NULL
    } else {
      if (cache.cc_keyno[i] < 0) {
        throw elog(22, $c, 1210, 'CatalogCacheInitializeCache')("sys attributes are not supported in caches");
      }
      keytype = OIDOID;
    }
    GetCCHashEqFuncs(keytype, subArr(cache.cc_hashfunc, i), eqfunc, subArr(cache.cc_fastequal, i));
    // Do equality-function lookup (we assume this won't need a catalog
    // lookup for any supported type)
    fmgr_info_cxt(eqfunc[0], cache.cc_skey[i].sk_func, CacheMemoryContext);
    // Initialize sk_attno suitably for HeapKeyTest() and heap scans
    cache.cc_skey[i].sk_attno = toInt16(cache.cc_keyno[i]);
    // Fill in sk_strategy as well --- always standard equality
    cache.cc_skey[i].sk_strategy = BTEqualStrategyNumber;
    cache.cc_skey[i].sk_subtype = InvalidOid;
    // If a catcache key requires a collation, it must be C collation
    cache.cc_skey[i].sk_collation = C_COLLATION_OID;
  }
  // mark this cache fully initialized
  cache.cc_tupdesc = tupdesc;
}

/**
 * InitCatCachePhase2 -- external interface for CatalogCacheInitializeCache
 *
 * One reason to call this routine is to ensure that the relcache has
 * created entries for all the catalogs and indexes referenced by catcaches.
 * Therefore, provide an option to open the index as well as fixing the
 * cache itself.  An exception is the indexes on pg_am, which we don't use
 * (cf. IndexScanOK).
 */
export function InitCatCachePhase2(cache: CatCache, touch_index: boolean): void {
  ConditionalCatalogCacheInitializeCache(cache);
  if (touch_index && cache.id !== AMOID && cache.id !== AMNAME) {
    let idesc: RelationData = null;
    // We must lock the underlying catalog before opening the index to
    // avoid deadlock, since index_open could possibly result in reading
    // this same catalog, and if anyone else is exclusive-locking this
    // catalog and index they'll be doing it in that order.
    LockRelationOid(cache.cc_reloid, AccessShareLock);
    idesc = index_open(cache.cc_indexoid, AccessShareLock);
    // While we've got the index open, let's check that it's unique (and
    // not just deferrable-unique, thank you very much).  This is just to
    // catch thinkos in definitions of new catcaches, so we don't worry
    // about the pg_am indexes not getting tested.
    index_close(idesc, AccessShareLock);
    UnlockRelationOid(cache.cc_reloid, AccessShareLock);
  }
}

/**
 *   IndexScanOK
 *
 *   This function checks for tuples that will be fetched by
 *   IndexSupportInitialize() during relcache initialization for
 *   certain system indexes that support critical syscaches.
 *   We can't use an indexscan to fetch these, else we'll get into
 *   infinite recursion.  A plain heap scan will work, however.
 *   Once we have completed relcache initialization (signaled by
 *   criticalRelcachesBuilt), we don't have to worry anymore.
 *
 *   Similarly, during backend startup we have to be able to use the
 *   pg_authid, pg_auth_members and pg_database syscaches for
 *   authentication even if we don't yet have relcache entries for those
 *   catalogs' indexes.
 */
export function IndexScanOK(cache: CatCache): boolean {
  switch (cache.id) {
    case INDEXRELID:
      // Rather than tracking exactly which indexes have to be loaded
      // before we can use indexscans (which changes from time to time),
      // just force all pg_index searches to be heap scans until we've
      // built the critical relcaches.
      if (!criticalRelcachesBuilt) {
        return false;
      }
      break;
    case AMOID:
    case AMNAME:
      // Always do heap scans in pg_am, because it's so small there's
      // not much point in an indexscan anyway.  We *must* do this when
      // initially building critical relcache entries, but we might as
      // well just always do it.
      return false;
    case AUTHNAME:
    case AUTHOID:
    case AUTHMEMMEMROLE:
    case DATABASEOID:
    case PARAMETERACLNAME:
    case PARAMETERACLOID:
      // Protect authentication lookups occurring before relcache has
      // collected entries for shared indexes.
      if (!criticalSharedRelcachesBuilt) {
        return false;
      }
      break;
    default:
      break;
  }
  // Normal case, allow index scan
  return true;
}

/**
 * SearchCatCache
 *
 *   This call searches a system cache for a tuple, opening the relation
 *   if necessary (on the first access to a particular cache).
 *
 *   The result is NULL if not found, or a pointer to a HeapTuple in
 *   the cache.  The caller must not modify the tuple, and must call
 *   ReleaseCatCache() when done with it.
 *
 * The search key values should be expressed as Datums of the key columns'
 * datatype(s).  (Pass zeroes for any unused parameters.)  As a special
 * exception, the passed-in key for a NAME column can be just a C string;
 * the caller need not go to the trouble of converting it to a fully
 * null-padded NAME.
 */
export function SearchCatCache(cache: CatCache, v1: Datum, v2: Datum, v3: Datum, v4: Datum): HeapTupleData {
  return SearchCatCacheInternal(cache, cache.cc_nkeys, v1, v2, v3, v4);
}

/**
 * SearchCatCacheN() are SearchCatCache() versions for a specific number of
 * arguments. The compiler can inline the body and unroll loops, making them a
 * bit faster than SearchCatCache().
 */
export function SearchCatCache1(cache: CatCache, v1: Datum): HeapTupleData {
  return SearchCatCacheInternal(cache, 1, v1, 0, 0, 0);
}

export function SearchCatCache2(cache: CatCache, v1: Datum, v2: Datum): HeapTupleData {
  return SearchCatCacheInternal(cache, 2, v1, v2, 0, 0);
}

export function SearchCatCache3(cache: CatCache, v1: Datum, v2: Datum, v3: Datum): HeapTupleData {
  return SearchCatCacheInternal(cache, 3, v1, v2, v3, 0);
}

export function SearchCatCache4(cache: CatCache, v1: Datum, v2: Datum, v3: Datum, v4: Datum): HeapTupleData {
  return SearchCatCacheInternal(cache, 4, v1, v2, v3, v4);
}

/** Work-horse for SearchCatCache/SearchCatCacheN. */
export function SearchCatCacheInternal(cache: CatCache, nkeys: number, v1: Datum, v2: Datum, v3: Datum, v4: Datum): HeapTupleData {
  let hashValue: number = 0;
  let hashIndex: Index = 0;
  let bucket: dlist_head = null;
  let ct: CatCTup = null;
  // one-time startup overhead for each cache
  ConditionalCatalogCacheInitializeCache(cache);
  const arguments_ = newArray<Datum>(4, 0);
  // Initialize local parameter array
  arguments_[0] = v1;
  arguments_[1] = v2;
  arguments_[2] = v3;
  arguments_[3] = v4;
  // find the hash bucket in which to look for the tuple
  hashValue = CatalogCacheComputeHashValue(cache, nkeys, v1, v2, v3, v4);
  hashIndex = (hashValue & cache.cc_nbuckets - 1 >>> 0) >>> 0;
  // scan the hash bucket until we find a match or exhaust our tuples
  //
  // Note: it's okay to use dlist_foreach here, even though we modify the
  // dlist within the loop, because we don't continue the loop afterwards.
  bucket = dlist_head.at(cache.cc_bucket, hashIndex);
  const iter = new dlist_iter();
  for (iter.end = bucket, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    ct = containerOf(iter.cur, CatCTup, 0);
    if (ct.dead) {
      continue;
    }
    // ignore dead entries
    if (ct.hash_value !== hashValue) {
      continue;
    }
    // quickly skip entry if wrong hash val
    if (!CatalogCacheCompareTuple(cache, nkeys, ct.keys, arguments_)) {
      continue;
    }
    // We found a match in the cache.  Move it to the front of the list
    // for its hashbucket, in order to speed subsequent searches.  (The
    // most frequently accessed elements in any hashbucket will tend to be
    // near the front of the hashbucket's list.)
    dlist_move_head(bucket, ct.cache_elem);
    // If it's a positive entry, bump its refcount and return it. If it's
    // negative, we can report failure to the caller.
    if (!ct.negative) {
      ResourceOwnerEnlarge(CurrentResourceOwner);
      ct.refcount++;
      ResourceOwnerRememberCatCacheRef(CurrentResourceOwner, ct.tuple);
      return ct.tuple;
    } else {
      return null;
    }
  }
  return SearchCatCacheMiss(cache, nkeys, hashValue, hashIndex, v1, v2, v3, v4);
}

/**
 * Search the actual catalogs, rather than the cache.
 *
 * This is kept separate from SearchCatCacheInternal() to keep the fast-path
 * as small as possible.  To avoid that effort being undone by a helpful
 * compiler, try to explicitly forbid inlining.
 */
export function SearchCatCacheMiss(cache: CatCache, nkeys: number, hashValue: number, hashIndex: Index, v1: Datum, v2: Datum, v3: Datum, v4: Datum): HeapTupleData {
  let relation: RelationData = null;
  let scandesc: SysScanDescData = null;
  let ntp: HeapTupleData = null;
  let ct: CatCTup = null;
  let stale: boolean = false;
  const arguments_ = newArray<Datum>(4, 0);
  // Initialize local parameter array
  arguments_[0] = v1;
  arguments_[1] = v2;
  arguments_[2] = v3;
  arguments_[3] = v4;
  // Tuple was not found in cache, so we have to try to retrieve it directly
  // from the relation.  If found, we will add it to the cache; if not
  // found, we will add a negative cache entry instead.
  //
  // NOTE: it is possible for recursive cache lookups to occur while reading
  // the relation --- for example, due to shared-cache-inval messages being
  // processed during table_open().  This is OK.  It's even possible for one
  // of those lookups to find and enter the very same tuple we are trying to
  // fetch here.  If that happens, we will enter a second copy of the tuple
  // into the cache.  The first copy will never be referenced again, and
  // will eventually age out of the cache, so there's no functional problem.
  // This case is rare enough that it's not worth expending extra cycles to
  // detect.
  //
  // Another case, which we *must* handle, is that the tuple could become
  // outdated during CatalogCacheCreateEntry's attempt to detoast it (since
  // AcceptInvalidationMessages can run during TOAST table access).  We do
  // not want to return already-stale catcache entries, so we loop around
  // and do the table scan again if that happens.
  relation = table_open(cache.cc_reloid, AccessShareLock);
  const cur_skey = allocArray(ScanKeyData, 4);
  // Ok, need to make a lookup in the relation, copy the scankey and fill
  // out any per-call fields.
  copyAs(firstOf(cur_skey), "obj", firstOf(cache.cc_skey), "obj", ScanKeyData.$size * nkeys);
  cur_skey[0].sk_argument = v1;
  cur_skey[1].sk_argument = v2;
  cur_skey[2].sk_argument = v3;
  cur_skey[3].sk_argument = v4;
  do {
    scandesc = systable_beginscan(relation, cache.cc_indexoid, IndexScanOK(cache), null, nkeys, firstOf(cur_skey));
    ct = null;
    stale = false;
    while ((ntp = systable_getnext(scandesc)) !== null) {
      ct = CatalogCacheCreateEntry(cache, ntp, null, hashValue, hashIndex);
      // upon failure, we must start the scan over
      if (ct === null) {
        stale = true;
        break;
      }
      // immediately set the refcount to 1
      ResourceOwnerEnlarge(CurrentResourceOwner);
      ct.refcount++;
      ResourceOwnerRememberCatCacheRef(CurrentResourceOwner, ct.tuple);
      break;
      // assume only one match
    }
    systable_endscan(scandesc);
  } while (stale);
  table_close(relation, AccessShareLock);
  // If tuple was not found, we need to build a negative cache entry
  // containing a fake tuple.  The fake tuple has the correct key columns,
  // but nulls everywhere else.
  //
  // In bootstrap mode, we don't build negative entries, because the cache
  // invalidation mechanism isn't alive and can't clear them if the tuple
  // gets created later.  (Bootstrap doesn't do UPDATEs, so it doesn't need
  // cache inval for that.)
  if (ct === null) {
    if (Mode === BootstrapProcessing) {
      return null;
    }
    ct = CatalogCacheCreateEntry(cache, null, arguments_, hashValue, hashIndex);
    // Creating a negative cache entry shouldn't fail
    // We are not returning the negative entry to the caller, so leave its
    // refcount zero.
    return null;
  }
  return ct.tuple;
}

/**
 * ReleaseCatCache
 *
 * Decrement the reference count of a catcache entry (releasing the
 * hold grabbed by a successful SearchCatCache).
 *
 * NOTE: if compiled with -DCATCACHE_FORCE_RELEASE then catcache entries
 * will be freed as soon as their refcount goes to zero.  In combination
 * with aset.c's CLOBBER_FREED_MEMORY option, this provides a good test
 * to catch references to already-released catcache entries.
 */
export function ReleaseCatCache(tuple: HeapTupleData): void {
  ReleaseCatCacheWithOwner(tuple, CurrentResourceOwner);
}

export function ReleaseCatCacheWithOwner(tuple: HeapTupleData, resowner: ResourceOwnerData): void {
  const ct: CatCTup = containerOf(tuple, CatCTup, 64);
  // Safety checks to ensure we were handed a cache entry
  ct.refcount--;
  if (resowner) {
    ResourceOwnerForgetCatCacheRef(resowner, ct.tuple);
  }
  if (ct.dead && ct.refcount === 0 && (ct.c_list === null || ct.c_list.refcount === 0)) {
    CatCacheRemoveCTup(ct.my_cache, ct);
  }
}

/**
 * GetCatCacheHashValue
 *
 *   Compute the hash value for a given set of search keys.
 *
 * The reason for exposing this as part of the API is that the hash value is
 * exposed in cache invalidation operations, so there are places outside the
 * catcache code that need to be able to compute the hash values.
 */
export function GetCatCacheHashValue(cache: CatCache, v1: Datum, v2: Datum, v3: Datum, v4: Datum): number {
  // one-time startup overhead for each cache
  ConditionalCatalogCacheInitializeCache(cache);
  // calculate the hash value
  return CatalogCacheComputeHashValue(cache, cache.cc_nkeys, v1, v2, v3, v4);
}

/**
 * SearchCatCacheList
 *
 *   Generate a list of all tuples matching a partial key (that is,
 *   a key specifying just the first K of the cache's N key columns).
 *
 *   It doesn't make any sense to specify all of the cache's key columns
 *   here: since the key is unique, there could be at most one match, so
 *   you ought to use SearchCatCache() instead.  Hence this function takes
 *   one fewer Datum argument than SearchCatCache() does.
 *
 *   The caller must not modify the list object or the pointed-to tuples,
 *   and must call ReleaseCatCacheList() when done with the list.
 */
export function SearchCatCacheList(cache: CatCache, nkeys: number, v1: Datum, v2: Datum, v3: Datum): CatCList {
  const v4: Datum = 0; // dummy last-column value
  let lHashValue: number = 0;
  let lHashIndex: Index = 0;
  let lbucket: dlist_head = null;
  let cl: CatCList = null;
  let ct: CatCTup = null;
  let ctlist: List = null;
  let ctlist_item: ListCell = null;
  let nmembers: number = 0;
  let ordered: boolean = false;
  let ntp: HeapTupleData = null;
  let oldcxt: MemoryContextData = null;
  let i: number = 0;
  let save_in_progress: CatCInProgress = null;
  // one-time startup overhead for each cache
  ConditionalCatalogCacheInitializeCache(cache);
  const arguments_ = newArray<Datum>(4, 0);
  // Initialize local parameter array
  arguments_[0] = v1;
  arguments_[1] = v2;
  arguments_[2] = v3;
  arguments_[3] = v4;
  // If we haven't previously done a list search in this cache, create the
  // bucket header array; otherwise, consider whether it's time to enlarge
  // it.
  if (cache.cc_lbucket === null) {
    // Arbitrary initial size --- must be a power of 2
    const nbuckets: number = 16;
    cache.cc_lbucket = allocObjs(dlist_head, nbuckets);
    // Don't set cc_nlbuckets if we get OOM allocating cc_lbucket
    cache.cc_nlbuckets = nbuckets;
  } else {
    // If the hash table has become too full, enlarge the buckets array.
    // Quite arbitrarily, we enlarge when fill factor > 2.
    if (cache.cc_nlist > cache.cc_nlbuckets * 2) {
      RehashCatCacheLists(cache);
    }
  }
  // Find the hash bucket in which to look for the CatCList.
  lHashValue = CatalogCacheComputeHashValue(cache, nkeys, v1, v2, v3, v4);
  lHashIndex = (lHashValue & cache.cc_nlbuckets - 1 >>> 0) >>> 0;
  // scan the items until we find a match or exhaust our list
  //
  // Note: it's okay to use dlist_foreach here, even though we modify the
  // dlist within the loop, because we don't continue the loop afterwards.
  lbucket = dlist_head.at(cache.cc_lbucket, lHashIndex);
  const iter = new dlist_iter();
  for (iter.end = lbucket, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    cl = containerOf(iter.cur, CatCList, 0);
    if (cl.dead) {
      continue;
    }
    // ignore dead entries
    if (cl.hash_value !== lHashValue) {
      continue;
    }
    // quickly skip entry if wrong hash val
    // see if the cached list matches our key.
    if (cl.nkeys !== nkeys) {
      continue;
    }
    if (!CatalogCacheCompareTuple(cache, nkeys, cl.keys, arguments_)) {
      continue;
    }
    // We found a matching list.  Move the list to the front of the list
    // for its hashbucket, so as to speed subsequent searches.  (We do not
    // move the members to the fronts of their hashbucket lists, however,
    // since there's no point in that unless they are searched for
    // individually.)
    dlist_move_head(lbucket, cl.cache_elem);
    // Bump the list's refcount and return it
    ResourceOwnerEnlarge(CurrentResourceOwner);
    cl.refcount++;
    ResourceOwnerRememberCatCacheListRef(CurrentResourceOwner, cl);
    return cl;
  }
  // List was not found in cache, so we have to build it by reading the
  // relation.  For each matching tuple found in the relation, use an
  // existing cache entry if possible, else build a new one.
  //
  // We have to bump the member refcounts temporarily to ensure they won't
  // get dropped from the cache while loading other members. We use a PG_TRY
  // block to ensure we can undo those refcounts if we get an error before
  // we finish constructing the CatCList.  ctlist must be valid throughout
  // the PG_TRY block.
  ctlist = null;
  // Cache invalidation can happen while we're building the list.
  // CatalogCacheCreateEntry() handles concurrent invalidation of individual
  // tuples, but it's also possible that a new entry is concurrently added
  // that should be part of the list we're building.  Register an
  // "in-progress" entry that will receive the invalidation, until we have
  // built the final list entry.
  save_in_progress = catcache_in_progress_stack;
  const in_progress_ent = new CatCInProgress();
  in_progress_ent.next = catcache_in_progress_stack;
  in_progress_ent.cache = cache;
  in_progress_ent.hash_value = lHashValue;
  in_progress_ent.list = true;
  in_progress_ent.dead = false;
  catcache_in_progress_stack = in_progress_ent;
  const $ctx1 = tryStart();
  try {
    {
      let relation: RelationData = null;
      let scandesc: SysScanDescData = null;
      let first_iter: boolean = true;
      relation = table_open(cache.cc_reloid, AccessShareLock);
      const cur_skey = allocArray(ScanKeyData, 4);
      // Ok, need to make a lookup in the relation, copy the scankey and
      // fill out any per-call fields.
      copyAs(firstOf(cur_skey), "obj", firstOf(cache.cc_skey), "obj", ScanKeyData.$size * cache.cc_nkeys);
      cur_skey[0].sk_argument = v1;
      cur_skey[1].sk_argument = v2;
      cur_skey[2].sk_argument = v3;
      cur_skey[3].sk_argument = v4;
      // Scan the table for matching entries.  If an invalidation arrives
      // mid-build, we will loop back here to retry.
      do {
        // If we are retrying, release refcounts on any items created on
        // the previous iteration.  We dare not try to free them if
        // they're now unreferenced, since an error while doing that would
        // result in the PG_CATCH below doing extra refcount decrements.
        // Besides, we'll likely re-adopt those items in the next
        // iteration, so it's not worth complicating matters to try to get
        // rid of them.
        for (let ctlist_item__state = { l: ctlist, i: 0 } as ForEachState; ctlist_item__state.l !== null && ctlist_item__state.i < ctlist_item__state.l.length ? (ctlist_item = ListCell.at(ctlist_item__state.l.elements, ctlist_item__state.i), 1) : (ctlist_item = null, 0); ctlist_item__state.i++) {
          ct = ctlist_item.ptr_value;
          ct.refcount--;
        }
        // Reset ctlist in preparation for new try
        ctlist = null;
        in_progress_ent.dead = false;
        scandesc = systable_beginscan(relation, cache.cc_indexoid, IndexScanOK(cache), null, nkeys, firstOf(cur_skey));
        // The list will be ordered iff we are doing an index scan
        ordered = scandesc.irel !== null;
        // Injection point to help testing the recursive invalidation case
        if (first_iter) {
          if (testing) {
            InjectionPointRun($("catcache-list-miss-systable-scan-started"), null);
          }
          first_iter = false;
        }
        while ((ntp = systable_getnext(scandesc)) !== null && !in_progress_ent.dead) {
          let hashValue: number = 0;
          let hashIndex: Index = 0;
          let found: boolean = false;
          let bucket: dlist_head = null;
          // See if there's an entry for this tuple already.
          ct = null;
          hashValue = CatalogCacheComputeTupleHashValue(cache, cache.cc_nkeys, ntp);
          hashIndex = (hashValue & cache.cc_nbuckets - 1 >>> 0) >>> 0;
          bucket = dlist_head.at(cache.cc_bucket, hashIndex);
          for (iter.end = bucket, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
            ct = containerOf(iter.cur, CatCTup, 0);
            if (ct.dead || ct.negative) {
              continue;
            }
            // ignore dead and negative entries
            if (ct.hash_value !== hashValue) {
              continue;
            }
            // quickly skip entry if wrong hash val
            if (!ItemPointerEquals(ct.tuple.t_self, ntp.t_self)) {
              continue;
            }
            // not same tuple
            // Found a match, but can't use it if it belongs to
            // another list already
            if (ct.c_list) {
              continue;
            }
            found = true;
            break;
            // A-OK
          }
          if (!found) {
            // We didn't find a usable entry, so make a new one
            ct = CatalogCacheCreateEntry(cache, ntp, null, hashValue, hashIndex);
            // upon failure, we must start the scan over
            if (ct === null) {
              in_progress_ent.dead = true;
              break;
            }
          }
          // Careful here: add entry to ctlist, then bump its refcount
          // This way leaves state correct if lappend runs out of memory
          ctlist = lappend(ctlist, ct);
          ct.refcount++;
        }
        systable_endscan(scandesc);
      } while (in_progress_ent.dead);
      table_close(relation, AccessShareLock);
      // Make sure the resource owner has room to remember this entry.
      ResourceOwnerEnlarge(CurrentResourceOwner);
      // Now we can build the CatCList entry.
      oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
      nmembers = list_length(ctlist);
      cl = allocOf(CatCList, 80 /* members */ + nmembers * 8);
      // Extract key values
      CatCacheCopyKeys(cache.cc_tupdesc, nkeys, cache.cc_keyno, arguments_, cl.keys);
      MemoryContextSwitchTo(oldcxt);
      // We are now past the last thing that could trigger an elog before we
      // have finished building the CatCList and remembering it in the
      // resource owner.  So it's OK to fall out of the PG_TRY, and indeed
      // we'd better do so before we start marking the members as belonging
      // to the list.
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      catcache_in_progress_stack = save_in_progress;
      for (let ctlist_item__state = { l: ctlist, i: 0 } as ForEachState; ctlist_item__state.l !== null && ctlist_item__state.i < ctlist_item__state.l.length ? (ctlist_item = ListCell.at(ctlist_item__state.l.elements, ctlist_item__state.i), 1) : (ctlist_item = null, 0); ctlist_item__state.i++) {
        ct = ctlist_item.ptr_value;
        ct.refcount--;
        if (ct.dead && ct.refcount === 0 && (ct.c_list === null || ct.c_list.refcount === 0)) {
          CatCacheRemoveCTup(cache, ct);
        }
      }
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  catcache_in_progress_stack = save_in_progress;
  cl.cl_magic = CL_MAGIC;
  cl.my_cache = cache;
  cl.refcount = 0; // for the moment
  cl.dead = false;
  cl.ordered = ordered;
  cl.nkeys = toInt16(nkeys);
  cl.hash_value = lHashValue;
  cl.n_members = nmembers;
  i = 0;
  for (let ctlist_item__state = { l: ctlist, i: 0 } as ForEachState; ctlist_item__state.l !== null && ctlist_item__state.i < ctlist_item__state.l.length ? (ctlist_item = ListCell.at(ctlist_item__state.l.elements, ctlist_item__state.i), 1) : (ctlist_item = null, 0); ctlist_item__state.i++) {
    cl.members[i++] = ct = ctlist_item.ptr_value;
    ct.c_list = cl;
    // release the temporary refcount on the member
    ct.refcount--;
    // mark list dead if any members already dead
    if (ct.dead) {
      cl.dead = true;
    }
  }
  // Add the CatCList to the appropriate bucket, and count it.
  dlist_push_head(lbucket, cl.cache_elem);
  cache.cc_nlist++;
  // Finally, bump the list's refcount and return it
  cl.refcount++;
  ResourceOwnerRememberCatCacheListRef(CurrentResourceOwner, cl);
  return cl;
}

/**
 * ReleaseCatCacheList
 *
 * Decrement the reference count of a catcache list.
 */
export function ReleaseCatCacheList(list: CatCList): void {
  ReleaseCatCacheListWithOwner(list, CurrentResourceOwner);
}

export function ReleaseCatCacheListWithOwner(list: CatCList, resowner: ResourceOwnerData): void {
  // Safety checks to ensure we were handed a cache entry
  list.refcount--;
  if (resowner) {
    ResourceOwnerForgetCatCacheListRef(resowner, list);
  }
  if (list.dead && list.refcount === 0) {
    CatCacheRemoveCList(list.my_cache, list);
  }
}

/**
 * CatalogCacheCreateEntry
 *   Create a new CatCTup entry, copying the given HeapTuple and other
 *   supplied data into it.  The new entry initially has refcount 0.
 *
 * To create a normal cache entry, ntp must be the HeapTuple just fetched
 * from scandesc, and "arguments" is not used.  To create a negative cache
 * entry, pass NULL for ntp; then "arguments" is the cache keys to use.
 * In either case, hashValue/hashIndex are the hash values computed from
 * the cache keys.
 *
 * Returns NULL if we attempt to detoast the tuple and observe that it
 * became stale.  (This cannot happen for a negative entry.)  Caller must
 * retry the tuple lookup in that case.
 */
export function CatalogCacheCreateEntry(cache: CatCache, ntp: HeapTupleData, arguments_: Arr<Datum>, hashValue: number, hashIndex: Index): CatCTup {
  let ct: CatCTup = null;
  let oldcxt: MemoryContextData = null;
  if (ntp) {
    let i: number = 0;
    let dtp: HeapTupleData = null;
    // The invalidation of the in-progress entry essentially never happens
    // during our regression tests, and there's no easy way to force it to
    // fail for testing purposes.  To ensure we have test coverage for the
    // retry paths in our callers, make debug builds randomly fail about
    // 0.1% of the times through this code path, even when there's no
    // toasted fields.
    // If there are any out-of-line toasted fields in the tuple, expand
    // them in-line.  This saves cycles during later use of the catcache
    // entry, and also protects us against the possibility of the toast
    // tuples being freed before we attempt to fetch them, in case of
    // something using a slightly stale catcache entry.
    if (HeapTupleHasExternal(ntp)) {
      let save_in_progress: CatCInProgress = null;
      // The tuple could become stale while we are doing toast table
      // access (since AcceptInvalidationMessages can run then).  The
      // invalidation will mark our in-progress entry as dead.
      save_in_progress = catcache_in_progress_stack;
      const in_progress_ent = new CatCInProgress();
      in_progress_ent.next = catcache_in_progress_stack;
      in_progress_ent.cache = cache;
      in_progress_ent.hash_value = hashValue;
      in_progress_ent.list = false;
      in_progress_ent.dead = false;
      catcache_in_progress_stack = in_progress_ent;
      const $ctx1 = tryStart();
      try {
        {
          dtp = toast_flatten_tuple(ntp, cache.cc_tupdesc);
        }
      } finally {
        finallyError($ctx1);
        {
          catcache_in_progress_stack = save_in_progress;
        }
      }
      if (in_progress_ent.dead) {
        heap_freetuple(dtp);
        return null;
      }
    } else {
      dtp = ntp;
    }
    // Allocate memory for CatCTup and the cached tuple in one go
    ct = allocOf(CatCTup, 104 + dtp.t_len);
    ct.tuple.t_len = dtp.t_len;
    setPlain(ct.tuple.t_self, dtp.t_self, 6);
    ct.tuple.t_tableOid = dtp.t_tableOid;
    ct.tuple.t_data = HeapTupleHeaderData.from(rawOf(ct), 104);
    // copy tuple contents
    memcpy(ct.tuple.t_data, dtp.t_data, dtp.t_len);
    if (dtp !== ntp) {
      heap_freetuple(dtp);
    }
    // extract keys - they'll point into the tuple if not by-value
    for (i = 0; i < cache.cc_nkeys; i++) {
      let atp: Datum = 0;
      const isnull = [false];
      atp = heap_getattr(ct.tuple, cache.cc_keyno[i], cache.cc_tupdesc, isnull);
      ct.keys[i] = atp;
    }
  } else {
    // Set up keys for a negative cache entry
    oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
    ct = new CatCTup();
    // Store keys - they'll point into separately allocated memory if not
    // by-value.
    CatCacheCopyKeys(cache.cc_tupdesc, cache.cc_nkeys, cache.cc_keyno, arguments_, ct.keys);
    MemoryContextSwitchTo(oldcxt);
  }
  // Finish initializing the CatCTup header, and add it to the cache's
  // linked list and counts.
  ct.ct_magic = CT_MAGIC;
  ct.my_cache = cache;
  ct.c_list = null;
  ct.refcount = 0; // for the moment
  ct.dead = false;
  ct.negative = ntp === null;
  ct.hash_value = hashValue;
  dlist_push_head(dlist_head.at(cache.cc_bucket, hashIndex), ct.cache_elem);
  cache.cc_ntup++;
  CacheHdr.ch_ntup++;
  // If the hash table has become too full, enlarge the buckets array. Quite
  // arbitrarily, we enlarge when fill factor > 2.
  if (cache.cc_ntup > cache.cc_nbuckets * 2) {
    RehashCatCache(cache);
  }
  return ct;
}

/** Helper routine that frees keys stored in the keys array. */
export function CatCacheFreeKeys(tupdesc: TupleDescData, nkeys: number, attnos: Arr<number>, keys: Arr<Datum>): void {
  let i: number = 0;
  for (i = 0; i < nkeys; i++) {
    const attnum: number = attnos[i];
    // system attribute are not supported in caches
    if (!TupleDescCompactAttr(tupdesc, attnum - 1).attbyval) {
      pfree(DatumGetPointer(keys[i]));
    }
  }
}

/**
 * Helper routine that copies the keys in the srckeys array into the dstkeys
 * one, guaranteeing that the datums are fully allocated in the current memory
 * context.
 */
export function CatCacheCopyKeys(tupdesc: TupleDescData, nkeys: number, attnos: Arr<number>, srckeys: Arr<Datum>, dstkeys: Arr<Datum>): void {
  let i: number = 0;
  // XXX: memory and lookup performance could possibly be improved by
  // storing all keys in one allocation.
  for (i = 0; i < nkeys; i++) {
    const attnum: number = attnos[i];
    const att: FormData_pg_attribute = TupleDescAttr(tupdesc, attnum - 1);
    let src: Datum = srckeys[i];
    // Must be careful in case the caller passed a C string where a NAME
    // is wanted: convert the given argument to a correctly padded NAME.
    // Otherwise the memcpy() done by datumCopy() could fall off the end
    // of memory.
    if (att.atttypid === NAMEOID) {
      const srcname = NameData.alloc();
      namestrcpy(srcname, DatumGetCString(src));
      src = NameGetDatum(srcname);
    }
    dstkeys[i] = datumCopy(src, att.attbyval, att.attlen);
  }
}

/**
 * PrepareToInvalidateCacheTuple()
 *
 * This is part of a rather subtle chain of events, so pay attention:
 *
 * When a tuple is inserted or deleted, it cannot be flushed from the
 * catcaches immediately, for reasons explained at the top of cache/inval.c.
 * Instead we have to add entry(s) for the tuple to a list of pending tuple
 * invalidations that will be done at the end of the command or transaction.
 *
 * The lists of tuples that need to be flushed are kept by inval.c.  This
 * routine is a helper routine for inval.c.  Given a tuple belonging to
 * the specified relation, find all catcaches it could be in, compute the
 * correct hash value for each such catcache, and call the specified
 * function to record the cache id and hash value in inval.c's lists.
 * SysCacheInvalidate will be called later, if appropriate,
 * using the recorded information.
 *
 * For an insert or delete, tuple is the target tuple and newtuple is NULL.
 * For an update, we are called just once, with tuple being the old tuple
 * version and newtuple the new version.  We should make two list entries
 * if the tuple's hash value changed, but only one if it didn't.
 *
 * Note that it is irrelevant whether the given tuple is actually loaded
 * into the catcache at the moment.  Even if it's not there now, it might
 * be by the end of the command, or there might be a matching negative entry
 * to flush --- or other backends' caches might have such entries --- so
 * we have to make list entries to flush it later.
 *
 * Also note that it's not an error if there are no catcaches for the
 * specified relation.  inval.c doesn't know exactly which rels have
 * catcaches --- it will call this routine for any tuple that's in a
 * system relation.
 */
export function PrepareToInvalidateCacheTuple(relation: RelationData, tuple: HeapTupleData, newtuple: HeapTupleData, function_: (a0: number, a1: number, a2: Oid, a3: any) => void, context: any): void {
  let reloid: Oid = 0;
  // sanity checks
  reloid = relation.rd_id;
  const iter = new slist_iter();
  // for each cache
  //    if the cache contains tuples from the specified relation
  //      compute the tuple's hash value(s) in this cache,
  //      and call the passed function to register the information.
  for (iter.cur = CacheHdr.ch_caches.next; iter.cur !== null; iter.cur = iter.cur.next) {
    const ccp: CatCache = containerOf(iter.cur, CatCache, 152);
    let hashvalue: number = 0;
    let dbid: Oid = 0;
    if (ccp.cc_reloid !== reloid) {
      continue;
    }
    // Just in case cache hasn't finished initialization yet...
    ConditionalCatalogCacheInitializeCache(ccp);
    hashvalue = CatalogCacheComputeTupleHashValue(ccp, ccp.cc_nkeys, tuple);
    dbid = ccp.cc_relisshared ? 0 : MyDatabaseId;
    function_(ccp.id, hashvalue, dbid, context);
    if (newtuple) {
      let newhashvalue: number = 0;
      newhashvalue = CatalogCacheComputeTupleHashValue(ccp, ccp.cc_nkeys, newtuple);
      if (newhashvalue !== hashvalue) {
        function_(ccp.id, newhashvalue, dbid, context);
      }
    }
  }
}

/** ResourceOwner callbacks */
export function ResOwnerReleaseCatCache(res: Datum): void {
  ReleaseCatCacheWithOwner(DatumGetPointer(res), null);
}

export function ResOwnerPrintCatCache(res: Datum): Ptr {
  const tuple: HeapTupleData = DatumGetPointer(res);
  const ct: CatCTup = containerOf(tuple, CatCTup, 64);
  // Safety check to ensure we were handed a cache entry
  return psprintf("cache %s (%d), tuple %u/%u has count %d", ct.my_cache.cc_relname, ct.my_cache.id, ItemPointerGetBlockNumber(tuple.t_self), ItemPointerGetOffsetNumber(tuple.t_self), ct.refcount);
}

export function ResOwnerReleaseCatCacheList(res: Datum): void {
  ReleaseCatCacheListWithOwner(DatumGetPointer(res), null);
}

export function ResOwnerPrintCatCacheList(res: Datum): Ptr {
  const list: CatCList = DatumGetPointer(res);
  return psprintf("cache %s (%d), list %p has count %d", list.my_cache.cc_relname, list.my_cache.id, list, list.refcount);
}
