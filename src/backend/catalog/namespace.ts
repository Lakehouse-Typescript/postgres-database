// namespace.c
//   code to support accessing and searching namespaces
//
// This is separate from pg_namespace.c, which contains the routines that
// directly manipulate the pg_namespace system catalog.  This module
// provides routines associated with defining a "namespace search path"
// and implementing search-path-controlled searches.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/catalog/namespace.c
import { ParallelWorkerNumber } from '../access/transam/parallel.ts';
import { AbortOutOfAnyTransaction, CommandCounterIncrement, CommitTransactionCommand, GetCurrentSubTransactionId, MyXactFlags, StartTransactionCommand, set_MyXactFlags } from '../access/transam/xact.ts';
import { RecoveryInProgress } from '../access/transam/xlog.ts';
import { aclcheck_error, object_aclcheck, object_ownercheck } from './aclchk.ts';
import { performDeletion } from './dependency.ts';
import { RunNamespaceSearchHook, object_access_hook } from './objectaccess.ts';
import { get_relkind_objtype } from './objectaddress.ts';
import { FindDefaultConversion } from './pg_conversion.ts';
import { NamespaceCreate } from './pg_namespace.ts';
import { equal } from '../nodes/equalfuncs.ts';
import { lappend_oid, lcons_oid, list_copy, list_delete_first, list_free, list_make1_impl, list_member_oid } from '../nodes/list.ts';
import { makeRangeVar } from '../nodes/makefuncs.ts';
import { makeString } from '../nodes/value.ts';
import { before_shmem_exit } from '../storage/ipc/ipc.ts';
import { ProcNumberGetProc } from '../storage/ipc/procarray.ts';
import { SharedInvalidMessageCounter } from '../storage/ipc/sinval.ts';
import { ConditionalLockRelationOid, LockDatabaseObject, LockRelationOid, UnlockDatabaseObject, UnlockRelationOid } from '../storage/lmgr/lmgr.ts';
import { MyProc } from '../storage/lmgr/proc.ts';
import { quote_identifier } from '../utils/adt/ruleutils.ts';
import { SplitIdentifierString } from '../utils/adt/varlena.ts';
import { ReleaseCatCacheList } from '../utils/cache/catcache.ts';
import { AcceptInvalidationMessages, CacheRegisterSyscacheCallback } from '../utils/cache/inval.ts';
import { get_database_name, get_namespace_name, get_rel_relkind, get_relname_relid } from '../utils/cache/lsyscache.ts';
import { GetSysCacheOid, ReleaseSysCache, SearchSysCache1, SearchSysCache3, SearchSysCache4, SearchSysCacheExists, SearchSysCacheList, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { errcode, errmsg, format_elog_string, pre_format_elog_string } from '../utils/error/elog.ts';
import { pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { get_func_arg_info } from '../utils/fmgr/funcapi.ts';
import { MyDatabaseId, MyProcNumber } from '../utils/init/globals.ts';
import { GetUserId, Mode } from '../utils/init/miscinit.ts';
import { GetDatabaseEncoding, GetDatabaseEncodingName } from '../utils/mb/mbutils.ts';
import { set_GUC_check_errdetail_string } from '../utils/misc/guc.ts';
import { MemoryContextReset, MemoryContextStrdup, TopMemoryContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { GetCatalogSnapshot, PopActiveSnapshot, PushActiveSnapshot } from '../utils/time/snapmgr.ts';
import { is_encoding_supported_by_icu } from '../../common/encnames.ts';
import { appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { XACT_FLAGS_ACCESSEDTEMPNAMESPACE } from '../../include/access/xact.ts';
import { InvalidSubTransactionId } from '../../include/c.ts';
import { PERFORM_DELETION_INTERNAL, PERFORM_DELETION_QUIETLY, PERFORM_DELETION_SKIP_EXTENSIONS, PERFORM_DELETION_SKIP_ORIGINAL } from '../../include/catalog/dependency.ts';
import { FGC_ARGCOUNT_MATCH, FGC_ARGNAMES_ALL, FGC_ARGNAMES_MATCH, FGC_ARGNAMES_NONDUP, FGC_ARGNAMES_VALID, FGC_NAME_EXISTS, FGC_NAME_VISIBLE, FGC_SCHEMA_EXISTS, FGC_SCHEMA_GIVEN, RVR_MISSING_OK, RVR_NOWAIT, RVR_SKIP_LOCKED, SearchPathMatcher, TEMP_NAMESPACE_IDLE, TEMP_NAMESPACE_IN_USE, TEMP_NAMESPACE_NOT_TEMP, _FuncCandidateList } from '../../include/catalog/namespace.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_authid } from '../../include/catalog/pg_authid.ts';
import { BOOTSTRAP_SUPERUSERID } from '../../include/catalog/pg_authid_d.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { RELPERSISTENCE_PERMANENT, RELPERSISTENCE_TEMP, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { FormData_pg_collation } from '../../include/catalog/pg_collation.ts';
import { COLLPROVIDER_ICU } from '../../include/catalog/pg_collation_d.ts';
import { FormData_pg_conversion } from '../../include/catalog/pg_conversion.ts';
import { DatabaseRelationId } from '../../include/catalog/pg_database_d.ts';
import { NamespaceRelationId, PG_CATALOG_NAMESPACE, PG_TOAST_NAMESPACE } from '../../include/catalog/pg_namespace_d.ts';
import { FormData_pg_opclass } from '../../include/catalog/pg_opclass.ts';
import { FormData_pg_operator } from '../../include/catalog/pg_operator.ts';
import { FormData_pg_opfamily } from '../../include/catalog/pg_opfamily.ts';
import { FormData_pg_proc } from '../../include/catalog/pg_proc.ts';
import { Anum_pg_proc_proallargtypes, Anum_pg_proc_proargnames } from '../../include/catalog/pg_proc_d.ts';
import { FormData_pg_statistic_ext } from '../../include/catalog/pg_statistic_ext.ts';
import { FormData_pg_ts_config } from '../../include/catalog/pg_ts_config.ts';
import { FormData_pg_ts_dict } from '../../include/catalog/pg_ts_dict.ts';
import { FormData_pg_ts_parser } from '../../include/catalog/pg_ts_parser.ts';
import { FormData_pg_ts_template } from '../../include/catalog/pg_ts_template.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { OIDOID } from '../../include/catalog/pg_type_d.ts';
import { AUTHMEMROLEMEM, AUTHOID, CLAAMNAMENSP, CLAOID, COLLNAMEENCNSP, COLLOID, CONNAMENSP, CONVOID, DATABASEOID, NAMESPACENAME, NAMESPACEOID, OPERNAMENSP, OPEROID, OPFAMILYAMNAMENSP, OPFAMILYOID, PROCNAMEARGSNSP, PROCOID, RELOID, STATEXTNAMENSP, STATEXTOID, TSCONFIGNAMENSP, TSCONFIGOID, TSDICTNAMENSP, TSDICTOID, TSPARSERNAMENSP, TSPARSEROID, TSTEMPLATENAMENSP, TSTEMPLATEOID, TYPENAMENSP, TYPEOID } from '../../include/catalog/syscache_ids.ts';
import { fasthash_state } from '../../include/common/hashfn_unstable.ts';
import { fasthash_accum_cstring, fasthash_combine, fasthash_final32, fasthash_init } from '../../include/common/hashfn_unstable.inline.ts';
import { nsphash_hash } from '../../include/lib/generated_types.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { BootstrapProcessing } from '../../include/miscadmin.ts';
import { T_A_Star, T_List, T_OidList, T_String } from '../../include/nodes/nodes.ts';
import { ACL_CREATE, ACL_CREATE_TEMP, ACL_USAGE, DROP_CASCADE, FUNC_PARAM_IN, FUNC_PARAM_INOUT, FUNC_PARAM_VARIADIC, OBJECT_SCHEMA } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, list_length, list_make_oid_cell, list_make_ptr_cell, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { pg_nextpower2_64 } from '../../include/port/pg_bitutils.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessShareLock, NoLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_OK } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { DEBUG1, ERROR } from '../../include/utils/elog.ts';
import { MCXT_ALLOC_HUGE, MCXT_ALLOC_ZERO } from '../../include/utils/palloc.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, allocObjs, allocOf, arrAt, asObj, assignAs, bare, cloneAs, compareAs, copyNumbers, elemAt, fieldBox, newArray, newBytes, numbers, readI32, sizeof } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetObjectId, DatumGetPointer, Int32GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { atoi, errno, strcmp, strncmp } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, MemoryContextAllocExtended, palloc, pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SubTransactionId } from '../../include/c.ts';
import type { RangeVarGetRelidCallback, TempNamespaceStatus } from '../../include/catalog/namespace.ts';
import type { SysCacheIdentifier } from '../../include/catalog/syscache_ids.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../include/nodes/primnodes.ts';
import type { String } from '../../include/nodes/value.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { PGPROC } from '../../include/storage/proc.ts';
import type { ProcNumber } from '../../include/storage/procnumber.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { CatCList } from '../../include/utils/catcache.ts';
import type { GucSource } from '../../include/utils/guc.ts';

export const SPCACHE_RESET_THRESHOLD = 256;
export const SPACE_PER_OP = 48;
export const SH_MAX_SIZE = 4294967296;
export const SH_MAX_FILLFACTOR = 0.98;
export const SH_FILLFACTOR = 0.9;
export const SH_STATUS_EMPTY = 0;
export const SH_STATUS_IN_USE = 1;
export const SH_GROW_MIN_FILLFACTOR = 0.1;

export class SearchPathCacheKey extends Struct {
  searchPath: Ptr = null;
  roleid: Oid = 0;
  $copy(s: any): void { this.searchPath = s.searchPath; this.roleid = s.roleid; }
  $clear(): void { this.searchPath = null; this.roleid = 0; }
  static at(p: SearchPathCacheKey, i: number): SearchPathCacheKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["searchPath", 0, "ptr", 0], ["roleid", 8, "u32", 0]];
}

export class SearchPathCacheEntry extends bare(SearchPathCacheKey) {
  /** namespace OIDs that pass ACL checks */
  oidlist: List = null;
  /** cached final computed search path */
  finalPath: List = null;
  /** first explicitly-listed namespace */
  firstNS$v: Oid = 0;
  firstNS$p: Arr<Oid> = null;
  get firstNS(): Oid { const p = this.firstNS$p; return p === null ? this.firstNS$v : p[0]; }
  set firstNS(v: Oid) { const p = this.firstNS$p; if (p === null) this.firstNS$v = v; else p[0] = v; }
  get firstNS$(): Arr<Oid> { return (this.firstNS$p ??= fieldBox(this.firstNS$v, "u32")); }
  temp_missing$v: boolean = false;
  temp_missing$p: Arr<boolean> = null;
  get temp_missing(): boolean { const p = this.temp_missing$p; return p === null ? this.temp_missing$v : p[0]; }
  set temp_missing(v: boolean) { const p = this.temp_missing$p; if (p === null) this.temp_missing$v = v; else p[0] = v; }
  get temp_missing$(): Arr<boolean> { return (this.temp_missing$p ??= fieldBox(this.temp_missing$v, "bool")); }
  /** force recompute of finalPath */
  forceRecompute: boolean = false;
  status: number = 0;
  constructor() { super(); this.searchPath = null; this.roleid = 0; }
  $copy(s: any): void { super.$copy(s); this.oidlist = s.oidlist; this.finalPath = s.finalPath; this.firstNS = s.firstNS; this.temp_missing = s.temp_missing; this.forceRecompute = s.forceRecompute; this.status = s.status; }
  $clear(): void { super.$clear(); this.oidlist = null; this.finalPath = null; this.firstNS = 0; this.temp_missing = false; this.forceRecompute = false; this.status = 0; }
  static at(p: SearchPathCacheEntry, i: number): SearchPathCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["oidlist", 16, "ptr", 0], ["finalPath", 24, "ptr", 0], ["firstNS", 32, "u32", 0], ["temp_missing", 36, "bool", 0], ["forceRecompute", 37, "bool", 0], ["status", 38, "i8", 0]];
}

/** For error reports. */
const $c = 'namespace.c';

export function nsphash_compute_size(newsize: bigint): bigint {
  let size: bigint = 0n;
  size = newsize > 2n ? newsize : 2n;
  size = pg_nextpower2_64(size);
  if (BigInt.asUintN(64, 40n * size) >= 9223372036854775807n) {
    throw elog(21, 'simplehash.h', 332, 'nsphash_compute_size')("hash table too large");
  }
  return size;
}

export function nsphash_update_parameters(tb: nsphash_hash, newsize: bigint): void {
  const size: bigint = nsphash_compute_size(newsize);
  tb.size = size;
  tb.sizemask = Number(BigInt.asUintN(32, BigInt.asUintN(64, size - 1n)));
  if (tb.size === 4294967296n) {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_MAX_FILLFACTOR) >>> 0;
  } else {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_FILLFACTOR) >>> 0;
  }
}

export function nsphash_initial_bucket(tb: nsphash_hash, hash: number): number {
  return (hash & tb.sizemask) >>> 0;
}

export function nsphash_next(tb: nsphash_hash, curelem: number, startelem: number): number {
  curelem = ((curelem + 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function nsphash_prev(tb: nsphash_hash, curelem: number, startelem: number): number {
  curelem = ((curelem - 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function nsphash_distance(tb: nsphash_hash, optimal: number, bucket: number): number {
  if (optimal <= bucket) {
    return (bucket - optimal) >>> 0;
  } else {
    return Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, tb.size + BigInt(bucket)) - BigInt(optimal))));
  }
}

export function nsphash_entry_hash(tb: nsphash_hash, entry: SearchPathCacheEntry): number {
  return spcachekey_hash(cloneAs(SearchPathCacheKey, entry));
}

export function nsphash_allocate(type: nsphash_hash, size: number): any {
  return MemoryContextAllocExtended(type.ctx, size, MCXT_ALLOC_HUGE | MCXT_ALLOC_ZERO);
}

export function nsphash_free(type: nsphash_hash, pointer: any): void {
  pfree(pointer);
}

export function nsphash_create(ctx: MemoryContextData, nelements: number, private_data: any): nsphash_hash {
  let tb: nsphash_hash = null;
  let size: bigint = 0n;
  tb = new nsphash_hash();
  tb.ctx = ctx;
  tb.private_data = private_data;
  size = BigInt(Math.trunc(4294967296 < nelements / 0.9 ? 4294967296 : nelements / 0.9));
  size = nsphash_compute_size(size);
  tb.data = allocObjs(SearchPathCacheEntry, Number(size));
  nsphash_update_parameters(tb, size);
  return tb;
}

export function nsphash_grow(tb: nsphash_hash, newsize: bigint): void {
  const oldsize: bigint = tb.size;
  const olddata: SearchPathCacheEntry = tb.data;
  let newdata: SearchPathCacheEntry = null;
  let i: number = 0;
  let startelem: number = 0;
  let copyelem: number = 0;
  newsize = nsphash_compute_size(newsize);
  tb.data = allocObjs(SearchPathCacheEntry, Number(newsize));
  nsphash_update_parameters(tb, newsize);
  newdata = tb.data;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: SearchPathCacheEntry = SearchPathCacheEntry.at(olddata, i);
    let hash: number = 0;
    let optimal: number = 0;
    if (oldentry.status !== SH_STATUS_IN_USE) {
      startelem = i;
      break;
    }
    hash = nsphash_entry_hash(tb, oldentry);
    optimal = nsphash_initial_bucket(tb, hash);
    if (optimal === i) {
      startelem = i;
      break;
    }
  }
  copyelem = startelem;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: SearchPathCacheEntry = SearchPathCacheEntry.at(olddata, copyelem);
    if (oldentry.status === SH_STATUS_IN_USE) {
      let hash: number = 0;
      let startelem2: number = 0;
      let curelem: number = 0;
      let newentry: SearchPathCacheEntry = null;
      hash = nsphash_entry_hash(tb, oldentry);
      startelem2 = nsphash_initial_bucket(tb, hash);
      curelem = startelem2;
      while (true) {
        newentry = SearchPathCacheEntry.at(newdata, curelem);
        if (newentry.status === SH_STATUS_EMPTY) {
          break;
        }
        curelem = nsphash_next(tb, curelem, startelem2);
      }
      newentry.$set(oldentry);
    }
    copyelem = (copyelem + 1) >>> 0;
    if (BigInt(copyelem) >= oldsize) {
      copyelem = 0;
    }
  }
  nsphash_free(tb, olddata);
}

export function nsphash_insert_hash_internal(tb: nsphash_hash, key: SearchPathCacheKey, hash: number, found: Arr<boolean>): SearchPathCacheEntry {
  let startelem: number = 0;
  let curelem: number = 0;
  let data: SearchPathCacheEntry = null;
  let insertdist: number = 0;
  restart$again: for (;;) {
    insertdist = 0;
    if (tb.members >= tb.grow_threshold) {
      if (tb.size === 4294967296n) {
        throw elog(21, 'simplehash.h', 635, 'nsphash_insert_hash_internal')("hash table size exceeded");
      }
      nsphash_grow(tb, BigInt.asUintN(64, tb.size * 2n));
    }
    data = tb.data;
    startelem = nsphash_initial_bucket(tb, hash);
    curelem = startelem;
    while (true) {
      let curdist: number = 0;
      let curhash: number = 0;
      let curoptimal: number = 0;
      const entry: SearchPathCacheEntry = SearchPathCacheEntry.at(data, curelem);
      if (entry.status === SH_STATUS_EMPTY) {
        tb.members = (tb.members + 1) >>> 0;
        assignAs(SearchPathCacheKey, entry, key);
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      if (spcachekey_equal(cloneAs(SearchPathCacheKey, entry), cloneAs(SearchPathCacheKey, key))) {
        found[0] = true;
        return entry;
      }
      curhash = nsphash_entry_hash(tb, entry);
      curoptimal = nsphash_initial_bucket(tb, curhash);
      curdist = nsphash_distance(tb, curoptimal, curelem);
      if (insertdist > curdist) {
        let lastentry: SearchPathCacheEntry = entry;
        let emptyelem: number = curelem;
        let moveelem: number = 0;
        let emptydist: number = 0;
        while (true) {
          let emptyentry: SearchPathCacheEntry = null;
          emptyelem = nsphash_next(tb, emptyelem, startelem);
          emptyentry = SearchPathCacheEntry.at(data, emptyelem);
          if (emptyentry.status === SH_STATUS_EMPTY) {
            lastentry = emptyentry;
            break;
          }
          if (++emptydist > 150 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
            tb.grow_threshold = 0;
            continue restart$again;
          }
        }
        moveelem = emptyelem;
        while (moveelem !== curelem) {
          let moveentry: SearchPathCacheEntry = null;
          moveelem = nsphash_prev(tb, moveelem, startelem);
          moveentry = SearchPathCacheEntry.at(data, moveelem);
          lastentry.$set(moveentry);
          lastentry = moveentry;
        }
        tb.members = (tb.members + 1) >>> 0;
        assignAs(SearchPathCacheKey, entry, key);
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      curelem = nsphash_next(tb, curelem, startelem);
      insertdist = (insertdist + 1) >>> 0;
      if (insertdist > 25 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
        tb.grow_threshold = 0;
        continue restart$again;
      }
    }
    break;
  }
}

export function nsphash_insert(tb: nsphash_hash, key: SearchPathCacheKey, found: Arr<boolean>): SearchPathCacheEntry {
  const hash: number = spcachekey_hash(cloneAs(SearchPathCacheKey, key));
  return nsphash_insert_hash_internal(tb, cloneAs(SearchPathCacheKey, key), hash, found);
}

export function nsphash_lookup_hash_internal(tb: nsphash_hash, key: SearchPathCacheKey, hash: number): SearchPathCacheEntry {
  const startelem: number = nsphash_initial_bucket(tb, hash);
  let curelem: number = startelem;
  while (true) {
    const entry: SearchPathCacheEntry = SearchPathCacheEntry.at(tb.data, curelem);
    if (entry.status === SH_STATUS_EMPTY) {
      return null;
    }
    if (spcachekey_equal(cloneAs(SearchPathCacheKey, entry), cloneAs(SearchPathCacheKey, key))) {
      return entry;
    }
    curelem = nsphash_next(tb, curelem, startelem);
  }
}

export function nsphash_lookup(tb: nsphash_hash, key: SearchPathCacheKey): SearchPathCacheEntry {
  const hash: number = spcachekey_hash(cloneAs(SearchPathCacheKey, key));
  return nsphash_lookup_hash_internal(tb, cloneAs(SearchPathCacheKey, key), hash);
}

// The namespace search path is a possibly-empty list of namespace OIDs.
// In addition to the explicit list, implicitly-searched namespaces
// may be included:
//
// 1. If a TEMP table namespace has been initialized in this session, it
// is implicitly searched first.
//
// 2. The system catalog namespace is always searched.  If the system
// namespace is present in the explicit path then it will be searched in
// the specified order; otherwise it will be searched after TEMP tables and
// *before* the explicit list.  (It might seem that the system namespace
// should be implicitly last, but this behavior appears to be required by
// SQL99.  Also, this provides a way to search the system namespace first
// without thereby making it the default creation target namespace.)
//
// For security reasons, searches using the search path will ignore the temp
// namespace when searching for any object type other than relations and
// types.  (We must allow types since temp tables have rowtypes.)
//
// The default creation target namespace is always the first element of the
// explicit list.  If the explicit list is empty, there is no default target.
//
// The textual specification of search_path can include "$user" to refer to
// the namespace named the same as the current user, if any.  (This is just
// ignored if there is no such namespace.)  Also, it can include "pg_temp"
// to refer to the current backend's temp namespace.  This is usually also
// ignorable if the temp namespace hasn't been set up, but there's a special
// case: if "pg_temp" appears first then it should be the default creation
// target.  We kluge this case a little bit so that the temp namespace isn't
// set up until the first attempt to create something in it.  (The reason for
// klugery is that we can't create the temp namespace outside a transaction,
// but initial GUC processing of search_path happens outside a transaction.)
// activeTempCreationPending is true if "pg_temp" appears first in the string
// but is not reflected in activeCreationNamespace because the namespace isn't
// set up yet.
//
// In bootstrap mode, the search path is set equal to "pg_catalog", so that
// the system namespace is the only one searched or inserted into.
// initdb is also careful to set search_path to "pg_catalog" for its
// post-bootstrap standalone backend runs.  Otherwise the default search
// path is determined by GUC.  The factory default path contains the PUBLIC
// namespace (if it exists), preceded by the user's personal namespace
// (if one exists).
//
// activeSearchPath is always the actually active path; it points to
// baseSearchPath which is the list derived from namespace_search_path.
//
// If baseSearchPathValid is false, then baseSearchPath (and other derived
// variables) need to be recomputed from namespace_search_path, or retrieved
// from the search path cache if there haven't been any syscache
// invalidations.  We mark it invalid upon an assignment to
// namespace_search_path or receipt of a syscache invalidation event for
// pg_namespace or pg_authid.  The recomputation is done during the next
// lookup attempt.
//
// Any namespaces mentioned in namespace_search_path that are not readable
// by the current user ID are simply left out of baseSearchPath; so
// we have to be willing to recompute the path when current userid changes.
// namespaceUser is the userid the path has been computed for.
//
// Note: all data pointed to by these List variables is in TopMemoryContext.
//
// activePathGeneration is incremented whenever the effective values of
// activeSearchPath/activeCreationNamespace/activeTempCreationPending change.
// This can be used to quickly detect whether any change has happened since
// a previous examination of the search path state.
// These variables define the actually active state:
export let activeSearchPath: List = null;
export function set_activeSearchPath(v: List): List { return (activeSearchPath = v); }

// default place to create stuff; if InvalidOid, no default
export let activeCreationNamespace: Oid = InvalidOid;
export function set_activeCreationNamespace(v: Oid): Oid { return (activeCreationNamespace = v); }

// if true, activeCreationNamespace is wrong, it should be temp namespace
export let activeTempCreationPending: boolean = false;
export function set_activeTempCreationPending(v: boolean): boolean { return (activeTempCreationPending = v); }

// current generation counter; make sure this is never zero
export let activePathGeneration: bigint = 1n;
export function set_activePathGeneration(v: bigint): bigint { return (activePathGeneration = v); }

// These variables are the values last derived from namespace_search_path:
export let baseSearchPath: List = null;
export function set_baseSearchPath(v: List): List { return (baseSearchPath = v); }

export let baseCreationNamespace: Oid = InvalidOid;
export function set_baseCreationNamespace(v: Oid): Oid { return (baseCreationNamespace = v); }

export let baseTempCreationPending: boolean = false;
export function set_baseTempCreationPending(v: boolean): boolean { return (baseTempCreationPending = v); }

export let namespaceUser: Oid = InvalidOid;
export function set_namespaceUser(v: Oid): Oid { return (namespaceUser = v); }

// The above four values are valid only if baseSearchPathValid
export let baseSearchPathValid: boolean = true;
export function set_baseSearchPathValid(v: boolean): boolean { return (baseSearchPathValid = v); }

// Storage for search path cache.  Clear searchPathCacheValid as a simple
// way to invalidate *all* the cache entries, not just the active one.
export let searchPathCacheValid: boolean = false;
export function set_searchPathCacheValid(v: boolean): boolean { return (searchPathCacheValid = v); }

export let SearchPathCacheContext: MemoryContextData = null;
export function set_SearchPathCacheContext(v: MemoryContextData): MemoryContextData { return (SearchPathCacheContext = v); }

// namespace OIDs that pass ACL checks
// cached final computed search path
// first explicitly-listed namespace
// force recompute of finalPath
// needed for simplehash
// myTempNamespace is InvalidOid until and unless a TEMP namespace is set up
// in a particular backend session (this happens when a CREATE TEMP TABLE
// command is first executed).  Thereafter it's the OID of the temp namespace.
//
// myTempToastNamespace is the OID of the namespace for my temp tables' toast
// tables.  It is set when myTempNamespace is, and is InvalidOid before that.
//
// myTempNamespaceSubID shows whether we've created the TEMP namespace in the
// current subtransaction.  The flag propagates up the subtransaction tree,
// so the main transaction will correctly recognize the flag if all
// intermediate subtransactions commit.  When it is InvalidSubTransactionId,
// we either haven't made the TEMP namespace yet, or have successfully
// committed its creation, depending on whether myTempNamespace is valid.
export let myTempNamespace: Oid = InvalidOid;
export function set_myTempNamespace(v: Oid): Oid { return (myTempNamespace = v); }

export let myTempToastNamespace: Oid = InvalidOid;
export function set_myTempToastNamespace(v: Oid): Oid { return (myTempToastNamespace = v); }

export let myTempNamespaceSubID: SubTransactionId = InvalidSubTransactionId;
export function set_myTempNamespaceSubID(v: SubTransactionId): SubTransactionId { return (myTempNamespaceSubID = v); }

// This is the user's textual search path specification --- it's the value
// of the GUC variable 'search_path'.
export let namespace_search_path: Ptr = null;
export function set_namespace_search_path(v: Ptr): Ptr { return (namespace_search_path = v); }

// Local functions

/**
 * Recomputing the namespace path can be costly when done frequently, such as
 * when a function has search_path set in proconfig. Add a search path cache
 * that can be used by recomputeNamespacePath().
 *
 * The cache is also used to remember already-validated strings in
 * check_search_path() to avoid the need to call SplitIdentifierString()
 * repeatedly.
 *
 * The search path cache is based on a wrapper around a simplehash hash table
 * (nsphash, defined below). The spcache wrapper deals with OOM while trying
 * to initialize a key, optimizes repeated lookups of the same key, and also
 * offers a more convenient API.
 */
export function spcachekey_hash(key: SearchPathCacheKey): number {
  let sp_len: number = 0;
  const hs = new fasthash_state();
  fasthash_init(hs, 0n);
  hs.accum = BigInt(key.roleid);
  fasthash_combine(hs);
  // Combine search path into the hash and save the length for tweaking the
  // final mix.
  sp_len = fasthash_accum_cstring(hs, key.searchPath) | 0;
  return fasthash_final32(hs, BigInt.asUintN(64, BigInt(sp_len)));
}

export function spcachekey_equal(a: SearchPathCacheKey, b: SearchPathCacheKey): boolean {
  return a.roleid === b.roleid && strcmp(a.searchPath, b.searchPath) === 0;
}

// We only expect a small number of unique search_path strings to be used. If
// this cache grows to an unreasonable size, reset it to avoid steady-state
// memory growth. Most likely, only a few of those entries will benefit from
// the cache, and the cache will be quickly repopulated with such entries.
export let SearchPathCache: nsphash_hash = null;
export function set_SearchPathCache(v: nsphash_hash): nsphash_hash { return (SearchPathCache = v); }

export let LastSearchPathCacheEntry: SearchPathCacheEntry = null;
export function set_LastSearchPathCacheEntry(v: SearchPathCacheEntry): SearchPathCacheEntry { return (LastSearchPathCacheEntry = v); }

/** Create or reset search_path cache as necessary. */
export function spcache_init(): void {
  if (SearchPathCache !== null && searchPathCacheValid && SearchPathCache.members < SPCACHE_RESET_THRESHOLD) {
    return;
  }
  searchPathCacheValid = false;
  baseSearchPathValid = false;
  // Make sure we don't leave dangling pointers if a failure happens during
  // initialization.
  SearchPathCache = null;
  LastSearchPathCacheEntry = null;
  if (SearchPathCacheContext === null) {
    // Make the context we'll keep search path cache hashtable in
    SearchPathCacheContext = AllocSetContextCreateInternal(TopMemoryContext, $("search_path processing cache"), 0, 8192, 8388608);
  } else {
    MemoryContextReset(SearchPathCacheContext);
  }
  // arbitrary initial starting size of 16 elements
  SearchPathCache = nsphash_create(SearchPathCacheContext, 16, null);
  searchPathCacheValid = true;
}

/**
 * Look up entry in search path cache without inserting. Returns NULL if not
 * present.
 */
export function spcache_lookup(searchPath: Ptr, roleid: Oid): SearchPathCacheEntry {
  if (LastSearchPathCacheEntry !== null && LastSearchPathCacheEntry.roleid === roleid && strcmp(LastSearchPathCacheEntry.searchPath, searchPath) === 0) {
    return LastSearchPathCacheEntry;
  } else {
    let entry: SearchPathCacheEntry = null;
    const cachekey = new SearchPathCacheKey();
    cachekey.searchPath = searchPath;
    cachekey.roleid = roleid;
    entry = nsphash_lookup(SearchPathCache, cloneAs(SearchPathCacheKey, cachekey));
    if (entry) {
      LastSearchPathCacheEntry = entry;
    }
    return entry;
  }
}

/**
 * Look up or insert entry in search path cache.
 *
 * Initialize key safely, so that OOM does not leave an entry without a valid
 * key. Caller must ensure that non-key contents are properly initialized.
 */
export function spcache_insert(searchPath: Ptr, roleid: Oid): SearchPathCacheEntry {
  if (LastSearchPathCacheEntry !== null && LastSearchPathCacheEntry.roleid === roleid && strcmp(LastSearchPathCacheEntry.searchPath, searchPath) === 0) {
    return LastSearchPathCacheEntry;
  } else {
    let entry: SearchPathCacheEntry = null;
    const cachekey = new SearchPathCacheKey();
    cachekey.searchPath = searchPath;
    cachekey.roleid = roleid;
    // searchPath is not saved in SearchPathCacheContext. First perform a
    // lookup, and copy searchPath only if we need to create a new entry.
    entry = nsphash_lookup(SearchPathCache, cloneAs(SearchPathCacheKey, cachekey));
    if (entry === null) {
      const found = [false];
      cachekey.searchPath = MemoryContextStrdup(SearchPathCacheContext, searchPath);
      entry = nsphash_insert(SearchPathCache, cloneAs(SearchPathCacheKey, cachekey), found);
      entry.oidlist = null;
      entry.finalPath = null;
      entry.firstNS = InvalidOid;
      entry.temp_missing = false;
      entry.forceRecompute = false;
      // do not touch entry->status, used by simplehash
    }
    LastSearchPathCacheEntry = entry;
    return entry;
  }
}

/**
 * RangeVarGetRelidExtended
 *   Given a RangeVar describing an existing relation,
 *   select the proper namespace and look up the relation OID.
 *
 * If the schema or relation is not found, return InvalidOid if flags contains
 * RVR_MISSING_OK, otherwise raise an error.
 *
 * If flags contains RVR_NOWAIT, throw an error if we'd have to wait for a
 * lock.
 *
 * If flags contains RVR_SKIP_LOCKED, return InvalidOid if we'd have to wait
 * for a lock.
 *
 * flags cannot contain both RVR_NOWAIT and RVR_SKIP_LOCKED.
 *
 * Note that if RVR_MISSING_OK and RVR_SKIP_LOCKED are both specified, a
 * return value of InvalidOid could either mean the relation is missing or it
 * could not be locked.
 *
 * Callback allows caller to check permissions or acquire additional locks
 * prior to grabbing the relation lock.
 */
export function RangeVarGetRelidExtended(relation: RangeVar, lockmode: LOCKMODE, flags: number, callback: RangeVarGetRelidCallback, callback_arg: any): Oid {
  let inval_count: bigint = 0n;
  let relId: Oid = 0;
  let oldRelId: Oid = InvalidOid;
  let retry: boolean = false;
  const missing_ok: boolean = (flags & RVR_MISSING_OK) !== 0;
  // verify that flags do no conflict
  // We check the catalog name and then ignore it.
  if (relation.catalogname) {
    if (strcmp(relation.catalogname, get_database_name(MyDatabaseId)) !== 0) {
      throw ereport(21, $c, 461, 'RangeVarGetRelidExtended')(errcode(1088), errmsg("cross-database references are not implemented: \"%s.%s.%s\"", relation.catalogname, relation.schemaname, relation.relname));
    }
  }
  // DDL operations can change the results of a name lookup.  Since all such
  // operations will generate invalidation messages, we keep track of
  // whether any such messages show up while we're performing the operation,
  // and retry until either (1) no more invalidation messages show up or (2)
  // the answer doesn't change.
  //
  // But if lockmode = NoLock, then we assume that either the caller is OK
  // with the answer changing under them, or that they already hold some
  // appropriate lock, and therefore return the first answer we get without
  // checking for invalidation messages.  Also, if the requested lock is
  // already held, LockRelationOid will not AcceptInvalidationMessages, so
  // we may fail to notice a change.  We could protect against that case by
  // calling AcceptInvalidationMessages() before beginning this loop, but
  // that would add a significant amount overhead, so for now we don't.
  for (;;) {
    // Remember this value, so that, after looking up the relation name
    // and locking its OID, we can check whether any invalidation messages
    // have been processed that might require a do-over.
    inval_count = SharedInvalidMessageCounter;
    // Some non-default relpersistence value may have been specified.  The
    // parser never generates such a RangeVar in simple DML, but it can
    // happen in contexts such as "CREATE TEMP TABLE foo (f1 int PRIMARY
    // KEY)".  Such a command will generate an added CREATE INDEX
    // operation, which must be careful to find the temp table, even when
    // pg_temp is not first in the search path.
    if (relation.relpersistence === RELPERSISTENCE_TEMP) {
      if (myTempNamespace === 0) {
        relId = InvalidOid; // this probably can't happen?
      } else {
        if (relation.schemaname) {
          let namespaceId: Oid = 0;
          namespaceId = LookupExplicitNamespace(relation.schemaname, missing_ok);
          // For missing_ok, allow a non-existent schema name to
          // return InvalidOid.
          if (namespaceId !== myTempNamespace) {
            throw ereport(21, $c, 518, 'RangeVarGetRelidExtended')(errcode(101056644), errmsg("temporary tables cannot specify a schema name"));
          }
        }
        relId = get_relname_relid(relation.relname, myTempNamespace);
      }
    } else if (relation.schemaname) {
      let namespaceId: Oid = 0;
      // use exact schema given
      namespaceId = LookupExplicitNamespace(relation.schemaname, missing_ok);
      if (missing_ok && namespaceId === 0) {
        relId = InvalidOid;
      } else {
        relId = get_relname_relid(relation.relname, namespaceId);
      }
    } else {
      // search the namespace path
      relId = RelnameGetRelid(relation.relname);
    }
    // Invoke caller-supplied callback, if any.
    //
    // This callback is a good place to check permissions: we haven't
    // taken the table lock yet (and it's really best to check permissions
    // before locking anything!), but we've gotten far enough to know what
    // OID we think we should lock.  Of course, concurrent DDL might
    // change things while we're waiting for the lock, but in that case
    // the callback will be invoked again for the new OID.
    if (callback) {
      callback(relation, relId, oldRelId, callback_arg);
    }
    // If no lock requested, we assume the caller knows what they're
    // doing.  They should have already acquired a heavyweight lock on
    // this relation earlier in the processing of this same statement, so
    // it wouldn't be appropriate to AcceptInvalidationMessages() here, as
    // that might pull the rug out from under them.
    if (lockmode === NoLock) {
      break;
    }
    // If, upon retry, we get back the same OID we did last time, then the
    // invalidation messages we processed did not change the final answer.
    // So we're done.
    //
    // If we got a different OID, we've locked the relation that used to
    // have this name rather than the one that does now.  So release the
    // lock.
    if (retry) {
      if (relId === oldRelId) {
        break;
      }
      if (oldRelId !== 0) {
        UnlockRelationOid(oldRelId, lockmode);
      }
    }
    // Lock relation.  This will also accept any pending invalidation
    // messages.  If we got back InvalidOid, indicating not found, then
    // there's nothing to lock, but we accept invalidation messages
    // anyway, to flush any negative catcache entries that may be
    // lingering.
    if (relId === 0) {
      AcceptInvalidationMessages();
    } else if ((flags & (RVR_NOWAIT | RVR_SKIP_LOCKED)) === 0) {
      LockRelationOid(relId, lockmode);
    } else if (!ConditionalLockRelationOid(relId, lockmode)) {
      const elevel: number = flags & RVR_SKIP_LOCKED ? DEBUG1 : ERROR;
      if (relation.schemaname) {
        ereport(elevel, $c, 599, 'RangeVarGetRelidExtended')?.(errcode(50463045), errmsg("could not obtain lock on relation \"%s.%s\"", relation.schemaname, relation.relname));
      } else {
        ereport(elevel, $c, 604, 'RangeVarGetRelidExtended')?.(errcode(50463045), errmsg("could not obtain lock on relation \"%s\"", relation.relname));
      }
      return InvalidOid;
    }
    // If no invalidation message were processed, we're done!
    if (inval_count === SharedInvalidMessageCounter) {
      break;
    }
    // Something may have changed.  Let's repeat the name lookup, to make
    // sure this name still references the same relation it did
    // previously.
    retry = true;
    oldRelId = relId;
  }
  if (relId === 0) {
    const elevel: number = missing_ok ? DEBUG1 : ERROR;
    if (relation.schemaname) {
      ereport(elevel, $c, 632, 'RangeVarGetRelidExtended')?.(errcode(16908420), errmsg("relation \"%s.%s\" does not exist", relation.schemaname, relation.relname));
    } else {
      ereport(elevel, $c, 637, 'RangeVarGetRelidExtended')?.(errcode(16908420), errmsg("relation \"%s\" does not exist", relation.relname));
    }
  }
  return relId;
}

/**
 * RangeVarGetCreationNamespace
 *   Given a RangeVar describing a to-be-created relation,
 *   choose which namespace to create it in.
 *
 * Note: calling this may result in a CommandCounterIncrement operation.
 * That will happen on the first request for a temp table in any particular
 * backend run; we will need to either create or clean out the temp schema.
 */
export function RangeVarGetCreationNamespace(newRelation: RangeVar): Oid {
  let namespaceId: Oid = 0;
  // We check the catalog name and then ignore it.
  if (newRelation.catalogname) {
    if (strcmp(newRelation.catalogname, get_database_name(MyDatabaseId)) !== 0) {
      throw ereport(21, $c, 665, 'RangeVarGetCreationNamespace')(errcode(1088), errmsg("cross-database references are not implemented: \"%s.%s.%s\"", newRelation.catalogname, newRelation.schemaname, newRelation.relname));
    }
  }
  if (newRelation.schemaname) {
    // check for pg_temp alias
    if (strcmp(newRelation.schemaname, $("pg_temp")) === 0) {
      // Initialize temp namespace
      AccessTempTableNamespace(false);
      return myTempNamespace;
    }
    // use exact schema given
    namespaceId = get_namespace_oid(newRelation.schemaname, false);
    // we do not check for USAGE rights here!
  } else if (newRelation.relpersistence === RELPERSISTENCE_TEMP) {
    // Initialize temp namespace
    AccessTempTableNamespace(false);
    return myTempNamespace;
  } else {
    // use the default creation namespace
    recomputeNamespacePath();
    if (activeTempCreationPending) {
      // Need to initialize temp namespace
      AccessTempTableNamespace(true);
      return myTempNamespace;
    }
    namespaceId = activeCreationNamespace;
    if (namespaceId === 0) {
      throw ereport(21, $c, 703, 'RangeVarGetCreationNamespace')(errcode(1411), errmsg("no schema has been selected to create in"));
    }
  }
  // Note: callers will check for CREATE rights when appropriate
  return namespaceId;
}

/**
 * RangeVarGetAndCheckCreationNamespace
 *
 * This function returns the OID of the namespace in which a new relation
 * with a given name should be created.  If the user does not have CREATE
 * permission on the target namespace, this function will instead signal
 * an ERROR.
 *
 * If non-NULL, *existing_relation_id is set to the OID of any existing relation
 * with the same name which already exists in that namespace, or to InvalidOid
 * if no such relation exists.
 *
 * If lockmode != NoLock, the specified lock mode is acquired on the existing
 * relation, if any, provided that the current user owns the target relation.
 * However, if lockmode != NoLock and the user does not own the target
 * relation, we throw an ERROR, as we must not try to lock relations the
 * user does not have permissions on.
 *
 * As a side effect, this function acquires AccessShareLock on the target
 * namespace.  Without this, the namespace could be dropped before our
 * transaction commits, leaving behind relations with relnamespace pointing
 * to a no-longer-existent namespace.
 *
 * As a further side-effect, if the selected namespace is a temporary namespace,
 * we mark the RangeVar as RELPERSISTENCE_TEMP.
 */
export function RangeVarGetAndCheckCreationNamespace(relation: RangeVar, lockmode: LOCKMODE, existing_relation_id: Arr<Oid>): Oid {
  let inval_count: bigint = 0n;
  let relid: Oid = 0;
  let oldrelid: Oid = InvalidOid;
  let nspid: Oid = 0;
  let oldnspid: Oid = InvalidOid;
  let retry: boolean = false;
  // We check the catalog name and then ignore it.
  if (relation.catalogname) {
    if (strcmp(relation.catalogname, get_database_name(MyDatabaseId)) !== 0) {
      throw ereport(21, $c, 757, 'RangeVarGetAndCheckCreationNamespace')(errcode(1088), errmsg("cross-database references are not implemented: \"%s.%s.%s\"", relation.catalogname, relation.schemaname, relation.relname));
    }
  }
  // As in RangeVarGetRelidExtended(), we guard against concurrent DDL
  // operations by tracking whether any invalidation messages are processed
  // while we're doing the name lookups and acquiring locks.  See comments
  // in that function for a more detailed explanation of this logic.
  for (;;) {
    let aclresult: AclResult = 0;
    inval_count = SharedInvalidMessageCounter;
    // Look up creation namespace and check for existing relation.
    nspid = RangeVarGetCreationNamespace(relation);
    if (existing_relation_id !== null) {
      relid = get_relname_relid(relation.relname, nspid);
    } else {
      relid = InvalidOid;
    }
    // In bootstrap processing mode, we don't bother with permissions or
    // locking.  Permissions might not be working yet, and locking is
    // unnecessary.
    if (Mode === BootstrapProcessing) {
      break;
    }
    // Check namespace permissions.
    aclresult = object_aclcheck(NamespaceRelationId, nspid, GetUserId(), 512n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(nspid));
    }
    if (retry) {
      // If nothing changed, we're done.
      if (relid === oldrelid && nspid === oldnspid) {
        break;
      }
      // If creation namespace has changed, give up old lock.
      if (nspid !== oldnspid) {
        UnlockDatabaseObject(NamespaceRelationId, oldnspid, 0, AccessShareLock);
      }
      // If name points to something different, give up old lock.
      if (relid !== oldrelid && oldrelid !== 0 && lockmode !== NoLock) {
        UnlockRelationOid(oldrelid, lockmode);
      }
    }
    // Lock namespace.
    if (nspid !== oldnspid) {
      LockDatabaseObject(NamespaceRelationId, nspid, 0, AccessShareLock);
    }
    // Lock relation, if required if and we have permission.
    if (lockmode !== NoLock && relid !== 0) {
      if (!object_ownercheck(RelationRelationId, relid, GetUserId())) {
        aclcheck_error(ACLCHECK_NOT_OWNER, get_relkind_objtype(get_rel_relkind(relid)), relation.relname);
      }
      if (relid !== oldrelid) {
        LockRelationOid(relid, lockmode);
      }
    }
    // If no invalidation message were processed, we're done!
    if (inval_count === SharedInvalidMessageCounter) {
      break;
    }
    // Something may have changed, so recheck our work.
    retry = true;
    oldrelid = relid;
    oldnspid = nspid;
  }
  RangeVarAdjustRelationPersistence(relation, nspid);
  if (existing_relation_id !== null) {
    existing_relation_id[0] = relid;
  }
  return nspid;
}

/**
 * Adjust the relpersistence for an about-to-be-created relation based on the
 * creation namespace, and throw an error for invalid combinations.
 */
export function RangeVarAdjustRelationPersistence(newRelation: RangeVar, nspid: Oid): void {
  switch (newRelation.relpersistence) {
    case RELPERSISTENCE_TEMP:
      if (!isTempOrTempToastNamespace(nspid)) {
        if (isAnyTempNamespace(nspid)) {
          throw ereport(21, $c, 855, 'RangeVarAdjustRelationPersistence')(errcode(101056644), errmsg("cannot create relations in temporary schemas of other sessions"));
        } else {
          throw ereport(21, $c, 859, 'RangeVarAdjustRelationPersistence')(errcode(101056644), errmsg("cannot create temporary relation in non-temporary schema"));
        }
      }
      break;
    case RELPERSISTENCE_PERMANENT:
      if (isTempOrTempToastNamespace(nspid)) {
        newRelation.relpersistence = RELPERSISTENCE_TEMP;
      } else if (isAnyTempNamespace(nspid)) {
        throw ereport(21, $c, 868, 'RangeVarAdjustRelationPersistence')(errcode(101056644), errmsg("cannot create relations in temporary schemas of other sessions"));
      }
      break;
    default:
      if (isAnyTempNamespace(nspid)) {
        throw ereport(21, $c, 874, 'RangeVarAdjustRelationPersistence')(errcode(101056644), errmsg("only temporary relations may be created in temporary schemas"));
      }
  }
}

/**
 * RelnameGetRelid
 *   Try to resolve an unqualified relation name.
 *   Returns OID if relation found in search path, else InvalidOid.
 */
export function RelnameGetRelid(relname: Ptr): Oid {
  let relid: Oid = 0;
  let l: ListCell = null;
  recomputeNamespacePath();
  for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const namespaceId: Oid = l.oid_value;
    relid = get_relname_relid(relname, namespaceId);
    if (relid !== 0) {
      return relid;
    }
  }
  // Not found in path
  return InvalidOid;
}

/**
 * RelationIsVisible
 *   Determine whether a relation (identified by OID) is visible in the
 *   current search path.  Visible means "would be found by searching
 *   for the unqualified relation name".
 */
export function RelationIsVisible(relid: Oid): boolean {
  return RelationIsVisibleExt(relid, null);
}

/**
 * RelationIsVisibleExt
 *   As above, but if the relation isn't found and is_missing is not NULL,
 *   then set *is_missing = true and return false instead of throwing
 *   an error.  (Caller must initialize *is_missing = false.)
 */
export function RelationIsVisibleExt(relid: Oid, is_missing: Arr<boolean>): boolean {
  let reltup: HeapTupleData = null;
  let relform: FormData_pg_class = null;
  let relnamespace: Oid = 0;
  let visible: boolean = false;
  reltup = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (reltup === null) {
    if (is_missing !== null) {
      is_missing[0] = true;
      return false;
    }
    throw elog(21, $c, 941, 'RelationIsVisibleExt')("cache lookup failed for relation %u", relid);
  }
  relform = FormData_pg_class.of(GETSTRUCT(reltup));
  recomputeNamespacePath();
  // Quick check: if it ain't in the path at all, it ain't visible. Items in
  // the system namespace are surely in the path and so we needn't even do
  // list_member_oid() for them.
  relnamespace = relform.relnamespace;
  if (relnamespace !== PG_CATALOG_NAMESPACE && !list_member_oid(activeSearchPath, relnamespace)) {
    visible = false;
  } else {
    // If it is in the path, it might still not be visible; it could be
    // hidden by another relation of the same name earlier in the path. So
    // we must do a slow check for conflicting relations.
    const relname: Ptr = relform.relname.data;
    let l: ListCell = null;
    visible = false;
    for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const namespaceId: Oid = l.oid_value;
      if (namespaceId === relnamespace) {
        // Found it first in path
        visible = true;
        break;
      }
      if (get_relname_relid(relname, namespaceId) !== 0) {
        // Found something else first in path
        break;
      }
    }
  }
  ReleaseSysCache(reltup);
  return visible;
}

/**
 * TypenameGetTypid
 *   Wrapper for binary compatibility.
 */
export function TypenameGetTypid(typname: Ptr): Oid {
  return TypenameGetTypidExtended(typname, true);
}

/**
 * TypenameGetTypidExtended
 *   Try to resolve an unqualified datatype name.
 *   Returns OID if type found in search path, else InvalidOid.
 *
 * This is essentially the same as RelnameGetRelid.
 */
export function TypenameGetTypidExtended(typname: Ptr, temp_ok: boolean): Oid {
  let typid: Oid = 0;
  let l: ListCell = null;
  recomputeNamespacePath();
  for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const namespaceId: Oid = l.oid_value;
    if (!temp_ok && namespaceId === myTempNamespace) {
      continue;
    }
    // do not look in temp namespace
    typid = GetSysCacheOid(TYPENAMENSP, 1, typname ?? 0, ObjectIdGetDatum(namespaceId), 0, 0);
    if (typid !== 0) {
      return typid;
    }
  }
  // Not found in path
  return InvalidOid;
}

/**
 * TypeIsVisible
 *   Determine whether a type (identified by OID) is visible in the
 *   current search path.  Visible means "would be found by searching
 *   for the unqualified type name".
 */
export function TypeIsVisible(typid: Oid): boolean {
  return TypeIsVisibleExt(typid, null);
}

/**
 * TypeIsVisibleExt
 *   As above, but if the type isn't found and is_missing is not NULL,
 *   then set *is_missing = true and return false instead of throwing
 *   an error.  (Caller must initialize *is_missing = false.)
 */
export function TypeIsVisibleExt(typid: Oid, is_missing: Arr<boolean>): boolean {
  let typtup: HeapTupleData = null;
  let typform: FormData_pg_type = null;
  let typnamespace: Oid = 0;
  let visible: boolean = false;
  typtup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (typtup === null) {
    if (is_missing !== null) {
      is_missing[0] = true;
      return false;
    }
    throw elog(21, $c, 1068, 'TypeIsVisibleExt')("cache lookup failed for type %u", typid);
  }
  typform = FormData_pg_type.of(GETSTRUCT(typtup));
  recomputeNamespacePath();
  // Quick check: if it ain't in the path at all, it ain't visible. Items in
  // the system namespace are surely in the path and so we needn't even do
  // list_member_oid() for them.
  typnamespace = typform.typnamespace;
  if (typnamespace !== PG_CATALOG_NAMESPACE && !list_member_oid(activeSearchPath, typnamespace)) {
    visible = false;
  } else {
    // If it is in the path, it might still not be visible; it could be
    // hidden by another type of the same name earlier in the path. So we
    // must do a slow check for conflicting types.
    const typname: Ptr = typform.typname.data;
    let l: ListCell = null;
    visible = false;
    for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const namespaceId: Oid = l.oid_value;
      if (namespaceId === typnamespace) {
        // Found it first in path
        visible = true;
        break;
      }
      if (SearchSysCacheExists(TYPENAMENSP, typname ?? 0, ObjectIdGetDatum(namespaceId), 0, 0)) {
        // Found something else first in path
        break;
      }
    }
  }
  ReleaseSysCache(typtup);
  return visible;
}

/**
 * FuncnameGetCandidates
 *   Given a possibly-qualified routine name, argument count, and arg names,
 *   retrieve a list of the possible matches.
 *
 * If nargs is -1, we return all routines matching the given name,
 * regardless of argument count.  (argnames must be NIL, and expand_variadic
 * and expand_defaults must be false, in this case.)
 *
 * If argnames isn't NIL, we are considering a named- or mixed-notation call,
 * and only routines having all the listed argument names will be returned.
 * (We assume that length(argnames) <= nargs and all the passed-in names are
 * distinct.)  The returned structs will include an argnumbers array showing
 * the actual argument index for each logical argument position.
 *
 * If expand_variadic is true, then variadic functions having the same number
 * or fewer arguments will be retrieved, with the variadic argument and any
 * additional argument positions filled with the variadic element type.
 * nvargs in the returned struct is set to the number of such arguments.
 * If expand_variadic is false, variadic arguments are not treated specially,
 * and the returned nvargs will always be zero.
 *
 * If expand_defaults is true, functions that could match after insertion of
 * default argument values will also be retrieved.  In this case the returned
 * structs could have nargs > passed-in nargs, and ndargs is set to the number
 * of additional args (which can be retrieved from the function's
 * proargdefaults entry).
 *
 * If include_out_arguments is true, then OUT-mode arguments are considered to
 * be included in the argument list.  Their types are included in the returned
 * arrays, and argnumbers are indexes in proallargtypes not proargtypes.
 * We also set nominalnargs to be the length of proallargtypes not proargtypes.
 * Otherwise OUT-mode arguments are ignored.
 *
 * It is not possible for nvargs and ndargs to both be nonzero in the same
 * list entry, since default insertion allows matches to functions with more
 * than nargs arguments while the variadic transformation requires the same
 * number or less.
 *
 * When argnames isn't NIL, the returned args[] type arrays are not ordered
 * according to the functions' declarations, but rather according to the call:
 * first any positional arguments, then the named arguments, then defaulted
 * arguments (if needed and allowed by expand_defaults).  The argnumbers[]
 * array can be used to map this back to the catalog information.
 * argnumbers[k] is set to the proargtypes or proallargtypes index of the
 * k'th call argument.
 *
 * We search a single namespace if the function name is qualified, else
 * all namespaces in the search path.  In the multiple-namespace case,
 * we arrange for entries in earlier namespaces to mask identical entries in
 * later namespaces.
 *
 * When expanding variadics, we arrange for non-variadic functions to mask
 * variadic ones if the expanded argument list is the same.  It is still
 * possible for there to be conflicts between different variadic functions,
 * however.
 *
 * It is guaranteed that the return list will never contain multiple entries
 * with identical argument lists.  When expand_defaults is true, the entries
 * could have more than nargs positions, but we still guarantee that they are
 * distinct in the first nargs positions.  However, if argnames isn't NIL or
 * either expand_variadic or expand_defaults is true, there might be multiple
 * candidate functions that expand to identical argument lists.  Rather than
 * throw error here, we report such situations by returning a single entry
 * with oid = 0 that represents a set of such conflicting candidates.
 * The caller might end up discarding such an entry anyway, but if it selects
 * such an entry it should react as though the call were ambiguous.
 *
 * We return an empty list (NULL) if no suitable matches can be found.
 * If the function name was schema-qualified with a schema that does not
 * exist, then we return an empty list if missing_ok is true and otherwise
 * throw an error.  (missing_ok does not affect the behavior otherwise.)
 *
 * The output argument *fgc_flags is filled with a bitmask indicating how
 * far we were able to match the supplied information.  This is not of much
 * interest if any candidates were found, but if not, it can help callers
 * produce an on-point error message.
 */
export function FuncnameGetCandidates(names: List, nargs: number, argnames: List, expand_variadic: boolean, expand_defaults: boolean, include_out_arguments: boolean, missing_ok: boolean, fgc_flags: Arr<number>): _FuncCandidateList {
  let resultList: _FuncCandidateList = null;
  let any_special: boolean = false;
  const schemaname = [null] as Arr<Ptr>;
  const funcname = [null] as Arr<Ptr>;
  let namespaceId: Oid = 0;
  let catlist: CatCList = null;
  let i: number = 0;
  // check for caller error
  // initialize output fgc_flags to empty
  fgc_flags[0] = 0;
  // deconstruct the name list
  DeconstructQualifiedName(names, schemaname, funcname);
  if (schemaname[0]) {
    // use exact schema given
    fgc_flags[0] |= FGC_SCHEMA_GIVEN; // report that a schema is given
    namespaceId = LookupExplicitNamespace(schemaname[0], missing_ok);
    if (namespaceId === 0) {
      return null;
    }
    fgc_flags[0] |= FGC_SCHEMA_EXISTS; // report that the schema exists
  } else {
    // flag to indicate we need namespace search
    namespaceId = InvalidOid;
    recomputeNamespacePath();
  }
  // Search syscache by name only
  catlist = SearchSysCacheList(PROCNAMEARGSNSP, 1, CStringGetDatum(funcname[0]), 0, 0);
  for (i = 0; i < catlist.n_members; i++) {
    const proctup: HeapTupleData = catlist.members[i].tuple;
    const procform: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(proctup));
    let proargtypes: Arr<Oid> = procform.proargtypes.values;
    let pronargs: number = procform.pronargs;
    let effective_nargs: number = 0;
    let pathpos: number = 0;
    let variadic: boolean = false;
    let use_defaults: boolean = false;
    let va_elem_type: Oid = 0;
    const argnumbers = [null] as Arr<Arr<number>>;
    let newResult: _FuncCandidateList = null;
    fgc_flags[0] |= FGC_NAME_EXISTS; // the name is present in pg_proc
    if (namespaceId !== 0) {
      // Consider only procs in specified namespace
      if (procform.pronamespace !== namespaceId) {
        continue;
      }
    } else {
      // Consider only procs that are in the search path and are not in
      // the temp namespace.
      let nsp: ListCell = null;
      for (let nsp__state = { l: activeSearchPath, i: 0 } as ForEachState; nsp__state.l !== null && nsp__state.i < nsp__state.l.length ? (nsp = ListCell.at(nsp__state.l.elements, nsp__state.i), 1) : (nsp = null, 0); nsp__state.i++) {
        if (procform.pronamespace === nsp.oid_value && procform.pronamespace !== myTempNamespace) {
          break;
        }
        pathpos++;
      }
      if (nsp === null) {
        continue;
      }
      // proc is not in search path
    }
    fgc_flags[0] |= FGC_NAME_VISIBLE; // routine is in the right schema
    // If we are asked to match to OUT arguments, then use the
    // proallargtypes array (which includes those); otherwise use
    // proargtypes (which doesn't).  Of course, if proallargtypes is null,
    // we always use proargtypes.
    if (include_out_arguments) {
      let proallargtypes: Datum = 0;
      const isNull = [false];
      proallargtypes = SysCacheGetAttr(PROCNAMEARGSNSP, proctup, Anum_pg_proc_proallargtypes, isNull);
      if (!isNull[0]) {
        const arr: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(proallargtypes)));
        pronargs = readI32(arr.$add(ArrayType.$size));
        if (arr.ndim !== 1 || pronargs < 0 || arr.dataoffset !== 0 || arr.elemtype !== OIDOID) {
          throw elog(21, $c, 1306, 'FuncnameGetCandidates')("proallargtypes is not a 1-D Oid array or it contains nulls");
        }
        proargtypes = arrAt(arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "u32");
      }
    }
    if (argnames !== null) {
      // Call uses named or mixed notation
      //
      // Check argument count. // -1 not supported with argnames
      if (pronargs > nargs && expand_defaults) {
        // Ignore if not enough default expressions
        if (nargs + procform.pronargdefaults < pronargs) {
          continue;
        }
        use_defaults = true;
      } else {
        use_defaults = false;
      }
      // Ignore if it doesn't match requested argument count
      if (pronargs !== nargs && !use_defaults) {
        continue;
      }
      // We found a routine with a suitable number of arguments
      fgc_flags[0] |= FGC_ARGCOUNT_MATCH;
      // Check for argument name match, generate positional mapping
      if (!MatchNamedCall(proctup, nargs, argnames, include_out_arguments, pronargs, argnumbers, fgc_flags)) {
        continue;
      }
      // Named or mixed notation can match a variadic function only if
      // expand_variadic is off; otherwise there is no way to match the
      // presumed-nameless parameters expanded from the variadic array.
      // However, we postpone the check until here because we want to
      // perform argument name matching anyway (using the variadic array
      // argument's name).  This allows us to give an on-point error
      // message if the user forgets to say VARIADIC in what would have
      // been a valid call with it.
      if (procform.provariadic !== 0 && expand_variadic) {
        continue;
      }
      va_elem_type = InvalidOid;
      variadic = false;
      // We found a fully-valid call using argument names
      fgc_flags[0] |= FGC_ARGNAMES_VALID;
      // Named argument matching is always "special"
      any_special = true;
    } else {
      // Call uses positional notation
      //
      // Check if function is variadic, and get variadic element type if
      // so.  If expand_variadic is false, we should just ignore
      // variadic-ness.
      if (pronargs <= nargs && expand_variadic) {
        va_elem_type = procform.provariadic;
        variadic = va_elem_type !== 0;
        any_special = (+any_special | +variadic) !== 0;
      } else {
        va_elem_type = InvalidOid;
        variadic = false;
      }
      // Check if function can match by using parameter defaults.
      if (pronargs > nargs && expand_defaults) {
        // Ignore if not enough default expressions
        if (nargs + procform.pronargdefaults < pronargs) {
          continue;
        }
        use_defaults = true;
        any_special = true;
      } else {
        use_defaults = false;
      }
      // Ignore if it doesn't match requested argument count
      if (nargs >= 0 && pronargs !== nargs && !variadic && !use_defaults) {
        continue;
      }
      // We found a routine with a suitable number of arguments
      fgc_flags[0] |= FGC_ARGCOUNT_MATCH;
    }
    // We must compute the effective argument list so that we can easily
    // compare it to earlier results.  We waste a palloc cycle if it gets
    // masked by an earlier result, but really that's a pretty infrequent
    // case so it's not worth worrying about.
    effective_nargs = pronargs > nargs ? pronargs : nargs;
    newResult = allocOf(_FuncCandidateList, 40 /* args */ + effective_nargs * 4);
    newResult.pathpos = pathpos;
    newResult.oid = procform.oid;
    newResult.nominalnargs = pronargs;
    newResult.nargs = effective_nargs;
    newResult.argnumbers = argnumbers[0];
    if (argnumbers[0]) {
      // Re-order the argument types into call's logical order
      for (let j: number = 0; j < pronargs; j++) {
        newResult.args[j] = proargtypes[argnumbers[0][j]];
      }
    } else {
      // Simple positional case, just copy proargtypes as-is
      copyNumbers(newResult.args, 0, proargtypes, 0, "u32", pronargs * 4);
    }
    if (variadic) {
      newResult.nvargs = effective_nargs - pronargs + 1;
      // Expand variadic argument into N copies of element type
      for (let j: number = pronargs - 1; j < effective_nargs; j++) {
        newResult.args[j] = va_elem_type;
      }
    } else {
      newResult.nvargs = 0;
    }
    newResult.ndargs = use_defaults ? pronargs - nargs : 0;
    // Does it have the same arguments as something we already accepted?
    // If so, decide what to do to avoid returning duplicate argument
    // lists.  We can skip this check for the single-namespace case if no
    // special (named, variadic or defaults) match has been made, since
    // then the unique index on pg_proc guarantees all the matches have
    // different argument lists.
    if (resultList !== null && (any_special || namespaceId === 0)) {
      // If we have an ordered list from SearchSysCacheList (the normal
      // case), then any conflicting proc must immediately adjoin this
      // one in the list, so we only need to look at the newest result
      // item.  If we have an unordered list, we have to scan the whole
      // result list.  Also, if either the current candidate or any
      // previous candidate is a special match, we can't assume that
      // conflicts are adjacent.
      //
      // We ignore defaulted arguments in deciding what is a match.
      let prevResult: _FuncCandidateList = null;
      if (catlist.ordered && !any_special) {
        // ndargs must be 0 if !any_special
        if (effective_nargs === resultList.nargs && compareAs(newResult.args, "u32", resultList.args, "u32", effective_nargs * 4) === 0) {
          prevResult = resultList;
        } else {
          prevResult = null;
        }
      } else {
        const cmp_nargs: number = newResult.nargs - newResult.ndargs;
        for (prevResult = resultList; prevResult; prevResult = prevResult.next) {
          if (cmp_nargs === prevResult.nargs - prevResult.ndargs && compareAs(newResult.args, "u32", prevResult.args, "u32", cmp_nargs * 4) === 0) {
            break;
          }
        }
      }
      if (prevResult) {
        // We have a match with a previous result.  Decide which one
        // to keep, or mark it ambiguous if we can't decide.  The
        // logic here is preference > 0 means prefer the old result,
        // preference < 0 means prefer the new, preference = 0 means
        // ambiguous.
        let preference: number = 0;
        if (pathpos !== prevResult.pathpos) {
          // Prefer the one that's earlier in the search path.
          preference = pathpos - prevResult.pathpos;
        } else if (variadic && prevResult.nvargs === 0) {
          // With variadic functions we could have, for example,
          // both foo(numeric) and foo(variadic numeric[]) in the
          // same namespace; if so we prefer the non-variadic match
          // on efficiency grounds.
          preference = 1;
        } else if (!variadic && prevResult.nvargs > 0) {
          preference = -1;
        } else {
          // We can't decide.  This can happen with, for example,
          // both foo(numeric, variadic numeric[]) and
          // foo(variadic numeric[]) in the same namespace, or
          // both foo(int) and foo (int, int default something)
          // in the same namespace, or both foo(a int, b text)
          // and foo(b text, a int) in the same namespace.
          preference = 0;
        }
        if (preference > 0) {
          // keep previous result
          pfree(newResult);
          continue;
        } else if (preference < 0) {
          // remove previous result from the list
          if (prevResult === resultList) {
            resultList = prevResult.next;
          } else {
            let prevPrevResult: _FuncCandidateList = null;
            for (prevPrevResult = resultList; prevPrevResult; prevPrevResult = prevPrevResult.next) {
              if (prevResult === prevPrevResult.next) {
                prevPrevResult.next = prevResult.next;
                break;
              }
            } // assert we found it
          }
          pfree(prevResult);
          // fall through to add newResult to list
        } else {
          // mark old result as ambiguous, discard new
          prevResult.oid = InvalidOid;
          pfree(newResult);
          continue;
        }
      }
    }
    // Okay to add it to result list
    newResult.next = resultList;
    resultList = newResult;
  }
  ReleaseCatCacheList(catlist);
  return resultList;
}

/**
 * MatchNamedCall
 *   Given a pg_proc heap tuple and a call's list of argument names,
 *   check whether the function could match the call.
 *
 * The call could match if all supplied argument names are accepted by
 * the function, in positions after the last positional argument, and there
 * are defaults for all unsupplied arguments.
 *
 * If include_out_arguments is true, we are treating OUT arguments as
 * included in the argument list.  pronargs is the number of arguments
 * we're considering (the length of either proargtypes or proallargtypes).
 *
 * The number of positional arguments is nargs - list_length(argnames).
 * Note caller has already done basic checks on argument count.
 *
 * On match, return true and fill *argnumbers with a palloc'd array showing
 * the mapping from call argument positions to actual function argument
 * numbers.  Defaulted arguments are included in this map, at positions
 * after the last supplied argument.
 *
 * We also add flag bits to *fgc_flags reporting on how far the match got.
 */
export function MatchNamedCall(proctup: HeapTupleData, nargs: number, argnames: List, include_out_arguments: boolean, pronargs: number, argnumbers: Arr<Arr<number>>, fgc_flags: Arr<number>): boolean {
  const procform: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(proctup));
  const numposargs: number = nargs - list_length(argnames);
  let pronallargs: number = 0;
  const p_argtypes = [null] as Arr<Arr<Oid>>;
  const p_argnames = [null] as Arr<Arr<Ptr>>;
  const p_argmodes = [null] as Arr<Ptr>;
  let arggiven: Arr<boolean> = null;
  let arg_filled_twice: boolean = false;
  const isnull = [false];
  let ap: number = 0; // call args position
  let pp: number = 0; // proargs position
  let lc: ListCell = null;
  // Ignore this function if its proargnames is null
  SysCacheGetAttr(PROCOID, proctup, Anum_pg_proc_proargnames, isnull);
  if (isnull[0]) {
    return false;
  }
  // OK, let's extract the argument names and types
  pronallargs = get_func_arg_info(proctup, p_argtypes, p_argnames, p_argmodes);
  // initialize state for matching
  argnumbers[0] = numbers(Int32Array, pronargs);
  arggiven = newArray(pronallargs, false);
  // there are numposargs positional args before the named args
  for (ap = 0; ap < numposargs; ap++) {
    argnumbers[0][ap] = ap;
    arggiven[ap] = true;
  }
  // now examine the named args
  for (let lc__state = { l: argnames, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const argname: Ptr = lc.ptr_value;
    let found: boolean = false;
    let i: number = 0;
    pp = 0;
    found = false;
    for (i = 0; i < pronallargs; i++) {
      // consider only input params, except with include_out_arguments
      if (!include_out_arguments && p_argmodes[0] !== null && (p_argmodes[0].$i8(i) !== FUNC_PARAM_IN && p_argmodes[0].$i8(i) !== FUNC_PARAM_INOUT && p_argmodes[0].$i8(i) !== FUNC_PARAM_VARIADIC)) {
        continue;
      }
      if (p_argnames[0][i] !== null && strcmp(p_argnames[0][i], argname) === 0) {
        // note if argname matches a positional argument
        if (arggiven[pp]) {
          arg_filled_twice = true;
        }
        arggiven[pp] = true;
        argnumbers[0][ap] = pp;
        found = true;
        break;
      }
      // increase pp only for considered parameters
      pp++;
    }
    // if name isn't in proargnames, fail
    if (!found) {
      return false;
    }
    ap++;
  } // processed all actual parameters
  // If we get here, the function did match all the supplied argnames
  fgc_flags[0] |= FGC_ARGNAMES_MATCH;
  // ... however, some of them might have been placed wrong
  if (arg_filled_twice) {
    return false; // some argname matched a positional argument
  }
  // If we get here, the call doesn't have invalid mixed notation
  fgc_flags[0] |= FGC_ARGNAMES_NONDUP;
  // Check for default arguments
  if (nargs < pronargs) {
    const first_arg_with_default: number = pronargs - procform.pronargdefaults;
    for (pp = numposargs; pp < pronargs; pp++) {
      if (arggiven[pp]) {
        continue;
      }
      // fail if arg not given and no default available
      if (pp < first_arg_with_default) {
        return false;
      }
      argnumbers[0][ap++] = pp;
    }
  } // processed all function parameters
  // If we get here, the call supplies all the required arguments
  fgc_flags[0] |= FGC_ARGNAMES_ALL;
  return true;
}

/**
 * FunctionIsVisible
 *   Determine whether a function (identified by OID) is visible in the
 *   current search path.  Visible means "would be found by searching
 *   for the unqualified function name with exact argument matches".
 */
export function FunctionIsVisible(funcid: Oid): boolean {
  return FunctionIsVisibleExt(funcid, null);
}

/**
 * FunctionIsVisibleExt
 *   As above, but if the function isn't found and is_missing is not NULL,
 *   then set *is_missing = true and return false instead of throwing
 *   an error.  (Caller must initialize *is_missing = false.)
 */
export function FunctionIsVisibleExt(funcid: Oid, is_missing: Arr<boolean>): boolean {
  let proctup: HeapTupleData = null;
  let procform: FormData_pg_proc = null;
  let pronamespace: Oid = 0;
  let visible: boolean = false;
  proctup = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (proctup === null) {
    if (is_missing !== null) {
      is_missing[0] = true;
      return false;
    }
    throw elog(21, $c, 1770, 'FunctionIsVisibleExt')("cache lookup failed for function %u", funcid);
  }
  procform = FormData_pg_proc.of(GETSTRUCT(proctup));
  recomputeNamespacePath();
  // Quick check: if it ain't in the path at all, it ain't visible. Items in
  // the system namespace are surely in the path and so we needn't even do
  // list_member_oid() for them.
  pronamespace = procform.pronamespace;
  if (pronamespace !== PG_CATALOG_NAMESPACE && !list_member_oid(activeSearchPath, pronamespace)) {
    visible = false;
  } else {
    // If it is in the path, it might still not be visible; it could be
    // hidden by another proc of the same name and arguments earlier in
    // the path.  So we must do a slow check to see if this is the same
    // proc that would be found by FuncnameGetCandidates.
    const proname: Ptr = procform.proname.data;
    const nargs: number = procform.pronargs;
    let clist: _FuncCandidateList = null;
    const fgc_flags = [0];
    visible = false;
    clist = FuncnameGetCandidates(list_make1_impl(T_List, list_make_ptr_cell(makeString(proname))), nargs, null, false, false, false, false, fgc_flags);
    for (; clist; clist = clist.next) {
      if (compareAs(clist.args, "u32", procform.proargtypes.values, "u32", nargs * 4) === 0) {
        // Found the expected entry; is it the right proc?
        visible = clist.oid === funcid;
        break;
      }
    }
  }
  ReleaseSysCache(proctup);
  return visible;
}

/**
 * OpernameGetOprid
 *   Given a possibly-qualified operator name and exact input datatypes,
 *   look up the operator.  Returns InvalidOid if not found.
 *
 * Pass oprleft = InvalidOid for a prefix op.
 *
 * If the operator name is not schema-qualified, it is sought in the current
 * namespace search path.  If the name is schema-qualified and the given
 * schema does not exist, InvalidOid is returned.
 */
export function OpernameGetOprid(names: List, oprleft: Oid, oprright: Oid): Oid {
  const schemaname = [null] as Arr<Ptr>;
  const opername = [null] as Arr<Ptr>;
  let catlist: CatCList = null;
  let l: ListCell = null;
  // deconstruct the name list
  DeconstructQualifiedName(names, schemaname, opername);
  if (schemaname[0]) {
    // search only in exact schema given
    let namespaceId: Oid = 0;
    namespaceId = LookupExplicitNamespace(schemaname[0], true);
    if (namespaceId !== 0) {
      let opertup: HeapTupleData = null;
      opertup = SearchSysCache4(OPERNAMENSP, CStringGetDatum(opername[0]), ObjectIdGetDatum(oprleft), ObjectIdGetDatum(oprright), ObjectIdGetDatum(namespaceId));
      if (opertup !== null) {
        const operclass: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(opertup));
        const result: Oid = operclass.oid;
        ReleaseSysCache(opertup);
        return result;
      }
    }
    return InvalidOid;
  }
  // Search syscache by name and argument types
  catlist = SearchSysCacheList(OPERNAMENSP, 3, CStringGetDatum(opername[0]), ObjectIdGetDatum(oprleft), ObjectIdGetDatum(oprright));
  if (catlist.n_members === 0) {
    // no hope, fall out early
    ReleaseCatCacheList(catlist);
    return InvalidOid;
  }
  // We have to find the list member that is first in the search path, if
  // there's more than one.  This doubly-nested loop looks ugly, but in
  // practice there should usually be few catlist members.
  recomputeNamespacePath();
  for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const namespaceId: Oid = l.oid_value;
    let i: number = 0;
    if (namespaceId === myTempNamespace) {
      continue;
    }
    // do not look in temp namespace
    for (i = 0; i < catlist.n_members; i++) {
      const opertup: HeapTupleData = catlist.members[i].tuple;
      const operform: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(opertup));
      if (operform.oprnamespace === namespaceId) {
        const result: Oid = operform.oid;
        ReleaseCatCacheList(catlist);
        return result;
      }
    }
  }
  ReleaseCatCacheList(catlist);
  return InvalidOid;
}

/**
 * OpernameGetCandidates
 *   Given a possibly-qualified operator name and operator kind,
 *   retrieve a list of the possible matches.
 *
 * If oprkind is '\0', we return all operators matching the given name,
 * regardless of arguments.
 *
 * We search a single namespace if the operator name is qualified, else
 * all namespaces in the search path.  The return list will never contain
 * multiple entries with identical argument lists --- in the multiple-
 * namespace case, we arrange for entries in earlier namespaces to mask
 * identical entries in later namespaces.
 *
 * The returned items always have two args[] entries --- the first will be
 * InvalidOid for a prefix oprkind.  nargs is always 2, too.
 *
 * We return an empty list (NULL) if no suitable matches can be found.  If the
 * operator name was schema-qualified with a schema that does not exist, then
 * we return an empty list if missing_schema_ok is true and otherwise throw an
 * error.  (missing_schema_ok does not affect the behavior otherwise.)
 *
 * The output argument *fgc_flags is filled with a bitmask indicating how
 * far we were able to match the supplied information.  This is not of much
 * interest if any candidates were found, but if not, it can help callers
 * produce an on-point error message.
 */
export function OpernameGetCandidates(names: List, oprkind: number, missing_schema_ok: boolean, fgc_flags: Arr<number>): _FuncCandidateList {
  let resultList: _FuncCandidateList = null;
  let resultSpace: Ptr = null;
  let nextResult: number = 0;
  const schemaname = [null] as Arr<Ptr>;
  const opername = [null] as Arr<Ptr>;
  let namespaceId: Oid = 0;
  let catlist: CatCList = null;
  let i: number = 0;
  // initialize output fgc_flags to empty
  fgc_flags[0] = 0;
  // deconstruct the name list
  DeconstructQualifiedName(names, schemaname, opername);
  if (schemaname[0]) {
    // use exact schema given
    fgc_flags[0] |= FGC_SCHEMA_GIVEN; // report that a schema is given
    namespaceId = LookupExplicitNamespace(schemaname[0], missing_schema_ok);
    if (namespaceId === 0) {
      return null;
    }
    fgc_flags[0] |= FGC_SCHEMA_EXISTS; // report that the schema exists
  } else {
    // flag to indicate we need namespace search
    namespaceId = InvalidOid;
    recomputeNamespacePath();
  }
  // Search syscache by name only
  catlist = SearchSysCacheList(OPERNAMENSP, 1, CStringGetDatum(opername[0]), 0, 0);
  // In typical scenarios, most if not all of the operators found by the
  // catcache search will end up getting returned; and there can be quite a
  // few, for common operator names such as '=' or '+'.  To reduce the time
  // spent in palloc, we allocate the result space as an array large enough
  // to hold all the operators.  The original coding of this routine did a
  // separate palloc for each operator, but profiling revealed that the
  // pallocs used an unreasonably large fraction of parsing time.
  if (catlist.n_members > 0) {
    resultSpace = palloc(catlist.n_members * SPACE_PER_OP);
  }
  for (i = 0; i < catlist.n_members; i++) {
    const opertup: HeapTupleData = catlist.members[i].tuple;
    const operform: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(opertup));
    let pathpos: number = 0;
    let newResult: _FuncCandidateList = null;
    // Ignore operators of wrong kind, if specific kind requested
    if (oprkind !== 0 && operform.oprkind !== oprkind) {
      continue;
    }
    fgc_flags[0] |= FGC_NAME_EXISTS; // the name is present in pg_operator
    if (namespaceId !== 0) {
      // Consider only opers in specified namespace
      if (operform.oprnamespace !== namespaceId) {
        continue;
      }
      // No need to check args, they must all be different
    } else {
      // Consider only opers that are in the search path and are not in
      // the temp namespace.
      let nsp: ListCell = null;
      for (let nsp__state = { l: activeSearchPath, i: 0 } as ForEachState; nsp__state.l !== null && nsp__state.i < nsp__state.l.length ? (nsp = ListCell.at(nsp__state.l.elements, nsp__state.i), 1) : (nsp = null, 0); nsp__state.i++) {
        if (operform.oprnamespace === nsp.oid_value && operform.oprnamespace !== myTempNamespace) {
          break;
        }
        pathpos++;
      }
      if (nsp === null) {
        continue;
      }
      // oper is not in search path
      // Okay, it's in the search path, but does it have the same
      // arguments as something we already accepted?  If so, keep only
      // the one that appears earlier in the search path.
      //
      // If we have an ordered list from SearchSysCacheList (the normal
      // case), then any conflicting oper must immediately adjoin this
      // one in the list, so we only need to look at the newest result
      // item.  If we have an unordered list, we have to scan the whole
      // result list.
      if (resultList) {
        let prevResult: _FuncCandidateList = null;
        if (catlist.ordered) {
          if (operform.oprleft === resultList.args[0] && operform.oprright === resultList.args[1]) {
            prevResult = resultList;
          } else {
            prevResult = null;
          }
        } else {
          for (prevResult = resultList; prevResult; prevResult = prevResult.next) {
            if (operform.oprleft === prevResult.args[0] && operform.oprright === prevResult.args[1]) {
              break;
            }
          }
        }
        if (prevResult) {
          // We have a match with a previous result
          if (pathpos > prevResult.pathpos) {
            continue;
          }
          // keep previous result
          // replace previous result
          prevResult.pathpos = pathpos;
          prevResult.oid = operform.oid;
          continue;
          // args are same, of course
        }
      }
    }
    fgc_flags[0] |= FGC_NAME_VISIBLE; // operator is in the right schema
    // Okay to add it to result list
    newResult = allocOf(_FuncCandidateList, 48);
    nextResult = nextResult + SPACE_PER_OP | 0;
    newResult.pathpos = pathpos;
    newResult.oid = operform.oid;
    newResult.nominalnargs = 2;
    newResult.nargs = 2;
    newResult.nvargs = 0;
    newResult.ndargs = 0;
    newResult.argnumbers = null;
    newResult.args[0] = operform.oprleft;
    newResult.args[1] = operform.oprright;
    newResult.next = resultList;
    resultList = newResult;
  }
  ReleaseCatCacheList(catlist);
  return resultList;
}

/**
 * OperatorIsVisible
 *   Determine whether an operator (identified by OID) is visible in the
 *   current search path.  Visible means "would be found by searching
 *   for the unqualified operator name with exact argument matches".
 */
export function OperatorIsVisible(oprid: Oid): boolean {
  return OperatorIsVisibleExt(oprid, null);
}

/**
 * OperatorIsVisibleExt
 *   As above, but if the operator isn't found and is_missing is not NULL,
 *   then set *is_missing = true and return false instead of throwing
 *   an error.  (Caller must initialize *is_missing = false.)
 */
export function OperatorIsVisibleExt(oprid: Oid, is_missing: Arr<boolean>): boolean {
  let oprtup: HeapTupleData = null;
  let oprform: FormData_pg_operator = null;
  let oprnamespace: Oid = 0;
  let visible: boolean = false;
  oprtup = SearchSysCache1(OPEROID, ObjectIdGetDatum(oprid));
  if (oprtup === null) {
    if (is_missing !== null) {
      is_missing[0] = true;
      return false;
    }
    throw elog(21, $c, 2145, 'OperatorIsVisibleExt')("cache lookup failed for operator %u", oprid);
  }
  oprform = FormData_pg_operator.of(GETSTRUCT(oprtup));
  recomputeNamespacePath();
  // Quick check: if it ain't in the path at all, it ain't visible. Items in
  // the system namespace are surely in the path and so we needn't even do
  // list_member_oid() for them.
  oprnamespace = oprform.oprnamespace;
  if (oprnamespace !== PG_CATALOG_NAMESPACE && !list_member_oid(activeSearchPath, oprnamespace)) {
    visible = false;
  } else {
    // If it is in the path, it might still not be visible; it could be
    // hidden by another operator of the same name and arguments earlier
    // in the path.  So we must do a slow check to see if this is the same
    // operator that would be found by OpernameGetOprid.
    const oprname: Ptr = oprform.oprname.data;
    visible = OpernameGetOprid(list_make1_impl(T_List, list_make_ptr_cell(makeString(oprname))), oprform.oprleft, oprform.oprright) === oprid;
  }
  ReleaseSysCache(oprtup);
  return visible;
}

/**
 * OpclassnameGetOpcid
 *   Try to resolve an unqualified index opclass name.
 *   Returns OID if opclass found in search path, else InvalidOid.
 *
 * This is essentially the same as TypenameGetTypid, but we have to have
 * an extra argument for the index AM OID.
 */
export function OpclassnameGetOpcid(amid: Oid, opcname: Ptr): Oid {
  let opcid: Oid = 0;
  let l: ListCell = null;
  recomputeNamespacePath();
  for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const namespaceId: Oid = l.oid_value;
    if (namespaceId === myTempNamespace) {
      continue;
    }
    // do not look in temp namespace
    opcid = GetSysCacheOid(CLAAMNAMENSP, 1, ObjectIdGetDatum(amid), opcname ?? 0, ObjectIdGetDatum(namespaceId), 0);
    if (opcid !== 0) {
      return opcid;
    }
  }
  // Not found in path
  return InvalidOid;
}

/**
 * OpclassIsVisible
 *   Determine whether an opclass (identified by OID) is visible in the
 *   current search path.  Visible means "would be found by searching
 *   for the unqualified opclass name".
 */
export function OpclassIsVisible(opcid: Oid): boolean {
  return OpclassIsVisibleExt(opcid, null);
}

/**
 * OpclassIsVisibleExt
 *   As above, but if the opclass isn't found and is_missing is not NULL,
 *   then set *is_missing = true and return false instead of throwing
 *   an error.  (Caller must initialize *is_missing = false.)
 */
export function OpclassIsVisibleExt(opcid: Oid, is_missing: Arr<boolean>): boolean {
  let opctup: HeapTupleData = null;
  let opcform: FormData_pg_opclass = null;
  let opcnamespace: Oid = 0;
  let visible: boolean = false;
  opctup = SearchSysCache1(CLAOID, ObjectIdGetDatum(opcid));
  if (opctup === null) {
    if (is_missing !== null) {
      is_missing[0] = true;
      return false;
    }
    throw elog(21, $c, 2250, 'OpclassIsVisibleExt')("cache lookup failed for opclass %u", opcid);
  }
  opcform = FormData_pg_opclass.of(GETSTRUCT(opctup));
  recomputeNamespacePath();
  // Quick check: if it ain't in the path at all, it ain't visible. Items in
  // the system namespace are surely in the path and so we needn't even do
  // list_member_oid() for them.
  opcnamespace = opcform.opcnamespace;
  if (opcnamespace !== PG_CATALOG_NAMESPACE && !list_member_oid(activeSearchPath, opcnamespace)) {
    visible = false;
  } else {
    // If it is in the path, it might still not be visible; it could be
    // hidden by another opclass of the same name earlier in the path. So
    // we must do a slow check to see if this opclass would be found by
    // OpclassnameGetOpcid.
    const opcname: Ptr = opcform.opcname.data;
    visible = OpclassnameGetOpcid(opcform.opcmethod, opcname) === opcid;
  }
  ReleaseSysCache(opctup);
  return visible;
}

/**
 * OpfamilynameGetOpfid
 *   Try to resolve an unqualified index opfamily name.
 *   Returns OID if opfamily found in search path, else InvalidOid.
 *
 * This is essentially the same as TypenameGetTypid, but we have to have
 * an extra argument for the index AM OID.
 */
export function OpfamilynameGetOpfid(amid: Oid, opfname: Ptr): Oid {
  let opfid: Oid = 0;
  let l: ListCell = null;
  recomputeNamespacePath();
  for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const namespaceId: Oid = l.oid_value;
    if (namespaceId === myTempNamespace) {
      continue;
    }
    // do not look in temp namespace
    opfid = GetSysCacheOid(OPFAMILYAMNAMENSP, 1, ObjectIdGetDatum(amid), opfname ?? 0, ObjectIdGetDatum(namespaceId), 0);
    if (opfid !== 0) {
      return opfid;
    }
  }
  // Not found in path
  return InvalidOid;
}

/**
 * OpfamilyIsVisible
 *   Determine whether an opfamily (identified by OID) is visible in the
 *   current search path.  Visible means "would be found by searching
 *   for the unqualified opfamily name".
 */
export function OpfamilyIsVisible(opfid: Oid): boolean {
  return OpfamilyIsVisibleExt(opfid, null);
}

/**
 * OpfamilyIsVisibleExt
 *   As above, but if the opfamily isn't found and is_missing is not NULL,
 *   then set *is_missing = true and return false instead of throwing
 *   an error.  (Caller must initialize *is_missing = false.)
 */
export function OpfamilyIsVisibleExt(opfid: Oid, is_missing: Arr<boolean>): boolean {
  let opftup: HeapTupleData = null;
  let opfform: FormData_pg_opfamily = null;
  let opfnamespace: Oid = 0;
  let visible: boolean = false;
  opftup = SearchSysCache1(OPFAMILYOID, ObjectIdGetDatum(opfid));
  if (opftup === null) {
    if (is_missing !== null) {
      is_missing[0] = true;
      return false;
    }
    throw elog(21, $c, 2352, 'OpfamilyIsVisibleExt')("cache lookup failed for opfamily %u", opfid);
  }
  opfform = FormData_pg_opfamily.of(GETSTRUCT(opftup));
  recomputeNamespacePath();
  // Quick check: if it ain't in the path at all, it ain't visible. Items in
  // the system namespace are surely in the path and so we needn't even do
  // list_member_oid() for them.
  opfnamespace = opfform.opfnamespace;
  if (opfnamespace !== PG_CATALOG_NAMESPACE && !list_member_oid(activeSearchPath, opfnamespace)) {
    visible = false;
  } else {
    // If it is in the path, it might still not be visible; it could be
    // hidden by another opfamily of the same name earlier in the path. So
    // we must do a slow check to see if this opfamily would be found by
    // OpfamilynameGetOpfid.
    const opfname: Ptr = opfform.opfname.data;
    visible = OpfamilynameGetOpfid(opfform.opfmethod, opfname) === opfid;
  }
  ReleaseSysCache(opftup);
  return visible;
}

/**
 * lookup_collation
 *   If there's a collation of the given name/namespace, and it works
 *   with the given encoding, return its OID.  Else return InvalidOid.
 */
export function lookup_collation(collname: Ptr, collnamespace: Oid, encoding: number): Oid {
  let collid: Oid = 0;
  let colltup: HeapTupleData = null;
  let collform: FormData_pg_collation = null;
  // Check for encoding-specific entry (exact match)
  collid = GetSysCacheOid(COLLNAMEENCNSP, 1, collname ?? 0, Int32GetDatum(encoding), ObjectIdGetDatum(collnamespace), 0);
  if (collid !== 0) {
    return collid;
  }
  // Check for any-encoding entry.  This takes a bit more work: while libc
  // collations with collencoding = -1 do work with all encodings, ICU
  // collations only work with certain encodings, so we have to check that
  // aspect before deciding it's a match.
  colltup = SearchSysCache3(COLLNAMEENCNSP, collname ?? 0, Int32GetDatum(-1), ObjectIdGetDatum(collnamespace));
  if (colltup === null) {
    return InvalidOid;
  }
  collform = FormData_pg_collation.of(GETSTRUCT(colltup));
  if (collform.collprovider === COLLPROVIDER_ICU) {
    if (is_encoding_supported_by_icu(encoding)) {
      collid = collform.oid;
    } else {
      collid = InvalidOid;
    }
  } else {
    collid = collform.oid;
  }
  ReleaseSysCache(colltup);
  return collid;
}

/**
 * CollationGetCollid
 *   Try to resolve an unqualified collation name.
 *   Returns OID if collation found in search path, else InvalidOid.
 *
 * Note that this will only find collations that work with the current
 * database's encoding.
 */
export function CollationGetCollid(collname: Ptr): Oid {
  const dbencoding: number = GetDatabaseEncoding();
  let l: ListCell = null;
  recomputeNamespacePath();
  for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const namespaceId: Oid = l.oid_value;
    let collid: Oid = 0;
    if (namespaceId === myTempNamespace) {
      continue;
    }
    // do not look in temp namespace
    collid = lookup_collation(collname, namespaceId, dbencoding);
    if (collid !== 0) {
      return collid;
    }
  }
  // Not found in path
  return InvalidOid;
}

/**
 * CollationIsVisible
 *   Determine whether a collation (identified by OID) is visible in the
 *   current search path.  Visible means "would be found by searching
 *   for the unqualified collation name".
 *
 * Note that only collations that work with the current database's encoding
 * will be considered visible.
 */
export function CollationIsVisible(collid: Oid): boolean {
  return CollationIsVisibleExt(collid, null);
}

/**
 * CollationIsVisibleExt
 *   As above, but if the collation isn't found and is_missing is not NULL,
 *   then set *is_missing = true and return false instead of throwing
 *   an error.  (Caller must initialize *is_missing = false.)
 */
export function CollationIsVisibleExt(collid: Oid, is_missing: Arr<boolean>): boolean {
  let colltup: HeapTupleData = null;
  let collform: FormData_pg_collation = null;
  let collnamespace: Oid = 0;
  let visible: boolean = false;
  colltup = SearchSysCache1(COLLOID, ObjectIdGetDatum(collid));
  if (colltup === null) {
    if (is_missing !== null) {
      is_missing[0] = true;
      return false;
    }
    throw elog(21, $c, 2503, 'CollationIsVisibleExt')("cache lookup failed for collation %u", collid);
  }
  collform = FormData_pg_collation.of(GETSTRUCT(colltup));
  recomputeNamespacePath();
  // Quick check: if it ain't in the path at all, it ain't visible. Items in
  // the system namespace are surely in the path and so we needn't even do
  // list_member_oid() for them.
  collnamespace = collform.collnamespace;
  if (collnamespace !== PG_CATALOG_NAMESPACE && !list_member_oid(activeSearchPath, collnamespace)) {
    visible = false;
  } else {
    // If it is in the path, it might still not be visible; it could be
    // hidden by another collation of the same name earlier in the path,
    // or it might not work with the current DB encoding.  So we must do a
    // slow check to see if this collation would be found by
    // CollationGetCollid.
    const collname: Ptr = collform.collname.data;
    visible = CollationGetCollid(collname) === collid;
  }
  ReleaseSysCache(colltup);
  return visible;
}

/**
 * ConversionGetConid
 *   Try to resolve an unqualified conversion name.
 *   Returns OID if conversion found in search path, else InvalidOid.
 *
 * This is essentially the same as RelnameGetRelid.
 */
export function ConversionGetConid(conname: Ptr): Oid {
  let conid: Oid = 0;
  let l: ListCell = null;
  recomputeNamespacePath();
  for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const namespaceId: Oid = l.oid_value;
    if (namespaceId === myTempNamespace) {
      continue;
    }
    // do not look in temp namespace
    conid = GetSysCacheOid(CONNAMENSP, 1, conname ?? 0, ObjectIdGetDatum(namespaceId), 0, 0);
    if (conid !== 0) {
      return conid;
    }
  }
  // Not found in path
  return InvalidOid;
}

/**
 * ConversionIsVisible
 *   Determine whether a conversion (identified by OID) is visible in the
 *   current search path.  Visible means "would be found by searching
 *   for the unqualified conversion name".
 */
export function ConversionIsVisible(conid: Oid): boolean {
  return ConversionIsVisibleExt(conid, null);
}

/**
 * ConversionIsVisibleExt
 *   As above, but if the conversion isn't found and is_missing is not NULL,
 *   then set *is_missing = true and return false instead of throwing
 *   an error.  (Caller must initialize *is_missing = false.)
 */
export function ConversionIsVisibleExt(conid: Oid, is_missing: Arr<boolean>): boolean {
  let contup: HeapTupleData = null;
  let conform: FormData_pg_conversion = null;
  let connamespace: Oid = 0;
  let visible: boolean = false;
  contup = SearchSysCache1(CONVOID, ObjectIdGetDatum(conid));
  if (contup === null) {
    if (is_missing !== null) {
      is_missing[0] = true;
      return false;
    }
    throw elog(21, $c, 2605, 'ConversionIsVisibleExt')("cache lookup failed for conversion %u", conid);
  }
  conform = FormData_pg_conversion.of(GETSTRUCT(contup));
  recomputeNamespacePath();
  // Quick check: if it ain't in the path at all, it ain't visible. Items in
  // the system namespace are surely in the path and so we needn't even do
  // list_member_oid() for them.
  connamespace = conform.connamespace;
  if (connamespace !== PG_CATALOG_NAMESPACE && !list_member_oid(activeSearchPath, connamespace)) {
    visible = false;
  } else {
    // If it is in the path, it might still not be visible; it could be
    // hidden by another conversion of the same name earlier in the path.
    // So we must do a slow check to see if this conversion would be found
    // by ConversionGetConid.
    const conname: Ptr = conform.conname.data;
    visible = ConversionGetConid(conname) === conid;
  }
  ReleaseSysCache(contup);
  return visible;
}

/**
 * get_statistics_object_oid - find a statistics object by possibly qualified name
 *
 * If not found, returns InvalidOid if missing_ok, else throws error
 */
export function get_statistics_object_oid(names: List, missing_ok: boolean): Oid {
  const schemaname = [null] as Arr<Ptr>;
  const stats_name = [null] as Arr<Ptr>;
  let namespaceId: Oid = 0;
  let stats_oid: Oid = InvalidOid;
  let l: ListCell = null;
  // deconstruct the name list
  DeconstructQualifiedName(names, schemaname, stats_name);
  if (schemaname[0]) {
    // use exact schema given
    namespaceId = LookupExplicitNamespace(schemaname[0], missing_ok);
    if (missing_ok && namespaceId === 0) {
      stats_oid = InvalidOid;
    } else {
      stats_oid = GetSysCacheOid(STATEXTNAMENSP, 1, stats_name[0] ?? 0, ObjectIdGetDatum(namespaceId), 0, 0);
    }
  } else {
    // search for it in search path
    recomputeNamespacePath();
    for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      namespaceId = l.oid_value;
      if (namespaceId === myTempNamespace) {
        continue;
      }
      // do not look in temp namespace
      stats_oid = GetSysCacheOid(STATEXTNAMENSP, 1, stats_name[0] ?? 0, ObjectIdGetDatum(namespaceId), 0, 0);
      if (stats_oid !== 0) {
        break;
      }
    }
  }
  if (stats_oid === 0 && !missing_ok) {
    throw ereport(21, $c, 2686, 'get_statistics_object_oid')(errcode(67137668), errmsg("statistics object \"%s\" does not exist", NameListToString(names)));
  }
  return stats_oid;
}

/**
 * StatisticsObjIsVisible
 *   Determine whether a statistics object (identified by OID) is visible in
 *   the current search path.  Visible means "would be found by searching
 *   for the unqualified statistics object name".
 */
export function StatisticsObjIsVisible(stxid: Oid): boolean {
  return StatisticsObjIsVisibleExt(stxid, null);
}

/**
 * StatisticsObjIsVisibleExt
 *   As above, but if the statistics object isn't found and is_missing is
 *   not NULL, then set *is_missing = true and return false instead of
 *   throwing an error.  (Caller must initialize *is_missing = false.)
 */
export function StatisticsObjIsVisibleExt(stxid: Oid, is_missing: Arr<boolean>): boolean {
  let stxtup: HeapTupleData = null;
  let stxform: FormData_pg_statistic_ext = null;
  let stxnamespace: Oid = 0;
  let visible: boolean = false;
  stxtup = SearchSysCache1(STATEXTOID, ObjectIdGetDatum(stxid));
  if (stxtup === null) {
    if (is_missing !== null) {
      is_missing[0] = true;
      return false;
    }
    throw elog(21, $c, 2728, 'StatisticsObjIsVisibleExt')("cache lookup failed for statistics object %u", stxid);
  }
  stxform = FormData_pg_statistic_ext.of(GETSTRUCT(stxtup));
  recomputeNamespacePath();
  // Quick check: if it ain't in the path at all, it ain't visible. Items in
  // the system namespace are surely in the path and so we needn't even do
  // list_member_oid() for them.
  stxnamespace = stxform.stxnamespace;
  if (stxnamespace !== PG_CATALOG_NAMESPACE && !list_member_oid(activeSearchPath, stxnamespace)) {
    visible = false;
  } else {
    // If it is in the path, it might still not be visible; it could be
    // hidden by another statistics object of the same name earlier in the
    // path. So we must do a slow check for conflicting objects.
    const stxname: Ptr = stxform.stxname.data;
    let l: ListCell = null;
    visible = false;
    for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const namespaceId: Oid = l.oid_value;
      if (namespaceId === myTempNamespace) {
        continue;
      }
      // do not look in temp namespace
      if (namespaceId === stxnamespace) {
        // Found it first in path
        visible = true;
        break;
      }
      if (SearchSysCacheExists(STATEXTNAMENSP, stxname ?? 0, ObjectIdGetDatum(namespaceId), 0, 0)) {
        // Found something else first in path
        break;
      }
    }
  }
  ReleaseSysCache(stxtup);
  return visible;
}

/**
 * get_ts_parser_oid - find a TS parser by possibly qualified name
 *
 * If not found, returns InvalidOid if missing_ok, else throws error
 */
export function get_ts_parser_oid(names: List, missing_ok: boolean): Oid {
  const schemaname = [null] as Arr<Ptr>;
  const parser_name = [null] as Arr<Ptr>;
  let namespaceId: Oid = 0;
  let prsoid: Oid = InvalidOid;
  let l: ListCell = null;
  // deconstruct the name list
  DeconstructQualifiedName(names, schemaname, parser_name);
  if (schemaname[0]) {
    // use exact schema given
    namespaceId = LookupExplicitNamespace(schemaname[0], missing_ok);
    if (missing_ok && namespaceId === 0) {
      prsoid = InvalidOid;
    } else {
      prsoid = GetSysCacheOid(TSPARSERNAMENSP, 1, parser_name[0] ?? 0, ObjectIdGetDatum(namespaceId), 0, 0);
    }
  } else {
    // search for it in search path
    recomputeNamespacePath();
    for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      namespaceId = l.oid_value;
      if (namespaceId === myTempNamespace) {
        continue;
      }
      // do not look in temp namespace
      prsoid = GetSysCacheOid(TSPARSERNAMENSP, 1, parser_name[0] ?? 0, ObjectIdGetDatum(namespaceId), 0, 0);
      if (prsoid !== 0) {
        break;
      }
    }
  }
  if (prsoid === 0 && !missing_ok) {
    throw ereport(21, $c, 2831, 'get_ts_parser_oid')(errcode(67137668), errmsg("text search parser \"%s\" does not exist", NameListToString(names)));
  }
  return prsoid;
}

/**
 * TSParserIsVisible
 *   Determine whether a parser (identified by OID) is visible in the
 *   current search path.  Visible means "would be found by searching
 *   for the unqualified parser name".
 */
export function TSParserIsVisible(prsId: Oid): boolean {
  return TSParserIsVisibleExt(prsId, null);
}

/**
 * TSParserIsVisibleExt
 *   As above, but if the parser isn't found and is_missing is not NULL,
 *   then set *is_missing = true and return false instead of throwing
 *   an error.  (Caller must initialize *is_missing = false.)
 */
export function TSParserIsVisibleExt(prsId: Oid, is_missing: Arr<boolean>): boolean {
  let tup: HeapTupleData = null;
  let form: FormData_pg_ts_parser = null;
  let namespace: Oid = 0;
  let visible: boolean = false;
  tup = SearchSysCache1(TSPARSEROID, ObjectIdGetDatum(prsId));
  if (tup === null) {
    if (is_missing !== null) {
      is_missing[0] = true;
      return false;
    }
    throw elog(21, $c, 2873, 'TSParserIsVisibleExt')("cache lookup failed for text search parser %u", prsId);
  }
  form = FormData_pg_ts_parser.of(GETSTRUCT(tup));
  recomputeNamespacePath();
  // Quick check: if it ain't in the path at all, it ain't visible. Items in
  // the system namespace are surely in the path and so we needn't even do
  // list_member_oid() for them.
  namespace = form.prsnamespace;
  if (namespace !== PG_CATALOG_NAMESPACE && !list_member_oid(activeSearchPath, namespace)) {
    visible = false;
  } else {
    // If it is in the path, it might still not be visible; it could be
    // hidden by another parser of the same name earlier in the path. So
    // we must do a slow check for conflicting parsers.
    const name: Ptr = form.prsname.data;
    let l: ListCell = null;
    visible = false;
    for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const namespaceId: Oid = l.oid_value;
      if (namespaceId === myTempNamespace) {
        continue;
      }
      // do not look in temp namespace
      if (namespaceId === namespace) {
        // Found it first in path
        visible = true;
        break;
      }
      if (SearchSysCacheExists(TSPARSERNAMENSP, name ?? 0, ObjectIdGetDatum(namespaceId), 0, 0)) {
        // Found something else first in path
        break;
      }
    }
  }
  ReleaseSysCache(tup);
  return visible;
}

/**
 * get_ts_dict_oid - find a TS dictionary by possibly qualified name
 *
 * If not found, returns InvalidOid if missing_ok, else throws error
 */
export function get_ts_dict_oid(names: List, missing_ok: boolean): Oid {
  const schemaname = [null] as Arr<Ptr>;
  const dict_name = [null] as Arr<Ptr>;
  let namespaceId: Oid = 0;
  let dictoid: Oid = InvalidOid;
  let l: ListCell = null;
  // deconstruct the name list
  DeconstructQualifiedName(names, schemaname, dict_name);
  if (schemaname[0]) {
    // use exact schema given
    namespaceId = LookupExplicitNamespace(schemaname[0], missing_ok);
    if (missing_ok && namespaceId === 0) {
      dictoid = InvalidOid;
    } else {
      dictoid = GetSysCacheOid(TSDICTNAMENSP, 1, dict_name[0] ?? 0, ObjectIdGetDatum(namespaceId), 0, 0);
    }
  } else {
    // search for it in search path
    recomputeNamespacePath();
    for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      namespaceId = l.oid_value;
      if (namespaceId === myTempNamespace) {
        continue;
      }
      // do not look in temp namespace
      dictoid = GetSysCacheOid(TSDICTNAMENSP, 1, dict_name[0] ?? 0, ObjectIdGetDatum(namespaceId), 0, 0);
      if (dictoid !== 0) {
        break;
      }
    }
  }
  if (dictoid === 0 && !missing_ok) {
    throw ereport(21, $c, 2976, 'get_ts_dict_oid')(errcode(67137668), errmsg("text search dictionary \"%s\" does not exist", NameListToString(names)));
  }
  return dictoid;
}

/**
 * TSDictionaryIsVisible
 *   Determine whether a dictionary (identified by OID) is visible in the
 *   current search path.  Visible means "would be found by searching
 *   for the unqualified dictionary name".
 */
export function TSDictionaryIsVisible(dictId: Oid): boolean {
  return TSDictionaryIsVisibleExt(dictId, null);
}

/**
 * TSDictionaryIsVisibleExt
 *   As above, but if the dictionary isn't found and is_missing is not NULL,
 *   then set *is_missing = true and return false instead of throwing
 *   an error.  (Caller must initialize *is_missing = false.)
 */
export function TSDictionaryIsVisibleExt(dictId: Oid, is_missing: Arr<boolean>): boolean {
  let tup: HeapTupleData = null;
  let form: FormData_pg_ts_dict = null;
  let namespace: Oid = 0;
  let visible: boolean = false;
  tup = SearchSysCache1(TSDICTOID, ObjectIdGetDatum(dictId));
  if (tup === null) {
    if (is_missing !== null) {
      is_missing[0] = true;
      return false;
    }
    throw elog(21, $c, 3018, 'TSDictionaryIsVisibleExt')("cache lookup failed for text search dictionary %u", dictId);
  }
  form = FormData_pg_ts_dict.of(GETSTRUCT(tup));
  recomputeNamespacePath();
  // Quick check: if it ain't in the path at all, it ain't visible. Items in
  // the system namespace are surely in the path and so we needn't even do
  // list_member_oid() for them.
  namespace = form.dictnamespace;
  if (namespace !== PG_CATALOG_NAMESPACE && !list_member_oid(activeSearchPath, namespace)) {
    visible = false;
  } else {
    // If it is in the path, it might still not be visible; it could be
    // hidden by another dictionary of the same name earlier in the path.
    // So we must do a slow check for conflicting dictionaries.
    const name: Ptr = form.dictname.data;
    let l: ListCell = null;
    visible = false;
    for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const namespaceId: Oid = l.oid_value;
      if (namespaceId === myTempNamespace) {
        continue;
      }
      // do not look in temp namespace
      if (namespaceId === namespace) {
        // Found it first in path
        visible = true;
        break;
      }
      if (SearchSysCacheExists(TSDICTNAMENSP, name ?? 0, ObjectIdGetDatum(namespaceId), 0, 0)) {
        // Found something else first in path
        break;
      }
    }
  }
  ReleaseSysCache(tup);
  return visible;
}

/**
 * get_ts_template_oid - find a TS template by possibly qualified name
 *
 * If not found, returns InvalidOid if missing_ok, else throws error
 */
export function get_ts_template_oid(names: List, missing_ok: boolean): Oid {
  const schemaname = [null] as Arr<Ptr>;
  const template_name = [null] as Arr<Ptr>;
  let namespaceId: Oid = 0;
  let tmploid: Oid = InvalidOid;
  let l: ListCell = null;
  // deconstruct the name list
  DeconstructQualifiedName(names, schemaname, template_name);
  if (schemaname[0]) {
    // use exact schema given
    namespaceId = LookupExplicitNamespace(schemaname[0], missing_ok);
    if (missing_ok && namespaceId === 0) {
      tmploid = InvalidOid;
    } else {
      tmploid = GetSysCacheOid(TSTEMPLATENAMENSP, 1, template_name[0] ?? 0, ObjectIdGetDatum(namespaceId), 0, 0);
    }
  } else {
    // search for it in search path
    recomputeNamespacePath();
    for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      namespaceId = l.oid_value;
      if (namespaceId === myTempNamespace) {
        continue;
      }
      // do not look in temp namespace
      tmploid = GetSysCacheOid(TSTEMPLATENAMENSP, 1, template_name[0] ?? 0, ObjectIdGetDatum(namespaceId), 0, 0);
      if (tmploid !== 0) {
        break;
      }
    }
  }
  if (tmploid === 0 && !missing_ok) {
    throw ereport(21, $c, 3122, 'get_ts_template_oid')(errcode(67137668), errmsg("text search template \"%s\" does not exist", NameListToString(names)));
  }
  return tmploid;
}

/**
 * TSTemplateIsVisible
 *   Determine whether a template (identified by OID) is visible in the
 *   current search path.  Visible means "would be found by searching
 *   for the unqualified template name".
 */
export function TSTemplateIsVisible(tmplId: Oid): boolean {
  return TSTemplateIsVisibleExt(tmplId, null);
}

/**
 * TSTemplateIsVisibleExt
 *   As above, but if the template isn't found and is_missing is not NULL,
 *   then set *is_missing = true and return false instead of throwing
 *   an error.  (Caller must initialize *is_missing = false.)
 */
export function TSTemplateIsVisibleExt(tmplId: Oid, is_missing: Arr<boolean>): boolean {
  let tup: HeapTupleData = null;
  let form: FormData_pg_ts_template = null;
  let namespace: Oid = 0;
  let visible: boolean = false;
  tup = SearchSysCache1(TSTEMPLATEOID, ObjectIdGetDatum(tmplId));
  if (tup === null) {
    if (is_missing !== null) {
      is_missing[0] = true;
      return false;
    }
    throw elog(21, $c, 3164, 'TSTemplateIsVisibleExt')("cache lookup failed for text search template %u", tmplId);
  }
  form = FormData_pg_ts_template.of(GETSTRUCT(tup));
  recomputeNamespacePath();
  // Quick check: if it ain't in the path at all, it ain't visible. Items in
  // the system namespace are surely in the path and so we needn't even do
  // list_member_oid() for them.
  namespace = form.tmplnamespace;
  if (namespace !== PG_CATALOG_NAMESPACE && !list_member_oid(activeSearchPath, namespace)) {
    visible = false;
  } else {
    // If it is in the path, it might still not be visible; it could be
    // hidden by another template of the same name earlier in the path. So
    // we must do a slow check for conflicting templates.
    const name: Ptr = form.tmplname.data;
    let l: ListCell = null;
    visible = false;
    for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const namespaceId: Oid = l.oid_value;
      if (namespaceId === myTempNamespace) {
        continue;
      }
      // do not look in temp namespace
      if (namespaceId === namespace) {
        // Found it first in path
        visible = true;
        break;
      }
      if (SearchSysCacheExists(TSTEMPLATENAMENSP, name ?? 0, ObjectIdGetDatum(namespaceId), 0, 0)) {
        // Found something else first in path
        break;
      }
    }
  }
  ReleaseSysCache(tup);
  return visible;
}

/**
 * get_ts_config_oid - find a TS config by possibly qualified name
 *
 * If not found, returns InvalidOid if missing_ok, else throws error
 */
export function get_ts_config_oid(names: List, missing_ok: boolean): Oid {
  const schemaname = [null] as Arr<Ptr>;
  const config_name = [null] as Arr<Ptr>;
  let namespaceId: Oid = 0;
  let cfgoid: Oid = InvalidOid;
  let l: ListCell = null;
  // deconstruct the name list
  DeconstructQualifiedName(names, schemaname, config_name);
  if (schemaname[0]) {
    // use exact schema given
    namespaceId = LookupExplicitNamespace(schemaname[0], missing_ok);
    if (missing_ok && namespaceId === 0) {
      cfgoid = InvalidOid;
    } else {
      cfgoid = GetSysCacheOid(TSCONFIGNAMENSP, 1, config_name[0] ?? 0, ObjectIdGetDatum(namespaceId), 0, 0);
    }
  } else {
    // search for it in search path
    recomputeNamespacePath();
    for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      namespaceId = l.oid_value;
      if (namespaceId === myTempNamespace) {
        continue;
      }
      // do not look in temp namespace
      cfgoid = GetSysCacheOid(TSCONFIGNAMENSP, 1, config_name[0] ?? 0, ObjectIdGetDatum(namespaceId), 0, 0);
      if (cfgoid !== 0) {
        break;
      }
    }
  }
  if (cfgoid === 0 && !missing_ok) {
    throw ereport(21, $c, 3267, 'get_ts_config_oid')(errcode(67137668), errmsg("text search configuration \"%s\" does not exist", NameListToString(names)));
  }
  return cfgoid;
}

/**
 * TSConfigIsVisible
 *   Determine whether a text search configuration (identified by OID)
 *   is visible in the current search path.  Visible means "would be found
 *   by searching for the unqualified text search configuration name".
 */
export function TSConfigIsVisible(cfgid: Oid): boolean {
  return TSConfigIsVisibleExt(cfgid, null);
}

/**
 * TSConfigIsVisibleExt
 *   As above, but if the configuration isn't found and is_missing is not
 *   NULL, then set *is_missing = true and return false instead of throwing
 *   an error.  (Caller must initialize *is_missing = false.)
 */
export function TSConfigIsVisibleExt(cfgid: Oid, is_missing: Arr<boolean>): boolean {
  let tup: HeapTupleData = null;
  let form: FormData_pg_ts_config = null;
  let namespace: Oid = 0;
  let visible: boolean = false;
  tup = SearchSysCache1(TSCONFIGOID, ObjectIdGetDatum(cfgid));
  if (tup === null) {
    if (is_missing !== null) {
      is_missing[0] = true;
      return false;
    }
    throw elog(21, $c, 3309, 'TSConfigIsVisibleExt')("cache lookup failed for text search configuration %u", cfgid);
  }
  form = FormData_pg_ts_config.of(GETSTRUCT(tup));
  recomputeNamespacePath();
  // Quick check: if it ain't in the path at all, it ain't visible. Items in
  // the system namespace are surely in the path and so we needn't even do
  // list_member_oid() for them.
  namespace = form.cfgnamespace;
  if (namespace !== PG_CATALOG_NAMESPACE && !list_member_oid(activeSearchPath, namespace)) {
    visible = false;
  } else {
    // If it is in the path, it might still not be visible; it could be
    // hidden by another configuration of the same name earlier in the
    // path. So we must do a slow check for conflicting configurations.
    const name: Ptr = form.cfgname.data;
    let l: ListCell = null;
    visible = false;
    for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const namespaceId: Oid = l.oid_value;
      if (namespaceId === myTempNamespace) {
        continue;
      }
      // do not look in temp namespace
      if (namespaceId === namespace) {
        // Found it first in path
        visible = true;
        break;
      }
      if (SearchSysCacheExists(TSCONFIGNAMENSP, name ?? 0, ObjectIdGetDatum(namespaceId), 0, 0)) {
        // Found something else first in path
        break;
      }
    }
  }
  ReleaseSysCache(tup);
  return visible;
}

/**
 * DeconstructQualifiedName
 *   Given a possibly-qualified name expressed as a list of String nodes,
 *   extract the schema name and object name.
 *
 * *nspname_p is set to NULL if there is no explicit schema name.
 */
export function DeconstructQualifiedName(names: List, nspname_p: Arr<Ptr>, objname_p: Arr<Ptr>): void {
  let catalogname: Ptr = null;
  let schemaname: Ptr = null;
  let objname: Ptr = null;
  switch (list_length(names)) {
    case 1:
      objname = list_nth_cell(names, 0).ptr_value.sval;
      break;
    case 2:
      schemaname = list_nth_cell(names, 0).ptr_value.sval;
      objname = list_nth_cell(names, 1).ptr_value.sval;
      break;
    case 3:
      catalogname = list_nth_cell(names, 0).ptr_value.sval;
      schemaname = list_nth_cell(names, 1).ptr_value.sval;
      objname = list_nth_cell(names, 2).ptr_value.sval;
      // We check the catalog name and then ignore it.
      if (strcmp(catalogname, get_database_name(MyDatabaseId)) !== 0) {
        throw ereport(21, $c, 3399, 'DeconstructQualifiedName')(errcode(1088), errmsg("cross-database references are not implemented: %s", NameListToString(names)));
      }
      break;
    default:
      throw ereport(21, $c, 3405, 'DeconstructQualifiedName')(errcode(16801924), errmsg("improper qualified name (too many dotted names): %s", NameListToString(names)));
      break;
  }
  nspname_p[0] = schemaname;
  objname_p[0] = objname;
}

/**
 * LookupNamespaceNoError
 *   Look up a schema name.
 *
 * Returns the namespace OID, or InvalidOid if not found.
 *
 * Note this does NOT perform any permissions check --- callers are
 * responsible for being sure that an appropriate check is made.
 * In the majority of cases LookupExplicitNamespace is preferable.
 */
export function LookupNamespaceNoError(nspname: Ptr): Oid {
  // check for pg_temp alias
  if (strcmp(nspname, $("pg_temp")) === 0) {
    if (myTempNamespace !== 0) {
      object_access_hook === null ? 1 : +RunNamespaceSearchHook(myTempNamespace, true);
      return myTempNamespace;
    }
    // Since this is used only for looking up existing objects, there is
    // no point in trying to initialize the temp namespace here; and doing
    // so might create problems for some callers. Just report "not found".
    return InvalidOid;
  }
  return get_namespace_oid(nspname, true);
}

/**
 * LookupExplicitNamespace
 *   Process an explicitly-specified schema name: look up the schema
 *   and verify we have USAGE (lookup) rights in it.
 *
 * Returns the namespace OID
 */
export function LookupExplicitNamespace(nspname: Ptr, missing_ok: boolean): Oid {
  let namespaceId: Oid = 0;
  let aclresult: AclResult = 0;
  // check for pg_temp alias
  if (strcmp(nspname, $("pg_temp")) === 0) {
    if (myTempNamespace !== 0) {
      return myTempNamespace;
    }
    // Since this is used only for looking up existing objects, there is
    // no point in trying to initialize the temp namespace here; and doing
    // so might create problems for some callers --- just fall through.
  }
  namespaceId = get_namespace_oid(nspname, missing_ok);
  if (missing_ok && namespaceId === 0) {
    return InvalidOid;
  }
  aclresult = object_aclcheck(NamespaceRelationId, namespaceId, GetUserId(), 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, nspname);
  }
  // Schema search hook for this lookup
  object_access_hook === null ? 1 : +RunNamespaceSearchHook(namespaceId, true);
  return namespaceId;
}

/**
 * LookupCreationNamespace
 *   Look up the schema and verify we have CREATE rights on it.
 *
 * This is just like LookupExplicitNamespace except for the different
 * permission check, and that we are willing to create pg_temp if needed.
 *
 * Note: calling this may result in a CommandCounterIncrement operation,
 * if we have to create or clean out the temp namespace.
 */
export function LookupCreationNamespace(nspname: Ptr): Oid {
  let namespaceId: Oid = 0;
  let aclresult: AclResult = 0;
  // check for pg_temp alias
  if (strcmp(nspname, $("pg_temp")) === 0) {
    // Initialize temp namespace
    AccessTempTableNamespace(false);
    return myTempNamespace;
  }
  namespaceId = get_namespace_oid(nspname, false);
  aclresult = object_aclcheck(NamespaceRelationId, namespaceId, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, nspname);
  }
  return namespaceId;
}

/**
 * Common checks on switching namespaces.
 *
 * We complain if either the old or new namespaces is a temporary schema
 * (or temporary toast schema), or if either the old or new namespaces is the
 * TOAST schema.
 */
export function CheckSetNamespace(oldNspOid: Oid, nspOid: Oid): void {
  // disallow renaming into or out of temp schemas
  if (isAnyTempNamespace(nspOid) || isAnyTempNamespace(oldNspOid)) {
    throw ereport(21, $c, 3535, 'CheckSetNamespace')(errcode(1088), errmsg("cannot move objects into or out of temporary schemas"));
  }
  // same for TOAST schema
  if (nspOid === PG_TOAST_NAMESPACE || oldNspOid === PG_TOAST_NAMESPACE) {
    throw ereport(21, $c, 3541, 'CheckSetNamespace')(errcode(1088), errmsg("cannot move objects into or out of TOAST schema"));
  }
}

/**
 * QualifiedNameGetCreationNamespace
 *   Given a possibly-qualified name for an object (in List-of-Strings
 *   format), determine what namespace the object should be created in.
 *   Also extract and return the object name (last component of list).
 *
 * Note: this does not apply any permissions check.  Callers must check
 * for CREATE rights on the selected namespace when appropriate.
 *
 * Note: calling this may result in a CommandCounterIncrement operation,
 * if we have to create or clean out the temp namespace.
 */
export function QualifiedNameGetCreationNamespace(names: List, objname_p: Arr<Ptr>): Oid {
  const schemaname = [null] as Arr<Ptr>;
  let namespaceId: Oid = 0;
  // deconstruct the name list
  DeconstructQualifiedName(names, schemaname, objname_p);
  if (schemaname[0]) {
    // check for pg_temp alias
    if (strcmp(schemaname[0], $("pg_temp")) === 0) {
      // Initialize temp namespace
      AccessTempTableNamespace(false);
      return myTempNamespace;
    }
    // use exact schema given
    namespaceId = get_namespace_oid(schemaname[0], false);
    // we do not check for USAGE rights here!
  } else {
    // use the default creation namespace
    recomputeNamespacePath();
    if (activeTempCreationPending) {
      // Need to initialize temp namespace
      AccessTempTableNamespace(true);
      return myTempNamespace;
    }
    namespaceId = activeCreationNamespace;
    if (namespaceId === 0) {
      throw ereport(21, $c, 3592, 'QualifiedNameGetCreationNamespace')(errcode(1411), errmsg("no schema has been selected to create in"));
    }
  }
  return namespaceId;
}

/**
 * get_namespace_oid - given a namespace name, look up the OID
 *
 * If missing_ok is false, throw an error if namespace name not found.  If
 * true, just return InvalidOid.
 */
export function get_namespace_oid(nspname: Ptr, missing_ok: boolean): Oid {
  let oid: Oid = 0;
  oid = GetSysCacheOid(NAMESPACENAME, 1, CStringGetDatum(nspname), 0, 0, 0);
  if (oid === 0 && !missing_ok) {
    throw ereport(21, $c, 3614, 'get_namespace_oid')(errcode(1411), errmsg("schema \"%s\" does not exist", nspname));
  }
  return oid;
}

/**
 * makeRangeVarFromNameList
 *   Utility routine to convert a qualified-name list into RangeVar form.
 */
export function makeRangeVarFromNameList(names: List): RangeVar {
  const rel: RangeVar = makeRangeVar(null, null, -1);
  switch (list_length(names)) {
    case 1:
      rel.relname = list_nth_cell(names, 0).ptr_value.sval;
      break;
    case 2:
      rel.schemaname = list_nth_cell(names, 0).ptr_value.sval;
      rel.relname = list_nth_cell(names, 1).ptr_value.sval;
      break;
    case 3:
      rel.catalogname = list_nth_cell(names, 0).ptr_value.sval;
      rel.schemaname = list_nth_cell(names, 1).ptr_value.sval;
      rel.relname = list_nth_cell(names, 2).ptr_value.sval;
      break;
    default:
      throw ereport(21, $c, 3645, 'makeRangeVarFromNameList')(errcode(16801924), errmsg("improper relation name (too many dotted names): %s", NameListToString(names)));
      break;
  }
  return rel;
}

/**
 * NameListToString
 *   Utility routine to convert a qualified-name list into a string.
 *
 * This is used primarily to form error messages, and so we do not quote
 * the list elements, for the sake of legibility.
 *
 * In most scenarios the list elements should always be String values,
 * but we also allow A_Star for the convenience of ColumnRef processing.
 */
export function NameListToString(names: List): Ptr {
  let l: ListCell = null;
  const string = new StringInfoData();
  initStringInfo(string);
  for (let l__state = { l: names, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const name: Node = l.ptr_value;
    if (l !== list_head(names)) {
      appendStringInfoChar(string, 46 /* '.' */);
    }
    if (name.type === T_String) {
      appendStringInfoString(string, (name as any as String).sval);
    } else if (name.type === T_A_Star) {
      appendStringInfoChar(string, 42 /* \x2a */);
    } else {
      throw elog(21, $c, 3685, 'NameListToString')("unexpected node type in name list: %d", name.type | 0);
    }
  }
  return string.data;
}

/**
 * NameListToQuotedString
 *   Utility routine to convert a qualified-name list into a string.
 *
 * Same as above except that names will be double-quoted where necessary,
 * so the string could be re-parsed (eg, by textToQualifiedNameList).
 */
export function NameListToQuotedString(names: List): Ptr {
  let l: ListCell = null;
  const string = new StringInfoData();
  initStringInfo(string);
  for (let l__state = { l: names, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    if (l !== list_head(names)) {
      appendStringInfoChar(string, 46 /* '.' */);
    }
    appendStringInfoString(string, quote_identifier(l.ptr_value.sval));
  }
  return string.data;
}

/** isTempNamespace - is the given namespace my temporary-table namespace? */
export function isTempNamespace(namespaceId: Oid): boolean {
  if (myTempNamespace !== 0 && myTempNamespace === namespaceId) {
    return true;
  }
  return false;
}

/**
 * isTempToastNamespace - is the given namespace my temporary-toast-table
 *   namespace?
 */
export function isTempToastNamespace(namespaceId: Oid): boolean {
  if (myTempToastNamespace !== 0 && myTempToastNamespace === namespaceId) {
    return true;
  }
  return false;
}

/**
 * isTempOrTempToastNamespace - is the given namespace my temporary-table
 *   namespace or my temporary-toast-table namespace?
 */
export function isTempOrTempToastNamespace(namespaceId: Oid): boolean {
  if (myTempNamespace !== 0 && (myTempNamespace === namespaceId || myTempToastNamespace === namespaceId)) {
    return true;
  }
  return false;
}

/**
 * isAnyTempNamespace - is the given namespace a temporary-table namespace
 * (either my own, or another backend's)?  Temporary-toast-table namespaces
 * are included, too.
 */
export function isAnyTempNamespace(namespaceId: Oid): boolean {
  let result: boolean = false;
  let nspname: Ptr = null;
  // True if the namespace name starts with "pg_temp_" or "pg_toast_temp_"
  nspname = get_namespace_name(namespaceId);
  if (nspname === null) {
    return false; // no such namespace?
  }
  result = strncmp(nspname, $("pg_temp_"), 8) === 0 || strncmp(nspname, $("pg_toast_temp_"), 14) === 0;
  pfree(nspname);
  return result;
}

/**
 * isOtherTempNamespace - is the given namespace some other backend's
 * temporary-table namespace (including temporary-toast-table namespaces)?
 *
 * Note: for most purposes in the C code, this function is obsolete.  Use
 * RELATION_IS_OTHER_TEMP() instead to detect non-local temp relations.
 */
export function isOtherTempNamespace(namespaceId: Oid): boolean {
  // If it's my own temp namespace, say "false"
  if (isTempOrTempToastNamespace(namespaceId)) {
    return false;
  }
  // Else, if it's any temp namespace, say "true"
  return isAnyTempNamespace(namespaceId);
}

/**
 * checkTempNamespaceStatus - is the given namespace owned and actively used
 * by a backend?
 *
 * Note: this can be used while scanning relations in pg_class to detect
 * orphaned temporary tables or namespaces with a backend connected to a
 * given database.  The result may be out of date quickly, so the caller
 * must be careful how to handle this information.
 */
export function checkTempNamespaceStatus(namespaceId: Oid): TempNamespaceStatus {
  let proc: PGPROC = null;
  let procNumber: ProcNumber = 0;
  procNumber = GetTempNamespaceProcNumber(namespaceId);
  // No such namespace, or its name shows it's not temp?
  if (procNumber === -1) {
    return TEMP_NAMESPACE_NOT_TEMP;
  }
  // Is the backend alive?
  proc = ProcNumberGetProc(procNumber);
  if (proc === null) {
    return TEMP_NAMESPACE_IDLE;
  }
  // Is the backend connected to the same database we are looking at?
  if (proc.databaseId !== MyDatabaseId) {
    return TEMP_NAMESPACE_IDLE;
  }
  // Does the backend own the temporary namespace?
  if (proc.tempNamespaceId !== namespaceId) {
    return TEMP_NAMESPACE_IDLE;
  }
  // Yup, so namespace is busy
  return TEMP_NAMESPACE_IN_USE;
}

/**
 * GetTempNamespaceProcNumber - if the given namespace is a temporary-table
 * namespace (either my own, or another backend's), return the proc number
 * that owns it.  Temporary-toast-table namespaces are included, too.
 * If it isn't a temp namespace, return INVALID_PROC_NUMBER.
 */
export function GetTempNamespaceProcNumber(namespaceId: Oid): ProcNumber {
  let result: number = 0;
  let nspname: Ptr = null;
  // See if the namespace name starts with "pg_temp_" or "pg_toast_temp_"
  nspname = get_namespace_name(namespaceId);
  if (nspname === null) {
    return -1; // no such namespace?
  }
  if (strncmp(nspname, $("pg_temp_"), 8) === 0) {
    result = atoi(nspname.$add(8));
  } else if (strncmp(nspname, $("pg_toast_temp_"), 14) === 0) {
    result = atoi(nspname.$add(14));
  } else {
    result = -1;
  }
  pfree(nspname);
  return result;
}

/**
 * GetTempToastNamespace - get the OID of my temporary-toast-table namespace,
 * which must already be assigned.  (This is only used when creating a toast
 * table for a temp table, so we must have already done InitTempTableNamespace)
 */
export function GetTempToastNamespace(): Oid {
  return myTempToastNamespace;
}

/**
 * GetTempNamespaceState - fetch status of session's temporary namespace
 *
 * This is used for conveying state to a parallel worker, and is not meant
 * for general-purpose access.
 */
export function GetTempNamespaceState(tempNamespaceId: Arr<Oid>, tempToastNamespaceId: Arr<Oid>): void {
  // Return namespace OIDs, or 0 if session has not created temp namespace
  tempNamespaceId[0] = myTempNamespace;
  tempToastNamespaceId[0] = myTempToastNamespace;
}

/**
 * SetTempNamespaceState - set status of session's temporary namespace
 *
 * This is used for conveying state to a parallel worker, and is not meant for
 * general-purpose access.  By transferring these namespace OIDs to workers,
 * we ensure they will have the same notion of the search path as their leader
 * does.
 */
export function SetTempNamespaceState(tempNamespaceId: Oid, tempToastNamespaceId: Oid): void {
  // Worker should not have created its own namespaces ...
  // Assign same namespace OIDs that leader has
  myTempNamespace = tempNamespaceId;
  myTempToastNamespace = tempToastNamespaceId;
  // It's fine to leave myTempNamespaceSubID == InvalidSubTransactionId.
  // Even if the namespace is new so far as the leader is concerned, it's
  // not new to the worker, and we certainly wouldn't want the worker trying
  // to destroy it.
  baseSearchPathValid = false; // may need to rebuild list
  searchPathCacheValid = false;
}

/**
 * GetSearchPathMatcher - fetch current search path definition.
 *
 * The result structure is allocated in the specified memory context
 * (which might or might not be equal to CurrentMemoryContext); but any
 * junk created by revalidation calculations will be in CurrentMemoryContext.
 */
export function GetSearchPathMatcher(context: MemoryContextData): SearchPathMatcher {
  let result: SearchPathMatcher = null;
  let schemas: List = null;
  let oldcxt: MemoryContextData = null;
  recomputeNamespacePath();
  oldcxt = MemoryContextSwitchTo(context);
  result = new SearchPathMatcher();
  schemas = list_copy(activeSearchPath);
  while (schemas !== null && list_nth_cell(schemas, 0).oid_value !== activeCreationNamespace) {
    if (list_nth_cell(schemas, 0).oid_value === myTempNamespace) {
      result.addTemp = true;
    } else {
      result.addCatalog = true;
    }
    schemas = list_delete_first(schemas);
  }
  result.schemas = schemas;
  result.generation = activePathGeneration;
  MemoryContextSwitchTo(oldcxt);
  return result;
}

/**
 * CopySearchPathMatcher - copy the specified SearchPathMatcher.
 *
 * The result structure is allocated in CurrentMemoryContext.
 */
export function CopySearchPathMatcher(path: SearchPathMatcher): SearchPathMatcher {
  let result: SearchPathMatcher = null;
  result = new SearchPathMatcher();
  result.schemas = list_copy(path.schemas);
  result.addCatalog = path.addCatalog;
  result.addTemp = path.addTemp;
  result.generation = path.generation;
  return result;
}

/**
 * SearchPathMatchesCurrentEnvironment - does path match current environment?
 *
 * This is tested over and over in some common code paths, and in the typical
 * scenario where the active search path seldom changes, it'll always succeed.
 * We make that case fast by keeping a generation counter that is advanced
 * whenever the active search path changes.
 */
export function SearchPathMatchesCurrentEnvironment(path: SearchPathMatcher): boolean {
  let lc: ListCell = null;
  let lcp: ListCell = null;
  recomputeNamespacePath();
  // Quick out if already known equal to active path.
  if (path.generation === activePathGeneration) {
    return true;
  }
  // We scan down the activeSearchPath to see if it matches the input.
  lc = list_head(activeSearchPath);
  // If path->addTemp, first item should be my temp namespace.
  if (path.addTemp) {
    if (lc !== null && lc.oid_value === myTempNamespace) {
      lc = lnext(activeSearchPath, lc);
    } else {
      return false;
    }
  }
  // If path->addCatalog, next item should be pg_catalog.
  if (path.addCatalog) {
    if (lc !== null && lc.oid_value === PG_CATALOG_NAMESPACE) {
      lc = lnext(activeSearchPath, lc);
    } else {
      return false;
    }
  }
  // We should now be looking at the activeCreationNamespace.
  if (activeCreationNamespace !== (lc ? lc.oid_value : InvalidOid)) {
    return false;
  }
  // The remainder of activeSearchPath should match path->schemas.
  for (let lcp__state = { l: path.schemas, i: 0 } as ForEachState; lcp__state.l !== null && lcp__state.i < lcp__state.l.length ? (lcp = ListCell.at(lcp__state.l.elements, lcp__state.i), 1) : (lcp = null, 0); lcp__state.i++) {
    if (lc !== null && lc.oid_value === lcp.oid_value) {
      lc = lnext(activeSearchPath, lc);
    } else {
      return false;
    }
  }
  if (lc) {
    return false;
  }
  // Update path->generation so that future tests will return quickly, so
  // long as the active search path doesn't change.
  path.generation = activePathGeneration;
  return true;
}

/**
 * get_collation_oid - find a collation by possibly qualified name
 *
 * Note that this will only find collations that work with the current
 * database's encoding.
 */
export function get_collation_oid(collname: List, missing_ok: boolean): Oid {
  const schemaname = [null] as Arr<Ptr>;
  const collation_name = [null] as Arr<Ptr>;
  const dbencoding: number = GetDatabaseEncoding();
  let namespaceId: Oid = 0;
  let colloid: Oid = 0;
  let l: ListCell = null;
  // deconstruct the name list
  DeconstructQualifiedName(collname, schemaname, collation_name);
  if (schemaname[0]) {
    // use exact schema given
    namespaceId = LookupExplicitNamespace(schemaname[0], missing_ok);
    if (missing_ok && namespaceId === 0) {
      return InvalidOid;
    }
    colloid = lookup_collation(collation_name[0], namespaceId, dbencoding);
    if (colloid !== 0) {
      return colloid;
    }
  } else {
    // search for it in search path
    recomputeNamespacePath();
    for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      namespaceId = l.oid_value;
      if (namespaceId === myTempNamespace) {
        continue;
      }
      // do not look in temp namespace
      colloid = lookup_collation(collation_name[0], namespaceId, dbencoding);
      if (colloid !== 0) {
        return colloid;
      }
    }
  }
  // Not found in path
  if (!missing_ok) {
    throw ereport(21, $c, 4086, 'get_collation_oid')(errcode(67137668), errmsg("collation \"%s\" for encoding \"%s\" does not exist", NameListToString(collname), GetDatabaseEncodingName()));
  }
  return InvalidOid;
}

/** get_conversion_oid - find a conversion by possibly qualified name */
export function get_conversion_oid(conname: List, missing_ok: boolean): Oid {
  const schemaname = [null] as Arr<Ptr>;
  const conversion_name = [null] as Arr<Ptr>;
  let namespaceId: Oid = 0;
  let conoid: Oid = InvalidOid;
  let l: ListCell = null;
  // deconstruct the name list
  DeconstructQualifiedName(conname, schemaname, conversion_name);
  if (schemaname[0]) {
    // use exact schema given
    namespaceId = LookupExplicitNamespace(schemaname[0], missing_ok);
    if (missing_ok && namespaceId === 0) {
      conoid = InvalidOid;
    } else {
      conoid = GetSysCacheOid(CONNAMENSP, 1, conversion_name[0] ?? 0, ObjectIdGetDatum(namespaceId), 0, 0);
    }
  } else {
    // search for it in search path
    recomputeNamespacePath();
    for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      namespaceId = l.oid_value;
      if (namespaceId === myTempNamespace) {
        continue;
      }
      // do not look in temp namespace
      conoid = GetSysCacheOid(CONNAMENSP, 1, conversion_name[0] ?? 0, ObjectIdGetDatum(namespaceId), 0, 0);
      if (conoid !== 0) {
        return conoid;
      }
    }
  }
  // Not found in path
  if (conoid === 0 && !missing_ok) {
    throw ereport(21, $c, 4141, 'get_conversion_oid')(errcode(67137668), errmsg("conversion \"%s\" does not exist", NameListToString(conname)));
  }
  return conoid;
}

/** FindDefaultConversionProc - find default encoding conversion proc */
export function FindDefaultConversionProc(for_encoding: number, to_encoding: number): Oid {
  let proc: Oid = 0;
  let l: ListCell = null;
  recomputeNamespacePath();
  for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const namespaceId: Oid = l.oid_value;
    if (namespaceId === myTempNamespace) {
      continue;
    }
    // do not look in temp namespace
    proc = FindDefaultConversion(namespaceId, for_encoding, to_encoding);
    if (proc !== 0) {
      return proc;
    }
  }
  // Not found in path
  return InvalidOid;
}

/** Look up namespace IDs and perform ACL checks. Return newly-allocated list. */
export function preprocessNamespacePath(searchPath: Ptr, roleid: Oid, temp_missing: Arr<boolean>): List {
  let rawname: Ptr = null;
  const namelist = [null] as Arr<List>;
  let oidlist: List = null;
  let l: ListCell = null;
  // Need a modifiable copy
  rawname = pstrdup(searchPath);
  // Parse string into list of identifiers
  if (!SplitIdentifierString(rawname, 44 /* ',' */, namelist)) {
    // syntax error in name list
    // this should not happen if GUC checked check_search_path
    throw elog(21, $c, 4195, 'preprocessNamespacePath')("invalid list syntax");
  }
  // Convert the list of names to a list of OIDs.  If any names are not
  // recognizable or we don't have read access, just leave them out of the
  // list.  (We can't raise an error, since the search_path setting has
  // already been accepted.)  Don't make duplicate entries, either.
  oidlist = null;
  temp_missing[0] = false;
  for (let l__state = { l: namelist[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const curname: Ptr = l.ptr_value;
    let namespaceId: Oid = 0;
    // Any future special names like $user should have a pg_ prefix.  That
    // way, they can't conflict with any real schema that one can create
    // without allow_system_table_mods.  See also
    // extension_search_path_element_check().
    //
    // There's no SQL for constructing a search_path that locates or
    // creates objects in nspname='$user', and nspname='$user' has scant
    // practical use beyond designing security breaches.  A future major
    // release should reject nspname='$user' at CREATE and at ALTER SCHEMA
    // RENAME.  Until then, PostgreSQL code cannot assume the ability to
    // construct a search_path containing an arbitrary object's schema.
    if (strcmp(curname, $("$user")) === 0) {
      // $user --- substitute namespace matching user name, if any
      let tuple: HeapTupleData = null;
      tuple = SearchSysCache1(AUTHOID, ObjectIdGetDatum(roleid));
      if (tuple !== null) {
        let rname: Ptr = null;
        rname = FormData_pg_authid.of(GETSTRUCT(tuple)).rolname.data;
        namespaceId = get_namespace_oid(rname, true);
        ReleaseSysCache(tuple);
        if (namespaceId !== 0 && object_aclcheck(NamespaceRelationId, namespaceId, roleid, 256n) === ACLCHECK_OK) {
          oidlist = lappend_oid(oidlist, namespaceId);
        }
      }
    } else if (strcmp(curname, $("pg_temp")) === 0) {
      // pg_temp --- substitute temp namespace, if any
      if (myTempNamespace !== 0) {
        oidlist = lappend_oid(oidlist, myTempNamespace);
      } else {
        // If it ought to be the creation namespace, set flag
        if (oidlist === null) {
          temp_missing[0] = true;
        }
      }
    } else {
      // normal namespace reference
      namespaceId = get_namespace_oid(curname, true);
      if (namespaceId !== 0 && object_aclcheck(NamespaceRelationId, namespaceId, roleid, 256n) === ACLCHECK_OK) {
        oidlist = lappend_oid(oidlist, namespaceId);
      }
    }
  }
  pfree(rawname);
  list_free(namelist[0]);
  return oidlist;
}

/**
 * Remove duplicates, run namespace search hooks, and prepend
 * implicitly-searched namespaces. Return newly-allocated list.
 *
 * If an object_access_hook is present, this must always be recalculated. It
 * may seem that duplicate elimination is not dependent on the result of the
 * hook, but if a hook returns different results on different calls for the
 * same namespace ID, then it could affect the order in which that namespace
 * appears in the final list.
 */
export function finalNamespacePath(oidlist: List, firstNS: Arr<Oid>): List {
  let finalPath: List = null;
  let lc: ListCell = null;
  for (let lc__state = { l: oidlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const namespaceId: Oid = lc.oid_value;
    if (!list_member_oid(finalPath, namespaceId)) {
      if (object_access_hook === null ? 1 : +RunNamespaceSearchHook(namespaceId, false)) {
        finalPath = lappend_oid(finalPath, namespaceId);
      }
    }
  }
  // Remember the first member of the explicit list.  (Note: this is
  // nominally wrong if temp_missing, but we need it anyway to distinguish
  // explicit from implicit mention of pg_catalog.)
  if (finalPath === null) {
    firstNS[0] = InvalidOid;
  } else {
    firstNS[0] = list_nth_cell(finalPath, 0).oid_value;
  }
  // Add any implicitly-searched namespaces to the list.  Note these go on
  // the front, not the back; also notice that we do not check USAGE
  // permissions for these.
  if (!list_member_oid(finalPath, PG_CATALOG_NAMESPACE)) {
    finalPath = lcons_oid(PG_CATALOG_NAMESPACE, finalPath);
  }
  if (myTempNamespace !== 0 && !list_member_oid(finalPath, myTempNamespace)) {
    finalPath = lcons_oid(myTempNamespace, finalPath);
  }
  return finalPath;
}

/**
 * Retrieve search path information from the cache; or if not there, fill
 * it. The returned entry is valid only until the next call to this function.
 */
export function cachedNamespacePath(searchPath: Ptr, roleid: Oid): SearchPathCacheEntry {
  let oldcxt: MemoryContextData = null;
  let entry: SearchPathCacheEntry = null;
  spcache_init();
  entry = spcache_insert(searchPath, roleid);
  // An OOM may have resulted in a cache entry with missing 'oidlist' or
  // 'finalPath', so just compute whatever is missing.
  if (entry.oidlist === null) {
    oldcxt = MemoryContextSwitchTo(SearchPathCacheContext);
    entry.oidlist = preprocessNamespacePath(searchPath, roleid, entry.temp_missing$);
    MemoryContextSwitchTo(oldcxt);
  }
  // If a hook is set, we must recompute finalPath from the oidlist each
  // time, because the hook may affect the result. This is still much faster
  // than recomputing from the string (and doing catalog lookups and ACL
  // checks).
  if (entry.finalPath === null || object_access_hook !== null || entry.forceRecompute) {
    list_free(entry.finalPath);
    entry.finalPath = null;
    oldcxt = MemoryContextSwitchTo(SearchPathCacheContext);
    entry.finalPath = finalNamespacePath(entry.oidlist, entry.firstNS$);
    MemoryContextSwitchTo(oldcxt);
    // If an object_access_hook is set when finalPath is calculated, the
    // result may be affected by the hook. Force recomputation of
    // finalPath the next time this cache entry is used, even if the
    // object_access_hook is not set at that time.
    entry.forceRecompute = object_access_hook ? true : false;
  }
  return entry;
}

/** recomputeNamespacePath - recompute path derived variables if needed. */
export function recomputeNamespacePath(): void {
  const roleid: Oid = GetUserId();
  let pathChanged: boolean = false;
  let entry: SearchPathCacheEntry = null;
  // Do nothing if path is already valid.
  if (baseSearchPathValid && namespaceUser === roleid) {
    return;
  }
  entry = cachedNamespacePath(namespace_search_path, roleid);
  if (baseCreationNamespace === entry.firstNS && baseTempCreationPending === entry.temp_missing && equal(entry.finalPath, baseSearchPath)) {
    pathChanged = false;
  } else {
    let oldcxt: MemoryContextData = null;
    let newpath: List = null;
    pathChanged = true;
    // Must save OID list in permanent storage.
    oldcxt = MemoryContextSwitchTo(TopMemoryContext);
    newpath = list_copy(entry.finalPath);
    MemoryContextSwitchTo(oldcxt);
    // Now safe to assign to state variables.
    list_free(baseSearchPath);
    baseSearchPath = newpath;
    baseCreationNamespace = entry.firstNS;
    baseTempCreationPending = entry.temp_missing;
  }
  // Mark the path valid.
  baseSearchPathValid = true;
  namespaceUser = roleid;
  // And make it active.
  activeSearchPath = baseSearchPath;
  activeCreationNamespace = baseCreationNamespace;
  activeTempCreationPending = baseTempCreationPending;
  // Bump the generation only if something actually changed.  (Notice that
  // what we compared to was the old state of the base path variables.)
  if (pathChanged) {
    activePathGeneration++;
  }
}

/**
 * AccessTempTableNamespace
 *   Provide access to a temporary namespace, potentially creating it
 *   if not present yet.  This routine registers if the namespace gets
 *   in use in this transaction.  'force' can be set to true to allow
 *   the caller to enforce the creation of the temporary namespace for
 *   use in this backend, which happens if its creation is pending.
 */
export function AccessTempTableNamespace(force: boolean): void {
  // Make note that this temporary namespace has been accessed in this
  // transaction.
  set_MyXactFlags((MyXactFlags >>> 0 | XACT_FLAGS_ACCESSEDTEMPNAMESPACE) >>> 0 | 0);
  // If the caller attempting to access a temporary schema expects the
  // creation of the namespace to be pending and should be enforced, then go
  // through the creation.
  if (!force && myTempNamespace !== 0) {
    return;
  }
  // The temporary tablespace does not exist yet and is wanted, so
  // initialize it.
  InitTempTableNamespace();
}

/**
 * InitTempTableNamespace
 *   Initialize temp table namespace on first use in a particular backend
 */
export function InitTempTableNamespace(): void {
  let namespaceId: Oid = 0;
  let toastspaceId: Oid = 0;
  // First, do permission check to see if we are authorized to make temp
  // tables.  We use a nonstandard error message here since "databasename:
  // permission denied" might be a tad cryptic.
  //
  // Note that ACL_CREATE_TEMP rights are rechecked in pg_namespace_aclmask;
  // that's necessary since current user ID could change during the session.
  // But there's no need to make the namespace in the first place until a
  // temp table creation request is made by someone with appropriate rights.
  if (object_aclcheck(DatabaseRelationId, MyDatabaseId, GetUserId(), 1024n) !== ACLCHECK_OK) {
    throw ereport(21, $c, 4495, 'InitTempTableNamespace')(errcode(16797828), errmsg("permission denied to create temporary tables in database \"%s\"", get_database_name(MyDatabaseId)));
  }
  // Do not allow a Hot Standby session to make temp tables.  Aside from
  // problems with modifying the system catalogs, there is a naming
  // conflict: pg_temp_N belongs to the session with proc number N on the
  // primary, not to a hot standby session with the same proc number.  We
  // should not be able to get here anyway due to XactReadOnly checks, but
  // let's just make real sure.  Note that this also backstops various
  // operations that allow XactReadOnly transactions to modify temp tables;
  // they'd need RecoveryInProgress checks if not for this.
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 4511, 'InitTempTableNamespace')(errcode(100663618), errmsg("cannot create temporary tables during recovery"));
  }
  // Parallel workers can't create temporary tables, either.
  if (ParallelWorkerNumber >= 0) {
    throw ereport(21, $c, 4517, 'InitTempTableNamespace')(errcode(100663618), errmsg("cannot create temporary tables during a parallel operation"));
  }
  const namespaceName = newBytes(64);
  pg_snprintf(namespaceName, 64, "pg_temp_%d", MyProcNumber);
  namespaceId = get_namespace_oid(namespaceName, true);
  if (namespaceId === 0) {
    // First use of this temp namespace in this database; create it. The
    // temp namespaces are always owned by the superuser.  We leave their
    // permissions at default --- i.e., no access except to superuser ---
    // to ensure that unprivileged users can't peek at other backends'
    // temp tables.  This works because the places that access the temp
    // namespace for my own backend skip permissions checks on it.
    namespaceId = NamespaceCreate(namespaceName, BOOTSTRAP_SUPERUSERID, true);
    // Advance command counter to make namespace visible
    CommandCounterIncrement();
  } else {
    // If the namespace already exists, clean it out (in case the former
    // owner crashed without doing so).
    RemoveTempRelations(namespaceId);
  }
  // If the corresponding toast-table namespace doesn't exist yet, create
  // it. (We assume there is no need to clean it out if it does exist, since
  // dropping a parent table should make its toast table go away.)
  pg_snprintf(namespaceName, 64, "pg_toast_temp_%d", MyProcNumber);
  toastspaceId = get_namespace_oid(namespaceName, true);
  if (toastspaceId === 0) {
    toastspaceId = NamespaceCreate(namespaceName, BOOTSTRAP_SUPERUSERID, true);
    // Advance command counter to make namespace visible
    CommandCounterIncrement();
  }
  // Okay, we've prepared the temp namespace ... but it's not committed yet,
  // so all our work could be undone by transaction rollback.  Set flag for
  // AtEOXact_Namespace to know what to do.
  myTempNamespace = namespaceId;
  myTempToastNamespace = toastspaceId;
  // Mark MyProc as owning this namespace which other processes can use to
  // decide if a temporary namespace is in use or not.  We assume that
  // assignment of namespaceId is an atomic operation.  Even if it is not,
  // the temporary relation which resulted in the creation of this temporary
  // namespace is still locked until the current transaction commits, and
  // its pg_namespace row is not visible yet.  However it does not matter:
  // this flag makes the namespace as being in use, so no objects created on
  // it would be removed concurrently.
  MyProc.tempNamespaceId = namespaceId;
  // It should not be done already.
  myTempNamespaceSubID = GetCurrentSubTransactionId();
  baseSearchPathValid = false; // need to rebuild list
  searchPathCacheValid = false;
}

/** End-of-transaction cleanup for namespaces. */
export function AtEOXact_Namespace(isCommit: boolean, parallel: boolean): void {
  // If we abort the transaction in which a temp namespace was selected,
  // we'll have to do any creation or cleanout work over again.  So, just
  // forget the namespace entirely until next time.  On the other hand, if
  // we commit then register an exit callback to clean out the temp tables
  // at backend shutdown.  (We only want to register the callback once per
  // session, so this is a good place to do it.)
  if (myTempNamespaceSubID !== InvalidSubTransactionId && !parallel) {
    if (isCommit) {
      before_shmem_exit(RemoveTempRelationsCallback, 0);
    } else {
      myTempNamespace = InvalidOid;
      myTempToastNamespace = InvalidOid;
      baseSearchPathValid = false; // need to rebuild list
      searchPathCacheValid = false;
      // Reset the temporary namespace flag in MyProc.  We assume that
      // this operation is atomic.
      //
      // Because this transaction is aborting, the pg_namespace row is
      // not visible to anyone else anyway, but that doesn't matter:
      // it's not a problem if objects contained in this namespace are
      // removed concurrently.
      MyProc.tempNamespaceId = InvalidOid;
    }
    myTempNamespaceSubID = InvalidSubTransactionId;
  }
}

/**
 * AtEOSubXact_Namespace
 *
 * At subtransaction commit, propagate the temp-namespace-creation
 * flag to the parent subtransaction.
 *
 * At subtransaction abort, forget the flag if we set it up.
 */
export function AtEOSubXact_Namespace(isCommit: boolean, mySubid: SubTransactionId, parentSubid: SubTransactionId): void {
  if (myTempNamespaceSubID === mySubid) {
    if (isCommit) {
      myTempNamespaceSubID = parentSubid;
    } else {
      myTempNamespaceSubID = InvalidSubTransactionId;
      // TEMP namespace creation failed, so reset state
      myTempNamespace = InvalidOid;
      myTempToastNamespace = InvalidOid;
      baseSearchPathValid = false; // need to rebuild list
      searchPathCacheValid = false;
      // Reset the temporary namespace flag in MyProc.  We assume that
      // this operation is atomic.
      //
      // Because this subtransaction is aborting, the pg_namespace row
      // is not visible to anyone else anyway, but that doesn't matter:
      // it's not a problem if objects contained in this namespace are
      // removed concurrently.
      MyProc.tempNamespaceId = InvalidOid;
    }
  }
}

/**
 * Remove all relations in the specified temp namespace.
 *
 * This is called at backend shutdown (if we made any temp relations).
 * It is also called when we begin using a pre-existing temp namespace,
 * in order to clean out any relations that might have been created by
 * a crashed backend.
 */
export function RemoveTempRelations(tempNamespaceId: Oid): void {
  const object = new ObjectAddress();
  // We want to get rid of everything in the target namespace, but not the
  // namespace itself (deleting it only to recreate it later would be a
  // waste of cycles).  Hence, specify SKIP_ORIGINAL.  It's also an INTERNAL
  // deletion, and we want to not drop any extensions that might happen to
  // own temp objects.
  object.classId = NamespaceRelationId;
  object.objectId = tempNamespaceId;
  object.objectSubId = 0;
  performDeletion(object, DROP_CASCADE, PERFORM_DELETION_INTERNAL | PERFORM_DELETION_QUIETLY | PERFORM_DELETION_SKIP_ORIGINAL | PERFORM_DELETION_SKIP_EXTENSIONS);
}

/** Callback to remove temp relations at backend exit. */
export function RemoveTempRelationsCallback(code: number, arg: Datum): void {
  if (myTempNamespace !== 0) { // should always be true
    // Need to ensure we have a usable transaction.
    AbortOutOfAnyTransaction();
    StartTransactionCommand();
    // Need an active snapshot for toast fetches during deletion.  Do not
    // use GetTransactionSnapshot(): under SERIALIZABLE READ ONLY
    // DEFERRABLE it may wait in GetSafeSnapshot(), and proc_exit holds
    // off interrupts so that wait cannot be cancelled.  A catalog
    // snapshot is enough and avoids that path.
    PushActiveSnapshot(GetCatalogSnapshot(RelationRelationId));
    RemoveTempRelations(myTempNamespace);
    PopActiveSnapshot();
    CommitTransactionCommand();
  }
}

/** Remove all temp tables from the temporary namespace. */
export function ResetTempTableNamespace(): void {
  if (myTempNamespace !== 0) {
    RemoveTempRelations(myTempNamespace);
  }
}

// Routines for handling the GUC variable 'search_path'.

/** check_hook: validate new search_path value */
export function check_search_path(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let roleid: Oid = InvalidOid;
  const searchPath: Ptr = newval[0];
  let rawname: Ptr = null;
  const namelist = [null] as Arr<List>;
  const use_cache: boolean = SearchPathCacheContext !== null;
  // We used to try to check that the named schemas exist, but there are
  // many valid use-cases for having search_path settings that include
  // schemas that don't exist; and often, we are not inside a transaction
  // here and so can't consult the system catalogs anyway.  So now, the only
  // requirement is syntactic validity of the identifier list.
  //
  // Checking only the syntactic validity also allows us to use the search
  // path cache (if available) to avoid calling SplitIdentifierString() on
  // the same string repeatedly.
  if (use_cache) {
    spcache_init();
    roleid = GetUserId();
    if (spcache_lookup(searchPath, roleid) !== null) {
      return true;
    }
  }
  // Ensure validity check succeeds before creating cache entry.
  rawname = pstrdup(searchPath); // need a modifiable copy
  // Parse string into list of identifiers
  if (!SplitIdentifierString(rawname, 44 /* ',' */, namelist)) {
    // syntax error in name list
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("List syntax is invalid."));
    pfree(rawname);
    list_free(namelist[0]);
    return false;
  }
  pfree(rawname);
  list_free(namelist[0]);
  // OK to create empty cache entry
  if (use_cache) {
    spcache_insert(searchPath, roleid);
  }
  return true;
}

/** assign_hook: do extra actions as needed */
export function assign_search_path(newval: Ptr, extra: any): void {
  // don't access search_path during bootstrap
  // We mark the path as needing recomputation, but don't do anything until
  // it's needed.  This avoids trying to do database access during GUC
  // initialization, or outside a transaction.
  //
  // This does not invalidate the search path cache, so if this value had
  // been previously set and no syscache invalidations happened,
  // recomputation may not be necessary.
  baseSearchPathValid = false;
}

/**
 * InitializeSearchPath: initialize module during InitPostgres.
 *
 * This is called after we are up enough to be able to do catalog lookups.
 */
export function InitializeSearchPath(): void {
  if (Mode === BootstrapProcessing) {
    // In bootstrap mode, the search path must be 'pg_catalog' so that
    // tables are created in the proper namespace; ignore the GUC setting.
    let oldcxt: MemoryContextData = null;
    oldcxt = MemoryContextSwitchTo(TopMemoryContext);
    baseSearchPath = list_make1_impl(T_OidList, list_make_oid_cell(11));
    MemoryContextSwitchTo(oldcxt);
    baseCreationNamespace = PG_CATALOG_NAMESPACE;
    baseTempCreationPending = false;
    baseSearchPathValid = true;
    namespaceUser = GetUserId();
    activeSearchPath = baseSearchPath;
    activeCreationNamespace = baseCreationNamespace;
    activeTempCreationPending = baseTempCreationPending;
    activePathGeneration++; // pro forma
  } else {
    // In normal mode, arrange for a callback on any syscache invalidation
    // that will affect the search_path cache.
    // namespace name or ACLs may have changed
    CacheRegisterSyscacheCallback(NAMESPACEOID, InvalidationCallback, 0);
    // role name may affect the meaning of "$user"
    CacheRegisterSyscacheCallback(AUTHOID, InvalidationCallback, 0);
    // role membership may affect ACLs
    CacheRegisterSyscacheCallback(AUTHMEMROLEMEM, InvalidationCallback, 0);
    // database owner may affect ACLs
    CacheRegisterSyscacheCallback(DATABASEOID, InvalidationCallback, 0);
    // Force search path to be recomputed on next use
    baseSearchPathValid = false;
    searchPathCacheValid = false;
  }
}

/**
 * InvalidationCallback
 *   Syscache inval callback function
 */
export function InvalidationCallback(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  // Force search path to be recomputed on next use, also invalidating the
  // search path cache (because namespace names, ACLs, or role names may
  // have changed).
  baseSearchPathValid = false;
  searchPathCacheValid = false;
}

/**
 * Fetch the active search path. The return value is a palloc'ed list
 * of OIDs; the caller is responsible for freeing this storage as
 * appropriate.
 *
 * The returned list includes the implicitly-prepended namespaces only if
 * includeImplicit is true.
 *
 * Note: calling this may result in a CommandCounterIncrement operation,
 * if we have to create or clean out the temp namespace.
 */
export function fetch_search_path(includeImplicit: boolean): List {
  let result: List = null;
  recomputeNamespacePath();
  // If the temp namespace should be first, force it to exist.  This is so
  // that callers can trust the result to reflect the actual default
  // creation namespace.  It's a bit bogus to do this here, since
  // current_schema() is supposedly a stable function without side-effects,
  // but the alternatives seem worse.
  if (activeTempCreationPending) {
    AccessTempTableNamespace(true);
    recomputeNamespacePath();
  }
  result = list_copy(activeSearchPath);
  if (!includeImplicit) {
    while (result !== null && list_nth_cell(result, 0).oid_value !== activeCreationNamespace) {
      result = list_delete_first(result);
    }
  }
  return result;
}

/**
 * Fetch the active search path into a caller-allocated array of OIDs.
 * Returns the number of path entries.  (If this is more than sarray_len,
 * then the data didn't fit and is not all stored.)
 *
 * The returned list always includes the implicitly-prepended namespaces,
 * but never includes the temp namespace.  (This is suitable for existing
 * users, which would want to ignore the temp namespace anyway.)  This
 * definition allows us to not worry about initializing the temp namespace.
 */
export function fetch_search_path_array(sarray: Arr<Oid>, sarray_len: number): number {
  let count: number = 0;
  let l: ListCell = null;
  recomputeNamespacePath();
  for (let l__state = { l: activeSearchPath, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const namespaceId: Oid = l.oid_value;
    if (namespaceId === myTempNamespace) {
      continue;
    }
    // do not include temp namespace
    if (count < sarray_len) {
      sarray[count] = namespaceId;
    }
    count++;
  }
  return count;
}

/**
 * Export the FooIsVisible functions as SQL-callable functions.
 *
 * Note: as of Postgres 8.4, these will silently return NULL if called on
 * a nonexistent object OID, rather than failing.  This is to avoid race
 * condition errors when a query that's scanning a catalog using an MVCC
 * snapshot uses one of these functions.  The underlying IsVisible functions
 * always use an up-to-date snapshot and so might see the object as already
 * gone when it's still visible to the transaction snapshot.
 */
export function pg_table_is_visible(fcinfo: FunctionCallInfoBaseData): Datum {
  const oid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: boolean = false;
  const is_missing = [false];
  result = RelationIsVisibleExt(oid, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(result);
}

export function pg_type_is_visible(fcinfo: FunctionCallInfoBaseData): Datum {
  const oid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: boolean = false;
  const is_missing = [false];
  result = TypeIsVisibleExt(oid, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(result);
}

export function pg_function_is_visible(fcinfo: FunctionCallInfoBaseData): Datum {
  const oid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: boolean = false;
  const is_missing = [false];
  result = FunctionIsVisibleExt(oid, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(result);
}

export function pg_operator_is_visible(fcinfo: FunctionCallInfoBaseData): Datum {
  const oid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: boolean = false;
  const is_missing = [false];
  result = OperatorIsVisibleExt(oid, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(result);
}

export function pg_opclass_is_visible(fcinfo: FunctionCallInfoBaseData): Datum {
  const oid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: boolean = false;
  const is_missing = [false];
  result = OpclassIsVisibleExt(oid, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(result);
}

export function pg_opfamily_is_visible(fcinfo: FunctionCallInfoBaseData): Datum {
  const oid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: boolean = false;
  const is_missing = [false];
  result = OpfamilyIsVisibleExt(oid, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(result);
}

export function pg_collation_is_visible(fcinfo: FunctionCallInfoBaseData): Datum {
  const oid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: boolean = false;
  const is_missing = [false];
  result = CollationIsVisibleExt(oid, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(result);
}

export function pg_conversion_is_visible(fcinfo: FunctionCallInfoBaseData): Datum {
  const oid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: boolean = false;
  const is_missing = [false];
  result = ConversionIsVisibleExt(oid, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(result);
}

export function pg_statistics_obj_is_visible(fcinfo: FunctionCallInfoBaseData): Datum {
  const oid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: boolean = false;
  const is_missing = [false];
  result = StatisticsObjIsVisibleExt(oid, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(result);
}

export function pg_ts_parser_is_visible(fcinfo: FunctionCallInfoBaseData): Datum {
  const oid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: boolean = false;
  const is_missing = [false];
  result = TSParserIsVisibleExt(oid, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(result);
}

export function pg_ts_dict_is_visible(fcinfo: FunctionCallInfoBaseData): Datum {
  const oid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: boolean = false;
  const is_missing = [false];
  result = TSDictionaryIsVisibleExt(oid, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(result);
}

export function pg_ts_template_is_visible(fcinfo: FunctionCallInfoBaseData): Datum {
  const oid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: boolean = false;
  const is_missing = [false];
  result = TSTemplateIsVisibleExt(oid, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(result);
}

export function pg_ts_config_is_visible(fcinfo: FunctionCallInfoBaseData): Datum {
  const oid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: boolean = false;
  const is_missing = [false];
  result = TSConfigIsVisibleExt(oid, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(result);
}

export function pg_my_temp_schema(fcinfo: FunctionCallInfoBaseData): Datum {
  return ObjectIdGetDatum(myTempNamespace);
}

export function pg_is_other_temp_schema(fcinfo: FunctionCallInfoBaseData): Datum {
  const oid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  return BoolGetDatum(isOtherTempNamespace(oid));
}
