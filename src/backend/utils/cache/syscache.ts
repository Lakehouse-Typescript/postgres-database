// syscache.c
//   System cache management routines
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/cache/syscache.c
//
// NOTES
//   These routines allow the parser/planner/executor to perform
//   rapid lookups on the contents of the system catalogs.
//
//   see utils/syscache.h for a list of the cache IDs
import { heap_copytuple } from '../../access/common/heaptuple.ts';
import { LockAcquire, LockRelease } from '../../storage/lmgr/lock.ts';
import { ItemPointerEquals } from '../../storage/page/itemptr.ts';
import { CatCacheInvalidate, GetCatCacheHashValue, InitCatCache, InitCatCachePhase2, ReleaseCatCache, SearchCatCache, SearchCatCache1, SearchCatCache2, SearchCatCache3, SearchCatCache4, SearchCatCacheList } from './catcache.ts';
import { AcceptInvalidationMessages } from './inval.ts';
import { get_rel_name } from './lsyscache.ts';
import { MyDatabaseId } from '../init/globals.ts';
import { GETSTRUCT, heap_getattr } from '../../../include/access/htup_details.inline.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import { DbRoleSettingRelationId } from '../../../include/catalog/pg_db_role_setting_d.ts';
import { DependRelationId } from '../../../include/catalog/pg_depend_d.ts';
import { DescriptionRelationId } from '../../../include/catalog/pg_description_d.ts';
import { SecLabelRelationId } from '../../../include/catalog/pg_seclabel_d.ts';
import { SharedDependRelationId } from '../../../include/catalog/pg_shdepend_d.ts';
import { SharedDescriptionRelationId } from '../../../include/catalog/pg_shdescription_d.ts';
import { SharedSecLabelRelationId } from '../../../include/catalog/pg_shseclabel_d.ts';
import { ATTNAME, ATTNUM, SysCacheSize } from '../../../include/catalog/syscache_ids.ts';
import { cacheinfo } from '../../../include/catalog/syscache_info.inline.ts';
import { pg_cmp_u32 } from '../../../include/common/int.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber, ItemPointerIsValid, ItemPointerSetInvalid } from '../../../include/storage/itemptr.inline.ts';
import { InplaceUpdateTupleLock } from '../../../include/storage/lockdefs.ts';
import { LOCKTAG, LOCKTAG_TUPLE } from '../../../include/storage/locktag.ts';
import { Arr, Datum, Ptr, asArr, newArray, numbers, setPlain, typed } from '../../../runtime/c.ts';
import { CStringGetDatum, DatumGetObjectId, Int16GetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { pg_qsort, qunique } from '../../../runtime/sort.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysCacheIdentifier } from '../../../include/catalog/syscache_ids.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { CatCList, CatCache } from '../../../include/utils/catcache.ts';

/** For error reports. */
const $c = 'syscache.c';

// Adding system caches:
//
// There must be a unique index underlying each syscache (ie, an index
// whose key is the same as that of the cache).  If there is not one
// already, add the definition for it to include/catalog/pg_*.h using
// DECLARE_UNIQUE_INDEX.
// (Adding an index requires a catversion.h update, while simply
// adding/deleting caches only requires a recompile.)
//
// Add a MAKE_SYSCACHE call to the same pg_*.h file specifying the name of
// your cache, the underlying index, and the initial number of hash buckets.
//
// The number of hash buckets must be a power of 2.  It's reasonable to
// set this to the number of entries that might be in the particular cache
// in a medium-size database.
//
// Finally, any place your relation gets heap_insert() or
// heap_update() calls, use CatalogTupleInsert() or CatalogTupleUpdate()
// instead, which also update indexes.  The heap_* calls do not do that.
// struct cachedesc: information defining a single syscache
// OID of the relation being cached
// OID of index relation for this cache
// # of keys needed for cache lookup
// attribute numbers of key attrs
// number of hash buckets for this cache
// Macro to provide nkeys and key array with convenient syntax.
export const SysCache: Arr<CatCache> = newArray(85, null);

export let CacheInitialized: boolean = false;
export function set_CacheInitialized(v: boolean): boolean { return (CacheInitialized = v); }

// Sorted array of OIDs of tables that have caches on them
export const SysCacheRelationOid: Arr<Oid> = numbers(Uint32Array, 85);

export let SysCacheRelationOidSize: number = 0;
export function set_SysCacheRelationOidSize(v: number): number { return (SysCacheRelationOidSize = v); }

// Sorted array of OIDs of tables and indexes used by caches
export const SysCacheSupportingRelOid: Arr<Oid> = numbers(Uint32Array, 170);

export let SysCacheSupportingRelOidSize: number = 0;
export function set_SysCacheSupportingRelOidSize(v: number): number { return (SysCacheSupportingRelOidSize = v); }

/**
 * InitCatalogCache - initialize the caches
 *
 * Note that no database access is done here; we only allocate memory
 * and initialize the cache structure.  Interrogation of the database
 * to complete initialization of a cache happens upon first use
 * of that cache.
 */
export function InitCatalogCache(): void {
  let cacheId: SysCacheIdentifier = 0;
  SysCacheRelationOidSize = SysCacheSupportingRelOidSize = 0;
  for (cacheId = 0; (cacheId | 0) < SysCacheSize; cacheId++) {
    // Assert that every enumeration value defined in syscache.h has been
    // populated in the cacheinfo array.
    // .nbuckets and .key[] are checked by InitCatCache()
    SysCache[cacheId] = InitCatCache(cacheId | 0, cacheinfo[cacheId].reloid, cacheinfo[cacheId].indoid, cacheinfo[cacheId].nkeys, cacheinfo[cacheId].key, cacheinfo[cacheId].nbuckets);
    if (SysCache[cacheId] === null) {
      throw elog(21, $c, 136, 'InitCatalogCache')("could not initialize cache %u (%d)", cacheinfo[cacheId].reloid, cacheId | 0);
    }
    // Accumulate data for OID lists, too
    SysCacheRelationOid[SysCacheRelationOidSize++] = cacheinfo[cacheId].reloid;
    SysCacheSupportingRelOid[SysCacheSupportingRelOidSize++] = cacheinfo[cacheId].reloid;
    SysCacheSupportingRelOid[SysCacheSupportingRelOidSize++] = cacheinfo[cacheId].indoid;
    // see comments for RelationInvalidatesSnapshotsOnly
  }
  // Sort and de-dup OID arrays, so we can use binary search.
  pg_qsort(typed(SysCacheRelationOid, "u32"), SysCacheRelationOidSize, 4, oid_compare);
  SysCacheRelationOidSize = qunique(typed(SysCacheRelationOid, "u32"), SysCacheRelationOidSize, 4, oid_compare) | 0;
  pg_qsort(typed(SysCacheSupportingRelOid, "u32"), SysCacheSupportingRelOidSize, 4, oid_compare);
  SysCacheSupportingRelOidSize = qunique(typed(SysCacheSupportingRelOid, "u32"), SysCacheSupportingRelOidSize, 4, oid_compare) | 0;
  CacheInitialized = true;
}

/**
 * InitCatalogCachePhase2 - finish initializing the caches
 *
 * Finish initializing all the caches, including necessary database
 * access.
 *
 * This is *not* essential; normally we allow syscaches to be initialized
 * on first use.  However, it is useful as a mechanism to preload the
 * relcache with entries for the most-commonly-used system catalogs.
 * Therefore, we invoke this routine when we need to write a new relcache
 * init file.
 */
export function InitCatalogCachePhase2(): void {
  let cacheId: SysCacheIdentifier = 0;
  for (cacheId = 0; (cacheId | 0) < SysCacheSize; cacheId++) {
    InitCatCachePhase2(SysCache[cacheId], true);
  }
}

/**
 * SearchSysCache
 *
 * A layer on top of SearchCatCache that does the initialization and
 * key-setting for you.
 *
 * Returns the cache copy of the tuple if one is found, NULL if not.
 * The tuple is the 'cache' copy and must NOT be modified!
 *
 * When the caller is done using the tuple, call ReleaseSysCache()
 * to release the reference count grabbed by SearchSysCache().  If this
 * is not done, the tuple will remain locked in cache until end of
 * transaction, which is tolerable but not desirable.
 *
 * CAUTION: The tuple that is returned must NOT be freed by the caller!
 */
export function SearchSysCache(cacheId: SysCacheIdentifier, key1: Datum, key2: Datum, key3: Datum, key4: Datum): HeapTupleData {
  return SearchCatCache(SysCache[cacheId], key1, key2, key3, key4);
}

export function SearchSysCache1(cacheId: SysCacheIdentifier, key1: Datum): HeapTupleData {
  return SearchCatCache1(SysCache[cacheId], key1);
}

export function SearchSysCache2(cacheId: SysCacheIdentifier, key1: Datum, key2: Datum): HeapTupleData {
  return SearchCatCache2(SysCache[cacheId], key1, key2);
}

export function SearchSysCache3(cacheId: SysCacheIdentifier, key1: Datum, key2: Datum, key3: Datum): HeapTupleData {
  return SearchCatCache3(SysCache[cacheId], key1, key2, key3);
}

export function SearchSysCache4(cacheId: SysCacheIdentifier, key1: Datum, key2: Datum, key3: Datum, key4: Datum): HeapTupleData {
  return SearchCatCache4(SysCache[cacheId], key1, key2, key3, key4);
}

/**
 * ReleaseSysCache
 *   Release previously grabbed reference count on a tuple
 */
export function ReleaseSysCache(tuple: HeapTupleData): void {
  ReleaseCatCache(tuple);
}

/**
 * SearchSysCacheLocked1
 *
 * Combine SearchSysCache1() with acquiring a LOCKTAG_TUPLE at mode
 * InplaceUpdateTupleLock.  This is a tool for complying with the
 * README.tuplock section "Locking to write inplace-updated tables".  After
 * the caller's heap_update(), it should UnlockTuple(InplaceUpdateTupleLock)
 * and ReleaseSysCache().
 *
 * The returned tuple may be the subject of an uncommitted update, so this
 * doesn't prevent the "tuple concurrently updated" error.
 */
export function SearchSysCacheLocked1(cacheId: SysCacheIdentifier, key1: Datum): HeapTupleData {
  const cache: CatCache = SysCache[cacheId];
  let tid = ItemPointerData.alloc();
  // Since inplace updates may happen just before our LockTuple(), we must
  // return content acquired after LockTuple() of the TID we return.  If we
  // just fetched twice instead of looping, the following sequence would
  // defeat our locking:
  //
  // GRANT:   SearchSysCache1() = TID (1,5)
  // GRANT:   LockTuple(pg_class, (1,5))
  // [no more inplace update of (1,5) until we release the lock]
  // CLUSTER: SearchSysCache1() = TID (1,5)
  // CLUSTER: heap_update() = TID (1,8)
  // CLUSTER: COMMIT
  // GRANT:   SearchSysCache1() = TID (1,8)
  // GRANT:   return (1,8) from SearchSysCacheLocked1()
  // VACUUM:  SearchSysCache1() = TID (1,8)
  // VACUUM:  LockTuple(pg_class, (1,8))  # two TIDs now locked for one rel
  // VACUUM:  inplace update
  // GRANT:   heap_update() = (1,9)  # lose inplace update
  //
  // In the happy case, this takes two fetches, one to determine the TID to
  // lock and another to get the content and confirm the TID didn't change.
  //
  // This is valid even if the row gets updated to a new TID, the old TID
  // becomes LP_UNUSED, and the row gets updated back to its old TID.  We'd
  // still hold the right LOCKTAG_TUPLE and a copy of the row captured after
  // the LOCKTAG_TUPLE.
  ItemPointerSetInvalid(tid);
  const tag = LOCKTAG.alloc();
  for (;;) {
    let tuple: HeapTupleData = null;
    const lockmode: LOCKMODE = InplaceUpdateTupleLock;
    tuple = SearchSysCache1(cacheId, key1);
    if (ItemPointerIsValid(tid)) {
      if (tuple === null) {
        LockRelease(tag, lockmode, false);
        return tuple;
      }
      if (ItemPointerEquals(tid, tuple.t_self)) {
        return tuple;
      }
      LockRelease(tag, lockmode, false);
    } else if (tuple === null) {
      return tuple;
    }
    setPlain(tid, tuple.t_self, 6);
    ReleaseSysCache(tuple);
    // Do like LockTuple(rel, &tid, lockmode).  While cc_relisshared won't
    // change from one iteration to another, it may have been a temporary
    // "false" until our first SearchSysCache1().
    tag.locktag_field1 = cache.cc_relisshared ? 0 : MyDatabaseId, tag.locktag_field2 = cache.cc_reloid, tag.locktag_field3 = ItemPointerGetBlockNumber(tid), tag.locktag_field4 = ItemPointerGetOffsetNumber(tid), tag.locktag_type = LOCKTAG_TUPLE, tag.locktag_lockmethodid = 1;
    LockAcquire(tag, lockmode, false, false);
    // If an inplace update just finished, ensure we process the syscache
    // inval.
    //
    // If a heap_update() call just released its LOCKTAG_TUPLE, we'll
    // probably find the old tuple and reach "tuple concurrently updated".
    // If that heap_update() aborts, our LOCKTAG_TUPLE blocks inplace
    // updates while our caller works.
    AcceptInvalidationMessages();
  }
}

/**
 * SearchSysCacheCopy
 *
 * A convenience routine that does SearchSysCache and (if successful)
 * returns a modifiable copy of the syscache entry.  The original
 * syscache entry is released before returning.  The caller should
 * heap_freetuple() the result when done with it.
 */
export function SearchSysCacheCopy(cacheId: SysCacheIdentifier, key1: Datum, key2: Datum, key3: Datum, key4: Datum): HeapTupleData {
  let tuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  tuple = SearchSysCache(cacheId, key1, key2, key3, key4);
  if (tuple === null) {
    return tuple;
  }
  newtuple = heap_copytuple(tuple);
  ReleaseSysCache(tuple);
  return newtuple;
}

/**
 * SearchSysCacheLockedCopy1
 *
 * Meld SearchSysCacheLocked1 with SearchSysCacheCopy().  After the
 * caller's heap_update(), it should UnlockTuple(InplaceUpdateTupleLock) and
 * heap_freetuple().
 */
export function SearchSysCacheLockedCopy1(cacheId: SysCacheIdentifier, key1: Datum): HeapTupleData {
  let tuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  tuple = SearchSysCacheLocked1(cacheId, key1);
  if (tuple === null) {
    return tuple;
  }
  newtuple = heap_copytuple(tuple);
  ReleaseSysCache(tuple);
  return newtuple;
}

/**
 * SearchSysCacheExists
 *
 * A convenience routine that just probes to see if a tuple can be found.
 * No lock is retained on the syscache entry.
 */
export function SearchSysCacheExists(cacheId: SysCacheIdentifier, key1: Datum, key2: Datum, key3: Datum, key4: Datum): boolean {
  let tuple: HeapTupleData = null;
  tuple = SearchSysCache(cacheId, key1, key2, key3, key4);
  if (tuple === null) {
    return false;
  }
  ReleaseSysCache(tuple);
  return true;
}

/**
 * GetSysCacheOid
 *
 * A convenience routine that does SearchSysCache and returns the OID in the
 * oidcol column of the found tuple, or InvalidOid if no tuple could be found.
 * No lock is retained on the syscache entry.
 */
export function GetSysCacheOid(cacheId: SysCacheIdentifier, oidcol: AttrNumber, key1: Datum, key2: Datum, key3: Datum, key4: Datum): Oid {
  let tuple: HeapTupleData = null;
  const isNull = [false];
  let result: Oid = 0;
  tuple = SearchSysCache(cacheId, key1, key2, key3, key4);
  if (tuple === null) {
    return InvalidOid;
  }
  result = DatumGetObjectId(heap_getattr(tuple, oidcol, SysCache[cacheId].cc_tupdesc, isNull)); // columns used as oids should never be NULL
  ReleaseSysCache(tuple);
  return result;
}

/**
 * SearchSysCacheAttName
 *
 * This routine is equivalent to SearchSysCache on the ATTNAME cache,
 * except that it will return NULL if the found attribute is marked
 * attisdropped.  This is convenient for callers that want to act as
 * though dropped attributes don't exist.
 */
export function SearchSysCacheAttName(relid: Oid, attname: Ptr): HeapTupleData {
  let tuple: HeapTupleData = null;
  tuple = SearchSysCache2(ATTNAME, ObjectIdGetDatum(relid), CStringGetDatum(attname));
  if (tuple === null) {
    return null;
  }
  if (FormData_pg_attribute.of(GETSTRUCT(tuple)).attisdropped) {
    ReleaseSysCache(tuple);
    return null;
  }
  return tuple;
}

/**
 * SearchSysCacheCopyAttName
 *
 * As above, an attisdropped-aware version of SearchSysCacheCopy.
 */
export function SearchSysCacheCopyAttName(relid: Oid, attname: Ptr): HeapTupleData {
  let tuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  tuple = SearchSysCacheAttName(relid, attname);
  if (tuple === null) {
    return tuple;
  }
  newtuple = heap_copytuple(tuple);
  ReleaseSysCache(tuple);
  return newtuple;
}

/**
 * SearchSysCacheExistsAttName
 *
 * As above, an attisdropped-aware version of SearchSysCacheExists.
 */
export function SearchSysCacheExistsAttName(relid: Oid, attname: Ptr): boolean {
  let tuple: HeapTupleData = null;
  tuple = SearchSysCacheAttName(relid, attname);
  if (tuple === null) {
    return false;
  }
  ReleaseSysCache(tuple);
  return true;
}

/**
 * SearchSysCacheAttNum
 *
 * This routine is equivalent to SearchSysCache on the ATTNUM cache,
 * except that it will return NULL if the found attribute is marked
 * attisdropped.  This is convenient for callers that want to act as
 * though dropped attributes don't exist.
 */
export function SearchSysCacheAttNum(relid: Oid, attnum: number): HeapTupleData {
  let tuple: HeapTupleData = null;
  tuple = SearchSysCache2(ATTNUM, ObjectIdGetDatum(relid), Int16GetDatum(attnum));
  if (tuple === null) {
    return null;
  }
  if (FormData_pg_attribute.of(GETSTRUCT(tuple)).attisdropped) {
    ReleaseSysCache(tuple);
    return null;
  }
  return tuple;
}

/**
 * SearchSysCacheCopyAttNum
 *
 * As above, an attisdropped-aware version of SearchSysCacheCopy.
 */
export function SearchSysCacheCopyAttNum(relid: Oid, attnum: number): HeapTupleData {
  let tuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  tuple = SearchSysCacheAttNum(relid, attnum);
  if (tuple === null) {
    return null;
  }
  newtuple = heap_copytuple(tuple);
  ReleaseSysCache(tuple);
  return newtuple;
}

/**
 * SysCacheGetAttr
 *
 *   Given a tuple previously fetched by SearchSysCache(),
 *   extract a specific attribute.
 *
 * This is equivalent to using heap_getattr() on a tuple fetched
 * from a non-cached relation.  Usually, this is only used for attributes
 * that could be NULL or variable length; the fixed-size attributes in
 * a system table are accessed just by mapping the tuple onto the C struct
 * declarations from include/catalog/.
 *
 * As with heap_getattr(), if the attribute is of a pass-by-reference type
 * then a pointer into the tuple data area is returned --- the caller must
 * not modify or pfree the datum!
 *
 * Note: it is legal to use SysCacheGetAttr() with a cacheId referencing
 * a different cache for the same catalog the tuple was fetched from.
 */
export function SysCacheGetAttr(cacheId: SysCacheIdentifier, tup: HeapTupleData, attributeNumber: AttrNumber, isNull: Arr<boolean>): Datum {
  // We just need to get the TupleDesc out of the cache entry, and then we
  // can apply heap_getattr().  Normally the cache control data is already
  // valid (because the caller recently fetched the tuple via this same
  // cache), but there are cases where we have to initialize the cache here.
  if ((cacheId | 0) < 0 || (cacheId | 0) >= SysCacheSize || SysCache[cacheId] === null) {
    throw elog(21, $c, 607, 'SysCacheGetAttr')("invalid cache ID: %d", cacheId | 0);
  }
  if (SysCache[cacheId].cc_tupdesc === null) {
    InitCatCachePhase2(SysCache[cacheId], false);
  }
  return heap_getattr(tup, attributeNumber, SysCache[cacheId].cc_tupdesc, isNull);
}

/**
 * SysCacheGetAttrNotNull
 *
 * As above, a version of SysCacheGetAttr which knows that the attr cannot
 * be NULL.
 */
export function SysCacheGetAttrNotNull(cacheId: SysCacheIdentifier, tup: HeapTupleData, attributeNumber: AttrNumber): Datum {
  const isnull = [false];
  let attr: Datum = 0;
  attr = SysCacheGetAttr(cacheId, tup, attributeNumber, isnull);
  if (isnull[0]) {
    throw elog(21, $c, 636, 'SysCacheGetAttrNotNull')("unexpected null value in cached tuple for catalog %s column %s", get_rel_name(cacheinfo[cacheId].reloid), TupleDescAttr(SysCache[cacheId].cc_tupdesc, attributeNumber - 1).attname.data);
  }
  return attr;
}

/**
 * GetSysCacheHashValue
 *
 * Get the hash value that would be used for a tuple in the specified cache
 * with the given search keys.
 *
 * The reason for exposing this as part of the API is that the hash value is
 * exposed in cache invalidation operations, so there are places outside the
 * catcache code that need to be able to compute the hash values.
 */
export function GetSysCacheHashValue(cacheId: SysCacheIdentifier, key1: Datum, key2: Datum, key3: Datum, key4: Datum): number {
  if ((cacheId | 0) < 0 || (cacheId | 0) >= SysCacheSize || SysCache[cacheId] === null) {
    throw elog(21, $c, 663, 'GetSysCacheHashValue')("invalid cache ID: %d", cacheId | 0);
  }
  return GetCatCacheHashValue(SysCache[cacheId], key1, key2, key3, key4);
}

/** List-search interface */
export function SearchSysCacheList(cacheId: SysCacheIdentifier, nkeys: number, key1: Datum, key2: Datum, key3: Datum): CatCList {
  if ((cacheId | 0) < 0 || (cacheId | 0) >= SysCacheSize || SysCache[cacheId] === null) {
    throw elog(21, $c, 676, 'SearchSysCacheList')("invalid cache ID: %d", cacheId | 0);
  }
  return SearchCatCacheList(SysCache[cacheId], nkeys, key1, key2, key3);
}

/**
 * SysCacheInvalidate
 *
 * Invalidate entries in the specified cache, given a hash value.
 * See CatCacheInvalidate() for more info.
 *
 * This routine is only quasi-public: it should only be used by inval.c.
 */
export function SysCacheInvalidate(cacheId: SysCacheIdentifier, hashValue: number): void {
  if ((cacheId | 0) < 0 || (cacheId | 0) >= SysCacheSize) {
    throw elog(21, $c, 694, 'SysCacheInvalidate')("invalid cache ID: %d", cacheId | 0);
  }
  // if this cache isn't initialized yet, no need to do anything
  if (SysCache[cacheId] === null) {
    return;
  }
  CatCacheInvalidate(SysCache[cacheId], hashValue);
}

/**
 * Certain relations that do not have system caches send snapshot invalidation
 * messages in lieu of catcache messages.  This is for the benefit of
 * GetCatalogSnapshot(), which can then reuse its existing MVCC snapshot
 * for scanning one of those catalogs, rather than taking a new one, if no
 * invalidation has been received.
 *
 * Relations that have syscaches need not (and must not) be listed here.  The
 * catcache invalidation messages will also flush the snapshot.  If you add a
 * syscache for one of these relations, remove it from this list.
 */
export function RelationInvalidatesSnapshotsOnly(relid: Oid): boolean {
  switch (relid) {
    case DbRoleSettingRelationId:
    case DependRelationId:
    case SharedDependRelationId:
    case DescriptionRelationId:
    case SharedDescriptionRelationId:
    case SecLabelRelationId:
    case SharedSecLabelRelationId:
      return true;
    default:
      break;
  }
  return false;
}

/** Test whether a relation has a system cache. */
export function RelationHasSysCache(relid: Oid): boolean {
  let low: number = 0;
  let high: number = SysCacheRelationOidSize - 1;
  while (low <= high) {
    const middle: number = low + Math.trunc((high - low) / 2);
    if (SysCacheRelationOid[middle] === relid) {
      return true;
    }
    if (SysCacheRelationOid[middle] < relid) {
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return false;
}

/**
 * Test whether a relation supports a system cache, ie it is either a
 * cached table or the index used for a cache.
 */
export function RelationSupportsSysCache(relid: Oid): boolean {
  let low: number = 0;
  let high: number = SysCacheSupportingRelOidSize - 1;
  while (low <= high) {
    const middle: number = low + Math.trunc((high - low) / 2);
    if (SysCacheSupportingRelOid[middle] === relid) {
      return true;
    }
    if (SysCacheSupportingRelOid[middle] < relid) {
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return false;
}

/** OID comparator for qsort */
export function oid_compare(a: any, b: any): number {
  const oa: Oid = asArr(a, "u32")[0];
  const ob: Oid = asArr(b, "u32")[0];
  return pg_cmp_u32(oa, ob);
}
