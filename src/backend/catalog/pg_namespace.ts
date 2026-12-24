// pg_namespace.c
//   routines to support manipulation of the pg_namespace relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_namespace.c
import { heap_form_tuple } from '../access/common/heaptuple.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { get_user_default_acl, recordDependencyOnNewAcl } from './aclchk.ts';
import { GetNewOidWithIndex } from './catalog.ts';
import { CatalogTupleInsert } from './indexing.ts';
import { RunObjectPostCreateHook, object_access_hook } from './objectaccess.ts';
import { recordDependencyOnCurrentExtension } from './pg_depend.ts';
import { recordDependencyOnOwner } from './pg_shdepend.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { SearchSysCacheExists } from '../utils/cache/syscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { NameData } from '../../include/c.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { Anum_pg_namespace_nspacl, Anum_pg_namespace_nspname, Anum_pg_namespace_nspowner, Anum_pg_namespace_oid, NamespaceOidIndexId, NamespaceRelationId, Natts_pg_namespace } from '../../include/catalog/pg_namespace_d.ts';
import { NAMESPACENAME } from '../../include/catalog/syscache_ids.ts';
import { OBJECT_SCHEMA } from '../../include/nodes/parsenodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { Arr, Datum, Ptr, newArray } from '../../runtime/c.ts';
import { NameGetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ArrayType } from '../../include/utils/array.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'pg_namespace.c';

/**
 * NamespaceCreate
 *
 * Create a namespace (schema) with the given name and owner OID.
 *
 * If isTemp is true, this schema is a per-backend schema for holding
 * temporary tables.  Currently, it is used to prevent it from being
 * linked as a member of any active extension.  (If someone does CREATE
 * TEMP TABLE in an extension script, we don't want the temp schema to
 * become part of the extension). And to avoid checking for default ACL
 * for temp namespace (as it is not necessary).
 */
export function NamespaceCreate(nspName: Ptr, ownerId: Oid, isTemp: boolean): Oid {
  let nspdesc: RelationData = null;
  let tup: HeapTupleData = null;
  let nspoid: Oid = 0;
  let tupDesc: TupleDescData = null;
  let i: number = 0;
  let nspacl: ArrayType = null;
  // sanity checks
  if (nspName === null) {
    throw elog(21, $c, 58, 'NamespaceCreate')("no namespace name supplied");
  }
  // make sure there is no existing namespace of same name
  if (SearchSysCacheExists(NAMESPACENAME, nspName ?? 0, 0, 0, 0)) {
    throw ereport(21, $c, 62, 'NamespaceCreate')(errcode(100794500), errmsg("schema \"%s\" already exists", nspName));
  }
  if (!isTemp) {
    nspacl = get_user_default_acl(OBJECT_SCHEMA, ownerId, InvalidOid);
  } else {
    nspacl = null;
  }
  nspdesc = table_open(NamespaceRelationId, RowExclusiveLock);
  tupDesc = nspdesc.rd_att;
  const values = newArray<Datum>(4, 0);
  const nulls = newArray(4, false);
  // initialize nulls and values
  for (i = 0; i < Natts_pg_namespace; i++) {
    nulls[i] = false;
    values[i] = 0;
  }
  nspoid = GetNewOidWithIndex(nspdesc, NamespaceOidIndexId, Anum_pg_namespace_oid);
  values[Anum_pg_namespace_oid - 1] = ObjectIdGetDatum(nspoid);
  const nname = NameData.alloc();
  namestrcpy(nname, nspName);
  values[Anum_pg_namespace_nspname - 1] = NameGetDatum(nname);
  values[Anum_pg_namespace_nspowner - 1] = ObjectIdGetDatum(ownerId);
  if (nspacl !== null) {
    values[Anum_pg_namespace_nspacl - 1] = nspacl ?? 0;
  } else {
    nulls[Anum_pg_namespace_nspacl - 1] = true;
  }
  tup = heap_form_tuple(tupDesc, values, nulls);
  CatalogTupleInsert(nspdesc, tup);
  table_close(nspdesc, RowExclusiveLock);
  const myself = new ObjectAddress();
  // Record dependencies
  myself.classId = NamespaceRelationId;
  myself.objectId = nspoid;
  myself.objectSubId = 0;
  // dependency on owner
  recordDependencyOnOwner(NamespaceRelationId, nspoid, ownerId);
  // dependencies on roles mentioned in default ACL
  recordDependencyOnNewAcl(NamespaceRelationId, nspoid, 0, ownerId, nspacl);
  // dependency on extension ... but not for magic temp schemas
  if (!isTemp) {
    recordDependencyOnCurrentExtension(myself, false);
  }
  // Post creation hook for new schema
  if (object_access_hook) {
    RunObjectPostCreateHook(2615, nspoid, 0, false);
  }
  return nspoid;
}
