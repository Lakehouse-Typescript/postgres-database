// comment.c
//
// PostgreSQL object comments utility code.
//
// Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/commands/comment.c
import { heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { relation_close } from '../access/common/relation.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { InvalidObjectAddress, check_object_ownership, get_object_address } from '../catalog/objectaddress.ts';
import { errdetail_relkind_not_supported } from '../catalog/pg_class.ts';
import { get_database_oid } from './dbcommands.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { IsBinaryUpgrade } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { heap_getattr } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { RELKIND_COMPOSITE_TYPE, RELKIND_FOREIGN_TABLE, RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_VIEW } from '../../include/catalog/pg_class_d.ts';
import { Anum_pg_description_classoid, Anum_pg_description_description, Anum_pg_description_objoid, Anum_pg_description_objsubid, DescriptionObjIndexId, DescriptionRelationId, Natts_pg_description } from '../../include/catalog/pg_description_d.ts';
import { Anum_pg_shdescription_classoid, Anum_pg_shdescription_description, Anum_pg_shdescription_objoid, Natts_pg_shdescription, SharedDescriptionObjIndexId, SharedDescriptionRelationId } from '../../include/catalog/pg_shdescription_d.ts';
import { OBJECT_COLUMN, OBJECT_DATABASE, OBJECT_LARGEOBJECT, OBJECT_ROLE, OBJECT_TABLESPACE } from '../../include/nodes/parsenodes.ts';
import { AccessShareLock, NoLock, RowExclusiveLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { F_INT4EQ, F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { Arr, Datum, Ptr, allocArray, assignAs, cloneAs, firstOf, newArray } from '../../runtime/c.ts';
import { DatumGetPointer, Int32GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { CommentStmt } from '../../include/nodes/parsenodes.ts';
import type { String } from '../../include/nodes/value.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'comment.c';

/**
 * CommentObject --
 *
 * This routine is used to add the associated comment into
 * pg_description for the object specified by the given SQL command.
 */
export function CommentObject(stmt: CommentStmt): ObjectAddress {
  const relation = [null] as Arr<RelationData>;
  let address = cloneAs(ObjectAddress, InvalidObjectAddress);
  let missing_ok: boolean = false;
  // When loading a dump, we may see a COMMENT ON DATABASE for the old name
  // of the database.  Erroring out would prevent pg_restore from completing
  // (which is really pg_restore's fault, but for now we will work around
  // the problem here).  Consensus is that the best fix is to treat wrong
  // database name as a WARNING not an ERROR; hence, the following special
  // case.
  if (stmt.objtype === OBJECT_DATABASE) {
    const database: Ptr = (stmt.object as any as String).sval;
    if (!(get_database_oid(database, true) !== 0)) {
      ereport(19, $c, 60, 'CommentObject')?.(errcode(1283), errmsg("database \"%s\" does not exist", database));
      return address;
    }
  }
  // During binary upgrade, allow nonexistent large objects so that we don't
  // have to create them during schema restoration.  pg_upgrade will
  // transfer the contents of pg_largeobject_metadata via COPY or by
  // copying/linking its files from the old cluster later on.
  missing_ok = IsBinaryUpgrade && stmt.objtype === OBJECT_LARGEOBJECT;
  // Translate the parser representation that identifies this object into an
  // ObjectAddress.  get_object_address() will throw an error if the object
  // does not exist, and will also acquire a lock on the target to guard
  // against concurrent DROP operations.
  assignAs(ObjectAddress, address, get_object_address(stmt.objtype, stmt.object, relation, ShareUpdateExclusiveLock, missing_ok));
  // Require ownership of the target object.
  check_object_ownership(GetUserId(), stmt.objtype, cloneAs(ObjectAddress, address), stmt.object, relation[0]);
  // Perform other integrity checks as needed.
  switch (stmt.objtype) {
    case OBJECT_COLUMN:
      // Allow comments only on columns of tables, views, materialized
      // views, composite types, and foreign tables (which are the only
      // relkinds for which pg_dump will dump per-column comments).  In
      // particular we wish to disallow comments on index columns,
      // because the naming of an index's columns may change across PG
      // versions, so dumping per-column comments could create reload
      // failures.
      if (relation[0].rd_rel.relkind !== RELKIND_RELATION && relation[0].rd_rel.relkind !== RELKIND_VIEW && relation[0].rd_rel.relkind !== RELKIND_MATVIEW && relation[0].rd_rel.relkind !== RELKIND_COMPOSITE_TYPE && relation[0].rd_rel.relkind !== RELKIND_FOREIGN_TABLE && relation[0].rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
        throw ereport(21, $c, 109, 'CommentObject')(errcode(151027844), errmsg("cannot set comment on relation \"%s\"", relation[0].rd_rel.relname.data), errdetail_relkind_not_supported(relation[0].rd_rel.relkind));
      }
      break;
    default:
      break;
  }
  // Databases, tablespaces, and roles are cluster-wide objects, so any
  // comments on those objects are recorded in the shared pg_shdescription
  // catalog.  Comments on all other objects are recorded in pg_description.
  if (stmt.objtype === OBJECT_DATABASE || stmt.objtype === OBJECT_TABLESPACE || stmt.objtype === OBJECT_ROLE) {
    CreateSharedComments(address.objectId, address.classId, stmt.comment);
  } else {
    CreateComments(address.objectId, address.classId, address.objectSubId, stmt.comment);
  }
  // If get_object_address() opened the relation for us, we close it to keep
  // the reference count correct - but we retain any locks acquired by
  // get_object_address() until commit time, to guard against concurrent
  // activity.
  if (relation[0] !== null) {
    relation_close(relation[0], NoLock);
  }
  return address;
}

/**
 * CreateComments --
 *
 * Create a comment for the specified object descriptor.  Inserts a new
 * pg_description tuple, or replaces an existing one with the same key.
 *
 * If the comment given is null or an empty string, instead delete any
 * existing comment for the specified key.
 */
export function CreateComments(oid: Oid, classoid: Oid, subid: number, comment: Ptr): void {
  let description: RelationData = null;
  let sd: SysScanDescData = null;
  let oldtuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  let i: number = 0;
  // Reduce empty-string to NULL case
  if (comment !== null && strlen(comment) === 0) {
    comment = null;
  }
  const replaces = newArray(4, false);
  const nulls = newArray(4, false);
  const values = newArray<Datum>(4, 0);
  // Prepare to form or update a tuple, if necessary
  if (comment !== null) {
    for (i = 0; i < Natts_pg_description; i++) {
      nulls[i] = false;
      replaces[i] = true;
    }
    values[Anum_pg_description_objoid - 1] = ObjectIdGetDatum(oid);
    values[Anum_pg_description_classoid - 1] = ObjectIdGetDatum(classoid);
    values[Anum_pg_description_objsubid - 1] = Int32GetDatum(subid);
    values[Anum_pg_description_description - 1] = cstring_to_text(comment) ?? 0;
  }
  const skey = allocArray(ScanKeyData, 3);
  // Use the index to search for a matching old tuple
  ScanKeyInit(skey[0], Anum_pg_description_objoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(oid));
  ScanKeyInit(skey[1], Anum_pg_description_classoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(classoid));
  ScanKeyInit(skey[2], Anum_pg_description_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(subid));
  description = table_open(DescriptionRelationId, RowExclusiveLock);
  sd = systable_beginscan(description, DescriptionObjIndexId, true, null, 3, firstOf(skey));
  while ((oldtuple = systable_getnext(sd)) !== null) {
    // Found the old tuple, so delete or update it
    if (comment === null) {
      CatalogTupleDelete(description, oldtuple.t_self);
    } else {
      newtuple = heap_modify_tuple(oldtuple, description.rd_att, values, nulls, replaces);
      CatalogTupleUpdate(description, oldtuple.t_self, newtuple);
    }
    break;
    // Assume there can be only one match
  }
  systable_endscan(sd);
  // If we didn't find an old tuple, insert a new one
  if (newtuple === null && comment !== null) {
    newtuple = heap_form_tuple(description.rd_att, values, nulls);
    CatalogTupleInsert(description, newtuple);
  }
  if (newtuple !== null) {
    heap_freetuple(newtuple);
  }
  // Done
  table_close(description, NoLock);
}

/**
 * CreateSharedComments --
 *
 * Create a comment for the specified shared object descriptor.  Inserts a
 * new pg_shdescription tuple, or replaces an existing one with the same key.
 *
 * If the comment given is null or an empty string, instead delete any
 * existing comment for the specified key.
 */
export function CreateSharedComments(oid: Oid, classoid: Oid, comment: Ptr): void {
  let shdescription: RelationData = null;
  let sd: SysScanDescData = null;
  let oldtuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  let i: number = 0;
  // Reduce empty-string to NULL case
  if (comment !== null && strlen(comment) === 0) {
    comment = null;
  }
  const replaces = newArray(3, false);
  const nulls = newArray(3, false);
  const values = newArray<Datum>(3, 0);
  // Prepare to form or update a tuple, if necessary
  if (comment !== null) {
    for (i = 0; i < Natts_pg_shdescription; i++) {
      nulls[i] = false;
      replaces[i] = true;
    }
    values[Anum_pg_shdescription_objoid - 1] = ObjectIdGetDatum(oid);
    values[Anum_pg_shdescription_classoid - 1] = ObjectIdGetDatum(classoid);
    values[Anum_pg_shdescription_description - 1] = cstring_to_text(comment) ?? 0;
  }
  const skey = allocArray(ScanKeyData, 2);
  // Use the index to search for a matching old tuple
  ScanKeyInit(skey[0], Anum_pg_shdescription_objoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(oid));
  ScanKeyInit(skey[1], Anum_pg_shdescription_classoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(classoid));
  shdescription = table_open(SharedDescriptionRelationId, RowExclusiveLock);
  sd = systable_beginscan(shdescription, SharedDescriptionObjIndexId, true, null, 2, firstOf(skey));
  while ((oldtuple = systable_getnext(sd)) !== null) {
    // Found the old tuple, so delete or update it
    if (comment === null) {
      CatalogTupleDelete(shdescription, oldtuple.t_self);
    } else {
      newtuple = heap_modify_tuple(oldtuple, shdescription.rd_att, values, nulls, replaces);
      CatalogTupleUpdate(shdescription, oldtuple.t_self, newtuple);
    }
    break;
    // Assume there can be only one match
  }
  systable_endscan(sd);
  // If we didn't find an old tuple, insert a new one
  if (newtuple === null && comment !== null) {
    newtuple = heap_form_tuple(shdescription.rd_att, values, nulls);
    CatalogTupleInsert(shdescription, newtuple);
  }
  if (newtuple !== null) {
    heap_freetuple(newtuple);
  }
  // Done
  table_close(shdescription, NoLock);
}

/**
 * DeleteComments -- remove comments for an object
 *
 * If subid is nonzero then only comments matching it will be removed.
 * If subid is zero, all comments matching the oid/classoid will be removed
 * (this corresponds to deleting a whole object).
 */
export function DeleteComments(oid: Oid, classoid: Oid, subid: number): void {
  let description: RelationData = null;
  let nkeys: number = 0;
  let sd: SysScanDescData = null;
  let oldtuple: HeapTupleData = null;
  const skey = allocArray(ScanKeyData, 3);
  // Use the index to search for all matching old tuples
  ScanKeyInit(skey[0], Anum_pg_description_objoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(oid));
  ScanKeyInit(skey[1], Anum_pg_description_classoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(classoid));
  if (subid !== 0) {
    ScanKeyInit(skey[2], Anum_pg_description_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(subid));
    nkeys = 3;
  } else {
    nkeys = 2;
  }
  description = table_open(DescriptionRelationId, RowExclusiveLock);
  sd = systable_beginscan(description, DescriptionObjIndexId, true, null, nkeys, firstOf(skey));
  while ((oldtuple = systable_getnext(sd)) !== null) {
    CatalogTupleDelete(description, oldtuple.t_self);
  }
  // Done
  systable_endscan(sd);
  table_close(description, RowExclusiveLock);
}

/** DeleteSharedComments -- remove comments for a shared object */
export function DeleteSharedComments(oid: Oid, classoid: Oid): void {
  let shdescription: RelationData = null;
  let sd: SysScanDescData = null;
  let oldtuple: HeapTupleData = null;
  const skey = allocArray(ScanKeyData, 2);
  // Use the index to search for all matching old tuples
  ScanKeyInit(skey[0], Anum_pg_shdescription_objoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(oid));
  ScanKeyInit(skey[1], Anum_pg_shdescription_classoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(classoid));
  shdescription = table_open(SharedDescriptionRelationId, RowExclusiveLock);
  sd = systable_beginscan(shdescription, SharedDescriptionObjIndexId, true, null, 2, firstOf(skey));
  while ((oldtuple = systable_getnext(sd)) !== null) {
    CatalogTupleDelete(shdescription, oldtuple.t_self);
  }
  // Done
  systable_endscan(sd);
  table_close(shdescription, RowExclusiveLock);
}

/** GetComment -- get the comment for an object, or null if not found. */
export function GetComment(oid: Oid, classoid: Oid, subid: number): Ptr {
  let description: RelationData = null;
  let sd: SysScanDescData = null;
  let tupdesc: TupleDescData = null;
  let tuple: HeapTupleData = null;
  let comment: Ptr = null;
  const skey = allocArray(ScanKeyData, 3);
  // Use the index to search for a matching old tuple
  ScanKeyInit(skey[0], Anum_pg_description_objoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(oid));
  ScanKeyInit(skey[1], Anum_pg_description_classoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(classoid));
  ScanKeyInit(skey[2], Anum_pg_description_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(subid));
  description = table_open(DescriptionRelationId, AccessShareLock);
  tupdesc = description.rd_att;
  sd = systable_beginscan(description, DescriptionObjIndexId, true, null, 3, firstOf(skey));
  comment = null;
  while ((tuple = systable_getnext(sd)) !== null) {
    let value: Datum = 0;
    const isnull = [false];
    // Found the tuple, get description field
    value = heap_getattr(tuple, Anum_pg_description_description, tupdesc, isnull);
    if (!isnull[0]) {
      comment = text_to_cstring(DatumGetPointer(value));
    }
    break;
    // Assume there can be only one match
  }
  systable_endscan(sd);
  // Done
  table_close(description, AccessShareLock);
  return comment;
}
