// pg_cast.c
//   routines to support manipulation of the pg_cast relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_cast.c
import { heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { GetNewOidWithIndex } from './catalog.ts';
import { add_exact_object_address, free_object_addresses, new_object_addresses, record_object_address_dependencies } from './dependency.ts';
import { CatalogTupleInsert } from './indexing.ts';
import { RunObjectPostCreateHook, object_access_hook } from './objectaccess.ts';
import { recordDependencyOnCurrentExtension } from './pg_depend.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { SearchSysCache2 } from '../utils/cache/syscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { Anum_pg_cast_castcontext, Anum_pg_cast_castfunc, Anum_pg_cast_castmethod, Anum_pg_cast_castsource, Anum_pg_cast_casttarget, Anum_pg_cast_oid, CastOidIndexId, CastRelationId } from '../../include/catalog/pg_cast_d.ts';
import { CASTSOURCETARGET } from '../../include/catalog/syscache_ids.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { Arr, Datum, newArray, padArray } from '../../runtime/c.ts';
import { CharGetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import type { ObjectAddresses } from './dependency.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { DependencyType } from '../../include/catalog/dependency.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'pg_cast.c';

/**
 *   CastCreate
 *
 * Forms and inserts catalog tuples for a new cast being created.
 * Caller must have already checked privileges, and done consistency
 * checks on the given datatypes and cast function (if applicable).
 *
 * Since we allow binary coercibility of the datatypes to the cast
 * function's input and result, there could be one or two WITHOUT FUNCTION
 * casts that this one depends on.  We don't record that explicitly
 * in pg_cast, but we still need to make dependencies on those casts.
 *
 * 'behavior' indicates the types of the dependencies that the new
 * cast will have on its input and output types, the cast function,
 * and the other casts if any.
 */
export function CastCreate(sourcetypeid: Oid, targettypeid: Oid, funcid: Oid, incastid: Oid, outcastid: Oid, castcontext: number, castmethod: number, behavior: DependencyType): ObjectAddress {
  let relation: RelationData = null;
  let tuple: HeapTupleData = null;
  let castid: Oid = 0;
  let addrs: ObjectAddresses = null;
  relation = table_open(CastRelationId, RowExclusiveLock);
  // Check for duplicate.  This is just to give a friendly error message,
  // the unique index would catch it anyway (so no need to sweat about race
  // conditions).
  tuple = SearchSysCache2(CASTSOURCETARGET, ObjectIdGetDatum(sourcetypeid), ObjectIdGetDatum(targettypeid));
  if (tuple !== null) {
    throw ereport(21, $c, 73, 'CastCreate')(errcode(290948), errmsg("cast from type %s to type %s already exists", format_type_be(sourcetypeid), format_type_be(targettypeid)));
  }
  // ready to go
  castid = GetNewOidWithIndex(relation, CastOidIndexId, Anum_pg_cast_oid);
  const values = newArray<Datum>(6, 0);
  values[Anum_pg_cast_oid - 1] = ObjectIdGetDatum(castid);
  values[Anum_pg_cast_castsource - 1] = ObjectIdGetDatum(sourcetypeid);
  values[Anum_pg_cast_casttarget - 1] = ObjectIdGetDatum(targettypeid);
  values[Anum_pg_cast_castfunc - 1] = ObjectIdGetDatum(funcid);
  values[Anum_pg_cast_castcontext - 1] = CharGetDatum(castcontext);
  values[Anum_pg_cast_castmethod - 1] = CharGetDatum(castmethod);
  const nulls = padArray(newArray(6, false), [false]);
  tuple = heap_form_tuple(relation.rd_att, values, nulls);
  CatalogTupleInsert(relation, tuple);
  addrs = new_object_addresses();
  const myself = new ObjectAddress();
  // make dependency entries
  myself.classId = 2605;
  myself.objectId = castid;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  // dependency on source type
  referenced.classId = 1247;
  referenced.objectId = sourcetypeid;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  // dependency on target type
  referenced.classId = 1247;
  referenced.objectId = targettypeid;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  // dependency on function
  if (funcid !== 0) {
    referenced.classId = 1255;
    referenced.objectId = funcid;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // dependencies on casts required for function
  if (incastid !== 0) {
    referenced.classId = 2605;
    referenced.objectId = incastid;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  if (outcastid !== 0) {
    referenced.classId = 2605;
    referenced.objectId = outcastid;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  record_object_address_dependencies(myself, addrs, behavior);
  free_object_addresses(addrs);
  // dependency on extension
  recordDependencyOnCurrentExtension(myself, false);
  // Post creation hook for new cast
  if (object_access_hook) {
    RunObjectPostCreateHook(2605, castid, 0, false);
  }
  heap_freetuple(tuple);
  table_close(relation, RowExclusiveLock);
  return myself;
}
