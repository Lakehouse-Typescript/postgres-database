// attoptcache.c
//   Attribute options cache management.
//
// Attribute options are cached separately from the fixed-size portion of
// pg_attribute entries, which are handled by the relcache.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/cache/attoptcache.c
import { attribute_reloptions } from '../../access/common/reloptions.ts';
import { CreateCacheMemoryContext } from './catcache.ts';
import { CacheRegisterSyscacheCallback } from './inval.ts';
import { GetSysCacheHashValue, ReleaseSysCache, SearchSysCache2, SysCacheGetAttr } from './syscache.ts';
import { CacheMemoryContext } from '../mmgr/mcxt.ts';
import { Anum_pg_attribute_attoptions } from '../../../include/catalog/pg_attribute_d.ts';
import { ATTNUM } from '../../../include/catalog/syscache_ids.ts';
import { AttributeOpts } from '../../../include/utils/attoptcache.ts';
import { HASHCTL, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_FUNCTION, HASH_REMOVE, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { $, Datum, Layout, Ptr, Struct, bare, elemAt, memcpy, sizeof, toInt16 } from '../../../runtime/c.ts';
import { Int16GetDatum, Int32GetDatum, ObjectIdGetDatum, VARSIZE } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { hash_create, hash_search, hash_seq_init, hash_seq_init_with_hash_value, hash_seq_search } from '../../../runtime/hash.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysCacheIdentifier } from '../../../include/catalog/syscache_ids.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { HTAB } from '../../../runtime/hash.ts';

/** attrelid and attnum form the lookup key, and must appear first */
export class AttoptCacheKey extends Struct {
  attrelid: Oid = 0;
  attnum: number = 0;
  $copy(s: any): void { this.attrelid = s.attrelid; this.attnum = s.attnum; }
  $clear(): void { this.attrelid = 0; this.attnum = 0; }
  static at(p: AttoptCacheKey, i: number): AttoptCacheKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["attrelid", 0, "u32", 0], ["attnum", 4, "i32", 0]];
}

export class AttoptCacheEntry extends bare(AttoptCacheKey) {
  /** options, or NULL if none */
  opts: AttributeOpts = null;
  constructor() { super(); this.attrelid = 0; this.attnum = 0; }
  $copy(s: any): void { super.$copy(s); this.opts = s.opts; }
  $clear(): void { super.$clear(); this.opts = null; }
  static at(p: AttoptCacheEntry, i: number): AttoptCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["opts", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'attoptcache.c';

// Hash table for information about each attribute's options
export let AttoptCacheHash: HTAB = null;
export function set_AttoptCacheHash(v: HTAB): HTAB { return (AttoptCacheHash = v); }

// attrelid and attnum form the lookup key, and must appear first

// lookup key - must be first

// options, or NULL if none

/**
 * InvalidateAttoptCacheCallback
 *   Flush cache entry (or entries) when pg_attribute is updated.
 *
 * When pg_attribute is updated, we must flush the cache entry at least
 * for that attribute.
 */
export function InvalidateAttoptCacheCallback(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  let attopt: AttoptCacheEntry = null;
  const status = new HASH_SEQ_STATUS();
  // By convention, zero hash value is passed to the callback as a sign that
  // it's time to invalidate the whole cache. See sinval.c, inval.c and
  // InvalidateSystemCachesExtended().
  if (hashvalue === 0) {
    hash_seq_init(status, AttoptCacheHash);
  } else {
    hash_seq_init_with_hash_value(status, AttoptCacheHash, hashvalue);
  }
  while ((attopt = hash_seq_search(status)) !== null) {
    if (attopt.opts) {
      pfree(attopt.opts);
    }
    if (hash_search(AttoptCacheHash, attopt, HASH_REMOVE, null) === null) {
      throw elog(21, $c, 77, 'InvalidateAttoptCacheCallback')("hash table corrupted");
    }
  }
}

/** Hash function compatible with two-arg system cache hash function. */
export function relatt_cache_syshash(key: any, keysize: number): number {
  const ckey: AttoptCacheKey = key;
  return GetSysCacheHashValue(ATTNUM, ObjectIdGetDatum(ckey.attrelid), Int32GetDatum(ckey.attnum), 0, 0);
}

/**
 * InitializeAttoptCache
 *   Initialize the attribute options cache.
 */
export function InitializeAttoptCache(): void {
  const ctl = new HASHCTL();
  // Initialize the hash table.
  ctl.keysize = AttoptCacheKey.$size;
  ctl.entrysize = sizeof(AttoptCacheEntry), ctl.$entry = AttoptCacheEntry;
  // AttoptCacheEntry takes hash value from the system cache. For
  // AttoptCacheHash we use the same hash in order to speedup search by hash
  // value. This is used by hash_seq_init_with_hash_value().
  ctl.hash = relatt_cache_syshash;
  AttoptCacheHash = hash_create($("Attopt cache"), 256n, ctl, HASH_ELEM | HASH_FUNCTION);
  // Make sure we've initialized CacheMemoryContext.
  if (CacheMemoryContext === null) {
    CreateCacheMemoryContext();
  }
  // Watch for invalidation events.
  CacheRegisterSyscacheCallback(ATTNUM, InvalidateAttoptCacheCallback, 0);
}

/**
 * get_attribute_options
 *   Fetch attribute options for a specified table OID.
 */
export function get_attribute_options(attrelid: Oid, attnum: number): AttributeOpts {
  let attopt: AttoptCacheEntry = null;
  let result: AttributeOpts = null;
  let tp: HeapTupleData = null;
  // Find existing cache entry, if any.
  if (AttoptCacheHash === null) {
    InitializeAttoptCache();
  }
  const key = new AttoptCacheKey();
  key.$zero(); // make sure any padding bits are unset
  key.attrelid = attrelid;
  key.attnum = attnum;
  attopt = hash_search(AttoptCacheHash, key, HASH_FIND, null);
  // Not found in Attopt cache.  Construct new cache entry.
  if (attopt === null) {
    let opts: AttributeOpts = null;
    tp = SearchSysCache2(ATTNUM, ObjectIdGetDatum(attrelid), Int16GetDatum(toInt16(attnum)));
    // If we don't find a valid HeapTuple, it must mean someone has
    // managed to request attribute details for a non-existent attribute.
    // We treat that case as if no options were specified.
    if (tp === null) {
      opts = null;
    } else {
      let datum: Datum = 0;
      const isNull = [false];
      datum = SysCacheGetAttr(ATTNUM, tp, Anum_pg_attribute_attoptions, isNull);
      if (isNull[0]) {
        opts = null;
      } else {
        const bytea_opts: Ptr = attribute_reloptions(datum, false);
        opts = AttributeOpts.allocIn(CacheMemoryContext, VARSIZE(bytea_opts));
        memcpy(opts, bytea_opts, VARSIZE(bytea_opts));
      }
      ReleaseSysCache(tp);
    }
    // It's important to create the actual cache entry only after reading
    // pg_attribute, since the read could cause a cache flush.
    attopt = hash_search(AttoptCacheHash, key, HASH_ENTER, null);
    attopt.opts = opts;
  }
  // Return results in caller's memory context.
  if (attopt.opts === null) {
    return null;
  }
  result = AttributeOpts.palloc(VARSIZE(attopt.opts));
  memcpy(result, attopt.opts, VARSIZE(attopt.opts));
  return result;
}
