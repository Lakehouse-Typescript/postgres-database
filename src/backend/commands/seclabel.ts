// seclabel.c
//   routines to support security label feature.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
import { heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { relation_close } from '../access/common/relation.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { IsSharedRelation } from '../catalog/catalog.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { check_object_ownership, get_object_address } from '../catalog/objectaddress.ts';
import { errdetail_relkind_not_supported } from '../catalog/pg_class.ts';
import { lappend } from '../nodes/list.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { criticalSharedRelcachesBuilt } from '../utils/cache/relcache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { IsBinaryUpgrade } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { TopMemoryContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { heap_getattr } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { RELKIND_COMPOSITE_TYPE, RELKIND_FOREIGN_TABLE, RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_VIEW } from '../../include/catalog/pg_class_d.ts';
import { Anum_pg_seclabel_classoid, Anum_pg_seclabel_label, Anum_pg_seclabel_objoid, Anum_pg_seclabel_objsubid, Anum_pg_seclabel_provider, SecLabelObjectIndexId, SecLabelRelationId } from '../../include/catalog/pg_seclabel_d.ts';
import { Anum_pg_shseclabel_classoid, Anum_pg_shseclabel_label, Anum_pg_shseclabel_objoid, Anum_pg_shseclabel_provider, SharedSecLabelObjectIndexId, SharedSecLabelRelationId } from '../../include/catalog/pg_shseclabel_d.ts';
import { OBJECT_ACCESS_METHOD, OBJECT_AGGREGATE, OBJECT_AMOP, OBJECT_AMPROC, OBJECT_ATTRIBUTE, OBJECT_CAST, OBJECT_COLLATION, OBJECT_COLUMN, OBJECT_CONVERSION, OBJECT_DATABASE, OBJECT_DEFACL, OBJECT_DEFAULT, OBJECT_DOMAIN, OBJECT_DOMCONSTRAINT, OBJECT_EVENT_TRIGGER, OBJECT_EXTENSION, OBJECT_FDW, OBJECT_FOREIGN_SERVER, OBJECT_FOREIGN_TABLE, OBJECT_FUNCTION, OBJECT_INDEX, OBJECT_LANGUAGE, OBJECT_LARGEOBJECT, OBJECT_MATVIEW, OBJECT_OPCLASS, OBJECT_OPERATOR, OBJECT_OPFAMILY, OBJECT_PARAMETER_ACL, OBJECT_POLICY, OBJECT_PROCEDURE, OBJECT_PUBLICATION, OBJECT_PUBLICATION_EXCLUDED_REL, OBJECT_PUBLICATION_NAMESPACE, OBJECT_PUBLICATION_REL, OBJECT_ROLE, OBJECT_ROUTINE, OBJECT_RULE, OBJECT_SCHEMA, OBJECT_SEQUENCE, OBJECT_STATISTIC_EXT, OBJECT_SUBSCRIPTION, OBJECT_TABCONSTRAINT, OBJECT_TABLE, OBJECT_TABLESPACE, OBJECT_TRANSFORM, OBJECT_TRIGGER, OBJECT_TSCONFIGURATION, OBJECT_TSDICTIONARY, OBJECT_TSPARSER, OBJECT_TSTEMPLATE, OBJECT_TYPE, OBJECT_USER_MAPPING, OBJECT_VIEW } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { AccessShareLock, NoLock, RowExclusiveLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { F_INT4EQ, F_OIDEQ, F_TEXTEQ } from '../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { Arr, Datum, Layout, Ptr, Struct, allocArray, assignAs, cloneAs, elemAt, fillAs, firstOf, newArray } from '../../runtime/c.ts';
import { DatumGetPointer, Int32GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { check_object_relabel_type } from '../../include/commands/seclabel.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ObjectType, SecLabelStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export class LabelProvider extends Struct {
  provider_name: Ptr = null;
  hook: check_object_relabel_type = null;
  $copy(s: any): void { this.provider_name = s.provider_name; this.hook = s.hook; }
  $clear(): void { this.provider_name = null; this.hook = null; }
  static at(p: LabelProvider, i: number): LabelProvider { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["provider_name", 0, "ptr", 0], ["hook", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'seclabel.c';

export let label_provider_list: List = null;
export function set_label_provider_list(v: List): List { return (label_provider_list = v); }

export function SecLabelSupportsObjectType(objtype: ObjectType): boolean {
  switch (objtype) {
    case OBJECT_AGGREGATE:
    case OBJECT_COLUMN:
    case OBJECT_DATABASE:
    case OBJECT_DOMAIN:
    case OBJECT_EVENT_TRIGGER:
    case OBJECT_FOREIGN_TABLE:
    case OBJECT_FUNCTION:
    case OBJECT_LANGUAGE:
    case OBJECT_LARGEOBJECT:
    case OBJECT_MATVIEW:
    case OBJECT_PROCEDURE:
    case OBJECT_PUBLICATION:
    case OBJECT_ROLE:
    case OBJECT_ROUTINE:
    case OBJECT_SCHEMA:
    case OBJECT_SEQUENCE:
    case OBJECT_SUBSCRIPTION:
    case OBJECT_TABLE:
    case OBJECT_TABLESPACE:
    case OBJECT_TYPE:
    case OBJECT_VIEW:
      return true;
    case OBJECT_ACCESS_METHOD:
    case OBJECT_AMOP:
    case OBJECT_AMPROC:
    case OBJECT_ATTRIBUTE:
    case OBJECT_CAST:
    case OBJECT_COLLATION:
    case OBJECT_CONVERSION:
    case OBJECT_DEFAULT:
    case OBJECT_DEFACL:
    case OBJECT_DOMCONSTRAINT:
    case OBJECT_EXTENSION:
    case OBJECT_FDW:
    case OBJECT_FOREIGN_SERVER:
    case OBJECT_INDEX:
    case OBJECT_OPCLASS:
    case OBJECT_OPERATOR:
    case OBJECT_OPFAMILY:
    case OBJECT_PARAMETER_ACL:
    case OBJECT_POLICY:
    case OBJECT_PUBLICATION_EXCLUDED_REL:
    case OBJECT_PUBLICATION_NAMESPACE:
    case OBJECT_PUBLICATION_REL:
    case OBJECT_RULE:
    case OBJECT_STATISTIC_EXT:
    case OBJECT_TABCONSTRAINT:
    case OBJECT_TRANSFORM:
    case OBJECT_TRIGGER:
    case OBJECT_TSCONFIGURATION:
    case OBJECT_TSDICTIONARY:
    case OBJECT_TSPARSER:
    case OBJECT_TSTEMPLATE:
    case OBJECT_USER_MAPPING:
      return false;
  }
  // There's intentionally no default: case here; we want the
  // compiler to warn if a new ObjectType hasn't been handled above.
  // Shouldn't get here, but if we do, say "no support"
  return false;
}

/**
 * ExecSecLabelStmt --
 *
 * Apply a security label to a database object.
 *
 * Returns the ObjectAddress of the object to which the policy was applied.
 */
export function ExecSecLabelStmt(stmt: SecLabelStmt): ObjectAddress {
  let provider: LabelProvider = null;
  const relation = [null] as Arr<RelationData>;
  let lc: ListCell = null;
  let missing_ok: boolean = false;
  // Find the named label provider, or if none specified, check whether
  // there's exactly one, and if so use it.
  if (stmt.provider === null) {
    if (label_provider_list === null) {
      throw ereport(21, $c, 131, 'ExecSecLabelStmt')(errcode(50856066), errmsg("no security label providers have been loaded"));
    }
    if (list_length(label_provider_list) !== 1) {
      throw ereport(21, $c, 135, 'ExecSecLabelStmt')(errcode(50856066), errmsg("must specify provider when multiple security label providers have been loaded"));
    }
    provider = list_nth_cell(label_provider_list, 0).ptr_value;
  } else {
    for (let lc__state = { l: label_provider_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const lp: LabelProvider = lc.ptr_value;
      if (strcmp(stmt.provider, lp.provider_name) === 0) {
        provider = lp;
        break;
      }
    }
    if (provider === null) {
      throw ereport(21, $c, 153, 'ExecSecLabelStmt')(errcode(50856066), errmsg("security label provider \"%s\" is not loaded", stmt.provider));
    }
  }
  if (!SecLabelSupportsObjectType(stmt.objtype)) {
    throw ereport(21, $c, 160, 'ExecSecLabelStmt')(errcode(151027844), errmsg("security labels are not supported for this type of object"));
  }
  // During binary upgrade, allow nonexistent large objects so that we don't
  // have to create them during schema restoration.  pg_upgrade will
  // transfer the contents of pg_largeobject_metadata via COPY or by
  // copying/linking its files from the old cluster later on.
  missing_ok = IsBinaryUpgrade && stmt.objtype === OBJECT_LARGEOBJECT;
  let address = new ObjectAddress();
  // Translate the parser representation which identifies this object into
  // an ObjectAddress. get_object_address() will throw an error if the
  // object does not exist, and will also acquire a lock on the target to
  // guard against concurrent modifications.
  assignAs(ObjectAddress, address, get_object_address(stmt.objtype, stmt.object, relation, ShareUpdateExclusiveLock, missing_ok));
  // Require ownership of the target object.
  check_object_ownership(GetUserId(), stmt.objtype, cloneAs(ObjectAddress, address), stmt.object, relation[0]);
  // Perform other integrity checks as needed.
  switch (stmt.objtype) {
    case OBJECT_COLUMN:
      // Allow security labels only on columns of tables, views,
      // materialized views, composite types, and foreign tables (which
      // are the only relkinds for which pg_dump will dump labels).
      if (relation[0].rd_rel.relkind !== RELKIND_RELATION && relation[0].rd_rel.relkind !== RELKIND_VIEW && relation[0].rd_rel.relkind !== RELKIND_MATVIEW && relation[0].rd_rel.relkind !== RELKIND_COMPOSITE_TYPE && relation[0].rd_rel.relkind !== RELKIND_FOREIGN_TABLE && relation[0].rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
        throw ereport(21, $c, 202, 'ExecSecLabelStmt')(errcode(151027844), errmsg("cannot set security label on relation \"%s\"", relation[0].rd_rel.relname.data), errdetail_relkind_not_supported(relation[0].rd_rel.relkind));
      }
      break;
    default:
      break;
  }
  // Provider gets control here, may throw ERROR to veto new label.
  provider.hook(address, stmt.label);
  // Apply new label.
  SetSecurityLabel(address, provider.provider_name, stmt.label);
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
 * GetSharedSecurityLabel returns the security label for a shared object for
 * a given provider, or NULL if there is no such label.
 */
export function GetSharedSecurityLabel(object: ObjectAddress, provider: Ptr): Ptr {
  let pg_shseclabel: RelationData = null;
  let scan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  let datum: Datum = 0;
  const isnull = [false];
  let seclabel: Ptr = null;
  const keys = allocArray(ScanKeyData, 3);
  ScanKeyInit(keys[0], Anum_pg_shseclabel_objoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
  ScanKeyInit(keys[1], Anum_pg_shseclabel_classoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.classId));
  ScanKeyInit(keys[2], Anum_pg_shseclabel_provider, BTEqualStrategyNumber, F_TEXTEQ, cstring_to_text(provider) ?? 0);
  pg_shseclabel = table_open(SharedSecLabelRelationId, AccessShareLock);
  scan = systable_beginscan(pg_shseclabel, SharedSecLabelObjectIndexId, criticalSharedRelcachesBuilt, null, 3, firstOf(keys));
  tuple = systable_getnext(scan);
  if (tuple !== null) {
    datum = heap_getattr(tuple, Anum_pg_shseclabel_label, pg_shseclabel.rd_att, isnull);
    if (!isnull[0]) {
      seclabel = text_to_cstring(DatumGetPointer(datum));
    }
  }
  systable_endscan(scan);
  table_close(pg_shseclabel, AccessShareLock);
  return seclabel;
}

/**
 * GetSecurityLabel returns the security label for a shared or database object
 * for a given provider, or NULL if there is no such label.
 */
export function GetSecurityLabel(object: ObjectAddress, provider: Ptr): Ptr {
  let pg_seclabel: RelationData = null;
  let scan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  let datum: Datum = 0;
  const isnull = [false];
  let seclabel: Ptr = null;
  // Shared objects have their own security label catalog.
  if (IsSharedRelation(object.classId)) {
    return GetSharedSecurityLabel(object, provider);
  }
  const keys = allocArray(ScanKeyData, 4);
  // Must be an unshared object, so examine pg_seclabel.
  ScanKeyInit(keys[0], Anum_pg_seclabel_objoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
  ScanKeyInit(keys[1], Anum_pg_seclabel_classoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.classId));
  ScanKeyInit(keys[2], Anum_pg_seclabel_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(object.objectSubId));
  ScanKeyInit(keys[3], Anum_pg_seclabel_provider, BTEqualStrategyNumber, F_TEXTEQ, cstring_to_text(provider) ?? 0);
  pg_seclabel = table_open(SecLabelRelationId, AccessShareLock);
  scan = systable_beginscan(pg_seclabel, SecLabelObjectIndexId, true, null, 4, firstOf(keys));
  tuple = systable_getnext(scan);
  if (tuple !== null) {
    datum = heap_getattr(tuple, Anum_pg_seclabel_label, pg_seclabel.rd_att, isnull);
    if (!isnull[0]) {
      seclabel = text_to_cstring(DatumGetPointer(datum));
    }
  }
  systable_endscan(scan);
  table_close(pg_seclabel, AccessShareLock);
  return seclabel;
}

/**
 * SetSharedSecurityLabel is a helper function of SetSecurityLabel to
 * handle shared database objects.
 */
export function SetSharedSecurityLabel(object: ObjectAddress, provider: Ptr, label: Ptr): void {
  let pg_shseclabel: RelationData = null;
  let scan: SysScanDescData = null;
  let oldtup: HeapTupleData = null;
  let newtup: HeapTupleData = null;
  const nulls = newArray(4, false);
  // Prepare to form or update a tuple, if necessary.
  fillAs(nulls, "bool", 0, 4);
  const replaces = newArray(4, false);
  fillAs(replaces, "bool", 0, 4);
  const values = newArray<Datum>(4, 0);
  values[Anum_pg_shseclabel_objoid - 1] = ObjectIdGetDatum(object.objectId);
  values[Anum_pg_shseclabel_classoid - 1] = ObjectIdGetDatum(object.classId);
  values[Anum_pg_shseclabel_provider - 1] = cstring_to_text(provider) ?? 0;
  if (label !== null) {
    values[Anum_pg_shseclabel_label - 1] = cstring_to_text(label) ?? 0;
  }
  const keys = allocArray(ScanKeyData, 4);
  // Use the index to search for a matching old tuple
  ScanKeyInit(keys[0], Anum_pg_shseclabel_objoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
  ScanKeyInit(keys[1], Anum_pg_shseclabel_classoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.classId));
  ScanKeyInit(keys[2], Anum_pg_shseclabel_provider, BTEqualStrategyNumber, F_TEXTEQ, cstring_to_text(provider) ?? 0);
  pg_shseclabel = table_open(SharedSecLabelRelationId, RowExclusiveLock);
  scan = systable_beginscan(pg_shseclabel, SharedSecLabelObjectIndexId, true, null, 3, firstOf(keys));
  oldtup = systable_getnext(scan);
  if (oldtup !== null) {
    if (label === null) {
      CatalogTupleDelete(pg_shseclabel, oldtup.t_self);
    } else {
      replaces[Anum_pg_shseclabel_label - 1] = true;
      newtup = heap_modify_tuple(oldtup, pg_shseclabel.rd_att, values, nulls, replaces);
      CatalogTupleUpdate(pg_shseclabel, oldtup.t_self, newtup);
    }
  }
  systable_endscan(scan);
  // If we didn't find an old tuple, insert a new one
  if (newtup === null && label !== null) {
    newtup = heap_form_tuple(pg_shseclabel.rd_att, values, nulls);
    CatalogTupleInsert(pg_shseclabel, newtup);
  }
  if (newtup !== null) {
    heap_freetuple(newtup);
  }
  table_close(pg_shseclabel, RowExclusiveLock);
}

/**
 * SetSecurityLabel attempts to set the security label for the specified
 * provider on the specified object to the given value.  NULL means that any
 * existing label should be deleted.
 */
export function SetSecurityLabel(object: ObjectAddress, provider: Ptr, label: Ptr): void {
  let pg_seclabel: RelationData = null;
  let scan: SysScanDescData = null;
  let oldtup: HeapTupleData = null;
  let newtup: HeapTupleData = null;
  // Shared objects have their own security label catalog.
  if (IsSharedRelation(object.classId)) {
    SetSharedSecurityLabel(object, provider, label);
    return;
  }
  const nulls = newArray(5, false);
  // Prepare to form or update a tuple, if necessary.
  fillAs(nulls, "bool", 0, 5);
  const replaces = newArray(5, false);
  fillAs(replaces, "bool", 0, 5);
  const values = newArray<Datum>(5, 0);
  values[Anum_pg_seclabel_objoid - 1] = ObjectIdGetDatum(object.objectId);
  values[Anum_pg_seclabel_classoid - 1] = ObjectIdGetDatum(object.classId);
  values[Anum_pg_seclabel_objsubid - 1] = Int32GetDatum(object.objectSubId);
  values[Anum_pg_seclabel_provider - 1] = cstring_to_text(provider) ?? 0;
  if (label !== null) {
    values[Anum_pg_seclabel_label - 1] = cstring_to_text(label) ?? 0;
  }
  const keys = allocArray(ScanKeyData, 4);
  // Use the index to search for a matching old tuple
  ScanKeyInit(keys[0], Anum_pg_seclabel_objoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
  ScanKeyInit(keys[1], Anum_pg_seclabel_classoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.classId));
  ScanKeyInit(keys[2], Anum_pg_seclabel_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(object.objectSubId));
  ScanKeyInit(keys[3], Anum_pg_seclabel_provider, BTEqualStrategyNumber, F_TEXTEQ, cstring_to_text(provider) ?? 0);
  pg_seclabel = table_open(SecLabelRelationId, RowExclusiveLock);
  scan = systable_beginscan(pg_seclabel, SecLabelObjectIndexId, true, null, 4, firstOf(keys));
  oldtup = systable_getnext(scan);
  if (oldtup !== null) {
    if (label === null) {
      CatalogTupleDelete(pg_seclabel, oldtup.t_self);
    } else {
      replaces[Anum_pg_seclabel_label - 1] = true;
      newtup = heap_modify_tuple(oldtup, pg_seclabel.rd_att, values, nulls, replaces);
      CatalogTupleUpdate(pg_seclabel, oldtup.t_self, newtup);
    }
  }
  systable_endscan(scan);
  // If we didn't find an old tuple, insert a new one
  if (newtup === null && label !== null) {
    newtup = heap_form_tuple(pg_seclabel.rd_att, values, nulls);
    CatalogTupleInsert(pg_seclabel, newtup);
  }
  // Update indexes, if necessary
  if (newtup !== null) {
    heap_freetuple(newtup);
  }
  table_close(pg_seclabel, RowExclusiveLock);
}

/**
 * DeleteSharedSecurityLabel is a helper function of DeleteSecurityLabel
 * to handle shared database objects.
 */
export function DeleteSharedSecurityLabel(objectId: Oid, classId: Oid): void {
  let pg_shseclabel: RelationData = null;
  let scan: SysScanDescData = null;
  let oldtup: HeapTupleData = null;
  const skey = allocArray(ScanKeyData, 2);
  ScanKeyInit(skey[0], Anum_pg_shseclabel_objoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(objectId));
  ScanKeyInit(skey[1], Anum_pg_shseclabel_classoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(classId));
  pg_shseclabel = table_open(SharedSecLabelRelationId, RowExclusiveLock);
  scan = systable_beginscan(pg_shseclabel, SharedSecLabelObjectIndexId, true, null, 2, firstOf(skey));
  while ((oldtup = systable_getnext(scan)) !== null) {
    CatalogTupleDelete(pg_shseclabel, oldtup.t_self);
  }
  systable_endscan(scan);
  table_close(pg_shseclabel, RowExclusiveLock);
}

/**
 * DeleteSecurityLabel removes all security labels for an object (and any
 * sub-objects, if applicable).
 */
export function DeleteSecurityLabel(object: ObjectAddress): void {
  let pg_seclabel: RelationData = null;
  let scan: SysScanDescData = null;
  let oldtup: HeapTupleData = null;
  let nkeys: number = 0;
  // Shared objects have their own security label catalog.
  if (IsSharedRelation(object.classId)) {
    DeleteSharedSecurityLabel(object.objectId, object.classId);
    return;
  }
  const skey = allocArray(ScanKeyData, 3);
  ScanKeyInit(skey[0], Anum_pg_seclabel_objoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
  ScanKeyInit(skey[1], Anum_pg_seclabel_classoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.classId));
  if (object.objectSubId !== 0) {
    ScanKeyInit(skey[2], Anum_pg_seclabel_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(object.objectSubId));
    nkeys = 3;
  } else {
    nkeys = 2;
  }
  pg_seclabel = table_open(SecLabelRelationId, RowExclusiveLock);
  scan = systable_beginscan(pg_seclabel, SecLabelObjectIndexId, true, null, nkeys, firstOf(skey));
  while ((oldtup = systable_getnext(scan)) !== null) {
    CatalogTupleDelete(pg_seclabel, oldtup.t_self);
  }
  systable_endscan(scan);
  table_close(pg_seclabel, RowExclusiveLock);
}

export function register_label_provider(provider_name: Ptr, hook: check_object_relabel_type): void {
  let provider: LabelProvider = null;
  let oldcxt: MemoryContextData = null;
  oldcxt = MemoryContextSwitchTo(TopMemoryContext);
  provider = new LabelProvider();
  provider.provider_name = pstrdup(provider_name);
  provider.hook = hook;
  label_provider_list = lappend(label_provider_list, provider);
  MemoryContextSwitchTo(oldcxt);
}
