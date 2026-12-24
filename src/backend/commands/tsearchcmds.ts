// tsearchcmds.c
//
//   Routines for tsearch manipulation commands
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/tsearchcmds.c
import { heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { aclcheck_error, object_aclcheck, object_ownercheck } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex } from '../catalog/catalog.ts';
import { add_exact_object_address, free_object_addresses, new_object_addresses, record_object_address_dependencies } from '../catalog/dependency.ts';
import { CatalogCloseIndexes, CatalogOpenIndexes, CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate, CatalogTupleUpdateWithInfo, CatalogTuplesMultiInsertWithInfo } from '../catalog/indexing.ts';
import { NameListToString, QualifiedNameGetCreationNamespace, get_ts_config_oid, get_ts_dict_oid, get_ts_parser_oid, get_ts_template_oid } from '../catalog/namespace.ts';
import { RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { deleteDependencyRecordsFor, recordDependencyOnCurrentExtension } from '../catalog/pg_depend.ts';
import { deleteSharedDependencyRecordsFor, recordDependencyOnOwner } from '../catalog/pg_shdepend.ts';
import { defGetQualifiedName, defGetString } from './define.ts';
import { EventTriggerCollectAlterTSConfig } from './event_trigger.ts';
import { ExecDropSingleTupleTableSlot, ExecStoreVirtualTuple, MakeSingleTupleTableSlot, TTSOpsHeapTuple } from '../executor/execTuples.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, list_delete_nth_cell } from '../nodes/list.ts';
import { makeDefElem } from '../nodes/makefuncs.ts';
import { makeBoolean, makeFloat, makeInteger, makeString } from '../nodes/value.ts';
import { LookupFuncName, func_signature_string } from '../parser/parse_func.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { quote_identifier } from '../utils/adt/ruleutils.ts';
import { cstring_to_text_with_len, text_to_cstring } from '../utils/adt/varlena.ts';
import { get_func_rettype, get_namespace_name } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { lookup_ts_parser_cache } from '../utils/cache/ts_cache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { OidFunctionCall1Coll, pg_detoast_datum_packed } from '../utils/fmgr/fmgr.ts';
import { IsUnderPostmaster } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { strtoint } from '../../common/string.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { ESCAPE_STRING_SYNTAX, NameData } from '../../include/c.ts';
import { DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { MAX_CATALOG_MULTI_INSERT_BYTES } from '../../include/catalog/indexing.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { FormData_pg_ts_config } from '../../include/catalog/pg_ts_config.ts';
import { Anum_pg_ts_config_cfgname, Anum_pg_ts_config_cfgnamespace, Anum_pg_ts_config_cfgowner, Anum_pg_ts_config_cfgparser, Anum_pg_ts_config_oid, TSConfigOidIndexId, TSConfigRelationId } from '../../include/catalog/pg_ts_config_d.ts';
import { FormData_pg_ts_config_map } from '../../include/catalog/pg_ts_config_map.ts';
import { Anum_pg_ts_config_map_mapcfg, Anum_pg_ts_config_map_mapdict, Anum_pg_ts_config_map_mapseqno, Anum_pg_ts_config_map_maptokentype, TSConfigMapIndexId, TSConfigMapRelationId } from '../../include/catalog/pg_ts_config_map_d.ts';
import { FormData_pg_ts_dict } from '../../include/catalog/pg_ts_dict.ts';
import { Anum_pg_ts_dict_dictinitoption, Anum_pg_ts_dict_dictname, Anum_pg_ts_dict_dictnamespace, Anum_pg_ts_dict_dictowner, Anum_pg_ts_dict_dicttemplate, Anum_pg_ts_dict_oid, TSDictionaryOidIndexId, TSDictionaryRelationId } from '../../include/catalog/pg_ts_dict_d.ts';
import { FormData_pg_ts_parser } from '../../include/catalog/pg_ts_parser.ts';
import { Anum_pg_ts_parser_oid, Anum_pg_ts_parser_prsend, Anum_pg_ts_parser_prsheadline, Anum_pg_ts_parser_prslextype, Anum_pg_ts_parser_prsname, Anum_pg_ts_parser_prsnamespace, Anum_pg_ts_parser_prsstart, Anum_pg_ts_parser_prstoken, TSParserOidIndexId, TSParserRelationId } from '../../include/catalog/pg_ts_parser_d.ts';
import { FormData_pg_ts_template } from '../../include/catalog/pg_ts_template.ts';
import { Anum_pg_ts_template_oid, Anum_pg_ts_template_tmplinit, Anum_pg_ts_template_tmpllexize, Anum_pg_ts_template_tmplname, Anum_pg_ts_template_tmplnamespace, Natts_pg_ts_template, TSTemplateOidIndexId, TSTemplateRelationId } from '../../include/catalog/pg_ts_template_d.ts';
import { INT4OID, INTERNALOID, TSQUERYOID, VOIDOID } from '../../include/catalog/pg_type_d.ts';
import { TSCONFIGOID, TSDICTOID, TSTEMPLATEOID } from '../../include/catalog/syscache_ids.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { T_Float, T_Integer } from '../../include/nodes/nodes.ts';
import { ACL_CREATE, OBJECT_SCHEMA, OBJECT_TSCONFIGURATION, OBJECT_TSDICTIONARY } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, lnext } from '../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { _ISspace } from '../../include/system.ts';
import { LexDescr } from '../../include/tsearch/ts_public.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_OK } from '../../include/utils/acl.ts';
import { F_INT4EQ, F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocArray, assignAs, elemAt, fillAs, firstOf, memOf, newArray, numbers, offOf, ptrTo } from '../../runtime/c.ts';
import { DatumGetObjectId, DatumGetPointer, Int32GetDatum, NameGetDatum, ObjectIdGetDatum, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { __ctype_b_loc, errno, set_errno, strchr, strcmp, strtod } from '../../runtime/libc.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import type { ObjectAddresses } from '../catalog/dependency.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { ResultRelInfo } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { AlterTSConfigurationStmt, AlterTSDictionaryStmt, DefElem } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { String } from '../../include/nodes/value.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { TSParserCacheEntry } from '../../include/tsearch/ts_cache.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const CS_WAITKEY: number = 0;
export const CS_INKEY: number = 1;
export const CS_INQKEY: number = 2;
export const CS_WAITEQ: number = 3;
export const CS_WAITVALUE: number = 4;
export const CS_INSQVALUE: number = 5;
export const CS_INDQVALUE: number = 6;
export const CS_INWVALUE: number = 7;

export type ds_state = number;

/** Single entry of List returned by getTokenTypes() */
export class TSTokenTypeItem extends Struct {
  /** token type number */
  num: number = 0;
  /** token type name */
  name: Ptr = null;
  $copy(s: any): void { this.num = s.num; this.name = s.name; }
  $clear(): void { this.num = 0; this.name = null; }
  static at(p: TSTokenTypeItem, i: number): TSTokenTypeItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["num", 0, "i32", 0], ["name", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'tsearchcmds.c';

// Single entry of List returned by getTokenTypes()

// token type number

// token type name

// --------------------- TS Parser commands ------------------------

/**
 * lookup a parser support function and return its OID (as a Datum)
 *
 * attnum is the pg_ts_parser column the function will go into
 */
export function get_ts_parser_func(defel: DefElem, attnum: number): Datum {
  const funcName: List = defGetQualifiedName(defel);
  let retTypeId: Oid = 0;
  let nargs: number = 0;
  let procOid: Oid = 0;
  retTypeId = INTERNALOID; // correct for most
  const typeId = new Uint32Array(3);
  typeId[0] = INTERNALOID;
  switch (attnum) {
    case Anum_pg_ts_parser_prsstart:
      nargs = 2;
      typeId[1] = INT4OID;
      break;
    case Anum_pg_ts_parser_prstoken:
      nargs = 3;
      typeId[1] = INTERNALOID;
      typeId[2] = INTERNALOID;
      break;
    case Anum_pg_ts_parser_prsend:
      nargs = 1;
      retTypeId = VOIDOID;
      break;
    case Anum_pg_ts_parser_prsheadline:
      nargs = 3;
      typeId[1] = INTERNALOID;
      typeId[2] = TSQUERYOID;
      break;
    case Anum_pg_ts_parser_prslextype:
      nargs = 1;
      // Note: because the lextype method returns type internal, it must
      // have an internal-type argument for security reasons.  The
      // argument is not actually used, but is just passed as a zero.
      break;
    default:
      // should not be here
      throw elog(21, $c, 115, 'get_ts_parser_func')("unrecognized attribute for text search parser: %d", attnum);
      nargs = 0; // keep compiler quiet
  }
  procOid = LookupFuncName(funcName, nargs, typeId, false);
  if (get_func_rettype(procOid) !== retTypeId) {
    throw ereport(21, $c, 122, 'get_ts_parser_func')(errcode(117833860), errmsg("function %s should return type %s", func_signature_string(funcName, nargs, null, typeId), format_type_be(retTypeId)));
  }
  return ObjectIdGetDatum(procOid);
}

/**
 * make pg_depend entries for a new pg_ts_parser entry
 *
 * Return value is the address of said new entry.
 */
export function makeParserDependencies(tuple: HeapTupleData): ObjectAddress {
  const prs: FormData_pg_ts_parser = FormData_pg_ts_parser.of(GETSTRUCT(tuple));
  let addrs: ObjectAddresses = null;
  const myself = new ObjectAddress();
  myself.classId = 3601;
  myself.objectId = prs.oid;
  myself.objectSubId = 0;
  // dependency on extension
  recordDependencyOnCurrentExtension(myself, false);
  addrs = new_object_addresses();
  const referenced = new ObjectAddress();
  // dependency on namespace
  referenced.classId = 2615;
  referenced.objectId = prs.prsnamespace;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  // dependencies on functions
  referenced.classId = 1255;
  referenced.objectId = prs.prsstart;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  referenced.objectId = prs.prstoken;
  add_exact_object_address(referenced, addrs);
  referenced.objectId = prs.prsend;
  add_exact_object_address(referenced, addrs);
  referenced.objectId = prs.prslextype;
  add_exact_object_address(referenced, addrs);
  if (prs.prsheadline !== 0) {
    referenced.objectId = prs.prsheadline;
    add_exact_object_address(referenced, addrs);
  }
  record_object_address_dependencies(myself, addrs, DEPENDENCY_NORMAL);
  free_object_addresses(addrs);
  return myself;
}

/** CREATE TEXT SEARCH PARSER */
export function DefineTSParser(names: List, parameters: List): ObjectAddress {
  const prsname = [null] as Arr<Ptr>;
  let pl: ListCell = null;
  let prsRel: RelationData = null;
  let tup: HeapTupleData = null;
  let prsOid: Oid = 0;
  let namespaceoid: Oid = 0;
  if (!superuser()) {
    throw ereport(21, $c, 198, 'DefineTSParser')(errcode(16797828), errmsg("must be superuser to create text search parsers"));
  }
  prsRel = table_open(TSParserRelationId, RowExclusiveLock);
  // Convert list of names to a name and namespace
  namespaceoid = QualifiedNameGetCreationNamespace(names, prsname);
  const values = newArray<Datum>(8, 0);
  // initialize tuple fields with name/namespace
  fillAs(values, "datum", 0, 64);
  const nulls = newArray(8, false);
  fillAs(nulls, "bool", 0, 8);
  prsOid = GetNewOidWithIndex(prsRel, TSParserOidIndexId, Anum_pg_ts_parser_oid);
  values[Anum_pg_ts_parser_oid - 1] = ObjectIdGetDatum(prsOid);
  const pname = NameData.alloc();
  namestrcpy(pname, prsname[0]);
  values[Anum_pg_ts_parser_prsname - 1] = NameGetDatum(pname);
  values[Anum_pg_ts_parser_prsnamespace - 1] = ObjectIdGetDatum(namespaceoid);
  // loop over the definition list and extract the information we need.
  for (let pl__state = { l: parameters, i: 0 } as ForEachState; pl__state.l !== null && pl__state.i < pl__state.l.length ? (pl = ListCell.at(pl__state.l.elements, pl__state.i), 1) : (pl = null, 0); pl__state.i++) {
    const defel: DefElem = pl.ptr_value;
    if (strcmp(defel.defname, $("start")) === 0) {
      values[Anum_pg_ts_parser_prsstart - 1] = get_ts_parser_func(defel, Anum_pg_ts_parser_prsstart);
    } else if (strcmp(defel.defname, $("gettoken")) === 0) {
      values[Anum_pg_ts_parser_prstoken - 1] = get_ts_parser_func(defel, Anum_pg_ts_parser_prstoken);
    } else if (strcmp(defel.defname, $("end")) === 0) {
      values[Anum_pg_ts_parser_prsend - 1] = get_ts_parser_func(defel, Anum_pg_ts_parser_prsend);
    } else if (strcmp(defel.defname, $("headline")) === 0) {
      values[Anum_pg_ts_parser_prsheadline - 1] = get_ts_parser_func(defel, Anum_pg_ts_parser_prsheadline);
    } else if (strcmp(defel.defname, $("lextypes")) === 0) {
      values[Anum_pg_ts_parser_prslextype - 1] = get_ts_parser_func(defel, Anum_pg_ts_parser_prslextype);
    } else {
      throw ereport(21, $c, 251, 'DefineTSParser')(errcode(16801924), errmsg("text search parser parameter \"%s\" not recognized", defel.defname));
    }
  }
  // Validation
  if (DatumGetObjectId(values[3]) === 0) {
    throw ereport(21, $c, 261, 'DefineTSParser')(errcode(117833860), errmsg("text search parser start method is required"));
  }
  if (DatumGetObjectId(values[4]) === 0) {
    throw ereport(21, $c, 266, 'DefineTSParser')(errcode(117833860), errmsg("text search parser gettoken method is required"));
  }
  if (DatumGetObjectId(values[5]) === 0) {
    throw ereport(21, $c, 271, 'DefineTSParser')(errcode(117833860), errmsg("text search parser end method is required"));
  }
  if (DatumGetObjectId(values[7]) === 0) {
    throw ereport(21, $c, 276, 'DefineTSParser')(errcode(117833860), errmsg("text search parser lextypes method is required"));
  }
  // Looks good, insert
  tup = heap_form_tuple(prsRel.rd_att, values, nulls);
  CatalogTupleInsert(prsRel, tup);
  let address = new ObjectAddress();
  assignAs(ObjectAddress, address, makeParserDependencies(tup));
  // Post creation hook for new text search parser
  if (object_access_hook) {
    RunObjectPostCreateHook(3601, prsOid, 0, false);
  }
  heap_freetuple(tup);
  table_close(prsRel, RowExclusiveLock);
  return address;
}

// ---------------------- TS Dictionary commands -----------------------

/**
 * make pg_depend entries for a new pg_ts_dict entry
 *
 * Return value is address of the new entry
 */
export function makeDictionaryDependencies(tuple: HeapTupleData): ObjectAddress {
  const dict: FormData_pg_ts_dict = FormData_pg_ts_dict.of(GETSTRUCT(tuple));
  let addrs: ObjectAddresses = null;
  const myself = new ObjectAddress();
  myself.classId = 3600;
  myself.objectId = dict.oid;
  myself.objectSubId = 0;
  // dependency on owner
  recordDependencyOnOwner(myself.classId, myself.objectId, dict.dictowner);
  // dependency on extension
  recordDependencyOnCurrentExtension(myself, false);
  addrs = new_object_addresses();
  const referenced = new ObjectAddress();
  // dependency on namespace
  referenced.classId = 2615;
  referenced.objectId = dict.dictnamespace;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  // dependency on template
  referenced.classId = 3764;
  referenced.objectId = dict.dicttemplate;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  record_object_address_dependencies(myself, addrs, DEPENDENCY_NORMAL);
  free_object_addresses(addrs);
  return myself;
}

/** verify that a template's init method accepts a proposed option list */
export function verify_dictoptions(tmplId: Oid, dictoptions: List): void {
  let tup: HeapTupleData = null;
  let tform: FormData_pg_ts_template = null;
  let initmethod: Oid = 0;
  // Suppress this test when running in a standalone backend.  This is a
  // hack to allow initdb to create prefab dictionaries that might not
  // actually be usable in template1's encoding (due to using external files
  // that can't be translated into template1's encoding).  We want to create
  // them anyway, since they might be usable later in other databases.
  if (!IsUnderPostmaster) {
    return;
  }
  tup = SearchSysCache1(TSTEMPLATEOID, ObjectIdGetDatum(tmplId));
  if (tup === null) { // should not happen
    throw elog(21, $c, 360, 'verify_dictoptions')("cache lookup failed for text search template %u", tmplId);
  }
  tform = FormData_pg_ts_template.of(GETSTRUCT(tup));
  initmethod = tform.tmplinit;
  if (initmethod === 0) {
    // If there is no init method, disallow any options
    if (dictoptions) {
      throw ereport(21, $c, 370, 'verify_dictoptions')(errcode(16801924), errmsg("text search template \"%s\" does not accept options", tform.tmplname.data));
    }
  } else {
    // Copy the options just in case init method thinks it can scribble on
    // them ...
    dictoptions = copyObjectImpl(dictoptions);
    // Call the init method and see if it complains.  We don't worry about
    // it leaking memory, since our command will soon be over anyway.
    OidFunctionCall1Coll(initmethod, 0, dictoptions ?? 0);
  }
  ReleaseSysCache(tup);
}

/** CREATE TEXT SEARCH DICTIONARY */
export function DefineTSDictionary(names: List, parameters: List): ObjectAddress {
  let pl: ListCell = null;
  let dictRel: RelationData = null;
  let tup: HeapTupleData = null;
  let templId: Oid = InvalidOid;
  let dictoptions: List = null;
  let dictOid: Oid = 0;
  let namespaceoid: Oid = 0;
  let aclresult: AclResult = 0;
  const dictname = [null] as Arr<Ptr>;
  // Convert list of names to a name and namespace
  namespaceoid = QualifiedNameGetCreationNamespace(names, dictname);
  // Check we have creation rights in target namespace
  aclresult = object_aclcheck(NamespaceRelationId, namespaceoid, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(namespaceoid));
  }
  // loop over the definition list and extract the information we need.
  for (let pl__state = { l: parameters, i: 0 } as ForEachState; pl__state.l !== null && pl__state.i < pl__state.l.length ? (pl = ListCell.at(pl__state.l.elements, pl__state.i), 1) : (pl = null, 0); pl__state.i++) {
    const defel: DefElem = pl.ptr_value;
    if (strcmp(defel.defname, $("template")) === 0) {
      templId = get_ts_template_oid(defGetQualifiedName(defel), false);
    } else {
      // Assume it's an option for the dictionary itself
      dictoptions = lappend(dictoptions, defel);
    }
  }
  // Validation
  if (templId === 0) {
    throw ereport(21, $c, 444, 'DefineTSDictionary')(errcode(117833860), errmsg("text search template is required"));
  }
  verify_dictoptions(templId, dictoptions);
  dictRel = table_open(TSDictionaryRelationId, RowExclusiveLock);
  const values = newArray<Datum>(6, 0);
  // Looks good, insert
  fillAs(values, "datum", 0, 48);
  const nulls = newArray(6, false);
  fillAs(nulls, "bool", 0, 6);
  dictOid = GetNewOidWithIndex(dictRel, TSDictionaryOidIndexId, Anum_pg_ts_dict_oid);
  values[Anum_pg_ts_dict_oid - 1] = ObjectIdGetDatum(dictOid);
  const dname = NameData.alloc();
  namestrcpy(dname, dictname[0]);
  values[Anum_pg_ts_dict_dictname - 1] = NameGetDatum(dname);
  values[Anum_pg_ts_dict_dictnamespace - 1] = ObjectIdGetDatum(namespaceoid);
  values[Anum_pg_ts_dict_dictowner - 1] = ObjectIdGetDatum(GetUserId());
  values[Anum_pg_ts_dict_dicttemplate - 1] = ObjectIdGetDatum(templId);
  if (dictoptions) {
    values[Anum_pg_ts_dict_dictinitoption - 1] = serialize_deflist(dictoptions) ?? 0;
  } else {
    nulls[Anum_pg_ts_dict_dictinitoption - 1] = true;
  }
  tup = heap_form_tuple(dictRel.rd_att, values, nulls);
  CatalogTupleInsert(dictRel, tup);
  let address = new ObjectAddress();
  assignAs(ObjectAddress, address, makeDictionaryDependencies(tup));
  // Post creation hook for new text search dictionary
  if (object_access_hook) {
    RunObjectPostCreateHook(3600, dictOid, 0, false);
  }
  heap_freetuple(tup);
  table_close(dictRel, RowExclusiveLock);
  return address;
}

/** ALTER TEXT SEARCH DICTIONARY */
export function AlterTSDictionary(stmt: AlterTSDictionaryStmt): ObjectAddress {
  let tup: HeapTupleData = null;
  let newtup: HeapTupleData = null;
  let rel: RelationData = null;
  let dictId: Oid = 0;
  let pl: ListCell = null;
  let dictoptions: List = null;
  let opt: Datum = 0;
  const isnull = [false];
  dictId = get_ts_dict_oid(stmt.dictname, false);
  rel = table_open(TSDictionaryRelationId, RowExclusiveLock);
  tup = SearchSysCache1(TSDICTOID, ObjectIdGetDatum(dictId));
  if (tup === null) {
    throw elog(21, $c, 515, 'AlterTSDictionary')("cache lookup failed for text search dictionary %u", dictId);
  }
  // must be owner
  if (!object_ownercheck(TSDictionaryRelationId, dictId, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_TSDICTIONARY, NameListToString(stmt.dictname));
  }
  // deserialize the existing set of options
  opt = SysCacheGetAttr(TSDICTOID, tup, Anum_pg_ts_dict_dictinitoption, isnull);
  if (isnull[0]) {
    dictoptions = null;
  } else {
    dictoptions = deserialize_deflist(opt);
  }
  // Modify the options list as per specified changes
  for (let pl__state = { l: stmt.options, i: 0 } as ForEachState; pl__state.l !== null && pl__state.i < pl__state.l.length ? (pl = ListCell.at(pl__state.l.elements, pl__state.i), 1) : (pl = null, 0); pl__state.i++) {
    const defel: DefElem = pl.ptr_value;
    let cell: ListCell = null;
    // Remove any matches ...
    for (let cell__state = { l: dictoptions, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const oldel: DefElem = cell.ptr_value;
      if (strcmp(oldel.defname, defel.defname) === 0) {
        dictoptions = cell__state.l = list_delete_nth_cell(dictoptions, cell__state.i--);
      }
    }
    // and add new value if it's got one
    if (defel.arg) {
      dictoptions = lappend(dictoptions, defel);
    }
  }
  // Validate
  verify_dictoptions(FormData_pg_ts_dict.of(GETSTRUCT(tup)).dicttemplate, dictoptions);
  const repl_val = newArray<Datum>(6, 0);
  // Looks good, update
  fillAs(repl_val, "datum", 0, 48);
  const repl_null = newArray(6, false);
  fillAs(repl_null, "bool", 0, 6);
  const repl_repl = newArray(6, false);
  fillAs(repl_repl, "bool", 0, 6);
  if (dictoptions) {
    repl_val[Anum_pg_ts_dict_dictinitoption - 1] = serialize_deflist(dictoptions) ?? 0;
  } else {
    repl_null[Anum_pg_ts_dict_dictinitoption - 1] = true;
  }
  repl_repl[Anum_pg_ts_dict_dictinitoption - 1] = true;
  newtup = heap_modify_tuple(tup, rel.rd_att, repl_val, repl_null, repl_repl);
  CatalogTupleUpdate(rel, newtup.t_self, newtup);
  if (object_access_hook) {
    RunObjectPostAlterHook(3600, dictId, 0, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 3600;
  address.objectId = dictId;
  address.objectSubId = 0;
  // NOTE: because we only support altering the options, not the template,
  // there is no need to update dependencies.  This might have to change if
  // the options ever reference inside-the-database objects.
  heap_freetuple(newtup);
  ReleaseSysCache(tup);
  table_close(rel, RowExclusiveLock);
  return address;
}

// ---------------------- TS Template commands -----------------------

/**
 * lookup a template support function and return its OID (as a Datum)
 *
 * attnum is the pg_ts_template column the function will go into
 */
export function get_ts_template_func(defel: DefElem, attnum: number): Datum {
  const funcName: List = defGetQualifiedName(defel);
  let retTypeId: Oid = 0;
  let nargs: number = 0;
  let procOid: Oid = 0;
  retTypeId = INTERNALOID;
  const typeId = new Uint32Array(4);
  typeId[0] = INTERNALOID;
  typeId[1] = INTERNALOID;
  typeId[2] = INTERNALOID;
  typeId[3] = INTERNALOID;
  switch (attnum) {
    case Anum_pg_ts_template_tmplinit:
      nargs = 1;
      break;
    case Anum_pg_ts_template_tmpllexize:
      nargs = 4;
      break;
    default:
      // should not be here
      throw elog(21, $c, 632, 'get_ts_template_func')("unrecognized attribute for text search template: %d", attnum);
      nargs = 0; // keep compiler quiet
  }
  procOid = LookupFuncName(funcName, nargs, typeId, false);
  if (get_func_rettype(procOid) !== retTypeId) {
    throw ereport(21, $c, 639, 'get_ts_template_func')(errcode(117833860), errmsg("function %s should return type %s", func_signature_string(funcName, nargs, null, typeId), format_type_be(retTypeId)));
  }
  return ObjectIdGetDatum(procOid);
}

/** make pg_depend entries for a new pg_ts_template entry */
export function makeTSTemplateDependencies(tuple: HeapTupleData): ObjectAddress {
  const tmpl: FormData_pg_ts_template = FormData_pg_ts_template.of(GETSTRUCT(tuple));
  let addrs: ObjectAddresses = null;
  const myself = new ObjectAddress();
  myself.classId = 3764;
  myself.objectId = tmpl.oid;
  myself.objectSubId = 0;
  // dependency on extension
  recordDependencyOnCurrentExtension(myself, false);
  addrs = new_object_addresses();
  const referenced = new ObjectAddress();
  // dependency on namespace
  referenced.classId = 2615;
  referenced.objectId = tmpl.tmplnamespace;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  // dependencies on functions
  referenced.classId = 1255;
  referenced.objectId = tmpl.tmpllexize;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  if (tmpl.tmplinit !== 0) {
    referenced.objectId = tmpl.tmplinit;
    add_exact_object_address(referenced, addrs);
  }
  record_object_address_dependencies(myself, addrs, DEPENDENCY_NORMAL);
  free_object_addresses(addrs);
  return myself;
}

/** CREATE TEXT SEARCH TEMPLATE */
export function DefineTSTemplate(names: List, parameters: List): ObjectAddress {
  let pl: ListCell = null;
  let tmplRel: RelationData = null;
  let tup: HeapTupleData = null;
  let i: number = 0;
  let tmplOid: Oid = 0;
  let namespaceoid: Oid = 0;
  const tmplname = [null] as Arr<Ptr>;
  if (!superuser()) {
    throw ereport(21, $c, 705, 'DefineTSTemplate')(errcode(16797828), errmsg("must be superuser to create text search templates"));
  }
  // Convert list of names to a name and namespace
  namespaceoid = QualifiedNameGetCreationNamespace(names, tmplname);
  tmplRel = table_open(TSTemplateRelationId, RowExclusiveLock);
  const nulls = newArray(5, false);
  const values = newArray<Datum>(5, 0);
  for (i = 0; i < Natts_pg_ts_template; i++) {
    nulls[i] = false;
    values[i] = ObjectIdGetDatum(InvalidOid);
  }
  tmplOid = GetNewOidWithIndex(tmplRel, TSTemplateOidIndexId, Anum_pg_ts_dict_oid);
  values[Anum_pg_ts_template_oid - 1] = ObjectIdGetDatum(tmplOid);
  const dname = NameData.alloc();
  namestrcpy(dname, tmplname[0]);
  values[Anum_pg_ts_template_tmplname - 1] = NameGetDatum(dname);
  values[Anum_pg_ts_template_tmplnamespace - 1] = ObjectIdGetDatum(namespaceoid);
  // loop over the definition list and extract the information we need.
  for (let pl__state = { l: parameters, i: 0 } as ForEachState; pl__state.l !== null && pl__state.i < pl__state.l.length ? (pl = ListCell.at(pl__state.l.elements, pl__state.i), 1) : (pl = null, 0); pl__state.i++) {
    const defel: DefElem = pl.ptr_value;
    if (strcmp(defel.defname, $("init")) === 0) {
      values[Anum_pg_ts_template_tmplinit - 1] = get_ts_template_func(defel, Anum_pg_ts_template_tmplinit);
      nulls[Anum_pg_ts_template_tmplinit - 1] = false;
    } else if (strcmp(defel.defname, $("lexize")) === 0) {
      values[Anum_pg_ts_template_tmpllexize - 1] = get_ts_template_func(defel, Anum_pg_ts_template_tmpllexize);
      nulls[Anum_pg_ts_template_tmpllexize - 1] = false;
    } else {
      throw ereport(21, $c, 747, 'DefineTSTemplate')(errcode(16801924), errmsg("text search template parameter \"%s\" not recognized", defel.defname));
    }
  }
  // Validation
  if (DatumGetObjectId(values[4]) === 0) {
    throw ereport(21, $c, 757, 'DefineTSTemplate')(errcode(117833860), errmsg("text search template lexize method is required"));
  }
  // Looks good, insert
  tup = heap_form_tuple(tmplRel.rd_att, values, nulls);
  CatalogTupleInsert(tmplRel, tup);
  let address = new ObjectAddress();
  assignAs(ObjectAddress, address, makeTSTemplateDependencies(tup));
  // Post creation hook for new text search template
  if (object_access_hook) {
    RunObjectPostCreateHook(3764, tmplOid, 0, false);
  }
  heap_freetuple(tup);
  table_close(tmplRel, RowExclusiveLock);
  return address;
}

// ---------------------- TS Configuration commands -----------------------

/**
 * Finds syscache tuple of configuration.
 * Returns NULL if no such cfg.
 */
export function GetTSConfigTuple(names: List): HeapTupleData {
  let tup: HeapTupleData = null;
  let cfgId: Oid = 0;
  cfgId = get_ts_config_oid(names, true);
  if (cfgId === 0) {
    return null;
  }
  tup = SearchSysCache1(TSCONFIGOID, ObjectIdGetDatum(cfgId));
  if (tup === null) { // should not happen
    throw elog(21, $c, 799, 'GetTSConfigTuple')("cache lookup failed for text search configuration %u", cfgId);
  }
  return tup;
}

/**
 * make pg_depend entries for a new or updated pg_ts_config entry
 *
 * Pass opened pg_ts_config_map relation if there might be any config map
 * entries for the config.
 */
export function makeConfigurationDependencies(tuple: HeapTupleData, removeOld: boolean, mapRel: RelationData): ObjectAddress {
  const cfg: FormData_pg_ts_config = FormData_pg_ts_config.of(GETSTRUCT(tuple));
  let addrs: ObjectAddresses = null;
  const myself = new ObjectAddress();
  myself.classId = TSConfigRelationId;
  myself.objectId = cfg.oid;
  myself.objectSubId = 0;
  // for ALTER case, first flush old dependencies, except extension deps
  if (removeOld) {
    deleteDependencyRecordsFor(myself.classId, myself.objectId, true);
    deleteSharedDependencyRecordsFor(myself.classId, myself.objectId, 0);
  }
  // We use an ObjectAddresses list to remove possible duplicate
  // dependencies from the config map info.  The pg_ts_config items
  // shouldn't be duplicates, but might as well fold them all into one call.
  addrs = new_object_addresses();
  const referenced = new ObjectAddress();
  // dependency on namespace
  referenced.classId = NamespaceRelationId;
  referenced.objectId = cfg.cfgnamespace;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  // dependency on owner
  recordDependencyOnOwner(myself.classId, myself.objectId, cfg.cfgowner);
  // dependency on extension
  recordDependencyOnCurrentExtension(myself, removeOld);
  // dependency on parser
  referenced.classId = TSParserRelationId;
  referenced.objectId = cfg.cfgparser;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  // dependencies on dictionaries listed in config map
  if (mapRel) {
    let scan: SysScanDescData = null;
    let maptup: HeapTupleData = null;
    // CCI to ensure we can see effects of caller's changes
    CommandCounterIncrement();
    const skey = new ScanKeyData();
    ScanKeyInit(skey, Anum_pg_ts_config_map_mapcfg, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(myself.objectId));
    scan = systable_beginscan(mapRel, TSConfigMapIndexId, true, null, 1, skey);
    while ((maptup = systable_getnext(scan)) !== null) {
      const cfgmap: FormData_pg_ts_config_map = FormData_pg_ts_config_map.of(GETSTRUCT(maptup));
      referenced.classId = TSDictionaryRelationId;
      referenced.objectId = cfgmap.mapdict;
      referenced.objectSubId = 0;
      add_exact_object_address(referenced, addrs);
    }
    systable_endscan(scan);
  }
  // Record 'em (this includes duplicate elimination)
  record_object_address_dependencies(myself, addrs, DEPENDENCY_NORMAL);
  free_object_addresses(addrs);
  return myself;
}

/** CREATE TEXT SEARCH CONFIGURATION */
export function DefineTSConfiguration(names: List, parameters: List, copied: ObjectAddress): ObjectAddress {
  let cfgRel: RelationData = null;
  let mapRel: RelationData = null;
  let tup: HeapTupleData = null;
  let aclresult: AclResult = 0;
  let namespaceoid: Oid = 0;
  const cfgname = [null] as Arr<Ptr>;
  let sourceOid: Oid = InvalidOid;
  let prsOid: Oid = InvalidOid;
  let cfgOid: Oid = 0;
  let pl: ListCell = null;
  // Convert list of names to a name and namespace
  namespaceoid = QualifiedNameGetCreationNamespace(names, cfgname);
  // Check we have creation rights in target namespace
  aclresult = object_aclcheck(NamespaceRelationId, namespaceoid, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(namespaceoid));
  }
  // loop over the definition list and extract the information we need.
  for (let pl__state = { l: parameters, i: 0 } as ForEachState; pl__state.l !== null && pl__state.i < pl__state.l.length ? (pl = ListCell.at(pl__state.l.elements, pl__state.i), 1) : (pl = null, 0); pl__state.i++) {
    const defel: DefElem = pl.ptr_value;
    if (strcmp(defel.defname, $("parser")) === 0) {
      prsOid = get_ts_parser_oid(defGetQualifiedName(defel), false);
    } else if (strcmp(defel.defname, $("copy")) === 0) {
      sourceOid = get_ts_config_oid(defGetQualifiedName(defel), false);
    } else {
      throw ereport(21, $c, 937, 'DefineTSConfiguration')(errcode(16801924), errmsg("text search configuration parameter \"%s\" not recognized", defel.defname));
    }
  }
  if (sourceOid !== 0 && prsOid !== 0) {
    throw ereport(21, $c, 944, 'DefineTSConfiguration')(errcode(16801924), errmsg("cannot specify both PARSER and COPY options"));
  }
  // make copied tsconfig available to callers
  if (copied !== null && sourceOid !== 0) {
    copied.classId = 3602;
    copied.objectId = sourceOid;
    copied.objectSubId = 0;
  }
  // Look up source config if given.
  if (sourceOid !== 0) {
    let cfg: FormData_pg_ts_config = null;
    tup = SearchSysCache1(TSCONFIGOID, ObjectIdGetDatum(sourceOid));
    if (tup === null) {
      throw elog(21, $c, 965, 'DefineTSConfiguration')("cache lookup failed for text search configuration %u", sourceOid);
    }
    cfg = FormData_pg_ts_config.of(GETSTRUCT(tup));
    // use source's parser
    prsOid = cfg.cfgparser;
    ReleaseSysCache(tup);
  }
  // Validation
  if (prsOid === 0) {
    throw ereport(21, $c, 980, 'DefineTSConfiguration')(errcode(117833860), errmsg("text search parser is required"));
  }
  cfgRel = table_open(TSConfigRelationId, RowExclusiveLock);
  const values = newArray<Datum>(5, 0);
  // Looks good, build tuple and insert
  fillAs(values, "datum", 0, 40);
  const nulls = newArray(5, false);
  fillAs(nulls, "bool", 0, 5);
  cfgOid = GetNewOidWithIndex(cfgRel, TSConfigOidIndexId, Anum_pg_ts_config_oid);
  values[Anum_pg_ts_config_oid - 1] = ObjectIdGetDatum(cfgOid);
  const cname_ = NameData.alloc();
  namestrcpy(cname_, cfgname[0]);
  values[Anum_pg_ts_config_cfgname - 1] = NameGetDatum(cname_);
  values[Anum_pg_ts_config_cfgnamespace - 1] = ObjectIdGetDatum(namespaceoid);
  values[Anum_pg_ts_config_cfgowner - 1] = ObjectIdGetDatum(GetUserId());
  values[Anum_pg_ts_config_cfgparser - 1] = ObjectIdGetDatum(prsOid);
  tup = heap_form_tuple(cfgRel.rd_att, values, nulls);
  CatalogTupleInsert(cfgRel, tup);
  if (sourceOid !== 0) {
    // Copy token-dicts map from source config
    let scan: SysScanDescData = null;
    let maptup: HeapTupleData = null;
    let mapDesc: TupleDescData = null;
    let slot: Arr<TupleTableSlot> = null;
    let indstate: ResultRelInfo = null;
    let max_slots: number = 0;
    let slot_init_count: number = 0;
    let slot_stored_count: number = 0;
    mapRel = table_open(TSConfigMapRelationId, RowExclusiveLock);
    mapDesc = mapRel.rd_att;
    indstate = CatalogOpenIndexes(mapRel);
    // Allocate the slots to use, but delay costly initialization until we
    // know that they will be used.
    max_slots = Math.trunc(MAX_CATALOG_MULTI_INSERT_BYTES / FormData_pg_ts_config_map.$size);
    slot = newArray(max_slots, null);
    const skey = new ScanKeyData();
    ScanKeyInit(skey, Anum_pg_ts_config_map_mapcfg, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(sourceOid));
    scan = systable_beginscan(mapRel, TSConfigMapIndexId, true, null, 1, skey);
    // number of slots currently storing tuples
    slot_stored_count = 0;
    // number of slots currently initialized
    slot_init_count = 0;
    while ((maptup = systable_getnext(scan)) !== null) {
      const cfgmap: FormData_pg_ts_config_map = FormData_pg_ts_config_map.of(GETSTRUCT(maptup));
      if (slot_init_count < max_slots) {
        slot[slot_stored_count] = MakeSingleTupleTableSlot(mapDesc, TTSOpsHeapTuple);
        slot_init_count++;
      }
      ExecClearTuple(slot[slot_stored_count]);
      fillAs(slot[slot_stored_count].tts_isnull, "bool", 0, slot[slot_stored_count].tts_tupleDescriptor.natts * 1);
      slot[slot_stored_count].tts_values[Anum_pg_ts_config_map_mapcfg - 1] = ObjectIdGetDatum(cfgOid);
      slot[slot_stored_count].tts_values[Anum_pg_ts_config_map_maptokentype - 1] = Int32GetDatum(cfgmap.maptokentype);
      slot[slot_stored_count].tts_values[Anum_pg_ts_config_map_mapseqno - 1] = Int32GetDatum(cfgmap.mapseqno);
      slot[slot_stored_count].tts_values[Anum_pg_ts_config_map_mapdict - 1] = ObjectIdGetDatum(cfgmap.mapdict);
      ExecStoreVirtualTuple(slot[slot_stored_count]);
      slot_stored_count++;
      // If slots are full, insert a batch of tuples
      if (slot_stored_count === max_slots) {
        CatalogTuplesMultiInsertWithInfo(mapRel, slot, slot_stored_count, indstate);
        slot_stored_count = 0;
      }
    }
    // Insert any tuples left in the buffer
    if (slot_stored_count > 0) {
      CatalogTuplesMultiInsertWithInfo(mapRel, slot, slot_stored_count, indstate);
    }
    for (let i: number = 0; i < slot_init_count; i++) {
      ExecDropSingleTupleTableSlot(slot[i]);
    }
    systable_endscan(scan);
    CatalogCloseIndexes(indstate);
  }
  let address = new ObjectAddress();
  assignAs(ObjectAddress, address, makeConfigurationDependencies(tup, false, mapRel));
  // Post creation hook for new text search configuration
  if (object_access_hook) {
    RunObjectPostCreateHook(3602, cfgOid, 0, false);
  }
  heap_freetuple(tup);
  if (mapRel) {
    table_close(mapRel, RowExclusiveLock);
  }
  table_close(cfgRel, RowExclusiveLock);
  return address;
}

/** Guts of TS configuration deletion. */
export function RemoveTSConfigurationById(cfgId: Oid): void {
  let relCfg: RelationData = null;
  let relMap: RelationData = null;
  let tup: HeapTupleData = null;
  let scan: SysScanDescData = null;
  // Remove the pg_ts_config entry
  relCfg = table_open(TSConfigRelationId, RowExclusiveLock);
  tup = SearchSysCache1(TSCONFIGOID, ObjectIdGetDatum(cfgId));
  if (tup === null) {
    throw elog(21, $c, 1122, 'RemoveTSConfigurationById')("cache lookup failed for text search dictionary %u", cfgId);
  }
  CatalogTupleDelete(relCfg, tup.t_self);
  ReleaseSysCache(tup);
  table_close(relCfg, RowExclusiveLock);
  // Remove any pg_ts_config_map entries
  relMap = table_open(TSConfigMapRelationId, RowExclusiveLock);
  const skey = new ScanKeyData();
  ScanKeyInit(skey, Anum_pg_ts_config_map_mapcfg, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(cfgId));
  scan = systable_beginscan(relMap, TSConfigMapIndexId, true, null, 1, skey);
  while ((tup = systable_getnext(scan)) !== null) {
    CatalogTupleDelete(relMap, tup.t_self);
  }
  systable_endscan(scan);
  table_close(relMap, RowExclusiveLock);
}

/** ALTER TEXT SEARCH CONFIGURATION - main entry point */
export function AlterTSConfiguration(stmt: AlterTSConfigurationStmt): ObjectAddress {
  let tup: HeapTupleData = null;
  let cfgId: Oid = 0;
  let relMap: RelationData = null;
  // Find the configuration
  tup = GetTSConfigTuple(stmt.cfgname);
  if (tup === null) {
    throw ereport(21, $c, 1166, 'AlterTSConfiguration')(errcode(67137668), errmsg("text search configuration \"%s\" does not exist", NameListToString(stmt.cfgname)));
  }
  cfgId = FormData_pg_ts_config.of(GETSTRUCT(tup)).oid;
  // must be owner
  if (!object_ownercheck(TSConfigRelationId, cfgId, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_TSCONFIGURATION, NameListToString(stmt.cfgname));
  }
  relMap = table_open(TSConfigMapRelationId, RowExclusiveLock);
  // Add or drop mappings
  if (stmt.dicts) {
    MakeConfigurationMapping(stmt, tup, relMap);
  } else if (stmt.tokentype) {
    DropConfigurationMapping(stmt, tup, relMap);
  }
  // Update dependencies
  makeConfigurationDependencies(tup, true, relMap);
  if (object_access_hook) {
    RunObjectPostAlterHook(3602, cfgId, 0, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 3602;
  address.objectId = cfgId;
  address.objectSubId = 0;
  table_close(relMap, RowExclusiveLock);
  ReleaseSysCache(tup);
  return address;
}

/** Check whether a token type name is a member of a TSTokenTypeItem list. */
export function tstoken_list_member(token_name: Ptr, tokens: List): boolean {
  let c: ListCell = null;
  let found: boolean = false;
  for (let c__state = { l: tokens, i: 0 } as ForEachState; c__state.l !== null && c__state.i < c__state.l.length ? (c = ListCell.at(c__state.l.elements, c__state.i), 1) : (c = null, 0); c__state.i++) {
    const ts: TSTokenTypeItem = c.ptr_value;
    if (strcmp(token_name, ts.name) === 0) {
      found = true;
      break;
    }
  }
  return found;
}

/**
 * Translate a list of token type names to a list of unique TSTokenTypeItem.
 *
 * Duplicated entries list are removed from tokennames.
 */
export function getTokenTypes(prsId: Oid, tokennames: List): List {
  const prs: TSParserCacheEntry = lookup_ts_parser_cache(prsId);
  let list: LexDescr = null;
  let result: List = null;
  let ntoken: number = 0;
  let tn: ListCell = null;
  ntoken = list_length(tokennames);
  if (ntoken === 0) {
    return null;
  }
  if (prs.lextypeOid === 0) {
    throw elog(21, $c, 1242, 'getTokenTypes')("method lextype isn't defined for text search parser %u", prsId);
  }
  // lextype takes one dummy argument
  list = DatumGetPointer(OidFunctionCall1Coll(prs.lextypeOid, 0, 0));
  for (let tn__state = { l: tokennames, i: 0 } as ForEachState; tn__state.l !== null && tn__state.i < tn__state.l.length ? (tn = ListCell.at(tn__state.l.elements, tn__state.i), 1) : (tn = null, 0); tn__state.i++) {
    const val: String = tn.ptr_value;
    let found: boolean = false;
    let j: number = 0;
    // Skip if this token is already in the result
    if (tstoken_list_member(val.sval, result)) {
      continue;
    }
    j = 0;
    while (list !== null && LexDescr.at(list, j).lexid !== 0) {
      if (strcmp(val.sval, LexDescr.at(list, j).alias) === 0) {
        const ts: TSTokenTypeItem = new TSTokenTypeItem();
        ts.num = LexDescr.at(list, j).lexid;
        ts.name = pstrdup(val.sval);
        result = lappend(result, ts);
        found = true;
        break;
      }
      j++;
    }
    if (!found) {
      throw ereport(21, $c, 1275, 'getTokenTypes')(errcode(50856066), errmsg("token type \"%s\" does not exist", val.sval));
    }
  }
  return result;
}

/** ALTER TEXT SEARCH CONFIGURATION ADD/ALTER MAPPING */
export function MakeConfigurationMapping(stmt: AlterTSConfigurationStmt, tup: HeapTupleData, relMap: RelationData): void {
  let tsform: FormData_pg_ts_config = null;
  let cfgId: Oid = 0;
  let scan: SysScanDescData = null;
  let maptup: HeapTupleData = null;
  let i: number = 0;
  let j: number = 0;
  let prsId: Oid = 0;
  let tokens: List = null;
  let ntoken: number = 0;
  let dictIds: Arr<Oid> = null;
  let ndict: number = 0;
  let c: ListCell = null;
  let indstate: ResultRelInfo = null;
  tsform = FormData_pg_ts_config.of(GETSTRUCT(tup));
  cfgId = tsform.oid;
  prsId = tsform.cfgparser;
  tokens = getTokenTypes(prsId, stmt.tokentype);
  ntoken = list_length(tokens);
  const skey = allocArray(ScanKeyData, 2);
  if (stmt.override) {
    // delete maps for tokens if they exist and command was ALTER
    for (let c__state = { l: tokens, i: 0 } as ForEachState; c__state.l !== null && c__state.i < c__state.l.length ? (c = ListCell.at(c__state.l.elements, c__state.i), 1) : (c = null, 0); c__state.i++) {
      const ts: TSTokenTypeItem = c.ptr_value;
      ScanKeyInit(skey[0], Anum_pg_ts_config_map_mapcfg, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(cfgId));
      ScanKeyInit(skey[1], Anum_pg_ts_config_map_maptokentype, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(ts.num));
      scan = systable_beginscan(relMap, TSConfigMapIndexId, true, null, 2, firstOf(skey));
      while ((maptup = systable_getnext(scan)) !== null) {
        CatalogTupleDelete(relMap, maptup.t_self);
      }
      systable_endscan(scan);
    }
  }
  // Convert list of dictionary names to array of dict OIDs
  ndict = list_length(stmt.dicts);
  dictIds = numbers(Uint32Array, ndict);
  i = 0;
  for (let c__state = { l: stmt.dicts, i: 0 } as ForEachState; c__state.l !== null && c__state.i < c__state.l.length ? (c = ListCell.at(c__state.l.elements, c__state.i), 1) : (c = null, 0); c__state.i++) {
    const names: List = c.ptr_value;
    dictIds[i] = get_ts_dict_oid(names, false);
    i++;
  }
  indstate = CatalogOpenIndexes(relMap);
  if (stmt.replace) {
    // Replace a specific dictionary in existing entries
    const dictOld: Oid = dictIds[0];
    const dictNew: Oid = dictIds[1];
    ScanKeyInit(skey[0], Anum_pg_ts_config_map_mapcfg, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(cfgId));
    scan = systable_beginscan(relMap, TSConfigMapIndexId, true, null, 1, firstOf(skey));
    while ((maptup = systable_getnext(scan)) !== null) {
      const cfgmap: FormData_pg_ts_config_map = FormData_pg_ts_config_map.of(GETSTRUCT(maptup));
      // check if it's one of target token types
      if (tokens) {
        let tokmatch: boolean = false;
        for (let c__state = { l: tokens, i: 0 } as ForEachState; c__state.l !== null && c__state.i < c__state.l.length ? (c = ListCell.at(c__state.l.elements, c__state.i), 1) : (c = null, 0); c__state.i++) {
          const ts: TSTokenTypeItem = c.ptr_value;
          if (cfgmap.maptokentype === ts.num) {
            tokmatch = true;
            break;
          }
        }
        if (!tokmatch) {
          continue;
        }
      }
      // replace dictionary if match
      if (cfgmap.mapdict === dictOld) {
        let newtup: HeapTupleData = null;
        const repl_val = newArray<Datum>(4, 0);
        fillAs(repl_val, "datum", 0, 32);
        const repl_null = newArray(4, false);
        fillAs(repl_null, "bool", 0, 4);
        const repl_repl = newArray(4, false);
        fillAs(repl_repl, "bool", 0, 4);
        repl_val[Anum_pg_ts_config_map_mapdict - 1] = ObjectIdGetDatum(dictNew);
        repl_repl[Anum_pg_ts_config_map_mapdict - 1] = true;
        newtup = heap_modify_tuple(maptup, relMap.rd_att, repl_val, repl_null, repl_repl);
        CatalogTupleUpdateWithInfo(relMap, newtup.t_self, newtup, indstate);
      }
    }
    systable_endscan(scan);
  } else {
    let slot: Arr<TupleTableSlot> = null;
    let slotCount: number = 0;
    let nslots: number = 0;
    // Allocate the slots to use and initialize them
    nslots = (ntoken * ndict < 4095 ? ntoken * ndict : 4095) | 0;
    slot = newArray(nslots, null);
    for (i = 0; i < nslots; i++) {
      slot[i] = MakeSingleTupleTableSlot(relMap.rd_att, TTSOpsHeapTuple);
    }
    // Insertion of new entries
    for (let c__state = { l: tokens, i: 0 } as ForEachState; c__state.l !== null && c__state.i < c__state.l.length ? (c = ListCell.at(c__state.l.elements, c__state.i), 1) : (c = null, 0); c__state.i++) {
      const ts: TSTokenTypeItem = c.ptr_value;
      for (j = 0; j < ndict; j++) {
        ExecClearTuple(slot[slotCount]);
        fillAs(slot[slotCount].tts_isnull, "bool", 0, slot[slotCount].tts_tupleDescriptor.natts * 1);
        slot[slotCount].tts_values[Anum_pg_ts_config_map_mapcfg - 1] = ObjectIdGetDatum(cfgId);
        slot[slotCount].tts_values[Anum_pg_ts_config_map_maptokentype - 1] = Int32GetDatum(ts.num);
        slot[slotCount].tts_values[Anum_pg_ts_config_map_mapseqno - 1] = Int32GetDatum(j + 1);
        slot[slotCount].tts_values[Anum_pg_ts_config_map_mapdict - 1] = ObjectIdGetDatum(dictIds[j]);
        ExecStoreVirtualTuple(slot[slotCount]);
        slotCount++;
        // If slots are full, insert a batch of tuples
        if (slotCount === nslots) {
          CatalogTuplesMultiInsertWithInfo(relMap, slot, slotCount, indstate);
          slotCount = 0;
        }
      }
    }
    // Insert any tuples left in the buffer
    if (slotCount > 0) {
      CatalogTuplesMultiInsertWithInfo(relMap, slot, slotCount, indstate);
    }
    for (i = 0; i < nslots; i++) {
      ExecDropSingleTupleTableSlot(slot[i]);
    }
  }
  // clean up
  CatalogCloseIndexes(indstate);
  EventTriggerCollectAlterTSConfig(stmt, cfgId, dictIds, ndict);
}

/** ALTER TEXT SEARCH CONFIGURATION DROP MAPPING */
export function DropConfigurationMapping(stmt: AlterTSConfigurationStmt, tup: HeapTupleData, relMap: RelationData): void {
  let tsform: FormData_pg_ts_config = null;
  let cfgId: Oid = 0;
  let scan: SysScanDescData = null;
  let maptup: HeapTupleData = null;
  let prsId: Oid = 0;
  let tokens: List = null;
  let c: ListCell = null;
  tsform = FormData_pg_ts_config.of(GETSTRUCT(tup));
  cfgId = tsform.oid;
  prsId = tsform.cfgparser;
  tokens = getTokenTypes(prsId, stmt.tokentype);
  const skey = allocArray(ScanKeyData, 2);
  for (let c__state = { l: tokens, i: 0 } as ForEachState; c__state.l !== null && c__state.i < c__state.l.length ? (c = ListCell.at(c__state.l.elements, c__state.i), 1) : (c = null, 0); c__state.i++) {
    const ts: TSTokenTypeItem = c.ptr_value;
    let found: boolean = false;
    ScanKeyInit(skey[0], Anum_pg_ts_config_map_mapcfg, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(cfgId));
    ScanKeyInit(skey[1], Anum_pg_ts_config_map_maptokentype, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(ts.num));
    scan = systable_beginscan(relMap, TSConfigMapIndexId, true, null, 2, firstOf(skey));
    while ((maptup = systable_getnext(scan)) !== null) {
      CatalogTupleDelete(relMap, maptup.t_self);
      found = true;
    }
    systable_endscan(scan);
    if (!found) {
      if (!stmt.missing_ok) {
        throw ereport(21, $c, 1538, 'DropConfigurationMapping')(errcode(67137668), errmsg("mapping for token type \"%s\" does not exist", ts.name));
      } else {
        ereport(18, $c, 1545, 'DropConfigurationMapping')?.(errmsg("mapping for token type \"%s\" does not exist, skipping", ts.name));
      }
    }
  }
  EventTriggerCollectAlterTSConfig(stmt, cfgId, null, 0);
}

/**
 * Serialize dictionary options, producing a TEXT datum from a List of DefElem
 *
 * This is used to form the value stored in pg_ts_dict.dictinitoption.
 * For the convenience of pg_dump, the output is formatted exactly as it
 * would need to appear in CREATE TEXT SEARCH DICTIONARY to reproduce the
 * same options.
 */
export function serialize_deflist(deflist: List): Ptr {
  let $tmp: Ptr;
  let result: Ptr = null;
  let l: ListCell = null;
  const buf = new StringInfoData();
  initStringInfo(buf);
  for (let l__state = { l: deflist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const defel: DefElem = l.ptr_value;
    let val$: Mem = memOf($tmp = defGetString(defel)), val = offOf($tmp);
    appendStringInfo(buf, "%s = ", quote_identifier(defel.defname));
    // If the value is a T_Integer or T_Float, emit it without quotes,
    // otherwise with quotes.  This is essential to allow correct
    // reconstruction of the node type as well as the value.
    if (defel.arg.type === T_Integer || defel.arg.type === T_Float) {
      appendStringInfoString(buf, ptrTo(val$, val));
    } else {
      // If backslashes appear, force E syntax to quote them safely
      if (strchr(ptrTo(val$, val), 92 /* '\' */)) {
        appendStringInfoChar(buf, ESCAPE_STRING_SYNTAX);
      }
      appendStringInfoChar(buf, 39 /* ''' */);
      while (val$.i8[val]) {
        const ch: number = val$.i8[val++];
        if (ch === 39 /* ''' */ || ch === 92 /* '\' */ && true) {
          appendStringInfoChar(buf, ch);
        }
        appendStringInfoChar(buf, ch);
      }
      appendStringInfoChar(buf, 39 /* ''' */);
    }
    if (lnext(deflist, l) !== null) {
      appendStringInfoString(buf, $(", "));
    }
  }
  result = cstring_to_text_with_len(buf.data, buf.len);
  pfree(buf.data);
  return result;
}

/**
 * Deserialize dictionary options, reconstructing a List of DefElem from TEXT
 *
 * This is also used for prsheadline options, so for backward compatibility
 * we need to accept a few things serialize_deflist() will never emit:
 * in particular, unquoted and double-quoted strings.
 */
export function deserialize_deflist(txt: Datum): List {
  let $tmp: Ptr;
  const in_: Ptr = pg_detoast_datum_packed(DatumGetPointer(txt)); // in case it's toasted
  let result: List = null;
  const len: number = VARSIZE_ANY_EXHDR(in_) | 0;
  let ptr$: Mem = null, ptr = 0;
  let endptr: Ptr = null;
  let workspace: Ptr = null;
  let wsptr$: Mem = null, wsptr = 0;
  let startvalue: Ptr = null;
  let state_: number = CS_WAITKEY;
  workspace = palloc(len + 1); // certainly enough room
  ptr$ = memOf($tmp = VARDATA_ANY(in_)), ptr = offOf($tmp);
  endptr = ptrTo(ptr$, ptr + len);
  for (; ptr < endptr.$o; ptrTo(ptr$, ptr++)) {
    switch (state_) {
      case CS_WAITKEY:
        if ((__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) !== 0 || ptr$.i8[ptr] === 44 /* ',' */) {
          continue;
        }
        if (ptr$.i8[ptr] === 34 /* '"' */) {
          wsptr$ = memOf(workspace), wsptr = offOf(workspace);
          state_ = CS_INQKEY;
        } else {
          wsptr$ = memOf(workspace), wsptr = offOf(workspace);
          wsptr$.i8[wsptr++] = ptr$.i8[ptr];
          state_ = CS_INKEY;
        }
        break;
      case CS_INKEY:
        if (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) {
          wsptr$.i8[wsptr++] = 0 /* \x0 */;
          state_ = CS_WAITEQ;
        } else if (ptr$.i8[ptr] === 61 /* '=' */) {
          wsptr$.i8[wsptr++] = 0 /* \x0 */;
          state_ = CS_WAITVALUE;
        } else {
          wsptr$.i8[wsptr++] = ptr$.i8[ptr];
        }
        break;
      case CS_INQKEY:
        if (ptr$.i8[ptr] === 34 /* '"' */) {
          if (ptr + 1 < endptr.$o && ptr$.i8[ptr + 1] === 34 /* '"' */) {
            // copy only one of the two quotes
            wsptr$.i8[wsptr++] = ptr$.i8[ptr++];
          } else {
            wsptr$.i8[wsptr++] = 0 /* \x0 */;
            state_ = CS_WAITEQ;
          }
        } else {
          wsptr$.i8[wsptr++] = ptr$.i8[ptr];
        }
        break;
      case CS_WAITEQ:
        if (ptr$.i8[ptr] === 61 /* '=' */) {
          state_ = CS_WAITVALUE;
        } else if ((__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) === 0) {
          throw ereport(21, $c, 1705, 'deserialize_deflist')(errcode(16801924), errmsg("invalid parameter list format: \"%s\"", text_to_cstring(in_)));
        }
        break;
      case CS_WAITVALUE:
        if (ptr$.i8[ptr] === 39 /* ''' */) {
          startvalue = ptrTo(wsptr$, wsptr);
          state_ = CS_INSQVALUE;
        } else if (ptr$.i8[ptr] === 69 /* 'E' */ && ptr + 1 < endptr.$o && ptr$.i8[ptr + 1] === 39 /* ''' */) {
          ptr++;
          startvalue = ptrTo(wsptr$, wsptr);
          state_ = CS_INSQVALUE;
        } else if (ptr$.i8[ptr] === 34 /* '"' */) {
          startvalue = ptrTo(wsptr$, wsptr);
          state_ = CS_INDQVALUE;
        } else if ((__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) === 0) {
          startvalue = ptrTo(wsptr$, wsptr);
          wsptr$.i8[wsptr++] = ptr$.i8[ptr];
          state_ = CS_INWVALUE;
        }
        break;
      case CS_INSQVALUE:
        if (ptr$.i8[ptr] === 39 /* ''' */) {
          if (ptr + 1 < endptr.$o && ptr$.i8[ptr + 1] === 39 /* ''' */) {
            // copy only one of the two quotes
            wsptr$.i8[wsptr++] = ptr$.i8[ptr++];
          } else {
            wsptr$.i8[wsptr++] = 0 /* \x0 */;
            result = lappend(result, buildDefItem(workspace, startvalue, true));
            state_ = CS_WAITKEY;
          }
        } else if (ptr$.i8[ptr] === 92 /* '\' */) {
          if (ptr + 1 < endptr.$o && ptr$.i8[ptr + 1] === 92 /* '\' */) {
            // copy only one of the two backslashes
            wsptr$.i8[wsptr++] = ptr$.i8[ptr++];
          } else {
            wsptr$.i8[wsptr++] = ptr$.i8[ptr];
          }
        } else {
          wsptr$.i8[wsptr++] = ptr$.i8[ptr];
        }
        break;
      case CS_INDQVALUE:
        if (ptr$.i8[ptr] === 34 /* '"' */) {
          if (ptr + 1 < endptr.$o && ptr$.i8[ptr + 1] === 34 /* '"' */) {
            // copy only one of the two quotes
            wsptr$.i8[wsptr++] = ptr$.i8[ptr++];
          } else {
            wsptr$.i8[wsptr++] = 0 /* \x0 */;
            result = lappend(result, buildDefItem(workspace, startvalue, true));
            state_ = CS_WAITKEY;
          }
        } else {
          wsptr$.i8[wsptr++] = ptr$.i8[ptr];
        }
        break;
      case CS_INWVALUE:
        if (ptr$.i8[ptr] === 44 /* ',' */ || (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) !== 0) {
          wsptr$.i8[wsptr++] = 0 /* \x0 */;
          result = lappend(result, buildDefItem(workspace, startvalue, false));
          state_ = CS_WAITKEY;
        } else {
          wsptr$.i8[wsptr++] = ptr$.i8[ptr];
        }
        break;
      default:
        throw elog(21, $c, 1806, 'deserialize_deflist')("unrecognized deserialize_deflist state: %d", state_);
    }
  }
  if (state_ === CS_INWVALUE) {
    wsptr$.i8[wsptr++] = 0 /* \x0 */;
    result = lappend(result, buildDefItem(workspace, startvalue, false));
  } else if (state_ !== CS_WAITKEY) {
    throw ereport(21, $c, 1820, 'deserialize_deflist')(errcode(16801924), errmsg("invalid parameter list format: \"%s\"", text_to_cstring(in_)));
  }
  pfree(workspace);
  return result;
}

/** Build one DefElem for deserialize_deflist */
export function buildDefItem(name: Ptr, val: Ptr, was_quoted: boolean): DefElem {
  // If input was quoted, always emit as string
  if (!was_quoted && val.$m.i8[val.$o] !== 0 /* \x0 */) {
    let v: number = 0;
    const endptr = [null] as Arr<Ptr>;
    // Try to parse as an integer
    set_errno(0);
    v = strtoint(val, endptr, 10);
    if (errno === 0 && endptr[0].$i8(0) === 0 /* \x0 */) {
      return makeDefElem(pstrdup(name), makeInteger(v) as any as Node, -1);
    }
    // Nope, how about as a float?
    set_errno(0);
    strtod(val, endptr);
    if (errno === 0 && endptr[0].$i8(0) === 0 /* \x0 */) {
      return makeDefElem(pstrdup(name), makeFloat(pstrdup(val)) as any as Node, -1);
    }
    if (strcmp(val, $("true")) === 0) {
      return makeDefElem(pstrdup(name), makeBoolean(true) as any as Node, -1);
    }
    if (strcmp(val, $("false")) === 0) {
      return makeDefElem(pstrdup(name), makeBoolean(false) as any as Node, -1);
    }
  }
  // Just make it a string
  return makeDefElem(pstrdup(name), makeString(pstrdup(val)) as any as Node, -1);
}
