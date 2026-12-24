// pg_collation.c
//   routines to support manipulation of the pg_collation relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_collation.c
import { heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { GetNewOidWithIndex } from './catalog.ts';
import { CatalogTupleInsert } from './indexing.ts';
import { RunObjectPostCreateHook, object_access_hook } from './objectaccess.ts';
import { checkMembershipInCurrentExtension, recordDependencyOn, recordDependencyOnCurrentExtension } from './pg_depend.ts';
import { recordDependencyOnOwner } from './pg_shdepend.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { GetSysCacheOid } from '../utils/cache/syscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { GetDatabaseEncoding } from '../utils/mb/mbutils.ts';
import { pg_encoding_to_char_private } from '../../common/encnames.ts';
import { NameData } from '../../include/c.ts';
import { DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { Anum_pg_collation_collcollate, Anum_pg_collation_collctype, Anum_pg_collation_collencoding, Anum_pg_collation_collicurules, Anum_pg_collation_collisdeterministic, Anum_pg_collation_colllocale, Anum_pg_collation_collname, Anum_pg_collation_collnamespace, Anum_pg_collation_collowner, Anum_pg_collation_collprovider, Anum_pg_collation_collversion, Anum_pg_collation_oid, CollationOidIndexId, CollationRelationId } from '../../include/catalog/pg_collation_d.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { COLLNAMEENCNSP } from '../../include/catalog/syscache_ids.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { NoLock, ShareRowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { Arr, Datum, Ptr, fillAs, newArray } from '../../runtime/c.ts';
import { BoolGetDatum, CharGetDatum, Int32GetDatum, NameGetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'pg_collation.c';

/**
 * CollationCreate
 *
 * Add a new tuple to pg_collation.
 *
 * if_not_exists: if true, don't fail on duplicate name, just print a notice
 * and return InvalidOid.
 * quiet: if true, don't fail on duplicate name, just silently return
 * InvalidOid (overrides if_not_exists).
 */
export function CollationCreate(collname: Ptr, collnamespace: Oid, collowner: Oid, collprovider: number, collisdeterministic: boolean, collencoding: number, collcollate: Ptr, collctype: Ptr, colllocale: Ptr, collicurules: Ptr, collversion: Ptr, if_not_exists: boolean, quiet: boolean): Oid {
  let rel: RelationData = null;
  let tupDesc: TupleDescData = null;
  let tup: HeapTupleData = null;
  let oid: Oid = 0;
  // Make sure there is no existing collation of same name & encoding.
  //
  // This would be caught by the unique index anyway; we're just giving a
  // friendlier error message.  The unique index provides a backstop against
  // race conditions.
  oid = GetSysCacheOid(COLLNAMEENCNSP, 1, collname ?? 0, Int32GetDatum(collencoding), ObjectIdGetDatum(collnamespace), 0);
  const myself = new ObjectAddress();
  if (oid !== 0) {
    if (quiet) {
      return InvalidOid;
    } else if (if_not_exists) {
      // If we are in an extension script, insist that the pre-existing
      // object be a member of the extension, to avoid security risks.
      myself.classId = 3456;
      myself.objectId = oid;
      myself.objectSubId = 0;
      checkMembershipInCurrentExtension(myself);
      // OK to skip
      ereport(18, $c, 98, 'CollationCreate')?.(errcode(290948), collencoding === -1 ? errmsg("collation \"%s\" already exists, skipping", collname) : errmsg("collation \"%s\" for encoding \"%s\" already exists, skipping", collname, pg_encoding_to_char_private(collencoding)));
      return InvalidOid;
    } else {
      throw ereport(21, $c, 108, 'CollationCreate')(errcode(290948), collencoding === -1 ? errmsg("collation \"%s\" already exists", collname) : errmsg("collation \"%s\" for encoding \"%s\" already exists", collname, pg_encoding_to_char_private(collencoding)));
    }
  }
  // open pg_collation; see below about the lock level
  rel = table_open(CollationRelationId, ShareRowExclusiveLock);
  // Also forbid a specific-encoding collation shadowing an any-encoding
  // collation, or an any-encoding collation being shadowed (see
  // get_collation_name()).  This test is not backed up by the unique index,
  // so we take a ShareRowExclusiveLock earlier, to protect against
  // concurrent changes fooling this check.
  if (collencoding === -1) {
    oid = GetSysCacheOid(COLLNAMEENCNSP, 1, collname ?? 0, Int32GetDatum(GetDatabaseEncoding()), ObjectIdGetDatum(collnamespace), 0);
  } else {
    oid = GetSysCacheOid(COLLNAMEENCNSP, 1, collname ?? 0, Int32GetDatum(-1), ObjectIdGetDatum(collnamespace), 0);
  }
  if (oid !== 0) {
    if (quiet) {
      table_close(rel, NoLock);
      return InvalidOid;
    } else if (if_not_exists) {
      // If we are in an extension script, insist that the pre-existing
      // object be a member of the extension, to avoid security risks.
      myself.classId = 3456;
      myself.objectId = oid;
      myself.objectSubId = 0;
      checkMembershipInCurrentExtension(myself);
      // OK to skip
      table_close(rel, NoLock);
      ereport(18, $c, 157, 'CollationCreate')?.(errcode(290948), errmsg("collation \"%s\" already exists, skipping", collname));
      return InvalidOid;
    } else {
      throw ereport(21, $c, 164, 'CollationCreate')(errcode(290948), errmsg("collation \"%s\" already exists", collname));
    }
  }
  tupDesc = rel.rd_att;
  const nulls = newArray(12, false);
  // form a tuple
  fillAs(nulls, "bool", 0, 12);
  const name_name = NameData.alloc();
  namestrcpy(name_name, collname);
  oid = GetNewOidWithIndex(rel, CollationOidIndexId, Anum_pg_collation_oid);
  const values = newArray<Datum>(12, 0);
  values[Anum_pg_collation_oid - 1] = ObjectIdGetDatum(oid);
  values[Anum_pg_collation_collname - 1] = NameGetDatum(name_name);
  values[Anum_pg_collation_collnamespace - 1] = ObjectIdGetDatum(collnamespace);
  values[Anum_pg_collation_collowner - 1] = ObjectIdGetDatum(collowner);
  values[Anum_pg_collation_collprovider - 1] = CharGetDatum(collprovider);
  values[Anum_pg_collation_collisdeterministic - 1] = BoolGetDatum(collisdeterministic);
  values[Anum_pg_collation_collencoding - 1] = Int32GetDatum(collencoding);
  if (collcollate) {
    values[Anum_pg_collation_collcollate - 1] = cstring_to_text(collcollate) ?? 0;
  } else {
    nulls[Anum_pg_collation_collcollate - 1] = true;
  }
  if (collctype) {
    values[Anum_pg_collation_collctype - 1] = cstring_to_text(collctype) ?? 0;
  } else {
    nulls[Anum_pg_collation_collctype - 1] = true;
  }
  if (colllocale) {
    values[Anum_pg_collation_colllocale - 1] = cstring_to_text(colllocale) ?? 0;
  } else {
    nulls[Anum_pg_collation_colllocale - 1] = true;
  }
  if (collicurules) {
    values[Anum_pg_collation_collicurules - 1] = cstring_to_text(collicurules) ?? 0;
  } else {
    nulls[Anum_pg_collation_collicurules - 1] = true;
  }
  if (collversion) {
    values[Anum_pg_collation_collversion - 1] = cstring_to_text(collversion) ?? 0;
  } else {
    nulls[Anum_pg_collation_collversion - 1] = true;
  }
  tup = heap_form_tuple(tupDesc, values, nulls);
  // insert a new tuple
  CatalogTupleInsert(rel, tup);
  // set up dependencies for the new collation
  myself.classId = CollationRelationId;
  myself.objectId = oid;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  // create dependency on namespace
  referenced.classId = NamespaceRelationId;
  referenced.objectId = collnamespace;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  // create dependency on owner
  recordDependencyOnOwner(CollationRelationId, oid, collowner);
  // dependency on extension
  recordDependencyOnCurrentExtension(myself, false);
  // Post creation hook for new collation
  if (object_access_hook) {
    RunObjectPostCreateHook(3456, oid, 0, false);
  }
  heap_freetuple(tup);
  table_close(rel, NoLock);
  return oid;
}
