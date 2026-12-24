// pg_attrdef.c
//   routines to support manipulation of the pg_attrdef relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_attrdef.c
import { heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { relation_close, relation_open } from '../access/common/relation.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { GetNewOidWithIndex } from './catalog.ts';
import { performDeletion, recordDependencyOnSingleRelExpr } from './dependency.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from './indexing.ts';
import { RunObjectPostCreateHook, object_access_hook } from './objectaccess.ts';
import { InvalidObjectAddress } from './objectaddress.ts';
import { recordDependencyOn } from './pg_depend.ts';
import { nodeToString } from '../nodes/outfuncs.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { SearchSysCacheCopy } from '../utils/cache/syscache.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { DEPENDENCY_AUTO, DEPENDENCY_INTERNAL, DEPENDENCY_NORMAL, PERFORM_DELETION_INTERNAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_attrdef } from '../../include/catalog/pg_attrdef.ts';
import { Anum_pg_attrdef_adbin, Anum_pg_attrdef_adnum, Anum_pg_attrdef_adrelid, Anum_pg_attrdef_oid, AttrDefaultIndexId, AttrDefaultOidIndexId, AttrDefaultRelationId } from '../../include/catalog/pg_attrdef_d.ts';
import { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import { Anum_pg_attribute_atthasdef, AttributeRelationId } from '../../include/catalog/pg_attribute_d.ts';
import { RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { ATTNUM } from '../../include/catalog/syscache_ids.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock, AccessShareLock, NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { F_INT2EQ, F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { Arr, Datum, Ptr, allocArray, cloneAs, firstOf, newArray, padArray } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetPointer, Int16GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { DropBehavior } from '../../include/nodes/parsenodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'pg_attrdef.c';

/**
 * Store a default expression for column attnum of relation rel.
 *
 * Returns the OID of the new pg_attrdef tuple.
 *
 * NB: Caller is responsible for ensuring the user has USAGE on all types expr
 * depends on.
 */
let StoreAttrDefault$nulls: Arr<boolean> = [false, false, false, false];

export function StoreAttrDefault(rel: RelationData, attnum: AttrNumber, expr: Node, is_internal: boolean): Oid {
  let adbin: Ptr = null;
  let adrel: RelationData = null;
  let tuple: HeapTupleData = null;
  let attrrel: RelationData = null;
  let atttup: HeapTupleData = null;
  let attStruct: FormData_pg_attribute = null;
  let attgenerated: number = 0;
  let attrdefOid: Oid = 0;
  adrel = table_open(AttrDefaultRelationId, RowExclusiveLock);
  // Flatten expression to string form for storage.
  adbin = nodeToString(expr);
  // Make the pg_attrdef entry.
  attrdefOid = GetNewOidWithIndex(adrel, AttrDefaultOidIndexId, Anum_pg_attrdef_oid);
  const values = newArray<Datum>(4, 0);
  values[Anum_pg_attrdef_oid - 1] = ObjectIdGetDatum(attrdefOid);
  values[Anum_pg_attrdef_adrelid - 1] = ObjectIdGetDatum(rel.rd_id);
  values[Anum_pg_attrdef_adnum - 1] = Int16GetDatum(attnum);
  values[Anum_pg_attrdef_adbin - 1] = cstring_to_text(adbin) ?? 0;
  tuple = heap_form_tuple(adrel.rd_att, values, StoreAttrDefault$nulls);
  CatalogTupleInsert(adrel, tuple);
  const defobject = new ObjectAddress();
  defobject.classId = AttrDefaultRelationId;
  defobject.objectId = attrdefOid;
  defobject.objectSubId = 0;
  table_close(adrel, RowExclusiveLock);
  // now can free some of the stuff allocated above
  pfree(DatumGetPointer(values[Anum_pg_attrdef_adbin - 1]));
  heap_freetuple(tuple);
  pfree(adbin);
  // Update the pg_attribute entry for the column to show that a default
  // exists.
  attrrel = table_open(AttributeRelationId, RowExclusiveLock);
  atttup = SearchSysCacheCopy(ATTNUM, ObjectIdGetDatum(rel.rd_id), Int16GetDatum(attnum), 0, 0);
  if (atttup === null) {
    throw elog(21, $c, 99, 'StoreAttrDefault')("cache lookup failed for attribute %d of relation %u", attnum, rel.rd_id);
  }
  attStruct = FormData_pg_attribute.of(GETSTRUCT(atttup));
  attgenerated = attStruct.attgenerated;
  const valuesAtt = padArray(newArray<Datum>(25, 0), [0]);
  valuesAtt[Anum_pg_attribute_atthasdef - 1] = BoolGetDatum(true);
  const replacesAtt = padArray(newArray(25, false), [false]);
  replacesAtt[Anum_pg_attribute_atthasdef - 1] = true;
  const nullsAtt = padArray(newArray(25, false), [false]);
  atttup = heap_modify_tuple(atttup, attrrel.rd_att, valuesAtt, nullsAtt, replacesAtt);
  CatalogTupleUpdate(attrrel, atttup.t_self, atttup);
  table_close(attrrel, RowExclusiveLock);
  heap_freetuple(atttup);
  const colobject = new ObjectAddress();
  // Make a dependency so that the pg_attrdef entry goes away if the column
  // (or whole table) is deleted.  In the case of a generated column, make
  // it an internal dependency to prevent the default expression from being
  // deleted separately.
  colobject.classId = RelationRelationId;
  colobject.objectId = rel.rd_id;
  colobject.objectSubId = attnum;
  recordDependencyOn(defobject, colobject, (attgenerated ? DEPENDENCY_INTERNAL : DEPENDENCY_AUTO) >>> 0);
  // Record dependencies on objects used in the expression, too.
  recordDependencyOnSingleRelExpr(defobject, expr, rel.rd_id, DEPENDENCY_NORMAL, DEPENDENCY_NORMAL, false);
  // Post creation hook for attribute defaults.
  //
  // XXX. ALTER TABLE ALTER COLUMN SET/DROP DEFAULT is implemented with a
  // couple of deletion/creation of the attribute's default entry, so the
  // callee should check existence of an older version of this entry if it
  // needs to distinguish.
  if (object_access_hook) {
    RunObjectPostCreateHook(2604, rel.rd_id, attnum, is_internal);
  }
  return attrdefOid;
}

/**
 *   RemoveAttrDefault
 *
 * If the specified relation/attribute has a default, remove it.
 * (If no default, raise error if complain is true, else return quietly.)
 */
export function RemoveAttrDefault(relid: Oid, attnum: AttrNumber, behavior: DropBehavior, complain: boolean, internal: boolean): void {
  let attrdef_rel: RelationData = null;
  let scan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  let found: boolean = false;
  attrdef_rel = table_open(AttrDefaultRelationId, RowExclusiveLock);
  const scankeys = allocArray(ScanKeyData, 2);
  ScanKeyInit(scankeys[0], Anum_pg_attrdef_adrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  ScanKeyInit(scankeys[1], Anum_pg_attrdef_adnum, BTEqualStrategyNumber, F_INT2EQ, Int16GetDatum(attnum));
  scan = systable_beginscan(attrdef_rel, AttrDefaultIndexId, true, null, 2, firstOf(scankeys));
  // There should be at most one matching tuple, but we loop anyway
  while ((tuple = systable_getnext(scan)) !== null) {
    const attrtuple: FormData_pg_attrdef = FormData_pg_attrdef.of(GETSTRUCT(tuple));
    const object = new ObjectAddress();
    object.classId = AttrDefaultRelationId;
    object.objectId = attrtuple.oid;
    object.objectSubId = 0;
    performDeletion(object, behavior, internal ? PERFORM_DELETION_INTERNAL : 0);
    found = true;
  }
  systable_endscan(scan);
  table_close(attrdef_rel, RowExclusiveLock);
  if (complain && !found) {
    throw elog(21, $c, 200, 'RemoveAttrDefault')("could not find attrdef tuple for relation %u attnum %d", relid, attnum);
  }
}

/**
 *   RemoveAttrDefaultById
 *
 * Remove a pg_attrdef entry specified by OID.  This is the guts of
 * attribute-default removal.  Note it should be called via performDeletion,
 * not directly.
 */
export function RemoveAttrDefaultById(attrdefId: Oid): void {
  let attrdef_rel: RelationData = null;
  let attr_rel: RelationData = null;
  let myrel: RelationData = null;
  let scan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  let myrelid: Oid = 0;
  let myattnum: AttrNumber = 0;
  // Grab an appropriate lock on the pg_attrdef relation
  attrdef_rel = table_open(AttrDefaultRelationId, RowExclusiveLock);
  const scankeys = allocArray(ScanKeyData, 1);
  // Find the pg_attrdef tuple
  ScanKeyInit(scankeys[0], Anum_pg_attrdef_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(attrdefId));
  scan = systable_beginscan(attrdef_rel, AttrDefaultOidIndexId, true, null, 1, firstOf(scankeys));
  tuple = systable_getnext(scan);
  if (tuple === null) {
    throw elog(21, $c, 237, 'RemoveAttrDefaultById')("could not find tuple for attrdef %u", attrdefId);
  }
  myrelid = FormData_pg_attrdef.of(GETSTRUCT(tuple)).adrelid;
  myattnum = FormData_pg_attrdef.of(GETSTRUCT(tuple)).adnum;
  // Get an exclusive lock on the relation owning the attribute
  myrel = relation_open(myrelid, AccessExclusiveLock);
  // Now we can delete the pg_attrdef row
  CatalogTupleDelete(attrdef_rel, tuple.t_self);
  systable_endscan(scan);
  table_close(attrdef_rel, RowExclusiveLock);
  // Fix the pg_attribute row
  attr_rel = table_open(AttributeRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopy(ATTNUM, ObjectIdGetDatum(myrelid), Int16GetDatum(myattnum), 0, 0);
  if (tuple === null) { // shouldn't happen
    throw elog(21, $c, 258, 'RemoveAttrDefaultById')("cache lookup failed for attribute %d of relation %u", myattnum, myrelid);
  }
  FormData_pg_attribute.of(GETSTRUCT(tuple)).atthasdef = false;
  CatalogTupleUpdate(attr_rel, tuple.t_self, tuple);
  // Our update of the pg_attribute row will force a relcache rebuild, so
  // there's nothing else to do here.
  table_close(attr_rel, RowExclusiveLock);
  // Keep lock on attribute's rel until end of xact
  relation_close(myrel, NoLock);
}

/**
 * Get the pg_attrdef OID of the default expression for a column
 * identified by relation OID and column number.
 *
 * Returns InvalidOid if there is no such pg_attrdef entry.
 */
export function GetAttrDefaultOid(relid: Oid, attnum: AttrNumber): Oid {
  let result: Oid = InvalidOid;
  let attrdef: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  attrdef = table_open(AttrDefaultRelationId, AccessShareLock);
  const keys = allocArray(ScanKeyData, 2);
  ScanKeyInit(keys[0], Anum_pg_attrdef_adrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  ScanKeyInit(keys[1], Anum_pg_attrdef_adnum, BTEqualStrategyNumber, F_INT2EQ, Int16GetDatum(attnum));
  scan = systable_beginscan(attrdef, AttrDefaultIndexId, true, null, 2, firstOf(keys));
  if ((tup = systable_getnext(scan)) !== null) {
    const atdform: FormData_pg_attrdef = FormData_pg_attrdef.of(GETSTRUCT(tup));
    result = atdform.oid;
  }
  systable_endscan(scan);
  table_close(attrdef, AccessShareLock);
  return result;
}

/**
 * Given a pg_attrdef OID, return the relation OID and column number of
 * the owning column (represented as an ObjectAddress for convenience).
 *
 * Returns InvalidObjectAddress if there is no such pg_attrdef entry.
 */
export function GetAttrDefaultColumnAddress(attrdefoid: Oid): ObjectAddress {
  const result = cloneAs(ObjectAddress, InvalidObjectAddress);
  let attrdef: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  attrdef = table_open(AttrDefaultRelationId, AccessShareLock);
  const skey = allocArray(ScanKeyData, 1);
  ScanKeyInit(skey[0], Anum_pg_attrdef_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(attrdefoid));
  scan = systable_beginscan(attrdef, AttrDefaultOidIndexId, true, null, 1, firstOf(skey));
  if ((tup = systable_getnext(scan)) !== null) {
    const atdform: FormData_pg_attrdef = FormData_pg_attrdef.of(GETSTRUCT(tup));
    result.classId = RelationRelationId;
    result.objectId = atdform.adrelid;
    result.objectSubId = atdform.adnum;
  }
  systable_endscan(scan);
  table_close(attrdef, AccessShareLock);
  return result;
}
