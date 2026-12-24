// ts_cache.c
//   Tsearch related object caches.
//
// Tsearch performance is very sensitive to performance of parsers,
// dictionaries and mapping, so lookups should be cached as much
// as possible.
//
// Once a backend has created a cache entry for a particular TS object OID,
// the cache entry will exist for the life of the backend; hence it is
// safe to hold onto a pointer to the cache entry while doing things that
// might result in recognizing a cache invalidation.  Beware however that
// subsidiary information might be deleted and reallocated somewhere else
// if a cache inval and reval happens!  This does not look like it will be
// a big problem as long as parser and dictionary methods do not attempt
// any database access.
//
//
// Copyright (c) 2006-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/cache/ts_cache.c
import { ScanKeyInit } from '../../access/common/scankey.ts';
import { systable_beginscan_ordered, systable_endscan_ordered, systable_getnext_ordered } from '../../access/index/genam.ts';
import { index_close, index_open } from '../../access/index/indexam.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { IsTransactionState } from '../../access/transam/xact.ts';
import { get_ts_config_oid } from '../../catalog/namespace.ts';
import { deserialize_deflist } from '../../commands/tsearchcmds.ts';
import { stringToQualifiedNameList } from '../adt/regproc.ts';
import { quote_qualified_identifier } from '../adt/ruleutils.ts';
import { CreateCacheMemoryContext } from './catcache.ts';
import { CacheRegisterSyscacheCallback } from './inval.ts';
import { get_namespace_name } from './lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttr } from './syscache.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { OidFunctionCall1Coll, fmgr_info_cxt } from '../fmgr/fmgr.ts';
import { MyDatabaseId } from '../init/globals.ts';
import { guc_free, guc_strdup } from '../misc/guc.ts';
import { CacheMemoryContext, MemoryContextReset, MemoryContextSetIdentifier, MemoryContextStrdup } from '../mmgr/mcxt.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../../include/access/sdir.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../../include/access/stratnum.ts';
import { FormData_pg_ts_config } from '../../../include/catalog/pg_ts_config.ts';
import { FormData_pg_ts_config_map } from '../../../include/catalog/pg_ts_config_map.ts';
import { Anum_pg_ts_config_map_mapcfg, TSConfigMapIndexId, TSConfigMapRelationId } from '../../../include/catalog/pg_ts_config_map_d.ts';
import { FormData_pg_ts_dict } from '../../../include/catalog/pg_ts_dict.ts';
import { Anum_pg_ts_dict_dictinitoption } from '../../../include/catalog/pg_ts_dict_d.ts';
import { FormData_pg_ts_parser } from '../../../include/catalog/pg_ts_parser.ts';
import { FormData_pg_ts_template } from '../../../include/catalog/pg_ts_template.ts';
import { TSCONFIGMAP, TSCONFIGOID, TSDICTOID, TSPARSEROID, TSTEMPLATEOID } from '../../../include/catalog/syscache_ids.ts';
import { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import { T_ErrorSaveContext } from '../../../include/nodes/nodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { ListDictionary, TSConfigCacheEntry, TSDictionaryCacheEntry, TSParserCacheEntry } from '../../../include/tsearch/ts_cache.ts';
import { LOG } from '../../../include/utils/elog.ts';
import { F_OIDEQ } from '../../../include/utils/fmgroids.ts';
import { PGC_S_TEST } from '../../../include/utils/guc.ts';
import { HASHCTL, HASH_BLOBS, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Ptr, allocArray, allocObjs, copyAs, copyNumbers, fillAs, firstOf, numbers, scalarBox, typed } from '../../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_search, hash_seq_init, hash_seq_search } from '../../../runtime/hash.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysScanDescData } from '../../../include/access/relscan.ts';
import type { SysCacheIdentifier } from '../../../include/catalog/syscache_ids.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { TSAnyCacheEntry } from '../../../include/tsearch/ts_cache.ts';
import type { GucSource } from '../../../include/utils/guc.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const MAXTOKENTYPE = 256;
export const MAXDICTSPERTT = 100;

/** For error reports. */
const $c = 'ts_cache.c';

// MAXTOKENTYPE/MAXDICTSPERTT are arbitrary limits on the workspace size
// used in lookup_ts_config_cache().  We could avoid hardwiring a limit
// by making the workspace dynamically enlargeable, but it seems unlikely
// to be worth the trouble.
export let TSParserCacheHash: HTAB = null;
export function set_TSParserCacheHash(v: HTAB): HTAB { return (TSParserCacheHash = v); }

export let lastUsedParser: TSParserCacheEntry = null;
export function set_lastUsedParser(v: TSParserCacheEntry): TSParserCacheEntry { return (lastUsedParser = v); }

export let TSDictionaryCacheHash: HTAB = null;
export function set_TSDictionaryCacheHash(v: HTAB): HTAB { return (TSDictionaryCacheHash = v); }

export let lastUsedDictionary: TSDictionaryCacheEntry = null;
export function set_lastUsedDictionary(v: TSDictionaryCacheEntry): TSDictionaryCacheEntry { return (lastUsedDictionary = v); }

export let TSConfigCacheHash: HTAB = null;
export function set_TSConfigCacheHash(v: HTAB): HTAB { return (TSConfigCacheHash = v); }

export let lastUsedConfig: TSConfigCacheEntry = null;
export function set_lastUsedConfig(v: TSConfigCacheEntry): TSConfigCacheEntry { return (lastUsedConfig = v); }

// GUC default_text_search_config, and a cache of the current config's OID
export let TSCurrentConfig: Ptr = null;
export function set_TSCurrentConfig(v: Ptr): Ptr { return (TSCurrentConfig = v); }

export let TSCurrentConfigCache: Oid = InvalidOid;
export function set_TSCurrentConfigCache(v: Oid): Oid { return (TSCurrentConfigCache = v); }

/**
 * We use this syscache callback to detect when a visible change to a TS
 * catalog entry has been made, by either our own backend or another one.
 *
 * In principle we could just flush the specific cache entry that changed,
 * but given that TS configuration changes are probably infrequent, it
 * doesn't seem worth the trouble to determine that; we just flush all the
 * entries of the related hash table.
 *
 * We can use the same function for all TS caches by passing the hash
 * table address as the "arg".
 */
export function InvalidateTSCacheCallBack(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  const hash: HTAB = DatumGetPointer(arg);
  let entry: TSAnyCacheEntry = null;
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, hash);
  while ((entry = hash_seq_search(status)) !== null) {
    entry.isvalid = false;
  }
  // Also invalidate the current-config cache if it's pg_ts_config
  if (hash === TSConfigCacheHash) {
    TSCurrentConfigCache = InvalidOid;
  }
}

/** Fetch parser cache entry */
export function lookup_ts_parser_cache(prsId_in: Oid): TSParserCacheEntry {
  const prsId = scalarBox("u32", prsId_in);
  let entry: TSParserCacheEntry = null;
  if (TSParserCacheHash === null) {
    // First time through: initialize the hash table
    const ctl = new HASHCTL();
    ctl.keysize = 4;
    ctl.entrysize = TSParserCacheEntry.$size, ctl.$entry = TSParserCacheEntry;
    TSParserCacheHash = hash_create($("Tsearch parser cache"), 4n, ctl, HASH_ELEM | HASH_BLOBS);
    // Flush cache on pg_ts_parser changes
    CacheRegisterSyscacheCallback(TSPARSEROID, InvalidateTSCacheCallBack, TSParserCacheHash ?? 0);
    // Also make sure CacheMemoryContext exists
    if (CacheMemoryContext === null) {
      CreateCacheMemoryContext();
    }
  }
  // Check single-entry cache
  if (lastUsedParser !== null && lastUsedParser.prsId === prsId[0] && lastUsedParser.isvalid) {
    return lastUsedParser;
  }
  // Try to look up an existing entry
  entry = hash_search(TSParserCacheHash, typed(prsId, "u32"), HASH_FIND, null);
  if (entry === null || !entry.isvalid) {
    // If we didn't find one, we want to make one. But first look up the
    // object to be sure the OID is real.
    let tp: HeapTupleData = null;
    let prs: FormData_pg_ts_parser = null;
    tp = SearchSysCache1(TSPARSEROID, ObjectIdGetDatum(prsId[0]));
    if (tp === null) {
      throw elog(21, $c, 156, 'lookup_ts_parser_cache')("cache lookup failed for text search parser %u", prsId[0]);
    }
    prs = FormData_pg_ts_parser.of(GETSTRUCT(tp));
    // Sanity checks
    if (prs.prsstart === 0) {
      throw elog(21, $c, 164, 'lookup_ts_parser_cache')("text search parser %u has no prsstart method", prsId[0]);
    }
    if (prs.prstoken === 0) {
      throw elog(21, $c, 166, 'lookup_ts_parser_cache')("text search parser %u has no prstoken method", prsId[0]);
    }
    if (prs.prsend === 0) {
      throw elog(21, $c, 168, 'lookup_ts_parser_cache')("text search parser %u has no prsend method", prsId[0]);
    }
    if (entry === null) {
      const found = [false];
      // Now make the cache entry
      entry = hash_search(TSParserCacheHash, typed(prsId, "u32"), HASH_ENTER, found); // it wasn't there a moment ago
    }
    entry.$zero();
    entry.prsId = prsId[0];
    entry.startOid = prs.prsstart;
    entry.tokenOid = prs.prstoken;
    entry.endOid = prs.prsend;
    entry.headlineOid = prs.prsheadline;
    entry.lextypeOid = prs.prslextype;
    ReleaseSysCache(tp);
    fmgr_info_cxt(entry.startOid, entry.prsstart, CacheMemoryContext);
    fmgr_info_cxt(entry.tokenOid, entry.prstoken, CacheMemoryContext);
    fmgr_info_cxt(entry.endOid, entry.prsend, CacheMemoryContext);
    if (entry.headlineOid !== 0) {
      fmgr_info_cxt(entry.headlineOid, entry.prsheadline, CacheMemoryContext);
    }
    entry.isvalid = true;
  }
  lastUsedParser = entry;
  return entry;
}

/** Fetch dictionary cache entry */
export function lookup_ts_dictionary_cache(dictId_in: Oid): TSDictionaryCacheEntry {
  const dictId = scalarBox("u32", dictId_in);
  let entry: TSDictionaryCacheEntry = null;
  if (TSDictionaryCacheHash === null) {
    // First time through: initialize the hash table
    const ctl = new HASHCTL();
    ctl.keysize = 4;
    ctl.entrysize = TSDictionaryCacheEntry.$size, ctl.$entry = TSDictionaryCacheEntry;
    TSDictionaryCacheHash = hash_create($("Tsearch dictionary cache"), 8n, ctl, HASH_ELEM | HASH_BLOBS);
    // Flush cache on pg_ts_dict and pg_ts_template changes
    CacheRegisterSyscacheCallback(TSDICTOID, InvalidateTSCacheCallBack, TSDictionaryCacheHash ?? 0);
    CacheRegisterSyscacheCallback(TSTEMPLATEOID, InvalidateTSCacheCallBack, TSDictionaryCacheHash ?? 0);
    // Also make sure CacheMemoryContext exists
    if (CacheMemoryContext === null) {
      CreateCacheMemoryContext();
    }
  }
  // Check single-entry cache
  if (lastUsedDictionary !== null && lastUsedDictionary.dictId === dictId[0] && lastUsedDictionary.isvalid) {
    return lastUsedDictionary;
  }
  // Try to look up an existing entry
  entry = hash_search(TSDictionaryCacheHash, typed(dictId, "u32"), HASH_FIND, null);
  if (entry === null || !entry.isvalid) {
    // If we didn't find one, we want to make one. But first look up the
    // object to be sure the OID is real.
    let tpdict: HeapTupleData = null;
    let tptmpl: HeapTupleData = null;
    let dict: FormData_pg_ts_dict = null;
    let template: FormData_pg_ts_template = null;
    let saveCtx: MemoryContextData = null;
    tpdict = SearchSysCache1(TSDICTOID, ObjectIdGetDatum(dictId[0]));
    if (tpdict === null) {
      throw elog(21, $c, 256, 'lookup_ts_dictionary_cache')("cache lookup failed for text search dictionary %u", dictId[0]);
    }
    dict = FormData_pg_ts_dict.of(GETSTRUCT(tpdict));
    // Sanity checks
    if (dict.dicttemplate === 0) {
      throw elog(21, $c, 264, 'lookup_ts_dictionary_cache')("text search dictionary %u has no template", dictId[0]);
    }
    // Retrieve dictionary's template
    tptmpl = SearchSysCache1(TSTEMPLATEOID, ObjectIdGetDatum(dict.dicttemplate));
    if (tptmpl === null) {
      throw elog(21, $c, 272, 'lookup_ts_dictionary_cache')("cache lookup failed for text search template %u", dict.dicttemplate);
    }
    template = FormData_pg_ts_template.of(GETSTRUCT(tptmpl));
    // Sanity checks
    if (template.tmpllexize === 0) {
      throw elog(21, $c, 280, 'lookup_ts_dictionary_cache')("text search template %u has no lexize method", template.tmpllexize);
    }
    // OK, create or clear out the hashtable entry
    if (entry === null) {
      const found = [false];
      entry = hash_search(TSDictionaryCacheHash, typed(dictId, "u32"), HASH_ENTER, found); // it wasn't there a moment ago
      entry.$zero();
      entry.dictId = dictId[0];
      saveCtx = null;
    } else {
      saveCtx = entry.dictCtx; // could be NULL if we failed before
      entry.$zero();
      entry.dictId = dictId[0];
      entry.dictCtx = saveCtx;
    }
    // Create or clear the entry's private memory context
    if (saveCtx === null) {
      saveCtx = AllocSetContextCreateInternal(CacheMemoryContext, $("TS dictionary"), 0, 1024, 8192);
      entry.dictCtx = saveCtx;
      MemoryContextSetIdentifier(saveCtx, MemoryContextStrdup(saveCtx, dict.dictname.data));
    } else {
      // Don't let context's ident pointer dangle while we reset it
      MemoryContextSetIdentifier(saveCtx, null);
      MemoryContextReset(saveCtx);
      MemoryContextSetIdentifier(saveCtx, MemoryContextStrdup(saveCtx, dict.dictname.data));
    }
    entry.lexizeOid = template.tmpllexize;
    if (template.tmplinit !== 0) {
      let dictoptions: List = null;
      let opt: Datum = 0;
      const isnull = [false];
      let oldcontext: MemoryContextData = null;
      // Init method runs in dictionary's private memory context, and we
      // make sure the options are stored there too.  This typically
      // results in a small amount of memory leakage, but it's not worth
      // complicating the API for tmplinit functions to avoid it.
      oldcontext = MemoryContextSwitchTo(entry.dictCtx);
      opt = SysCacheGetAttr(TSDICTOID, tpdict, Anum_pg_ts_dict_dictinitoption, isnull);
      if (isnull[0]) {
        dictoptions = null;
      } else {
        dictoptions = deserialize_deflist(opt);
      }
      entry.dictData = DatumGetPointer(OidFunctionCall1Coll(template.tmplinit, 0, dictoptions ?? 0));
      MemoryContextSwitchTo(oldcontext);
    }
    ReleaseSysCache(tptmpl);
    ReleaseSysCache(tpdict);
    fmgr_info_cxt(entry.lexizeOid, entry.lexize, entry.dictCtx);
    entry.isvalid = true;
  }
  lastUsedDictionary = entry;
  return entry;
}

/**
 * Initialize config cache and prepare callbacks.  This is split out of
 * lookup_ts_config_cache because we need to activate the callback before
 * caching TSCurrentConfigCache, too.
 */
export function init_ts_config_cache(): void {
  const ctl = new HASHCTL();
  ctl.keysize = 4;
  ctl.entrysize = TSConfigCacheEntry.$size, ctl.$entry = TSConfigCacheEntry;
  TSConfigCacheHash = hash_create($("Tsearch configuration cache"), 16n, ctl, HASH_ELEM | HASH_BLOBS);
  // Flush cache on pg_ts_config and pg_ts_config_map changes
  CacheRegisterSyscacheCallback(TSCONFIGOID, InvalidateTSCacheCallBack, TSConfigCacheHash ?? 0);
  CacheRegisterSyscacheCallback(TSCONFIGMAP, InvalidateTSCacheCallBack, TSConfigCacheHash ?? 0);
  // Also make sure CacheMemoryContext exists
  if (CacheMemoryContext === null) {
    CreateCacheMemoryContext();
  }
}

/** Fetch configuration cache entry */
export function lookup_ts_config_cache(cfgId_in: Oid): TSConfigCacheEntry {
  const cfgId = scalarBox("u32", cfgId_in);
  let entry: TSConfigCacheEntry = null;
  if (TSConfigCacheHash === null) {
    // First time through: initialize the hash table
    init_ts_config_cache();
  }
  // Check single-entry cache
  if (lastUsedConfig !== null && lastUsedConfig.cfgId === cfgId[0] && lastUsedConfig.isvalid) {
    return lastUsedConfig;
  }
  // Try to look up an existing entry
  entry = hash_search(TSConfigCacheHash, typed(cfgId, "u32"), HASH_FIND, null);
  if (entry === null || !entry.isvalid) {
    // If we didn't find one, we want to make one. But first look up the
    // object to be sure the OID is real.
    let tp: HeapTupleData = null;
    let cfg: FormData_pg_ts_config = null;
    let maprel: RelationData = null;
    let mapidx: RelationData = null;
    let mapscan: SysScanDescData = null;
    let maptup: HeapTupleData = null;
    let maxtokentype: number = 0;
    let ndicts: number = 0;
    let i: number = 0;
    tp = SearchSysCache1(TSCONFIGOID, ObjectIdGetDatum(cfgId[0]));
    if (tp === null) {
      throw elog(21, $c, 441, 'lookup_ts_config_cache')("cache lookup failed for text search configuration %u", cfgId[0]);
    }
    cfg = FormData_pg_ts_config.of(GETSTRUCT(tp));
    // Sanity checks
    if (cfg.cfgparser === 0) {
      throw elog(21, $c, 449, 'lookup_ts_config_cache')("text search configuration %u has no parser", cfgId[0]);
    }
    if (entry === null) {
      const found = [false];
      // Now make the cache entry
      entry = hash_search(TSConfigCacheHash, typed(cfgId, "u32"), HASH_ENTER, found); // it wasn't there a moment ago
    } else {
      // Cleanup old contents
      if (entry.map) {
        for (i = 0; i < entry.lenmap; i++) {
          if (ListDictionary.at(entry.map, i).dictIds) {
            pfree(ListDictionary.at(entry.map, i).dictIds);
          }
        }
        pfree(entry.map);
      }
    }
    entry.$zero();
    entry.cfgId = cfgId[0];
    entry.prsId = cfg.cfgparser;
    ReleaseSysCache(tp);
    const maplists = allocArray(ListDictionary, 257);
    // Scan pg_ts_config_map to gather dictionary list for each token type
    //
    // Because the index is on (mapcfg, maptokentype, mapseqno), we will
    // see the entries in maptokentype order, and in mapseqno order for
    // each token type, even though we didn't explicitly ask for that.
    fillAs(firstOf(maplists), "obj", 0, 4112);
    maxtokentype = 0;
    ndicts = 0;
    const mapskey = new ScanKeyData();
    ScanKeyInit(mapskey, Anum_pg_ts_config_map_mapcfg, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(cfgId[0]));
    maprel = table_open(TSConfigMapRelationId, AccessShareLock);
    mapidx = index_open(TSConfigMapIndexId, AccessShareLock);
    mapscan = systable_beginscan_ordered(maprel, mapidx, null, 1, mapskey);
    const mapdicts = numbers(Uint32Array, 100);
    while ((maptup = systable_getnext_ordered(mapscan, ForwardScanDirection)) !== null) {
      const cfgmap: FormData_pg_ts_config_map = FormData_pg_ts_config_map.of(GETSTRUCT(maptup));
      const toktype: number = cfgmap.maptokentype;
      if (toktype <= 0 || toktype > MAXTOKENTYPE) {
        throw elog(21, $c, 507, 'lookup_ts_config_cache')("maptokentype value %d is out of range", toktype);
      }
      if (toktype < maxtokentype) {
        throw elog(21, $c, 509, 'lookup_ts_config_cache')("maptokentype entries are out of order");
      }
      if (toktype > maxtokentype) {
        // starting a new token type, but first save the prior data
        if (ndicts > 0) {
          maplists[maxtokentype].len = ndicts;
          maplists[maxtokentype].dictIds = numbers(Uint32Array, ndicts);
          copyNumbers(maplists[maxtokentype].dictIds, 0, mapdicts, 0, "u32", 4 * ndicts);
        }
        maxtokentype = toktype;
        mapdicts[0] = cfgmap.mapdict;
        ndicts = 1;
      } else {
        // continuing data for current token type
        if (ndicts >= MAXDICTSPERTT) {
          throw elog(21, $c, 530, 'lookup_ts_config_cache')("too many pg_ts_config_map entries for one token type");
        }
        mapdicts[ndicts++] = cfgmap.mapdict;
      }
    }
    systable_endscan_ordered(mapscan);
    index_close(mapidx, AccessShareLock);
    table_close(maprel, AccessShareLock);
    if (ndicts > 0) {
      // save the last token type's dictionaries
      maplists[maxtokentype].len = ndicts;
      maplists[maxtokentype].dictIds = numbers(Uint32Array, ndicts);
      copyNumbers(maplists[maxtokentype].dictIds, 0, mapdicts, 0, "u32", 4 * ndicts);
      // and save the overall map
      entry.lenmap = maxtokentype + 1;
      entry.map = allocObjs(ListDictionary, entry.lenmap);
      copyAs(entry.map, "obj", firstOf(maplists), "obj", ListDictionary.$size * entry.lenmap);
    }
    entry.isvalid = true;
  }
  lastUsedConfig = entry;
  return entry;
}

/** GUC variable "default_text_search_config" */
export function getTSCurrentConfig(emitError: boolean): Oid {
  let namelist: List = null;
  // if we have a cached value, return it
  if (TSCurrentConfigCache !== 0) {
    return TSCurrentConfigCache;
  }
  // fail if GUC hasn't been set up yet
  if (TSCurrentConfig === null || TSCurrentConfig.$m.i8[TSCurrentConfig.$o] === 0 /* \x0 */) {
    if (emitError) {
      throw elog(21, $c, 584, 'getTSCurrentConfig')("text search configuration isn't set");
    } else {
      return InvalidOid;
    }
  }
  if (TSConfigCacheHash === null) {
    // First time through: initialize the tsconfig inval callback
    init_ts_config_cache();
  }
  // Look up the config
  if (emitError) {
    namelist = stringToQualifiedNameList(TSCurrentConfig, null);
    TSCurrentConfigCache = get_ts_config_oid(namelist, false);
  } else {
    const escontext = new ErrorSaveContext();
    escontext.type = T_ErrorSaveContext;
    namelist = stringToQualifiedNameList(TSCurrentConfig, escontext as any as Node);
    if (namelist !== null) {
      TSCurrentConfigCache = get_ts_config_oid(namelist, true);
    } else {
      TSCurrentConfigCache = InvalidOid; // bad name list syntax
    }
  }
  return TSCurrentConfigCache;
}

/** GUC check_hook for default_text_search_config */
export function check_default_text_search_config(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  // If we aren't inside a transaction, or connected to a database, we
  // cannot do the catalog accesses necessary to verify the config name.
  // Must accept it on faith.
  if (IsTransactionState() && MyDatabaseId !== InvalidOid) {
    const escontext = new ErrorSaveContext();
    escontext.type = T_ErrorSaveContext;
    let namelist: List = null;
    let cfgId: Oid = 0;
    let tuple: HeapTupleData = null;
    let cfg: FormData_pg_ts_config = null;
    let buf: Ptr = null;
    namelist = stringToQualifiedNameList(newval[0], escontext as any as Node);
    if (namelist !== null) {
      cfgId = get_ts_config_oid(namelist, true);
    } else {
      cfgId = InvalidOid; // bad name list syntax
    }
    // When source == PGC_S_TEST, don't throw a hard error for a
    // nonexistent configuration, only a NOTICE.  See comments in guc.h.
    if (cfgId === 0) {
      if (source === PGC_S_TEST) {
        ereport(18, $c, 649, 'check_default_text_search_config')?.(errcode(67137668), errmsg("text search configuration \"%s\" does not exist", newval[0]));
        return true;
      } else {
        return false;
      }
    }
    // Modify the actually stored value to be fully qualified, to ensure
    // later changes of search_path don't affect it.
    tuple = SearchSysCache1(TSCONFIGOID, ObjectIdGetDatum(cfgId));
    if (tuple === null) {
      throw elog(21, $c, 664, 'check_default_text_search_config')("cache lookup failed for text search configuration %u", cfgId);
    }
    cfg = FormData_pg_ts_config.of(GETSTRUCT(tuple));
    buf = quote_qualified_identifier(get_namespace_name(cfg.cfgnamespace), cfg.cfgname.data);
    ReleaseSysCache(tuple);
    // GUC wants it guc_malloc'd not palloc'd
    guc_free(newval[0]);
    newval[0] = guc_strdup(LOG, buf);
    pfree(buf);
    if (newval[0] === null) {
      return false;
    }
  }
  return true;
}

/** GUC assign_hook for default_text_search_config */
export function assign_default_text_search_config(newval: Ptr, extra: any): void {
  // Just reset the cache to force a lookup on first use
  TSCurrentConfigCache = InvalidOid;
}
