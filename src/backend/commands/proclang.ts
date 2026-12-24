// proclang.c
//   PostgreSQL LANGUAGE support code.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/commands/proclang.c
import { heap_form_tuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { GetNewOidWithIndex } from '../catalog/catalog.ts';
import { add_exact_object_address, free_object_addresses, new_object_addresses, record_object_address_dependencies } from '../catalog/dependency.ts';
import { CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { NameListToString } from '../catalog/namespace.ts';
import { RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { deleteDependencyRecordsFor, recordDependencyOnCurrentExtension } from '../catalog/pg_depend.ts';
import { recordDependencyOnOwner } from '../catalog/pg_shdepend.ts';
import { LookupFuncName } from '../parser/parse_func.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { get_func_rettype } from '../utils/cache/lsyscache.ts';
import { GetSysCacheOid, ReleaseSysCache, SearchSysCache1 } from '../utils/cache/syscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { NameData } from '../../include/c.ts';
import { DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_language } from '../../include/catalog/pg_language.ts';
import { Anum_pg_language_lanacl, Anum_pg_language_laninline, Anum_pg_language_lanispl, Anum_pg_language_lanname, Anum_pg_language_lanowner, Anum_pg_language_lanplcallfoid, Anum_pg_language_lanpltrusted, Anum_pg_language_lanvalidator, Anum_pg_language_oid, LanguageOidIndexId, LanguageRelationId } from '../../include/catalog/pg_language_d.ts';
import { INTERNALOID, LANGUAGE_HANDLEROID, OIDOID } from '../../include/catalog/pg_type_d.ts';
import { LANGNAME } from '../../include/catalog/syscache_ids.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { Arr, Datum, Ptr, fillAs, newArray } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, NameGetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import type { ObjectAddresses } from '../catalog/dependency.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { CreatePLangStmt } from '../../include/nodes/parsenodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'proclang.c';

/** CREATE LANGUAGE */
export function CreateProceduralLanguage(stmt: CreatePLangStmt): ObjectAddress {
  const languageName: Ptr = stmt.plname;
  const languageOwner: Oid = GetUserId();
  let handlerOid: Oid = 0;
  let inlineOid: Oid = 0;
  let valOid: Oid = 0;
  let funcrettype: Oid = 0;
  let rel: RelationData = null;
  let tupDesc: TupleDescData = null;
  let oldtup: HeapTupleData = null;
  let tup: HeapTupleData = null;
  let langoid: Oid = 0;
  let is_update: boolean = false;
  let addrs: ObjectAddresses = null;
  // Check permission
  if (!superuser()) {
    throw ereport(21, $c, 65, 'CreateProceduralLanguage')(errcode(16797828), errmsg("must be superuser to create custom procedural language"));
  }
  // Lookup the PL handler function and check that it is of the expected
  // return type
  handlerOid = LookupFuncName(stmt.plhandler, 0, null, false);
  funcrettype = get_func_rettype(handlerOid);
  if (funcrettype !== LANGUAGE_HANDLEROID) {
    throw ereport(21, $c, 77, 'CreateProceduralLanguage')(errcode(151027844), errmsg("function %s must return type %s", NameListToString(stmt.plhandler), "language_handler"));
  }
  const funcargtypes = new Uint32Array(1);
  // validate the inline function
  if (stmt.plinline) {
    funcargtypes[0] = INTERNALOID;
    inlineOid = LookupFuncName(stmt.plinline, 1, funcargtypes, false);
    // return value is ignored, so we don't check the type
  } else {
    inlineOid = InvalidOid;
  }
  // validate the validator function
  if (stmt.plvalidator) {
    funcargtypes[0] = OIDOID;
    valOid = LookupFuncName(stmt.plvalidator, 1, funcargtypes, false);
    // return value is ignored, so we don't check the type
  } else {
    valOid = InvalidOid;
  }
  // ok to create it
  rel = table_open(LanguageRelationId, RowExclusiveLock);
  tupDesc = rel.rd_att;
  const values = newArray<Datum>(9, 0);
  // Prepare data to be inserted
  fillAs(values, "datum", 0, 72);
  const nulls = newArray(9, false);
  fillAs(nulls, "bool", 0, 9);
  const replaces = newArray(9, false);
  fillAs(replaces, "bool", 1, 9);
  const langname = NameData.alloc();
  namestrcpy(langname, languageName);
  values[Anum_pg_language_lanname - 1] = NameGetDatum(langname);
  values[Anum_pg_language_lanowner - 1] = ObjectIdGetDatum(languageOwner);
  values[Anum_pg_language_lanispl - 1] = BoolGetDatum(true);
  values[Anum_pg_language_lanpltrusted - 1] = BoolGetDatum(stmt.pltrusted);
  values[Anum_pg_language_lanplcallfoid - 1] = ObjectIdGetDatum(handlerOid);
  values[Anum_pg_language_laninline - 1] = ObjectIdGetDatum(inlineOid);
  values[Anum_pg_language_lanvalidator - 1] = ObjectIdGetDatum(valOid);
  nulls[Anum_pg_language_lanacl - 1] = true;
  // Check for pre-existing definition
  oldtup = SearchSysCache1(LANGNAME, languageName ?? 0);
  if (oldtup !== null) {
    const oldform: FormData_pg_language = FormData_pg_language.of(GETSTRUCT(oldtup));
    // There is one; okay to replace it?
    if (!stmt.replace) {
      throw ereport(21, $c, 130, 'CreateProceduralLanguage')(errcode(290948), errmsg("language \"%s\" already exists", languageName));
    }
    // This is currently pointless, since we already checked superuser
    // Do not change existing oid, ownership or permissions.  Note
    // dependency-update code below has to agree with this decision.
    replaces[Anum_pg_language_oid - 1] = false;
    replaces[Anum_pg_language_lanowner - 1] = false;
    replaces[Anum_pg_language_lanacl - 1] = false;
    // Okay, do it...
    tup = heap_modify_tuple(oldtup, tupDesc, values, nulls, replaces);
    CatalogTupleUpdate(rel, tup.t_self, tup);
    langoid = oldform.oid;
    ReleaseSysCache(oldtup);
    is_update = true;
  } else {
    // Creating a new language
    langoid = GetNewOidWithIndex(rel, LanguageOidIndexId, Anum_pg_language_oid);
    values[Anum_pg_language_oid - 1] = ObjectIdGetDatum(langoid);
    tup = heap_form_tuple(tupDesc, values, nulls);
    CatalogTupleInsert(rel, tup);
    is_update = false;
  }
  const myself = new ObjectAddress();
  // Create dependencies for the new language.  If we are updating an
  // existing language, first delete any existing pg_depend entries.
  // (However, since we are not changing ownership or permissions, the
  // shared dependencies do *not* need to change, and we leave them alone.)
  myself.classId = LanguageRelationId;
  myself.objectId = langoid;
  myself.objectSubId = 0;
  if (is_update) {
    deleteDependencyRecordsFor(myself.classId, myself.objectId, true);
  }
  // dependency on owner of language
  if (!is_update) {
    recordDependencyOnOwner(myself.classId, myself.objectId, languageOwner);
  }
  // dependency on extension
  recordDependencyOnCurrentExtension(myself, is_update);
  addrs = new_object_addresses();
  const referenced = new ObjectAddress();
  // dependency on the PL handler function
  referenced.classId = 1255;
  referenced.objectId = handlerOid;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  // dependency on the inline handler function, if any
  if (inlineOid !== 0) {
    referenced.classId = 1255;
    referenced.objectId = inlineOid;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // dependency on the validator function, if any
  if (valOid !== 0) {
    referenced.classId = 1255;
    referenced.objectId = valOid;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  record_object_address_dependencies(myself, addrs, DEPENDENCY_NORMAL);
  free_object_addresses(addrs);
  // Post creation hook for new procedural language
  if (object_access_hook) {
    RunObjectPostCreateHook(2612, myself.objectId, 0, false);
  }
  table_close(rel, RowExclusiveLock);
  return myself;
}

/**
 * get_language_oid - given a language name, look up the OID
 *
 * If missing_ok is false, throw an error if language name not found.  If
 * true, just return InvalidOid.
 */
export function get_language_oid(langname: Ptr, missing_ok: boolean): Oid {
  let oid: Oid = 0;
  oid = GetSysCacheOid(LANGNAME, 1, CStringGetDatum(langname), 0, 0, 0);
  if (oid === 0 && !missing_ok) {
    throw ereport(21, $c, 234, 'get_language_oid')(errcode(67137668), errmsg("language \"%s\" does not exist", langname));
  }
  return oid;
}
