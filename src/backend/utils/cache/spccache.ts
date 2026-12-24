// spccache.c
//   Tablespace cache management.
//
// We cache the parsed version of spcoptions for each tablespace to avoid
// needing to reparse on every lookup.  Right now, there doesn't appear to
// be a measurable performance gain from doing this, but that might change
// in the future as we add more options.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/cache/spccache.c
import { tablespace_reloptions } from '../../access/common/reloptions.ts';
import { random_page_cost, seq_page_cost } from '../../optimizer/path/costsize.ts';
import { effective_io_concurrency, maintenance_io_concurrency } from '../../storage/buffer/bufmgr.ts';
import { CreateCacheMemoryContext } from './catcache.ts';
import { CacheRegisterSyscacheCallback } from './inval.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttr } from './syscache.ts';
import { MyDatabaseTableSpace } from '../init/globals.ts';
import { CacheMemoryContext } from '../mmgr/mcxt.ts';
import { Anum_pg_tablespace_spcoptions } from '../../../include/catalog/pg_tablespace_d.ts';
import { TABLESPACEOID } from '../../../include/catalog/syscache_ids.ts';
import { TableSpaceOpts } from '../../../include/commands/tablespace.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { HASHCTL, HASH_BLOBS, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_REMOVE, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, elemAt, fieldBox, memcpy, scalarBox, typed } from '../../../runtime/c.ts';
import { ObjectIdGetDatum, VARSIZE } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { hash_create, hash_search, hash_seq_init, hash_seq_search } from '../../../runtime/hash.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysCacheIdentifier } from '../../../include/catalog/syscache_ids.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export class TableSpaceCacheEntry extends Struct {
  /** lookup key - must be first */
  oid$v: Oid = 0;
  oid$p: Arr<Oid> = null;
  get oid(): Oid { const p = this.oid$p; return p === null ? this.oid$v : p[0]; }
  set oid(v: Oid) { const p = this.oid$p; if (p === null) this.oid$v = v; else p[0] = v; }
  get oid$(): Arr<Oid> { return (this.oid$p ??= fieldBox(this.oid$v, "u32")); }
  /** options, or NULL if none */
  opts: TableSpaceOpts = null;
  $copy(s: any): void { this.oid = s.oid; this.opts = s.opts; }
  $clear(): void { this.oid = 0; this.opts = null; }
  static at(p: TableSpaceCacheEntry, i: number): TableSpaceCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["oid", 0, "u32", 0], ["opts", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'spccache.c';

// Hash table for information about each tablespace
export let TableSpaceCacheHash: HTAB = null;
export function set_TableSpaceCacheHash(v: HTAB): HTAB { return (TableSpaceCacheHash = v); }

// lookup key - must be first

// options, or NULL if none

/**
 * InvalidateTableSpaceCacheCallback
 *   Flush all cache entries when pg_tablespace is updated.
 *
 * When pg_tablespace is updated, we must flush the cache entry at least
 * for that tablespace.  Currently, we just flush them all.  This is quick
 * and easy and doesn't cost much, since there shouldn't be terribly many
 * tablespaces, nor do we expect them to be frequently modified.
 */
export function InvalidateTableSpaceCacheCallback(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  let spc: TableSpaceCacheEntry = null;
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, TableSpaceCacheHash);
  while ((spc = hash_seq_search(status)) !== null) {
    if (spc.opts) {
      pfree(spc.opts);
    }
    if (hash_search(TableSpaceCacheHash, typed(spc.oid$, "u32"), HASH_REMOVE, null) === null) {
      throw elog(21, $c, 70, 'InvalidateTableSpaceCacheCallback')("hash table corrupted");
    }
  }
}

/**
 * InitializeTableSpaceCache
 *   Initialize the tablespace cache.
 */
export function InitializeTableSpaceCache(): void {
  const ctl = new HASHCTL();
  // Initialize the hash table.
  ctl.keysize = 4;
  ctl.entrysize = TableSpaceCacheEntry.$size, ctl.$entry = TableSpaceCacheEntry;
  TableSpaceCacheHash = hash_create($("TableSpace cache"), 16n, ctl, HASH_ELEM | HASH_BLOBS);
  // Make sure we've initialized CacheMemoryContext.
  if (CacheMemoryContext === null) {
    CreateCacheMemoryContext();
  }
  // Watch for invalidation events.
  CacheRegisterSyscacheCallback(TABLESPACEOID, InvalidateTableSpaceCacheCallback, 0);
}

/**
 * get_tablespace
 *   Fetch TableSpaceCacheEntry structure for a specified table OID.
 *
 * Pointers returned by this function should not be stored, since a cache
 * flush will invalidate them.
 */
export function get_tablespace(spcid_in: Oid): TableSpaceCacheEntry {
  const spcid = scalarBox("u32", spcid_in);
  let spc: TableSpaceCacheEntry = null;
  let tp: HeapTupleData = null;
  let opts: TableSpaceOpts = null;
  // Since spcid is always from a pg_class tuple, InvalidOid implies the
  // default.
  if (spcid[0] === InvalidOid) {
    spcid[0] = MyDatabaseTableSpace;
  }
  // Find existing cache entry, if any.
  if (TableSpaceCacheHash === null) {
    InitializeTableSpaceCache();
  }
  spc = hash_search(TableSpaceCacheHash, typed(spcid, "u32"), HASH_FIND, null);
  if (spc) {
    return spc;
  }
  // Not found in TableSpace cache.  Check catcache.  If we don't find a
  // valid HeapTuple, it must mean someone has managed to request tablespace
  // details for a non-existent tablespace.  We'll just treat that case as
  // if no options were specified.
  tp = SearchSysCache1(TABLESPACEOID, ObjectIdGetDatum(spcid[0]));
  if (tp === null) {
    opts = null;
  } else {
    let datum: Datum = 0;
    const isNull = [false];
    datum = SysCacheGetAttr(TABLESPACEOID, tp, Anum_pg_tablespace_spcoptions, isNull);
    if (isNull[0]) {
      opts = null;
    } else {
      const bytea_opts: Ptr = tablespace_reloptions(datum, false);
      opts = TableSpaceOpts.allocIn(CacheMemoryContext, VARSIZE(bytea_opts));
      memcpy(opts, bytea_opts, VARSIZE(bytea_opts));
    }
    ReleaseSysCache(tp);
  }
  // Now create the cache entry.  It's important to do this only after
  // reading the pg_tablespace entry, since doing so could cause a cache
  // flush.
  spc = hash_search(TableSpaceCacheHash, typed(spcid, "u32"), HASH_ENTER, null);
  spc.opts = opts;
  return spc;
}

/**
 * get_tablespace_page_costs
 *   Return random and/or sequential page costs for a given tablespace.
 *
 *   This value is not locked by the transaction, so this value may
 *   be changed while a SELECT that has used these values for planning
 *   is still executing.
 */
export function get_tablespace_page_costs(spcid: Oid, spc_random_page_cost: Arr<number>, spc_seq_page_cost: Arr<number>): void {
  const spc: TableSpaceCacheEntry = get_tablespace(spcid);
  if (spc_random_page_cost) {
    if (spc.opts === null || spc.opts.random_page_cost < 0) {
      spc_random_page_cost[0] = random_page_cost;
    } else {
      spc_random_page_cost[0] = spc.opts.random_page_cost;
    }
  }
  if (spc_seq_page_cost) {
    if (spc.opts === null || spc.opts.seq_page_cost < 0) {
      spc_seq_page_cost[0] = seq_page_cost;
    } else {
      spc_seq_page_cost[0] = spc.opts.seq_page_cost;
    }
  }
}

/**
 * get_tablespace_io_concurrency
 *
 *   This value is not locked by the transaction, so this value may
 *   be changed while a SELECT that has used these values for planning
 *   is still executing.
 */
export function get_tablespace_io_concurrency(spcid: Oid): number {
  const spc: TableSpaceCacheEntry = get_tablespace(spcid);
  if (spc.opts === null || spc.opts.effective_io_concurrency < 0) {
    return effective_io_concurrency;
  } else {
    return spc.opts.effective_io_concurrency;
  }
}

/** get_tablespace_maintenance_io_concurrency */
export function get_tablespace_maintenance_io_concurrency(spcid: Oid): number {
  const spc: TableSpaceCacheEntry = get_tablespace(spcid);
  if (spc.opts === null || spc.opts.maintenance_io_concurrency < 0) {
    return maintenance_io_concurrency;
  } else {
    return spc.opts.maintenance_io_concurrency;
  }
}
