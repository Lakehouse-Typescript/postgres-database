// collationcmds.c
//   collation-related commands support code
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/collationcmds.c
import { heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { aclcheck_error, object_aclcheck, object_ownercheck } from '../catalog/aclchk.ts';
import { CatalogTupleUpdate } from '../catalog/indexing.ts';
import { NameListToString, QualifiedNameGetCreationNamespace, get_collation_oid } from '../catalog/namespace.ts';
import { RunObjectPostAlterHook, object_access_hook } from '../catalog/objectaccess.ts';
import { InvalidObjectAddress } from '../catalog/objectaddress.ts';
import { CollationCreate } from '../catalog/pg_collation.ts';
import { CreateComments } from './comment.ts';
import { check_encoding_locale_matches } from './dbcommands.ts';
import { defGetBoolean, defGetQualifiedName, defGetString, errorConflictingDefElem } from './define.ts';
import { parser_errposition } from '../parser/parse_node.ts';
import { ClosePipeStream, OpenPipeStream } from '../storage/file/fd.ts';
import { builtin_locale_encoding, builtin_validate_locale, get_collation_actual_version, icu_language_tag, icu_validate_locale, icu_validation_level, pg_newlocale_from_collation } from '../utils/adt/pg_locale.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { get_namespace_name } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheCopy, SearchSysCacheExists, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { errcode, errcode_for_file_access, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { IsBinaryUpgrade, MyDatabaseId } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { GetDatabaseEncoding, GetDatabaseEncodingName } from '../utils/mb/mbutils.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { is_encoding_supported_by_icu } from '../../common/encnames.ts';
import { psprintf } from '../../common/psprintf.ts';
import { pg_is_ascii } from '../../common/string.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_collation } from '../../include/catalog/pg_collation.ts';
import { Anum_pg_collation_collcollate, Anum_pg_collation_collctype, Anum_pg_collation_collicurules, Anum_pg_collation_colllocale, Anum_pg_collation_collversion, COLLPROVIDER_BUILTIN, COLLPROVIDER_DEFAULT, COLLPROVIDER_ICU, COLLPROVIDER_LIBC, CollationRelationId, DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { FormData_pg_database } from '../../include/catalog/pg_database.ts';
import { Anum_pg_database_datcollate, Anum_pg_database_datlocale } from '../../include/catalog/pg_database_d.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { COLLNAMEENCNSP, COLLOID, DATABASEOID, NAMESPACEOID } from '../../include/catalog/syscache_ids.ts';
import { PG_KOI8U, PG_SQL_ASCII, PG_UNUSED_1 } from '../../include/mb/pg_wchar.ts';
import { ACL_CREATE, OBJECT_COLLATION, OBJECT_SCHEMA } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { U_ZERO_ERROR } from '../../include/unicode/utypes.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_OK } from '../../include/utils/acl.ts';
import { ERROR } from '../../include/utils/elog.ts';
import { pg_get_encoding_from_locale } from '../../port/chklocale.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocObjs, cloneAs, elemAt, fillAs, memOf, newArray, newBytes, numbers, offOf, reallocOf, toInt8 } from '../../runtime/c.ts';
import { CStringGetDatum, DatumGetObjectId, DatumGetPointer, Int32GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { uloc_countAvailable, uloc_getAvailable, uloc_getDisplayName } from '../../runtime/icu.ts';
import { strcmp, strlen } from '../../runtime/libc.ts';
import { palloc } from '../../runtime/memory.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import { fgets } from '../../runtime/stdio.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { AlterCollationStmt, DefElem } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { UChar, UErrorCode } from '../../include/unicode/utypes.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { FILE } from '../../runtime/stdio.ts';

export class CollAliasData extends Struct {
  /** name of locale, as per "locale -a" */
  localename: Ptr = null;
  /** shortened alias for same */
  alias: Ptr = null;
  /** encoding */
  enc: number = 0;
  $copy(s: any): void { this.localename = s.localename; this.alias = s.alias; this.enc = s.enc; }
  $clear(): void { this.localename = null; this.alias = null; this.enc = 0; }
  static at(p: CollAliasData, i: number): CollAliasData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["localename", 0, "ptr", 0], ["alias", 8, "ptr", 0], ["enc", 16, "i32", 0]];
}

/** For error reports. */
const $c = 'collationcmds.c';

// name of locale, as per "locale -a"

// shortened alias for same

// encoding

/** CREATE COLLATION */
export function DefineCollation(pstate: ParseState, names: List, parameters: List, if_not_exists: boolean): ObjectAddress {
  const collName = [null] as Arr<Ptr>;
  let collNamespace: Oid = 0;
  let aclresult: AclResult = 0;
  let pl: ListCell = null;
  const fromEl = [null] as Arr<DefElem>;
  const localeEl = [null] as Arr<DefElem>;
  const lccollateEl = [null] as Arr<DefElem>;
  const lcctypeEl = [null] as Arr<DefElem>;
  const providerEl = [null] as Arr<DefElem>;
  const deterministicEl = [null] as Arr<DefElem>;
  const rulesEl = [null] as Arr<DefElem>;
  const versionEl = [null] as Arr<DefElem>;
  let collcollate: Ptr = null;
  let collctype: Ptr = null;
  let colllocale: Ptr = null;
  let collicurules: Ptr = null;
  let collisdeterministic: boolean = false;
  let collencoding: number = 0;
  let collprovider: number = 0;
  let collversion: Ptr = null;
  let newoid: Oid = 0;
  collNamespace = QualifiedNameGetCreationNamespace(names, collName);
  aclresult = object_aclcheck(NamespaceRelationId, collNamespace, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(collNamespace));
  }
  for (let pl__state = { l: parameters, i: 0 } as ForEachState; pl__state.l !== null && pl__state.i < pl__state.l.length ? (pl = ListCell.at(pl__state.l.elements, pl__state.i), 1) : (pl = null, 0); pl__state.i++) {
    const defel: DefElem = pl.ptr_value;
    let defelp: Arr<DefElem> = null;
    if (strcmp(defel.defname, $("from")) === 0) {
      defelp = fromEl;
    } else if (strcmp(defel.defname, $("locale")) === 0) {
      defelp = localeEl;
    } else if (strcmp(defel.defname, $("lc_collate")) === 0) {
      defelp = lccollateEl;
    } else if (strcmp(defel.defname, $("lc_ctype")) === 0) {
      defelp = lcctypeEl;
    } else if (strcmp(defel.defname, $("provider")) === 0) {
      defelp = providerEl;
    } else if (strcmp(defel.defname, $("deterministic")) === 0) {
      defelp = deterministicEl;
    } else if (strcmp(defel.defname, $("rules")) === 0) {
      defelp = rulesEl;
    } else if (strcmp(defel.defname, $("version")) === 0) {
      defelp = versionEl;
    } else {
      throw ereport(21, $c, 113, 'DefineCollation')(errcode(16801924), errmsg("collation attribute \"%s\" not recognized", defel.defname), parser_errposition(pstate, defel.location));
      break;
    }
    if (defelp[0] !== null) {
      errorConflictingDefElem(defel, pstate);
    }
    defelp[0] = defel;
  }
  if (localeEl[0] !== null && (lccollateEl[0] !== null || lcctypeEl[0] !== null)) {
    throw ereport(21, $c, 126, 'DefineCollation')(errcode(16801924), errmsg("conflicting or redundant options"), errdetail("LOCALE cannot be specified together with LC_COLLATE or LC_CTYPE."));
  }
  if (fromEl[0] !== null && list_length(parameters) !== 1) {
    throw ereport(21, $c, 132, 'DefineCollation')(errcode(16801924), errmsg("conflicting or redundant options"), errdetail("FROM cannot be specified together with any other options."));
  }
  if (fromEl[0]) {
    let collid: Oid = 0;
    let tp: HeapTupleData = null;
    let datum: Datum = 0;
    const isnull = [false];
    collid = get_collation_oid(defGetQualifiedName(fromEl[0]), false);
    tp = SearchSysCache1(COLLOID, ObjectIdGetDatum(collid));
    if (tp === null) {
      throw elog(21, $c, 147, 'DefineCollation')("cache lookup failed for collation %u", collid);
    }
    collprovider = FormData_pg_collation.of(GETSTRUCT(tp)).collprovider;
    collisdeterministic = FormData_pg_collation.of(GETSTRUCT(tp)).collisdeterministic;
    collencoding = FormData_pg_collation.of(GETSTRUCT(tp)).collencoding;
    datum = SysCacheGetAttr(COLLOID, tp, Anum_pg_collation_collcollate, isnull);
    if (!isnull[0]) {
      collcollate = text_to_cstring(DatumGetPointer(datum));
    } else {
      collcollate = null;
    }
    datum = SysCacheGetAttr(COLLOID, tp, Anum_pg_collation_collctype, isnull);
    if (!isnull[0]) {
      collctype = text_to_cstring(DatumGetPointer(datum));
    } else {
      collctype = null;
    }
    datum = SysCacheGetAttr(COLLOID, tp, Anum_pg_collation_colllocale, isnull);
    if (!isnull[0]) {
      colllocale = text_to_cstring(DatumGetPointer(datum));
    } else {
      colllocale = null;
    }
    // When the ICU locale comes from an existing collation, do not
    // canonicalize to a language tag.
    datum = SysCacheGetAttr(COLLOID, tp, Anum_pg_collation_collicurules, isnull);
    if (!isnull[0]) {
      collicurules = text_to_cstring(DatumGetPointer(datum));
    } else {
      collicurules = null;
    }
    ReleaseSysCache(tp);
    // Copying the "default" collation is not allowed because most code
    // checks for DEFAULT_COLLATION_OID instead of COLLPROVIDER_DEFAULT,
    // and so having a second collation with COLLPROVIDER_DEFAULT would
    // not work and potentially confuse or crash some code.  This could be
    // fixed with some legwork.
    if (collprovider === COLLPROVIDER_DEFAULT) {
      throw ereport(21, $c, 192, 'DefineCollation')(errcode(117833860), errmsg("collation \"default\" cannot be copied"));
    }
  } else {
    let collproviderstr: Ptr = null;
    collcollate = null;
    collctype = null;
    colllocale = null;
    collicurules = null;
    if (providerEl[0]) {
      collproviderstr = defGetString(providerEl[0]);
    }
    if (deterministicEl[0]) {
      collisdeterministic = defGetBoolean(deterministicEl[0]);
    } else {
      collisdeterministic = true;
    }
    if (rulesEl[0]) {
      collicurules = defGetString(rulesEl[0]);
    }
    if (versionEl[0]) {
      collversion = defGetString(versionEl[0]);
    }
    if (collproviderstr) {
      if (pg_strcasecmp(collproviderstr, $("builtin")) === 0) {
        collprovider = COLLPROVIDER_BUILTIN;
      } else if (pg_strcasecmp(collproviderstr, $("icu")) === 0) {
        collprovider = COLLPROVIDER_ICU;
      } else if (pg_strcasecmp(collproviderstr, $("libc")) === 0) {
        collprovider = COLLPROVIDER_LIBC;
      } else {
        throw ereport(21, $c, 228, 'DefineCollation')(errcode(117833860), errmsg("unrecognized collation provider: %s", collproviderstr));
      }
    } else {
      collprovider = COLLPROVIDER_LIBC;
    }
    if (localeEl[0]) {
      if (collprovider === COLLPROVIDER_LIBC) {
        collcollate = defGetString(localeEl[0]);
        collctype = defGetString(localeEl[0]);
      } else {
        colllocale = defGetString(localeEl[0]);
      }
    }
    if (lccollateEl[0]) {
      collcollate = defGetString(lccollateEl[0]);
    }
    if (lcctypeEl[0]) {
      collctype = defGetString(lcctypeEl[0]);
    }
    if (collprovider === COLLPROVIDER_BUILTIN) {
      if (colllocale === null) {
        throw ereport(21, $c, 256, 'DefineCollation')(errcode(117833860), errmsg("parameter \"%s\" must be specified", "locale"));
      }
      colllocale = builtin_validate_locale(GetDatabaseEncoding(), colllocale);
    } else if (collprovider === COLLPROVIDER_LIBC) {
      if (collcollate === null) {
        throw ereport(21, $c, 267, 'DefineCollation')(errcode(117833860), errmsg("parameter \"%s\" must be specified", "lc_collate"));
      }
      if (collctype === null) {
        throw ereport(21, $c, 273, 'DefineCollation')(errcode(117833860), errmsg("parameter \"%s\" must be specified", "lc_ctype"));
      }
    } else if (collprovider === COLLPROVIDER_ICU) {
      if (colllocale === null) {
        throw ereport(21, $c, 281, 'DefineCollation')(errcode(117833860), errmsg("parameter \"%s\" must be specified", "locale"));
      }
      // During binary upgrade, preserve the locale string. Otherwise,
      // canonicalize to a language tag.
      if (!IsBinaryUpgrade) {
        const langtag: Ptr = icu_language_tag(colllocale, icu_validation_level);
        if (langtag !== null && strcmp(colllocale, langtag) !== 0) {
          ereport(18, $c, 297, 'DefineCollation')?.(errmsg("using standard form \"%s\" for ICU locale \"%s\"", langtag, colllocale));
          colllocale = langtag;
        }
      }
      icu_validate_locale(colllocale);
    }
    // Nondeterministic collations are currently only supported with ICU
    // because that's the only case where it can actually make a
    // difference. So we can save writing the code for the other
    // providers.
    if (!collisdeterministic && collprovider !== COLLPROVIDER_ICU) {
      throw ereport(21, $c, 315, 'DefineCollation')(errcode(1088), errmsg("nondeterministic collations not supported with this provider"));
    }
    if (collicurules !== null && collprovider !== COLLPROVIDER_ICU) {
      throw ereport(21, $c, 320, 'DefineCollation')(errcode(117833860), errmsg("ICU rules cannot be specified unless locale provider is ICU"));
    }
    if (collprovider === COLLPROVIDER_BUILTIN) {
      collencoding = builtin_locale_encoding(colllocale);
    } else if (collprovider === COLLPROVIDER_ICU) {
      // We could create ICU collations with collencoding == database
      // encoding, but it seems better to use -1 so that it matches the
      // way initdb would create ICU collations.  However, only allow
      // one to be created when the current database's encoding is
      // supported.  Otherwise the collation is useless, plus we get
      // surprising behaviors like not being able to drop the collation.
      //
      // Skip this test when !USE_ICU, because the error we want to
      // throw for that isn't thrown till later.
      if (!is_encoding_supported_by_icu(GetDatabaseEncoding())) {
        throw ereport(21, $c, 343, 'DefineCollation')(errcode(1088), errmsg("current database's encoding is not supported with this provider"));
      }
      collencoding = -1;
    } else {
      collencoding = GetDatabaseEncoding();
      check_encoding_locale_matches(collencoding, collcollate, collctype);
    }
  }
  if (collversion === null) {
    let locale: Ptr = null;
    if (collprovider === COLLPROVIDER_LIBC) {
      locale = collcollate;
    } else {
      locale = colllocale;
    }
    collversion = get_collation_actual_version(collprovider, locale);
  }
  newoid = CollationCreate(collName[0], collNamespace, GetUserId(), collprovider, collisdeterministic, collencoding, collcollate, collctype, colllocale, collicurules, collversion, if_not_exists, false); // not quiet
  if (newoid === 0) {
    return cloneAs(ObjectAddress, InvalidObjectAddress);
  }
  // Check that the locales can be loaded.
  CommandCounterIncrement();
  pg_newlocale_from_collation(newoid);
  const address = new ObjectAddress();
  address.classId = 3456;
  address.objectId = newoid;
  address.objectSubId = 0;
  return address;
}

/**
 * Subroutine for ALTER COLLATION SET SCHEMA and RENAME
 *
 * Is there a collation with the same name of the given collation already in
 * the given namespace?  If so, raise an appropriate error message.
 */
export function IsThereCollationInNamespace(collname: Ptr, nspOid: Oid): void {
  // make sure the name doesn't already exist in new schema
  if (SearchSysCacheExists(COLLNAMEENCNSP, CStringGetDatum(collname), Int32GetDatum(GetDatabaseEncoding()), ObjectIdGetDatum(nspOid), 0)) {
    throw ereport(21, $c, 408, 'IsThereCollationInNamespace')(errcode(290948), errmsg("collation \"%s\" for encoding \"%s\" already exists in schema \"%s\"", collname, GetDatabaseEncodingName(), get_namespace_name(nspOid)));
  }
  // mustn't match an any-encoding entry, either
  if (SearchSysCacheExists(COLLNAMEENCNSP, CStringGetDatum(collname), Int32GetDatum(-1), ObjectIdGetDatum(nspOid), 0)) {
    throw ereport(21, $c, 419, 'IsThereCollationInNamespace')(errcode(290948), errmsg("collation \"%s\" already exists in schema \"%s\"", collname, get_namespace_name(nspOid)));
  }
}

/** ALTER COLLATION */
export function AlterCollation(stmt: AlterCollationStmt): ObjectAddress {
  let rel: RelationData = null;
  let collOid: Oid = 0;
  let tup: HeapTupleData = null;
  let collForm: FormData_pg_collation = null;
  let datum: Datum = 0;
  const isnull = [false];
  let oldversion: Ptr = null;
  let newversion: Ptr = null;
  rel = table_open(CollationRelationId, RowExclusiveLock);
  collOid = get_collation_oid(stmt.collname, false);
  if (collOid === DEFAULT_COLLATION_OID) {
    throw ereport(21, $c, 445, 'AlterCollation')(errmsg("cannot refresh version of default collation"), errhint("Use %s instead.", "ALTER DATABASE ... REFRESH COLLATION VERSION"));
  }
  // translator: %s is an SQL command
  if (!object_ownercheck(CollationRelationId, collOid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_COLLATION, NameListToString(stmt.collname));
  }
  tup = SearchSysCacheCopy(COLLOID, ObjectIdGetDatum(collOid), 0, 0, 0);
  if (tup === null) {
    throw elog(21, $c, 457, 'AlterCollation')("cache lookup failed for collation %u", collOid);
  }
  collForm = FormData_pg_collation.of(GETSTRUCT(tup));
  datum = SysCacheGetAttr(COLLOID, tup, Anum_pg_collation_collversion, isnull);
  oldversion = isnull[0] ? null : text_to_cstring(DatumGetPointer(datum));
  if (collForm.collprovider === COLLPROVIDER_LIBC) {
    datum = SysCacheGetAttrNotNull(COLLOID, tup, Anum_pg_collation_collcollate);
  } else {
    datum = SysCacheGetAttrNotNull(COLLOID, tup, Anum_pg_collation_colllocale);
  }
  newversion = get_collation_actual_version(collForm.collprovider, text_to_cstring(DatumGetPointer(datum)));
  // cannot change from NULL to non-NULL or vice versa
  if (oldversion === null && newversion !== null || oldversion !== null && newversion === null) {
    throw elog(21, $c, 473, 'AlterCollation')("invalid collation version change");
  } else if (oldversion !== null && newversion !== null && strcmp(newversion, oldversion) !== 0) {
    ereport(18, $c, 480, 'AlterCollation')?.(errmsg("changing version from %s to %s", oldversion, newversion));
    const values = newArray<Datum>(12, 0);
    fillAs(values, "datum", 0, 96);
    const nulls = newArray(12, false);
    fillAs(nulls, "bool", 0, 12);
    const replaces = newArray(12, false);
    fillAs(replaces, "bool", 0, 12);
    values[Anum_pg_collation_collversion - 1] = cstring_to_text(newversion) ?? 0;
    replaces[Anum_pg_collation_collversion - 1] = true;
    tup = heap_modify_tuple(tup, rel.rd_att, values, nulls, replaces);
  } else {
    ereport(18, $c, 495, 'AlterCollation')?.(errmsg("version has not changed"));
  }
  CatalogTupleUpdate(rel, tup.t_self, tup);
  if (object_access_hook) {
    RunObjectPostAlterHook(3456, collOid, 0, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 3456;
  address.objectId = collOid;
  address.objectSubId = 0;
  heap_freetuple(tup);
  table_close(rel, NoLock);
  return address;
}

export function pg_collation_actual_version(fcinfo: FunctionCallInfoBaseData): Datum {
  const collid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let provider: number = 0;
  let locale: Ptr = null;
  let version: Ptr = null;
  let datum: Datum = 0;
  if (collid === DEFAULT_COLLATION_OID) {
    // retrieve from pg_database
    const dbtup: HeapTupleData = SearchSysCache1(DATABASEOID, ObjectIdGetDatum(MyDatabaseId));
    if (dbtup === null) {
      throw ereport(21, $c, 527, 'pg_collation_actual_version')(errcode(67137668), errmsg("database with OID %u does not exist", MyDatabaseId));
    }
    provider = FormData_pg_database.of(GETSTRUCT(dbtup)).datlocprovider;
    if (provider === COLLPROVIDER_LIBC) {
      datum = SysCacheGetAttrNotNull(DATABASEOID, dbtup, Anum_pg_database_datcollate);
      locale = text_to_cstring(DatumGetPointer(datum));
    } else {
      datum = SysCacheGetAttrNotNull(DATABASEOID, dbtup, Anum_pg_database_datlocale);
      locale = text_to_cstring(DatumGetPointer(datum));
    }
    ReleaseSysCache(dbtup);
  } else {
    // retrieve from pg_collation
    const colltp: HeapTupleData = SearchSysCache1(COLLOID, ObjectIdGetDatum(collid));
    if (colltp === null) {
      throw ereport(21, $c, 553, 'pg_collation_actual_version')(errcode(67137668), errmsg("collation with OID %u does not exist", collid));
    }
    provider = FormData_pg_collation.of(GETSTRUCT(colltp)).collprovider;
    if (provider === COLLPROVIDER_LIBC) {
      datum = SysCacheGetAttrNotNull(COLLOID, colltp, Anum_pg_collation_collcollate);
      locale = text_to_cstring(DatumGetPointer(datum));
    } else {
      datum = SysCacheGetAttrNotNull(COLLOID, colltp, Anum_pg_collation_colllocale);
      locale = text_to_cstring(DatumGetPointer(datum));
    }
    ReleaseSysCache(colltp);
  }
  version = get_collation_actual_version(provider, locale);
  if (version) {
    return cstring_to_text(version) ?? 0;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

// will we use "locale -a" in pg_import_system_collations?

// will we use EnumSystemLocalesEx in pg_import_system_collations?

/**
 * "Normalize" a libc locale name, stripping off encoding tags such as
 * ".utf8" (e.g., "en_US.utf8" -> "en_US", but "br_FR.iso885915@euro"
 * -> "br_FR@euro").  Return true if a new, different name was
 * generated.
 */
export function normalize_libc_locale_name(new_: Ptr, old: Ptr): boolean {
  let n$: Mem = memOf(new_), n = offOf(new_);
  let o$: Mem = memOf(old), o = offOf(old);
  let changed: boolean = false;
  while (o$.i8[o]) {
    if (o$.i8[o] === 46 /* '.' */) {
      // skip over encoding tag such as ".utf8" or ".UTF-8"
      o++;
      while (o$.i8[o] >= 65 /* 'A' */ && o$.i8[o] <= 90 /* 'Z' */ || o$.i8[o] >= 97 /* 'a' */ && o$.i8[o] <= 122 /* 'z' */ || o$.i8[o] >= 48 /* '0' */ && o$.i8[o] <= 57 /* '9' */ || o$.i8[o] === 45 /* '-' */) {
        o++;
      }
      changed = true;
    } else {
      n$.i8[n++] = o$.i8[o++];
    }
  }
  n$.i8[n] = 0 /* \x0 */;
  return changed;
}

/** qsort comparator for CollAliasData items */
export function cmpaliases(a: any, b: any): number {
  const ca: CollAliasData = a;
  const cb: CollAliasData = b;
  // comparing localename is enough because other fields are derived
  return strcmp(ca.localename, cb.localename);
}

// READ_LOCALE_A_OUTPUT

/**
 * Get a comment (specifically, the display name) for an ICU locale.
 * The result is a palloc'd string, or NULL if we can't get a comment
 * or find that it's not all ASCII.  (We can *not* accept non-ASCII
 * comments, because the contents of template0 must be encoding-agnostic.)
 */
export function get_icu_locale_comment(localename: Ptr): Ptr {
  const status = [0];
  let len_uchar: number = 0;
  let i: number = 0;
  let result: Ptr = null;
  status[0] = U_ZERO_ERROR;
  const displayname = numbers(Uint16Array, 128);
  len_uchar = uloc_getDisplayName(localename, $("en"), displayname, 128, status);
  if ((status[0] | 0) > U_ZERO_ERROR) {
    return null; // no good reason to raise an error
  }
  // Check for non-ASCII comment (can't use pg_is_ascii for this)
  for (i = 0; i < len_uchar; i++) {
    if (displayname[i] > 127) {
      return null;
    }
  }
  // OK, transcribe
  result = palloc(len_uchar + 1);
  for (i = 0; i < len_uchar; i++) {
    result.$m.i8[result.$o + i] = toInt8(displayname[i]);
  }
  result.$m.i8[result.$o + len_uchar] = 0 /* \x0 */;
  return result;
}

// USE_ICU

/**
 * Create a new collation using the input locale 'locale'. (subroutine for
 * pg_import_system_collations())
 *
 * 'nspid' is the namespace id where the collation will be created.
 *
 * 'nvalidp' is incremented if the locale has a valid encoding.
 *
 * 'ncreatedp' is incremented if the collation is actually created.  If the
 * collation already exists it will quietly do nothing.
 *
 * The returned value is the encoding of the locale, -1 if the locale is not
 * valid for creating a collation.
 */
export function create_collation_from_locale(locale: Ptr, nspid: number, nvalidp: Arr<number>, ncreatedp: Arr<number>): number {
  let enc: number = 0;
  let collid: Oid = 0;
  // Some systems have locale names that don't consist entirely of ASCII
  // letters (such as "bokm&aring;l" or "fran&ccedil;ais"). This is pretty
  // silly, since we need the locale itself to interpret the non-ASCII
  // characters. We can't do much with those, so we filter them out.
  if (!pg_is_ascii(locale)) {
    elog(14, $c, 715, 'create_collation_from_locale')?.("skipping locale with non-ASCII name: \"%s\"", locale);
    return -1;
  }
  enc = pg_get_encoding_from_locale(locale, false);
  if (enc < 0) {
    elog(14, $c, 722, 'create_collation_from_locale')?.("skipping locale with unrecognized encoding: \"%s\"", locale);
    return -1;
  }
  if (!(enc >= 0 && enc <= PG_KOI8U && enc !== PG_UNUSED_1)) {
    elog(14, $c, 727, 'create_collation_from_locale')?.("skipping locale with client-only encoding: \"%s\"", locale);
    return -1;
  }
  if (enc === PG_SQL_ASCII) {
    return -1; // C/POSIX are already in the catalog
  }
  // count valid locales found in operating system
  nvalidp[0]++;
  // Create a collation named the same as the locale, but quietly doing
  // nothing if it already exists.  This is the behavior we need even at
  // initdb time, because some versions of "locale -a" can report the same
  // locale name more than once.  And it's convenient for later import runs,
  // too, since you just about always want to add on new locales without a
  // lot of chatter about existing ones.
  collid = CollationCreate(locale, nspid >>> 0, GetUserId(), COLLPROVIDER_LIBC, true, enc, locale, locale, null, null, get_collation_actual_version(COLLPROVIDER_LIBC, locale), true, true);
  if (collid !== 0) {
    ncreatedp[0]++;
    // Must do CCI between inserts to handle duplicates correctly
    CommandCounterIncrement();
  }
  return enc;
}

// ENUM_SYSTEM_LOCALE

/** pg_import_system_collations: add known system collations to pg_collation */
export function pg_import_system_collations(fcinfo: FunctionCallInfoBaseData): Datum {
  const nspid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const ncreated = [0];
  if (!superuser()) {
    throw ereport(21, $c, 847, 'pg_import_system_collations')(errcode(16797828), errmsg("must be superuser to import system collations"));
  }
  if (!SearchSysCacheExists(NAMESPACEOID, ObjectIdGetDatum(nspid), 0, 0, 0)) {
    throw ereport(21, $c, 852, 'pg_import_system_collations')(errcode(1411), errmsg("schema with OID %u does not exist", nspid));
  }
  {
    // Load collations known to libc, using "locale -a" to enumerate them
    let locale_a_handle: FILE = null;
    const nvalid = [0];
    let collid: Oid = 0;
    let aliases: CollAliasData = null;
    let naliases: number = 0;
    let maxaliases: number = 0;
    let i: number = 0;
    // expansible array of aliases
    maxaliases = 100;
    aliases = allocObjs(CollAliasData, maxaliases);
    naliases = 0;
    locale_a_handle = OpenPipeStream($("locale -a"), $("r"));
    if (locale_a_handle === null) {
      throw ereport(21, $c, 875, 'pg_import_system_collations')(errcode_for_file_access(), errmsg("could not execute command \"%s\": %m", "locale -a"));
    }
    const localebuf = newBytes(128);
    while (fgets(localebuf, 128, locale_a_handle)) {
      let len: number = 0;
      let enc: number = 0;
      len = strlen(localebuf);
      if (len === 0 || localebuf.$m.i8[localebuf.$o + (len - 1)] !== 10 /* \xa */) {
        elog(14, $c, 890, 'pg_import_system_collations')?.("skipping locale with too-long name: \"%s\"", localebuf);
        continue;
      }
      localebuf.$m.i8[localebuf.$o + (len - 1)] = 0 /* \x0 */;
      enc = create_collation_from_locale(localebuf, nspid | 0, nvalid, ncreated);
      if (enc < 0) {
        continue;
      }
      const alias = newBytes(128);
      // Generate aliases such as "en_US" in addition to "en_US.utf8"
      // for ease of use.  Note that collation names are unique per
      // encoding only, so this doesn't clash with "en_US" for LATIN1,
      // say.
      //
      // However, it might conflict with a name we'll see later in the
      // "locale -a" output.  So save up the aliases and try to add them
      // after we've read all the output.
      if (normalize_libc_locale_name(alias, localebuf)) {
        if (naliases >= maxaliases) {
          maxaliases = maxaliases * 2;
          aliases = reallocOf(aliases, CollAliasData, maxaliases * CollAliasData.$size);
        }
        CollAliasData.at(aliases, naliases).localename = pstrdup(localebuf);
        CollAliasData.at(aliases, naliases).alias = pstrdup(alias);
        CollAliasData.at(aliases, naliases).enc = enc;
        naliases++;
      }
    }
    // We don't check the return value of this, because we want to support
    // the case where there "locale" command does not exist.  (This is
    // unusual but can happen on minimalized Linux distributions, for
    // example.)  We will warn below if no locales could be found.
    ClosePipeStream(locale_a_handle);
    // Before processing the aliases, sort them by locale name.  The point
    // here is that if "locale -a" gives us multiple locale names with the
    // same encoding and base name, say "en_US.utf8" and "en_US.utf-8", we
    // want to pick a deterministic one of them.  First in ASCII sort
    // order is a good enough rule.  (Before PG 10, the code corresponding
    // to this logic in initdb.c had an additional ordering rule, to
    // prefer the locale name exactly matching the alias, if any.  We
    // don't need to consider that here, because we would have already
    // created such a pg_collation entry above, and that one will win.)
    if (naliases > 1) {
      pg_qsort(aliases, naliases, CollAliasData.$size, cmpaliases);
    }
    // Now add aliases, ignoring any that match pre-existing entries
    for (i = 0; i < naliases; i++) {
      const locale: Ptr = CollAliasData.at(aliases, i).localename;
      const alias: Ptr = CollAliasData.at(aliases, i).alias;
      const enc: number = CollAliasData.at(aliases, i).enc;
      collid = CollationCreate(alias, nspid, GetUserId(), COLLPROVIDER_LIBC, true, enc, locale, locale, null, null, get_collation_actual_version(COLLPROVIDER_LIBC, locale), true, true);
      if (collid !== 0) {
        ncreated[0]++;
        CommandCounterIncrement();
      }
    }
    // Give a warning if "locale -a" seems to be malfunctioning
    if (nvalid[0] === 0) {
      ereport(19, $c, 968, 'pg_import_system_collations')?.(errmsg("no usable system locales were found"));
    }
  }
  {
    // READ_LOCALE_A_OUTPUT
    // Load collations known to ICU
    //
    // We use uloc_countAvailable()/uloc_getAvailable() rather than
    // ucol_countAvailable()/ucol_getAvailable().  The former returns a full
    // set of language+region combinations, whereas the latter only returns
    // language+region combinations if they are distinct from the language's
    // base collation.  So there might not be a de-DE or en-GB, which would be
    // confusing.
    let i: number = 0;
    // Start the loop at -1 to sneak in the root locale without too much
    // code duplication.
    for (i = -1; i < uloc_countAvailable(); i++) {
      let name: Ptr = null;
      let langtag: Ptr = null;
      let icucomment: Ptr = null;
      let collid: Oid = 0;
      if (i === -1) {
        name = $(""); // ICU root locale
      } else {
        name = uloc_getAvailable(i);
      }
      langtag = icu_language_tag(name, ERROR);
      // Be paranoid about not allowing any non-ASCII strings into
      // pg_collation
      if (!pg_is_ascii(langtag)) {
        continue;
      }
      collid = CollationCreate(psprintf("%s-x-icu", langtag), nspid, GetUserId(), COLLPROVIDER_ICU, true, -1, null, null, langtag, null, get_collation_actual_version(COLLPROVIDER_ICU, langtag), true, true);
      if (collid !== 0) {
        ncreated[0]++;
        CommandCounterIncrement();
        icucomment = get_icu_locale_comment(name);
        if (icucomment) {
          CreateComments(collid, CollationRelationId, 0, icucomment);
        }
      }
    }
  }
  // USE_ICU
  // Load collations known to WIN32
  // ENUM_SYSTEM_LOCALE
  return Int32GetDatum(ncreated[0]);
}
