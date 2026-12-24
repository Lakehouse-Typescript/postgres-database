// relfilenumbermap.c
//   relfilenumber to oid mapping cache.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/cache/relfilenumbermap.c
import { systable_beginscan, systable_endscan, systable_getnext } from '../../access/index/genam.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { CreateCacheMemoryContext } from './catcache.ts';
import { CacheRegisterRelcacheCallback } from './inval.ts';
import { RelationMapFilenumberToOid } from './relmapper.ts';
import { fmgr_info_cxt } from '../fmgr/fmgr.ts';
import { MyDatabaseTableSpace } from '../init/globals.ts';
import { CacheMemoryContext } from '../mmgr/mcxt.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../../include/access/stratnum.ts';
import { FormData_pg_class } from '../../../include/catalog/pg_class.ts';
import { Anum_pg_class_relfilenode, Anum_pg_class_reltablespace, ClassTblspcRelfilenodeIndexId, RELPERSISTENCE_TEMP, RelationRelationId } from '../../../include/catalog/pg_class_d.ts';
import { GLOBALTABLESPACE_OID } from '../../../include/catalog/pg_tablespace_d.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { F_OIDEQ } from '../../../include/utils/fmgroids.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_REMOVE, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { $, Datum, Layout, Struct, allocArray, bare, copyAs, elemAt, fillAs, firstOf, sizeof } from '../../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { hash_create, hash_search, hash_seq_init, hash_seq_search } from '../../../runtime/hash.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysScanDescData } from '../../../include/access/relscan.ts';
import type { RelFileNumber } from '../../../include/common/relpath.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export class RelfilenumberMapKey extends Struct {
  reltablespace: Oid = 0;
  relfilenumber: RelFileNumber = 0;
  $copy(s: any): void { this.reltablespace = s.reltablespace; this.relfilenumber = s.relfilenumber; }
  $clear(): void { this.reltablespace = 0; this.relfilenumber = 0; }
  static at(p: RelfilenumberMapKey, i: number): RelfilenumberMapKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["reltablespace", 0, "u32", 0], ["relfilenumber", 4, "u32", 0]];
}

export class RelfilenumberMapEntry extends bare(RelfilenumberMapKey) {
  /** pg_class.oid */
  relid: Oid = 0;
  constructor() { super(); this.reltablespace = 0; this.relfilenumber = 0; }
  $copy(s: any): void { super.$copy(s); this.relid = s.relid; }
  $clear(): void { super.$clear(); this.relid = 0; }
  static at(p: RelfilenumberMapEntry, i: number): RelfilenumberMapEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["relid", 8, "u32", 0]];
}

/** For error reports. */
const $c = 'relfilenumbermap.c';

// Hash table for information about each relfilenumber <-> oid pair
export let RelfilenumberMapHash: HTAB = null;
export function set_RelfilenumberMapHash(v: HTAB): HTAB { return (RelfilenumberMapHash = v); }

// built first time through in InitializeRelfilenumberMap
export const relfilenumber_skey: ScanKeyData[] = allocArray(ScanKeyData, 2);

// lookup key - must be first

// pg_class.oid

/**
 * RelfilenumberMapInvalidateCallback
 *   Flush mapping entries when pg_class is updated in a relevant fashion.
 */
export function RelfilenumberMapInvalidateCallback(arg: Datum, relid: Oid): void {
  let entry: RelfilenumberMapEntry = null;
  // callback only gets registered after creating the hash
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, RelfilenumberMapHash);
  while ((entry = hash_seq_search(status)) !== null) {
    // If relid is InvalidOid, signaling a complete reset, we must remove
    // all entries, otherwise just remove the specific relation's entry.
    // Always remove negative cache entries.
    if (relid === InvalidOid || entry.relid === InvalidOid || entry.relid === relid) {
      // complete reset
      // negative cache entry
      // individual flushed relation
      if (hash_search(RelfilenumberMapHash, entry, HASH_REMOVE, null) === null) {
        throw elog(21, $c, 76, 'RelfilenumberMapInvalidateCallback')("hash table corrupted");
      }
    }
  }
}

/**
 * InitializeRelfilenumberMap
 *   Initialize cache, either on first use or after a reset.
 */
export function InitializeRelfilenumberMap(): void {
  let i: number = 0;
  // Make sure we've initialized CacheMemoryContext.
  if (CacheMemoryContext === null) {
    CreateCacheMemoryContext();
  }
  // build skey
  fillAs(firstOf(relfilenumber_skey), "obj", 0, 144);
  for (i = 0; i < 2; i++) {
    fmgr_info_cxt(F_OIDEQ, relfilenumber_skey[i].sk_func, CacheMemoryContext);
    relfilenumber_skey[i].sk_strategy = BTEqualStrategyNumber;
    relfilenumber_skey[i].sk_subtype = InvalidOid;
    relfilenumber_skey[i].sk_collation = InvalidOid;
  }
  relfilenumber_skey[0].sk_attno = Anum_pg_class_reltablespace;
  relfilenumber_skey[1].sk_attno = Anum_pg_class_relfilenode;
  const ctl = new HASHCTL();
  // Only create the RelfilenumberMapHash now, so we don't end up partially
  // initialized when fmgr_info_cxt() above ERRORs out with an out of memory
  // error.
  ctl.keysize = RelfilenumberMapKey.$size;
  ctl.entrysize = sizeof(RelfilenumberMapEntry), ctl.$entry = RelfilenumberMapEntry;
  ctl.hcxt = CacheMemoryContext;
  RelfilenumberMapHash = hash_create($("RelfilenumberMap cache"), 64n, ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  // Watch for invalidation events.
  CacheRegisterRelcacheCallback(RelfilenumberMapInvalidateCallback, 0);
}

/**
 * Map a relation's (tablespace, relfilenumber) to a relation's oid and cache
 * the result.
 *
 * A temporary relation may share its relfilenumber with a permanent relation
 * or temporary relations created in other backends.  Being able to uniquely
 * identify a temporary relation would require a backend's proc number, which
 * we do not know about.  Hence, this function ignores this case.
 *
 * Returns InvalidOid if no relation matching the criteria could be found.
 */
export function RelidByRelfilenumber(reltablespace: Oid, relfilenumber: RelFileNumber): Oid {
  let entry: RelfilenumberMapEntry = null;
  const found = [false];
  let scandesc: SysScanDescData = null;
  let relation: RelationData = null;
  let ntp: HeapTupleData = null;
  let relid: Oid = 0;
  if (RelfilenumberMapHash === null) {
    InitializeRelfilenumberMap();
  }
  // pg_class will show 0 when the value is actually MyDatabaseTableSpace
  if (reltablespace === MyDatabaseTableSpace) {
    reltablespace = 0;
  }
  const key = new RelfilenumberMapKey();
  key.reltablespace = reltablespace;
  key.relfilenumber = relfilenumber;
  // Check cache and return entry if one is found. Even if no target
  // relation can be found later on we store the negative match and return a
  // InvalidOid from cache. That's not really necessary for performance
  // since querying invalid values isn't supposed to be a frequent thing,
  // but it's basically free.
  entry = hash_search(RelfilenumberMapHash, key, HASH_FIND, found);
  if (found[0]) {
    return entry.relid;
  }
  // ok, no previous cache entry, do it the hard way
  // initialize empty/negative cache entry before doing the actual lookups
  relid = InvalidOid;
  if (reltablespace === GLOBALTABLESPACE_OID) {
    // Ok, shared table, check relmapper.
    relid = RelationMapFilenumberToOid(relfilenumber, true);
  } else {
    // Not a shared table, could either be a plain relation or a
    // non-shared, nailed one, like e.g. pg_class.
    // check for plain relations by looking in pg_class
    relation = table_open(RelationRelationId, AccessShareLock);
    const skey = allocArray(ScanKeyData, 2);
    // copy scankey to local copy and set scan arguments
    copyAs(firstOf(skey), "obj", firstOf(relfilenumber_skey), "obj", 144);
    skey[0].sk_argument = ObjectIdGetDatum(reltablespace);
    skey[1].sk_argument = ObjectIdGetDatum(relfilenumber);
    scandesc = systable_beginscan(relation, ClassTblspcRelfilenodeIndexId, true, null, 2, firstOf(skey));
    found[0] = false;
    while ((ntp = systable_getnext(scandesc)) !== null) {
      const classform: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(ntp));
      if (classform.relpersistence === RELPERSISTENCE_TEMP) {
        continue;
      }
      if (found[0]) {
        throw elog(21, $c, 220, 'RelidByRelfilenumber')("unexpected duplicate for tablespace %u, relfilenumber %u", reltablespace, relfilenumber);
      }
      found[0] = true;
      relid = classform.oid;
    }
    systable_endscan(scandesc);
    table_close(relation, AccessShareLock);
    // check for tables that are mapped but not shared
    if (!found[0]) {
      relid = RelationMapFilenumberToOid(relfilenumber, false);
    }
  }
  // Only enter entry into cache now, our opening of pg_class could have
  // caused cache invalidations to be executed which would have deleted a
  // new entry if we had entered it above.
  entry = hash_search(RelfilenumberMapHash, key, HASH_ENTER, found);
  if (found[0]) {
    throw elog(21, $c, 245, 'RelidByRelfilenumber')("corrupted hashtable");
  }
  entry.relid = relid;
  return relid;
}
