// pg_constraint.c
//   routines to support manipulation of the pg_constraint relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_constraint.c
import { heap_copytuple, heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { GetNewOidWithIndex } from './catalog.ts';
import { add_exact_object_address, free_object_addresses, new_object_addresses, object_address_present, recordDependencyOnSingleRelExpr, record_object_address_dependencies } from './dependency.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from './indexing.ts';
import { RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from './objectaccess.ts';
import { deleteDependencyRecordsForClass, recordDependencyOn } from './pg_depend.ts';
import { GetOperatorFromCompareType, makeObjectName } from '../commands/indexcmds.ts';
import { bms_add_member, bms_is_subset } from '../nodes/bitmapset.ts';
import { lappend, lappend_oid, list_make1_impl } from '../nodes/list.ts';
import { makeString } from '../nodes/value.ts';
import { construct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { get_attname, get_attnum, get_opclass_opfamily_and_input_type, get_rel_name } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheCopy, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { COMPARE_CONTAINED_BY } from '../../include/access/cmptype.ts';
import { GETSTRUCT, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../include/access/sysattr.ts';
import { NameData } from '../../include/c.ts';
import { DEPENDENCY_AUTO, DEPENDENCY_NORMAL, DEPENDENCY_PARTITION_PRI, DEPENDENCY_PARTITION_SEC } from '../../include/catalog/dependency.ts';
import { CookedConstraint } from '../../include/catalog/heap.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { CONSTRAINT_DOMAIN, CONSTRAINT_RELATION, FormData_pg_constraint } from '../../include/catalog/pg_constraint.ts';
import { Anum_pg_constraint_conbin, Anum_pg_constraint_condeferrable, Anum_pg_constraint_condeferred, Anum_pg_constraint_conenforced, Anum_pg_constraint_conexclop, Anum_pg_constraint_confdelsetcols, Anum_pg_constraint_confdeltype, Anum_pg_constraint_conffeqop, Anum_pg_constraint_confkey, Anum_pg_constraint_confmatchtype, Anum_pg_constraint_confrelid, Anum_pg_constraint_confupdtype, Anum_pg_constraint_conindid, Anum_pg_constraint_coninhcount, Anum_pg_constraint_conislocal, Anum_pg_constraint_conkey, Anum_pg_constraint_conname, Anum_pg_constraint_connamespace, Anum_pg_constraint_connoinherit, Anum_pg_constraint_conparentid, Anum_pg_constraint_conperiod, Anum_pg_constraint_conpfeqop, Anum_pg_constraint_conppeqop, Anum_pg_constraint_conrelid, Anum_pg_constraint_contype, Anum_pg_constraint_contypid, Anum_pg_constraint_convalidated, Anum_pg_constraint_oid, CONSTRAINT_CHECK, CONSTRAINT_EXCLUSION, CONSTRAINT_FOREIGN, CONSTRAINT_NOTNULL, CONSTRAINT_PRIMARY, CONSTRAINT_UNIQUE, ConstraintNameNspIndexId, ConstraintOidIndexId, ConstraintRelationId, ConstraintRelidTypidNameIndexId, Natts_pg_constraint } from '../../include/catalog/pg_constraint_d.ts';
import { OID_MULTIRANGE_INTERSECT_MULTIRANGE_OP, OID_RANGE_INTERSECT_RANGE_OP, OperatorRelationId } from '../../include/catalog/pg_operator_d.ts';
import { ANYMULTIRANGEOID, ANYRANGEOID, INT2OID, OIDOID } from '../../include/catalog/pg_type_d.ts';
import { CONSTROID, RELOID } from '../../include/catalog/syscache_ids.ts';
import { T_Constraint, T_List, T_Var } from '../../include/nodes/nodes.ts';
import { CONSTR_NOTNULL, Constraint } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_make_ptr_cell } from '../../include/nodes/pg_list.inline.ts';
import { INDEX_MAX_KEYS } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock, AccessShareLock, NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { F_NAMEEQ, F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { Arr, Datum, Ptr, alignDown, allocArray, arrAt, copyAs, firstOf, makeNode, newArray, newBytes, readI16, readI32, samePtr, toInt16 } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, CharGetDatum, DatumGetPointer, Int16GetDatum, NameGetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp, strlcpy } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import type { ObjectAddresses } from './dependency.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { StrategyNumber } from '../../include/access/stratnum.ts';
import type { Index } from '../../include/c.ts';
import type { ConstraintCategory } from '../../include/catalog/pg_constraint.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Var } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'pg_constraint.c';

/**
 * CreateConstraintEntry
 * Create a constraint table entry.
 *
 * Subsidiary records (such as triggers or indexes to implement the
 * constraint) are *not* created here.  But we do make dependency links
 * from the constraint to the things it depends on.
 *
 * The new constraint's OID is returned.
 *
 * NB: Caller is responsible for ensuring the user has USAGE on all types
 * conExpr depends on.
 */
export function CreateConstraintEntry(constraintName: Ptr, constraintNamespace: Oid, constraintType: number, isDeferrable: boolean, isDeferred: boolean, isEnforced: boolean, isValidated: boolean, parentConstrId: Oid, relId: Oid, constraintKey: Arr<number>, constraintNKeys: number, constraintNTotalKeys: number, domainId: Oid, indexRelId: Oid, foreignRelId: Oid, foreignKey: Arr<number>, pfEqOp: Arr<Oid>, ppEqOp: Arr<Oid>, ffEqOp: Arr<Oid>, foreignNKeys: number, foreignUpdateType: number, foreignDeleteType: number, fkDeleteSetCols: Arr<number>, numFkDeleteSetCols: number, foreignMatchType: number, exclOp: Arr<Oid>, conExpr: Node, conBin: Ptr, conIsLocal: boolean, conInhCount: number, conNoInherit: boolean, conPeriod: boolean, is_internal: boolean): Oid {
  let conDesc: RelationData = null;
  let conOid: Oid = 0;
  let tup: HeapTupleData = null;
  let conkeyArray: ArrayType = null;
  let confkeyArray: ArrayType = null;
  let conpfeqopArray: ArrayType = null;
  let conppeqopArray: ArrayType = null;
  let conffeqopArray: ArrayType = null;
  let conexclopArray: ArrayType = null;
  let confdelsetcolsArray: ArrayType = null;
  let i: number = 0;
  let addrs_auto: ObjectAddresses = null;
  let addrs_normal: ObjectAddresses = null;
  // Only CHECK or FOREIGN KEY constraint can be not enforced
  // NOT ENFORCED constraint must be NOT VALID
  conDesc = table_open(ConstraintRelationId, RowExclusiveLock);
  const cname_ = NameData.alloc();
  namestrcpy(cname_, constraintName);
  // Convert C arrays into Postgres arrays.
  if (constraintNKeys > 0) {
    let conkey: Arr<Datum> = null;
    conkey = newArray<Datum>(constraintNKeys, 0);
    for (i = 0; i < constraintNKeys; i++) {
      conkey[i] = Int16GetDatum(constraintKey[i]);
    }
    conkeyArray = construct_array_builtin(conkey, constraintNKeys, INT2OID);
  } else {
    conkeyArray = null;
  }
  if (foreignNKeys > 0) {
    let fkdatums: Arr<Datum> = null;
    const nkeys: number = foreignNKeys > numFkDeleteSetCols ? foreignNKeys : numFkDeleteSetCols;
    fkdatums = newArray<Datum>(nkeys, 0);
    for (i = 0; i < foreignNKeys; i++) {
      fkdatums[i] = Int16GetDatum(foreignKey[i]);
    }
    confkeyArray = construct_array_builtin(fkdatums, foreignNKeys, INT2OID);
    for (i = 0; i < foreignNKeys; i++) {
      fkdatums[i] = ObjectIdGetDatum(pfEqOp[i]);
    }
    conpfeqopArray = construct_array_builtin(fkdatums, foreignNKeys, OIDOID);
    for (i = 0; i < foreignNKeys; i++) {
      fkdatums[i] = ObjectIdGetDatum(ppEqOp[i]);
    }
    conppeqopArray = construct_array_builtin(fkdatums, foreignNKeys, OIDOID);
    for (i = 0; i < foreignNKeys; i++) {
      fkdatums[i] = ObjectIdGetDatum(ffEqOp[i]);
    }
    conffeqopArray = construct_array_builtin(fkdatums, foreignNKeys, OIDOID);
    if (numFkDeleteSetCols > 0) {
      for (i = 0; i < numFkDeleteSetCols; i++) {
        fkdatums[i] = Int16GetDatum(fkDeleteSetCols[i]);
      }
      confdelsetcolsArray = construct_array_builtin(fkdatums, numFkDeleteSetCols, INT2OID);
    } else {
      confdelsetcolsArray = null;
    }
  } else {
    confkeyArray = null;
    conpfeqopArray = null;
    conppeqopArray = null;
    conffeqopArray = null;
    confdelsetcolsArray = null;
  }
  if (exclOp !== null) {
    let opdatums: Arr<Datum> = null;
    opdatums = newArray<Datum>(constraintNKeys, 0);
    for (i = 0; i < constraintNKeys; i++) {
      opdatums[i] = ObjectIdGetDatum(exclOp[i]);
    }
    conexclopArray = construct_array_builtin(opdatums, constraintNKeys, OIDOID);
  } else {
    conexclopArray = null;
  }
  const values = newArray<Datum>(28, 0);
  const nulls = newArray(28, false);
  // initialize nulls and values
  for (i = 0; i < Natts_pg_constraint; i++) {
    nulls[i] = false;
    values[i] = 0;
  }
  conOid = GetNewOidWithIndex(conDesc, ConstraintOidIndexId, Anum_pg_constraint_oid);
  values[Anum_pg_constraint_oid - 1] = ObjectIdGetDatum(conOid);
  values[Anum_pg_constraint_conname - 1] = NameGetDatum(cname_);
  values[Anum_pg_constraint_connamespace - 1] = ObjectIdGetDatum(constraintNamespace);
  values[Anum_pg_constraint_contype - 1] = CharGetDatum(constraintType);
  values[Anum_pg_constraint_condeferrable - 1] = BoolGetDatum(isDeferrable);
  values[Anum_pg_constraint_condeferred - 1] = BoolGetDatum(isDeferred);
  values[Anum_pg_constraint_conenforced - 1] = BoolGetDatum(isEnforced);
  values[Anum_pg_constraint_convalidated - 1] = BoolGetDatum(isValidated);
  values[Anum_pg_constraint_conrelid - 1] = ObjectIdGetDatum(relId);
  values[Anum_pg_constraint_contypid - 1] = ObjectIdGetDatum(domainId);
  values[Anum_pg_constraint_conindid - 1] = ObjectIdGetDatum(indexRelId);
  values[Anum_pg_constraint_conparentid - 1] = ObjectIdGetDatum(parentConstrId);
  values[Anum_pg_constraint_confrelid - 1] = ObjectIdGetDatum(foreignRelId);
  values[Anum_pg_constraint_confupdtype - 1] = CharGetDatum(foreignUpdateType);
  values[Anum_pg_constraint_confdeltype - 1] = CharGetDatum(foreignDeleteType);
  values[Anum_pg_constraint_confmatchtype - 1] = CharGetDatum(foreignMatchType);
  values[Anum_pg_constraint_conislocal - 1] = BoolGetDatum(conIsLocal);
  values[Anum_pg_constraint_coninhcount - 1] = Int16GetDatum(conInhCount);
  values[Anum_pg_constraint_connoinherit - 1] = BoolGetDatum(conNoInherit);
  values[Anum_pg_constraint_conperiod - 1] = BoolGetDatum(conPeriod);
  if (conkeyArray) {
    values[Anum_pg_constraint_conkey - 1] = conkeyArray ?? 0;
  } else {
    nulls[Anum_pg_constraint_conkey - 1] = true;
  }
  if (confkeyArray) {
    values[Anum_pg_constraint_confkey - 1] = confkeyArray ?? 0;
  } else {
    nulls[Anum_pg_constraint_confkey - 1] = true;
  }
  if (conpfeqopArray) {
    values[Anum_pg_constraint_conpfeqop - 1] = conpfeqopArray ?? 0;
  } else {
    nulls[Anum_pg_constraint_conpfeqop - 1] = true;
  }
  if (conppeqopArray) {
    values[Anum_pg_constraint_conppeqop - 1] = conppeqopArray ?? 0;
  } else {
    nulls[Anum_pg_constraint_conppeqop - 1] = true;
  }
  if (conffeqopArray) {
    values[Anum_pg_constraint_conffeqop - 1] = conffeqopArray ?? 0;
  } else {
    nulls[Anum_pg_constraint_conffeqop - 1] = true;
  }
  if (confdelsetcolsArray) {
    values[Anum_pg_constraint_confdelsetcols - 1] = confdelsetcolsArray ?? 0;
  } else {
    nulls[Anum_pg_constraint_confdelsetcols - 1] = true;
  }
  if (conexclopArray) {
    values[Anum_pg_constraint_conexclop - 1] = conexclopArray ?? 0;
  } else {
    nulls[Anum_pg_constraint_conexclop - 1] = true;
  }
  if (conBin) {
    values[Anum_pg_constraint_conbin - 1] = cstring_to_text(conBin) ?? 0;
  } else {
    nulls[Anum_pg_constraint_conbin - 1] = true;
  }
  tup = heap_form_tuple(conDesc.rd_att, values, nulls);
  CatalogTupleInsert(conDesc, tup);
  const conobject = new ObjectAddress();
  conobject.classId = 2606;
  conobject.objectId = conOid;
  conobject.objectSubId = 0;
  table_close(conDesc, RowExclusiveLock);
  // Handle set of auto dependencies
  addrs_auto = new_object_addresses();
  if (relId !== 0) {
    // Register auto dependency from constraint to owning relation, or to
    // specific column(s) if any are mentioned.
    const relobject = new ObjectAddress();
    if (constraintNTotalKeys > 0) {
      for (i = 0; i < constraintNTotalKeys; i++) {
        relobject.classId = 1259;
        relobject.objectId = relId;
        relobject.objectSubId = constraintKey[i];
        add_exact_object_address(relobject, addrs_auto);
      }
    } else {
      relobject.classId = 1259;
      relobject.objectId = relId;
      relobject.objectSubId = 0;
      add_exact_object_address(relobject, addrs_auto);
    }
  }
  if (domainId !== 0) {
    // Register auto dependency from constraint to owning domain
    const domobject = new ObjectAddress();
    domobject.classId = 1247;
    domobject.objectId = domainId;
    domobject.objectSubId = 0;
    add_exact_object_address(domobject, addrs_auto);
  }
  record_object_address_dependencies(conobject, addrs_auto, DEPENDENCY_AUTO);
  free_object_addresses(addrs_auto);
  // Handle set of normal dependencies
  addrs_normal = new_object_addresses();
  if (foreignRelId !== 0) {
    // Register normal dependency from constraint to foreign relation, or
    // to specific column(s) if any are mentioned.
    const relobject = new ObjectAddress();
    if (foreignNKeys > 0) {
      for (i = 0; i < foreignNKeys; i++) {
        relobject.classId = 1259;
        relobject.objectId = foreignRelId;
        relobject.objectSubId = foreignKey[i];
        add_exact_object_address(relobject, addrs_normal);
      }
    } else {
      relobject.classId = 1259;
      relobject.objectId = foreignRelId;
      relobject.objectSubId = 0;
      add_exact_object_address(relobject, addrs_normal);
    }
  }
  if (indexRelId !== 0 && constraintType === CONSTRAINT_FOREIGN) {
    // Register normal dependency on the unique index that supports a
    // foreign-key constraint.  (Note: for indexes associated with unique
    // or primary-key constraints, the dependency runs the other way, and
    // is not made here.)
    const relobject = new ObjectAddress();
    relobject.classId = 1259;
    relobject.objectId = indexRelId;
    relobject.objectSubId = 0;
    add_exact_object_address(relobject, addrs_normal);
  }
  if (foreignNKeys > 0) {
    // Register normal dependencies on the equality operators that support
    // a foreign-key constraint.  If the PK and FK types are the same then
    // all three operators for a column are the same; otherwise they are
    // different.
    const oprobject = new ObjectAddress();
    oprobject.classId = OperatorRelationId;
    oprobject.objectSubId = 0;
    for (i = 0; i < foreignNKeys; i++) {
      oprobject.objectId = pfEqOp[i];
      add_exact_object_address(oprobject, addrs_normal);
      if (ppEqOp[i] !== pfEqOp[i]) {
        oprobject.objectId = ppEqOp[i];
        add_exact_object_address(oprobject, addrs_normal);
      }
      if (ffEqOp[i] !== pfEqOp[i]) {
        oprobject.objectId = ffEqOp[i];
        add_exact_object_address(oprobject, addrs_normal);
      }
    }
  }
  record_object_address_dependencies(conobject, addrs_normal, DEPENDENCY_NORMAL);
  free_object_addresses(addrs_normal);
  // We don't bother to register dependencies on the exclusion operators of
  // an exclusion constraint.  We assume they are members of the opclass
  // supporting the index, so there's an indirect dependency via that. (This
  // would be pretty dicey for cross-type operators, but exclusion operators
  // can never be cross-type.)
  if (conExpr !== null) {
    // Register dependencies from constraint to objects mentioned in CHECK
    // expression.
    recordDependencyOnSingleRelExpr(conobject, conExpr, relId, DEPENDENCY_NORMAL, DEPENDENCY_NORMAL, false);
  }
  // Post creation hook for new constraint
  if (object_access_hook) {
    RunObjectPostCreateHook(2606, conOid, 0, is_internal);
  }
  return conOid;
}

/**
 * Test whether given name is currently used as a constraint name
 * for the given object (relation or domain).
 *
 * This is used to decide whether to accept a user-specified constraint name.
 * It is deliberately not the same test as ChooseConstraintName uses to decide
 * whether an auto-generated name is OK: here, we will allow it unless there
 * is an identical constraint name in use *on the same object*.
 *
 * NB: Caller should hold exclusive lock on the given object, else
 * this test can be fooled by concurrent additions.
 */
export function ConstraintNameIsUsed(conCat: ConstraintCategory, objId: Oid, conname: Ptr): boolean {
  let found: boolean = false;
  let conDesc: RelationData = null;
  let conscan: SysScanDescData = null;
  conDesc = table_open(ConstraintRelationId, AccessShareLock);
  const skey = allocArray(ScanKeyData, 3);
  ScanKeyInit(skey[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(conCat === CONSTRAINT_RELATION ? objId : InvalidOid));
  ScanKeyInit(skey[1], Anum_pg_constraint_contypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(conCat === CONSTRAINT_DOMAIN ? objId : InvalidOid));
  ScanKeyInit(skey[2], Anum_pg_constraint_conname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(conname));
  conscan = systable_beginscan(conDesc, ConstraintRelidTypidNameIndexId, true, null, 3, firstOf(skey));
  // There can be at most one matching row
  found = systable_getnext(conscan) !== null;
  systable_endscan(conscan);
  table_close(conDesc, AccessShareLock);
  return found;
}

/**
 * Does any constraint of the given name exist in the given namespace?
 *
 * This is used for code that wants to match ChooseConstraintName's rule
 * that we should avoid autogenerating duplicate constraint names within a
 * namespace.
 */
export function ConstraintNameExists(conname: Ptr, namespaceid: Oid): boolean {
  let found: boolean = false;
  let conDesc: RelationData = null;
  let conscan: SysScanDescData = null;
  conDesc = table_open(ConstraintRelationId, AccessShareLock);
  const skey = allocArray(ScanKeyData, 2);
  ScanKeyInit(skey[0], Anum_pg_constraint_conname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(conname));
  ScanKeyInit(skey[1], Anum_pg_constraint_connamespace, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(namespaceid));
  conscan = systable_beginscan(conDesc, ConstraintNameNspIndexId, true, null, 2, firstOf(skey));
  found = systable_getnext(conscan) !== null;
  systable_endscan(conscan);
  table_close(conDesc, AccessShareLock);
  return found;
}

/**
 * Select a nonconflicting name for a new constraint.
 *
 * The objective here is to choose a name that is unique within the
 * specified namespace.  Postgres does not require this, but the SQL
 * spec does, and some apps depend on it.  Therefore we avoid choosing
 * default names that so conflict.
 *
 * name1, name2, and label are used the same way as for makeObjectName(),
 * except that the label can't be NULL; digits will be appended to the label
 * if needed to create a name that is unique within the specified namespace.
 * If the given label is empty, we only consider names that include at least
 * one added digit.
 *
 * 'others' can be a list of string names already chosen within the current
 * command (but not yet reflected into the catalogs); we will not choose
 * a duplicate of one of these either.
 *
 * Note: it is theoretically possible to get a collision anyway, if someone
 * else chooses the same name concurrently.  This is fairly unlikely to be
 * a problem in practice, especially if one is holding an exclusive lock on
 * the relation identified by name1.
 *
 * Returns a palloc'd string.
 */
export function ChooseConstraintName(name1: Ptr, name2: Ptr, label: Ptr, namespaceid: Oid, others: List): Ptr {
  let pass: number = 0;
  let conname: Ptr = null;
  let conDesc: RelationData = null;
  let conscan: SysScanDescData = null;
  let found: boolean = false;
  let l: ListCell = null;
  conDesc = table_open(ConstraintRelationId, AccessShareLock);
  const modlabel = newBytes(64);
  // try the unmodified label first, unless it's empty
  if (label.$m.i8[label.$o] !== 0 /* \x0 */) {
    strlcpy(modlabel, label, 64);
  } else {
    pg_snprintf(modlabel, 64, "%s%d", label, ++pass);
  }
  const skey = allocArray(ScanKeyData, 2);
  for (;;) {
    conname = makeObjectName(name1, name2, modlabel);
    found = false;
    for (let l__state = { l: others, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      if (strcmp(l.ptr_value, conname) === 0) {
        found = true;
        break;
      }
    }
    if (!found) {
      ScanKeyInit(skey[0], Anum_pg_constraint_conname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(conname));
      ScanKeyInit(skey[1], Anum_pg_constraint_connamespace, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(namespaceid));
      conscan = systable_beginscan(conDesc, ConstraintNameNspIndexId, true, null, 2, firstOf(skey));
      found = systable_getnext(conscan) !== null;
      systable_endscan(conscan);
    }
    if (!found) {
      break;
    }
    // found a conflict, so try a new name component
    pfree(conname);
    pg_snprintf(modlabel, 64, "%s%d", label, ++pass);
  }
  table_close(conDesc, AccessShareLock);
  return conname;
}

/**
 * Find and return a copy of the pg_constraint tuple that implements a
 * (possibly not valid) not-null constraint for the given column of the
 * given relation.  If no such constraint exists, return NULL.
 *
 * XXX This would be easier if we had pg_attribute.notnullconstr with the OID
 * of the constraint that implements the not-null constraint for that column.
 * I'm not sure it's worth the catalog bloat and de-normalization, however.
 */
export function findNotNullConstraintAttnum(relid: Oid, attnum: AttrNumber): HeapTupleData {
  let pg_constraint: RelationData = null;
  let conTup: HeapTupleData = null;
  let retval: HeapTupleData = null;
  let scan: SysScanDescData = null;
  pg_constraint = table_open(ConstraintRelationId, AccessShareLock);
  const key = new ScanKeyData();
  ScanKeyInit(key, Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  scan = systable_beginscan(pg_constraint, ConstraintRelidTypidNameIndexId, true, null, 1, key);
  while ((conTup = systable_getnext(scan)) !== null) {
    const con: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(conTup));
    let conkey: AttrNumber = 0;
    // We're looking for a NOTNULL constraint with the column we're
    // looking for as the sole element in conkey.
    if (con.contype !== CONSTRAINT_NOTNULL) {
      continue;
    }
    conkey = extractNotNullColumn(conTup);
    if (conkey !== attnum) {
      continue;
    }
    // Found it
    retval = heap_copytuple(conTup);
    break;
  }
  systable_endscan(scan);
  table_close(pg_constraint, AccessShareLock);
  return retval;
}

/**
 * Find and return a copy of the pg_constraint tuple that implements a
 * (possibly not valid) not-null constraint for the given column of the
 * given relation.
 * If no such column or no such constraint exists, return NULL.
 */
export function findNotNullConstraint(relid: Oid, colname: Ptr): HeapTupleData {
  let attnum: AttrNumber = 0;
  attnum = get_attnum(relid, colname);
  if (attnum <= InvalidAttrNumber) {
    return null;
  }
  return findNotNullConstraintAttnum(relid, attnum);
}

/**
 * Find and return the pg_constraint tuple that implements a validated
 * not-null constraint for the given domain.
 */
export function findDomainNotNullConstraint(typid: Oid): HeapTupleData {
  let pg_constraint: RelationData = null;
  let conTup: HeapTupleData = null;
  let retval: HeapTupleData = null;
  let scan: SysScanDescData = null;
  pg_constraint = table_open(ConstraintRelationId, AccessShareLock);
  const key = new ScanKeyData();
  ScanKeyInit(key, Anum_pg_constraint_contypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(typid));
  scan = systable_beginscan(pg_constraint, ConstraintRelidTypidNameIndexId, true, null, 1, key);
  while ((conTup = systable_getnext(scan)) !== null) {
    const con: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(conTup));
    // We're looking for a NOTNULL constraint that's marked validated.
    if (con.contype !== CONSTRAINT_NOTNULL) {
      continue;
    }
    if (!con.convalidated) {
      continue;
    }
    // Found it
    retval = heap_copytuple(conTup);
    break;
  }
  systable_endscan(scan);
  table_close(pg_constraint, AccessShareLock);
  return retval;
}

/**
 * Given a pg_constraint tuple for a not-null constraint, return the column
 * number it is for.
 */
export function extractNotNullColumn(constrTup: HeapTupleData): AttrNumber {
  let adatum: Datum = 0;
  let arr: ArrayType = null;
  // only tuples for not-null constraints should be given
  adatum = SysCacheGetAttrNotNull(CONSTROID, constrTup, Anum_pg_constraint_conkey);
  arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(adatum))); // ensure not toasted
  if (arr.ndim !== 1 || arr.dataoffset !== 0 || arr.elemtype !== INT2OID || readI32(arr.$add(ArrayType.$size)) !== 1) {
    throw elog(21, $c, 720, 'extractNotNullColumn')("conkey is not a 1-D smallint array");
  }
  // We leak the detoasted datum, but we don't care
  return readI16(arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)));
}

/**
 * AdjustNotNullInheritance
 *   Adjust inheritance status for a single not-null constraint
 *
 * If no not-null constraint is found for the column, return false.
 * Caller can create one.
 *
 * If a constraint exists but the connoinherit flag is not what the caller
 * wants, throw an error about the incompatibility.  If the desired
 * constraint is valid but the existing constraint is not valid, also
 * throw an error about that (the opposite case is acceptable).  If
 * the proposed constraint has a different name, also throw an error.
 *
 * If everything checks out, we adjust conislocal/coninhcount and return
 * true.  If is_local is true we flip conislocal true, or do nothing if
 * it's already true; otherwise we increment coninhcount by 1.
 */
export function AdjustNotNullInheritance(relid: Oid, attnum: AttrNumber, new_conname: Ptr, is_local: boolean, is_no_inherit: boolean, is_notvalid: boolean): boolean {
  let $n: number;
  let tup: HeapTupleData = null;
  tup = findNotNullConstraintAttnum(relid, attnum);
  if (tup !== null) {
    let pg_constraint: RelationData = null;
    let conform: FormData_pg_constraint = null;
    let changed: boolean = false;
    pg_constraint = table_open(ConstraintRelationId, RowExclusiveLock);
    conform = FormData_pg_constraint.of(GETSTRUCT(tup));
    // If the NO INHERIT flag we're asked for doesn't match what the
    // existing constraint has, throw an error.
    if (is_no_inherit !== conform.connoinherit) {
      throw ereport(21, $c, 765, 'AdjustNotNullInheritance')(errcode(325), errmsg("cannot change NO INHERIT status of NOT NULL constraint \"%s\" on relation \"%s\"", conform.conname.data, get_rel_name(relid)), errhint("You might need to make the existing constraint inheritable using %s.", "ALTER TABLE ... ALTER CONSTRAINT ... INHERIT"));
    }
    // Throw an error if the existing constraint is NOT VALID and caller
    // wants a valid one.
    if (!is_notvalid && !conform.convalidated) {
      throw ereport(21, $c, 777, 'AdjustNotNullInheritance')(errcode(325), errmsg("incompatible NOT VALID constraint \"%s\" on relation \"%s\"", conform.conname.data, get_rel_name(relid)), errhint("You might need to validate it using %s.", "ALTER TABLE ... VALIDATE CONSTRAINT"));
    }
    // If, for a new constraint that is being defined locally (i.e., not
    // being passed down via inheritance), a name was specified, then
    // verify that the existing constraint has the same name.  Otherwise
    // throw an error.  Names of inherited constraints are ignored because
    // they are not directly user-specified, so matching is not important.
    if (is_local && new_conname !== null && strcmp(new_conname, conform.conname.data) !== 0) {
      throw ereport(21, $c, 793, 'AdjustNotNullInheritance')(errcode(325), errmsg("cannot create not-null constraint \"%s\" on column \"%s\" of table \"%s\"", new_conname, get_attname(relid, attnum, false), get_rel_name(relid)), errdetail("A not-null constraint named \"%s\" already exists for this column.", conform.conname.data));
    }
    if (!is_local) {
      if (($n = conform.coninhcount + 1) !== (conform.coninhcount = toInt16($n))) {
        throw ereport(21, $c, 804, 'AdjustNotNullInheritance')(errcode(261), errmsg("too many inheritance parents"));
      }
      changed = true;
    } else if (!conform.conislocal) {
      conform.conislocal = true;
      changed = true;
    }
    if (changed) {
      CatalogTupleUpdate(pg_constraint, tup.t_self, tup);
    }
    table_close(pg_constraint, RowExclusiveLock);
    return true;
  }
  return false;
}

/**
 * RelationGetNotNullConstraints
 *   Return the list of not-null constraints for the given rel
 *
 * Caller can request cooked constraints, or raw.
 *
 * This is seldom needed, so we just scan pg_constraint each time.
 *
 * 'include_noinh' determines whether to include NO INHERIT constraints or not.
 */
export function RelationGetNotNullConstraints(relid: Oid, cooked: boolean, include_noinh: boolean): List {
  let notnulls: List = null;
  let constrRel: RelationData = null;
  let htup: HeapTupleData = null;
  let conscan: SysScanDescData = null;
  constrRel = table_open(ConstraintRelationId, AccessShareLock);
  const skey = new ScanKeyData();
  ScanKeyInit(skey, Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  conscan = systable_beginscan(constrRel, ConstraintRelidTypidNameIndexId, true, null, 1, skey);
  while ((htup = systable_getnext(conscan)) !== null) {
    const conForm: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(htup));
    let colnum: AttrNumber = 0;
    if (conForm.contype !== CONSTRAINT_NOTNULL) {
      continue;
    }
    if (conForm.connoinherit && !include_noinh) {
      continue;
    }
    colnum = extractNotNullColumn(htup);
    if (cooked) {
      let cooked: CookedConstraint = null;
      cooked = new CookedConstraint();
      cooked.contype = CONSTR_NOTNULL;
      cooked.conoid = conForm.oid;
      cooked.name = pstrdup(conForm.conname.data);
      cooked.attnum = colnum;
      cooked.expr = null;
      cooked.is_enforced = true;
      cooked.skip_validation = !conForm.convalidated;
      cooked.is_local = true;
      cooked.inhcount = 0;
      cooked.is_no_inherit = conForm.connoinherit;
      notnulls = lappend(notnulls, cooked);
    } else {
      let constr: Constraint = null;
      constr = makeNode(Constraint, T_Constraint);
      constr.contype = CONSTR_NOTNULL;
      constr.conname = pstrdup(conForm.conname.data);
      constr.deferrable = false;
      constr.initdeferred = false;
      constr.location = -1;
      constr.keys = list_make1_impl(T_List, list_make_ptr_cell(makeString(get_attname(relid, colnum, false))));
      constr.is_enforced = true;
      constr.skip_validation = !conForm.convalidated;
      constr.initially_valid = true;
      constr.is_no_inherit = conForm.connoinherit;
      notnulls = lappend(notnulls, constr);
    }
  }
  systable_endscan(conscan);
  table_close(constrRel, AccessShareLock);
  return notnulls;
}

/** Delete a single constraint record. */
export function RemoveConstraintById(conId: Oid): void {
  let conDesc: RelationData = null;
  let tup: HeapTupleData = null;
  let con: FormData_pg_constraint = null;
  conDesc = table_open(ConstraintRelationId, RowExclusiveLock);
  tup = SearchSysCache1(CONSTROID, ObjectIdGetDatum(conId));
  if (tup === null) { // should not happen
    throw elog(21, $c, 925, 'RemoveConstraintById')("cache lookup failed for constraint %u", conId);
  }
  con = FormData_pg_constraint.of(GETSTRUCT(tup));
  // Special processing depending on what the constraint is for.
  if (con.conrelid !== 0) {
    let rel: RelationData = null;
    // If the constraint is for a relation, open and exclusive-lock the
    // relation it's for.
    rel = table_open(con.conrelid, AccessExclusiveLock);
    // We need to update the relchecks count if it is a check constraint
    // being dropped.  This update will force backends to rebuild relcache
    // entries when we commit.
    if (con.contype === CONSTRAINT_CHECK) {
      let pgrel: RelationData = null;
      let relTup: HeapTupleData = null;
      let classForm: FormData_pg_class = null;
      pgrel = table_open(RelationRelationId, RowExclusiveLock);
      relTup = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(con.conrelid), 0, 0, 0);
      if (relTup === null) {
        throw elog(21, $c, 956, 'RemoveConstraintById')("cache lookup failed for relation %u", con.conrelid);
      }
      classForm = FormData_pg_class.of(GETSTRUCT(relTup));
      if (classForm.relchecks > 0) {
        classForm.relchecks--;
      } else {
        // should not happen
        elog(19, $c, 964, 'RemoveConstraintById')?.("relation \"%s\" has relchecks = %d", rel.rd_rel.relname.data, classForm.relchecks);
      }
      CatalogTupleUpdate(pgrel, relTup.t_self, relTup);
      heap_freetuple(relTup);
      table_close(pgrel, RowExclusiveLock);
    }
    // Keep lock on constraint's rel until end of xact
    table_close(rel, NoLock);
  } else if (con.contypid !== 0) {
    // XXX for now, do nothing special when dropping a domain constraint
    //
    // Probably there should be some form of locking on the domain type,
    // but we have no such concept at the moment.
  } else {
    throw elog(21, $c, 987, 'RemoveConstraintById')("constraint %u is not of a known type", conId);
  }
  // Fry the constraint itself
  CatalogTupleDelete(conDesc, tup.t_self);
  // Clean up
  ReleaseSysCache(tup);
  table_close(conDesc, RowExclusiveLock);
}

/**
 * RenameConstraintById
 *   Rename a constraint.
 *
 * Note: this isn't intended to be a user-exposed function; it doesn't check
 * permissions etc.  Currently this is only invoked when renaming an index
 * that is associated with a constraint, but it's made a little more general
 * than that with the expectation of someday having ALTER TABLE RENAME
 * CONSTRAINT.
 */
export function RenameConstraintById(conId: Oid, newname: Ptr): void {
  let conDesc: RelationData = null;
  let tuple: HeapTupleData = null;
  let con: FormData_pg_constraint = null;
  conDesc = table_open(ConstraintRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopy(CONSTROID, ObjectIdGetDatum(conId), 0, 0, 0);
  if (tuple === null) {
    throw elog(21, $c, 1018, 'RenameConstraintById')("cache lookup failed for constraint %u", conId);
  }
  con = FormData_pg_constraint.of(GETSTRUCT(tuple));
  // For user-friendliness, check whether the name is already in use.
  if (con.conrelid !== 0 && ConstraintNameIsUsed(CONSTRAINT_RELATION, con.conrelid, newname)) {
    throw ereport(21, $c, 1028, 'RenameConstraintById')(errcode(290948), errmsg("constraint \"%s\" for relation \"%s\" already exists", newname, get_rel_name(con.conrelid)));
  }
  if (con.contypid !== 0 && ConstraintNameIsUsed(CONSTRAINT_DOMAIN, con.contypid, newname)) {
    throw ereport(21, $c, 1036, 'RenameConstraintById')(errcode(290948), errmsg("constraint \"%s\" for domain %s already exists", newname, format_type_be(con.contypid)));
  }
  // OK, do the rename --- tuple is a copy, so OK to scribble on it
  namestrcpy(con.conname, newname);
  CatalogTupleUpdate(conDesc, tuple.t_self, tuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(2606, conId, 0, 0, false);
  }
  heap_freetuple(tuple);
  table_close(conDesc, RowExclusiveLock);
}

/**
 * AlterConstraintNamespaces
 *   Find any constraints belonging to the specified object,
 *   and move them to the specified new namespace.
 *
 * isType indicates whether the owning object is a type or a relation.
 */
export function AlterConstraintNamespaces(ownerId: Oid, oldNspId: Oid, newNspId: Oid, isType: boolean, objsMoved: ObjectAddresses): void {
  let conRel: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  conRel = table_open(ConstraintRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 2);
  ScanKeyInit(key[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(isType ? InvalidOid : ownerId));
  ScanKeyInit(key[1], Anum_pg_constraint_contypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(isType ? ownerId : InvalidOid));
  scan = systable_beginscan(conRel, ConstraintRelidTypidNameIndexId, true, null, 2, firstOf(key));
  while ((tup = systable_getnext(scan)) !== null) {
    let conform: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tup));
    const thisobj = new ObjectAddress();
    thisobj.classId = 2606;
    thisobj.objectId = conform.oid;
    thisobj.objectSubId = 0;
    if (object_address_present(thisobj, objsMoved)) {
      continue;
    }
    // Don't update if the object is already part of the namespace
    if (conform.connamespace === oldNspId && oldNspId !== newNspId) {
      tup = heap_copytuple(tup);
      conform = FormData_pg_constraint.of(GETSTRUCT(tup));
      conform.connamespace = newNspId;
      CatalogTupleUpdate(conRel, tup.t_self, tup);
      // Note: currently, the constraint will not have its own
      // dependency on the namespace, so we don't need to do
      // changeDependencyFor().
    }
    if (object_access_hook) {
      RunObjectPostAlterHook(2606, thisobj.objectId, 0, 0, false);
    }
    add_exact_object_address(thisobj, objsMoved);
  }
  systable_endscan(scan);
  table_close(conRel, RowExclusiveLock);
}

/**
 * ConstraintSetParentConstraint
 *   Set a partition's constraint as child of its parent constraint,
 *   or remove the linkage if parentConstrId is InvalidOid.
 *
 * This updates the constraint's pg_constraint row to show it as inherited, and
 * adds PARTITION dependencies to prevent the constraint from being deleted
 * on its own.  Alternatively, reverse that.
 */
export function ConstraintSetParentConstraint(childConstrId: Oid, parentConstrId: Oid, childTableId: Oid): void {
  let $n: number;
  let constrRel: RelationData = null;
  let constrForm: FormData_pg_constraint = null;
  let tuple: HeapTupleData = null;
  let newtup: HeapTupleData = null;
  constrRel = table_open(ConstraintRelationId, RowExclusiveLock);
  tuple = SearchSysCache1(CONSTROID, ObjectIdGetDatum(childConstrId));
  if (tuple === null) {
    throw elog(21, $c, 1143, 'ConstraintSetParentConstraint')("cache lookup failed for constraint %u", childConstrId);
  }
  newtup = heap_copytuple(tuple);
  constrForm = FormData_pg_constraint.of(GETSTRUCT(newtup));
  if (parentConstrId !== 0) {
    // don't allow setting parent for a constraint that already has one
    if (constrForm.conparentid !== InvalidOid) {
      throw elog(21, $c, 1151, 'ConstraintSetParentConstraint')("constraint %u already has a parent constraint", childConstrId);
    }
    constrForm.conislocal = false;
    if (($n = constrForm.coninhcount + 1) !== (constrForm.coninhcount = toInt16($n))) {
      throw ereport(21, $c, 1157, 'ConstraintSetParentConstraint')(errcode(261), errmsg("too many inheritance parents"));
    }
    constrForm.conparentid = parentConstrId;
    CatalogTupleUpdate(constrRel, tuple.t_self, newtup);
    const depender = new ObjectAddress();
    depender.classId = 2606;
    depender.objectId = childConstrId;
    depender.objectSubId = 0;
    const referenced = new ObjectAddress();
    referenced.classId = 2606;
    referenced.objectId = parentConstrId;
    referenced.objectSubId = 0;
    recordDependencyOn(depender, referenced, DEPENDENCY_PARTITION_PRI);
    referenced.classId = 1259;
    referenced.objectId = childTableId;
    referenced.objectSubId = 0;
    recordDependencyOn(depender, referenced, DEPENDENCY_PARTITION_SEC);
  } else {
    constrForm.coninhcount--;
    constrForm.conislocal = true;
    constrForm.conparentid = InvalidOid;
    // Make sure there's no further inheritance.
    CatalogTupleUpdate(constrRel, tuple.t_self, newtup);
    deleteDependencyRecordsForClass(ConstraintRelationId, childConstrId, ConstraintRelationId, DEPENDENCY_PARTITION_PRI);
    deleteDependencyRecordsForClass(ConstraintRelationId, childConstrId, RelationRelationId, DEPENDENCY_PARTITION_SEC);
  }
  ReleaseSysCache(tuple);
  table_close(constrRel, RowExclusiveLock);
}

/**
 * get_relation_constraint_oid
 *   Find a constraint on the specified relation with the specified name.
 *   Returns constraint's OID.
 */
export function get_relation_constraint_oid(relid: Oid, conname: Ptr, missing_ok: boolean): Oid {
  let pg_constraint: RelationData = null;
  let tuple: HeapTupleData = null;
  let scan: SysScanDescData = null;
  let conOid: Oid = InvalidOid;
  pg_constraint = table_open(ConstraintRelationId, AccessShareLock);
  const skey = allocArray(ScanKeyData, 3);
  ScanKeyInit(skey[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  ScanKeyInit(skey[1], Anum_pg_constraint_contypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(InvalidOid));
  ScanKeyInit(skey[2], Anum_pg_constraint_conname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(conname));
  scan = systable_beginscan(pg_constraint, ConstraintRelidTypidNameIndexId, true, null, 3, firstOf(skey));
  // There can be at most one matching row
  if ((tuple = systable_getnext(scan)) !== null) {
    conOid = FormData_pg_constraint.of(GETSTRUCT(tuple)).oid;
  }
  systable_endscan(scan);
  // If no such constraint exists, complain
  if (conOid === 0 && !missing_ok) {
    throw ereport(21, $c, 1237, 'get_relation_constraint_oid')(errcode(67137668), errmsg("constraint \"%s\" for table \"%s\" does not exist", conname, get_rel_name(relid)));
  }
  table_close(pg_constraint, AccessShareLock);
  return conOid;
}

/**
 * get_relation_constraint_attnos
 *   Find a constraint on the specified relation with the specified name
 *   and return the constrained columns.
 *
 * Returns a Bitmapset of the column attnos of the constrained columns, with
 * attnos being offset by FirstLowInvalidHeapAttributeNumber so that system
 * columns can be represented.
 *
 * *constraintOid is set to the OID of the constraint, or InvalidOid on
 * failure.
 */
export function get_relation_constraint_attnos(relid: Oid, conname: Ptr, missing_ok: boolean, constraintOid: Arr<Oid>): Bitmapset {
  let conattnos: Bitmapset = null;
  let pg_constraint: RelationData = null;
  let tuple: HeapTupleData = null;
  let scan: SysScanDescData = null;
  // Set *constraintOid, to avoid complaints about uninitialized vars
  constraintOid[0] = InvalidOid;
  pg_constraint = table_open(ConstraintRelationId, AccessShareLock);
  const skey = allocArray(ScanKeyData, 3);
  ScanKeyInit(skey[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  ScanKeyInit(skey[1], Anum_pg_constraint_contypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(InvalidOid));
  ScanKeyInit(skey[2], Anum_pg_constraint_conname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(conname));
  scan = systable_beginscan(pg_constraint, ConstraintRelidTypidNameIndexId, true, null, 3, firstOf(skey));
  // There can be at most one matching row
  if ((tuple = systable_getnext(scan)) !== null) {
    let adatum: Datum = 0;
    const isNull = [false];
    constraintOid[0] = FormData_pg_constraint.of(GETSTRUCT(tuple)).oid;
    // Extract the conkey array, ie, attnums of constrained columns
    adatum = heap_getattr(tuple, Anum_pg_constraint_conkey, pg_constraint.rd_att, isNull);
    if (!isNull[0]) {
      let arr: ArrayType = null;
      let numcols: number = 0;
      let attnums: Arr<number> = null;
      let i: number = 0;
      arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(adatum))); // ensure not toasted
      numcols = readI32(arr.$add(ArrayType.$size));
      if (arr.ndim !== 1 || numcols < 0 || arr.dataoffset !== 0 || arr.elemtype !== INT2OID) {
        throw elog(21, $c, 1314, 'get_relation_constraint_attnos')("conkey is not a 1-D smallint array");
      }
      attnums = arrAt(arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "i16");
      // Construct the result value
      for (i = 0; i < numcols; i++) {
        conattnos = bms_add_member(conattnos, attnums[i] - FirstLowInvalidHeapAttributeNumber);
      }
    }
  }
  systable_endscan(scan);
  // If no such constraint exists, complain
  if (constraintOid[0] === 0 && !missing_ok) {
    throw ereport(21, $c, 1330, 'get_relation_constraint_attnos')(errcode(67137668), errmsg("constraint \"%s\" for table \"%s\" does not exist", conname, get_rel_name(relid)));
  }
  table_close(pg_constraint, AccessShareLock);
  return conattnos;
}

/**
 * Return the OID of the constraint enforced by the given index in the
 * given relation; or InvalidOid if no such index is cataloged.
 *
 * Much like get_constraint_index, this function is concerned only with the
 * one constraint that "owns" the given index.  Therefore, constraints of
 * types other than unique, primary-key, and exclusion are ignored.
 */
export function get_relation_idx_constraint_oid(relationId: Oid, indexId: Oid): Oid {
  let pg_constraint: RelationData = null;
  let scan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  let constraintId: Oid = InvalidOid;
  pg_constraint = table_open(ConstraintRelationId, AccessShareLock);
  const key = new ScanKeyData();
  ScanKeyInit(key, Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relationId));
  scan = systable_beginscan(pg_constraint, ConstraintRelidTypidNameIndexId, true, null, 1, key);
  while ((tuple = systable_getnext(scan)) !== null) {
    let constrForm: FormData_pg_constraint = null;
    constrForm = FormData_pg_constraint.of(GETSTRUCT(tuple));
    // See above
    if (constrForm.contype !== CONSTRAINT_PRIMARY && constrForm.contype !== CONSTRAINT_UNIQUE && constrForm.contype !== CONSTRAINT_EXCLUSION) {
      continue;
    }
    if (constrForm.conindid === indexId) {
      constraintId = constrForm.oid;
      break;
    }
  }
  systable_endscan(scan);
  table_close(pg_constraint, AccessShareLock);
  return constraintId;
}

/**
 * get_domain_constraint_oid
 *   Find a constraint on the specified domain with the specified name.
 *   Returns constraint's OID.
 */
export function get_domain_constraint_oid(typid: Oid, conname: Ptr, missing_ok: boolean): Oid {
  let pg_constraint: RelationData = null;
  let tuple: HeapTupleData = null;
  let scan: SysScanDescData = null;
  let conOid: Oid = InvalidOid;
  pg_constraint = table_open(ConstraintRelationId, AccessShareLock);
  const skey = allocArray(ScanKeyData, 3);
  ScanKeyInit(skey[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(InvalidOid));
  ScanKeyInit(skey[1], Anum_pg_constraint_contypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(typid));
  ScanKeyInit(skey[2], Anum_pg_constraint_conname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(conname));
  scan = systable_beginscan(pg_constraint, ConstraintRelidTypidNameIndexId, true, null, 3, firstOf(skey));
  // There can be at most one matching row
  if ((tuple = systable_getnext(scan)) !== null) {
    conOid = FormData_pg_constraint.of(GETSTRUCT(tuple)).oid;
  }
  systable_endscan(scan);
  // If no such constraint exists, complain
  if (conOid === 0 && !missing_ok) {
    throw ereport(21, $c, 1430, 'get_domain_constraint_oid')(errcode(67137668), errmsg("constraint \"%s\" for domain %s does not exist", conname, format_type_be(typid)));
  }
  table_close(pg_constraint, AccessShareLock);
  return conOid;
}

/**
 * get_primary_key_attnos
 *   Identify the columns in a relation's primary key, if any.
 *
 * Returns a Bitmapset of the column attnos of the primary key's columns,
 * with attnos being offset by FirstLowInvalidHeapAttributeNumber so that
 * system columns can be represented.
 *
 * If there is no primary key, return NULL.  We also return NULL if the pkey
 * constraint is deferrable and deferrableOk is false.
 *
 * *constraintOid is set to the OID of the pkey constraint, or InvalidOid
 * on failure.
 */
export function get_primary_key_attnos(relid: Oid, deferrableOk: boolean, constraintOid: Arr<Oid>): Bitmapset {
  let pkattnos: Bitmapset = null;
  let pg_constraint: RelationData = null;
  let tuple: HeapTupleData = null;
  let scan: SysScanDescData = null;
  // Set *constraintOid, to avoid complaints about uninitialized vars
  constraintOid[0] = InvalidOid;
  // Scan pg_constraint for constraints of the target rel
  pg_constraint = table_open(ConstraintRelationId, AccessShareLock);
  const skey = allocArray(ScanKeyData, 1);
  ScanKeyInit(skey[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  scan = systable_beginscan(pg_constraint, ConstraintRelidTypidNameIndexId, true, null, 1, firstOf(skey));
  while ((tuple = systable_getnext(scan)) !== null) {
    const con: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tuple));
    let adatum: Datum = 0;
    const isNull = [false];
    let arr: ArrayType = null;
    let attnums: Arr<number> = null;
    let numkeys: number = 0;
    let i: number = 0;
    // Skip constraints that are not PRIMARY KEYs
    if (con.contype !== CONSTRAINT_PRIMARY) {
      continue;
    }
    // If the primary key is deferrable, but we've been instructed to
    // ignore deferrable constraints, then we might as well give up
    // searching, since there can only be a single primary key on a table.
    if (con.condeferrable && !deferrableOk) {
      break;
    }
    // Extract the conkey array, ie, attnums of PK's columns
    adatum = heap_getattr(tuple, Anum_pg_constraint_conkey, pg_constraint.rd_att, isNull);
    if (isNull[0]) {
      throw elog(21, $c, 1503, 'get_primary_key_attnos')("null conkey for constraint %u", FormData_pg_constraint.of(GETSTRUCT(tuple)).oid);
    }
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(adatum))); // ensure not toasted
    numkeys = readI32(arr.$add(ArrayType.$size));
    if (arr.ndim !== 1 || numkeys < 0 || arr.dataoffset !== 0 || arr.elemtype !== INT2OID) {
      throw elog(21, $c, 1511, 'get_primary_key_attnos')("conkey is not a 1-D smallint array");
    }
    attnums = arrAt(arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "i16");
    // Construct the result value
    for (i = 0; i < numkeys; i++) {
      pkattnos = bms_add_member(pkattnos, attnums[i] - FirstLowInvalidHeapAttributeNumber);
    }
    constraintOid[0] = FormData_pg_constraint.of(GETSTRUCT(tuple)).oid;
    // No need to search further
    break;
  }
  systable_endscan(scan);
  table_close(pg_constraint, AccessShareLock);
  return pkattnos;
}

/**
 * Extract data from the pg_constraint tuple of a foreign-key constraint.
 *
 * All arguments save the first are output arguments.  All output arguments
 * other than numfks, conkey and confkey can be passed as NULL if caller
 * doesn't need them.
 */
export function DeconstructFkConstraintRow(tuple: HeapTupleData, numfks: Arr<number>, conkey: Arr<AttrNumber>, confkey: Arr<AttrNumber>, pf_eq_oprs: Arr<Oid>, pp_eq_oprs: Arr<Oid>, ff_eq_oprs: Arr<Oid>, num_fk_del_set_cols: Arr<number>, fk_del_set_cols: Arr<AttrNumber>): void {
  let adatum: Datum = 0;
  const isNull = [false];
  let arr: ArrayType = null;
  let numkeys: number = 0;
  // We expect the arrays to be 1-D arrays of the right types; verify that.
  // We don't need to use deconstruct_array() since the array data is just
  // going to look like a C array of values.
  adatum = SysCacheGetAttrNotNull(CONSTROID, tuple, Anum_pg_constraint_conkey);
  arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(adatum))); // ensure not toasted
  if (arr.ndim !== 1 || arr.dataoffset !== 0 || arr.elemtype !== INT2OID) {
    throw elog(21, $c, 1562, 'DeconstructFkConstraintRow')("conkey is not a 1-D smallint array");
  }
  numkeys = readI32(arr.$add(ArrayType.$size));
  if (numkeys <= 0 || numkeys > INDEX_MAX_KEYS) {
    throw elog(21, $c, 1565, 'DeconstructFkConstraintRow')("foreign key constraint cannot have %d columns", numkeys);
  }
  copyAs(conkey, "i16", arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "mem", numkeys * 2);
  if (!samePtr(arr, ArrayType.of(DatumGetPointer(adatum)))) {
    pfree(arr); // free de-toasted copy, if any
  }
  adatum = SysCacheGetAttrNotNull(CONSTROID, tuple, Anum_pg_constraint_confkey);
  arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(adatum))); // ensure not toasted
  if (arr.ndim !== 1 || readI32(arr.$add(ArrayType.$size)) !== numkeys || arr.dataoffset !== 0 || arr.elemtype !== INT2OID) {
    throw elog(21, $c, 1577, 'DeconstructFkConstraintRow')("confkey is not a 1-D smallint array");
  }
  copyAs(confkey, "i16", arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "mem", numkeys * 2);
  if (!samePtr(arr, ArrayType.of(DatumGetPointer(adatum)))) {
    pfree(arr); // free de-toasted copy, if any
  }
  if (pf_eq_oprs) {
    adatum = SysCacheGetAttrNotNull(CONSTROID, tuple, Anum_pg_constraint_conpfeqop);
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(adatum))); // ensure not toasted
    // see TryReuseForeignKey if you change the test below
    if (arr.ndim !== 1 || readI32(arr.$add(ArrayType.$size)) !== numkeys || arr.dataoffset !== 0 || arr.elemtype !== OIDOID) {
      throw elog(21, $c, 1592, 'DeconstructFkConstraintRow')("conpfeqop is not a 1-D Oid array");
    }
    copyAs(pf_eq_oprs, "u32", arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "mem", numkeys * 4);
    if (!samePtr(arr, ArrayType.of(DatumGetPointer(adatum)))) {
      pfree(arr); // free de-toasted copy, if any
    }
  }
  if (pp_eq_oprs) {
    adatum = SysCacheGetAttrNotNull(CONSTROID, tuple, Anum_pg_constraint_conppeqop);
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(adatum))); // ensure not toasted
    if (arr.ndim !== 1 || readI32(arr.$add(ArrayType.$size)) !== numkeys || arr.dataoffset !== 0 || arr.elemtype !== OIDOID) {
      throw elog(21, $c, 1607, 'DeconstructFkConstraintRow')("conppeqop is not a 1-D Oid array");
    }
    copyAs(pp_eq_oprs, "u32", arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "mem", numkeys * 4);
    if (!samePtr(arr, ArrayType.of(DatumGetPointer(adatum)))) {
      pfree(arr); // free de-toasted copy, if any
    }
  }
  if (ff_eq_oprs) {
    adatum = SysCacheGetAttrNotNull(CONSTROID, tuple, Anum_pg_constraint_conffeqop);
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(adatum))); // ensure not toasted
    if (arr.ndim !== 1 || readI32(arr.$add(ArrayType.$size)) !== numkeys || arr.dataoffset !== 0 || arr.elemtype !== OIDOID) {
      throw elog(21, $c, 1622, 'DeconstructFkConstraintRow')("conffeqop is not a 1-D Oid array");
    }
    copyAs(ff_eq_oprs, "u32", arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "mem", numkeys * 4);
    if (!samePtr(arr, ArrayType.of(DatumGetPointer(adatum)))) {
      pfree(arr); // free de-toasted copy, if any
    }
  }
  if (fk_del_set_cols) {
    adatum = SysCacheGetAttr(CONSTROID, tuple, Anum_pg_constraint_confdelsetcols, isNull);
    if (isNull[0]) {
      num_fk_del_set_cols[0] = 0;
    } else {
      let num_delete_cols: number = 0;
      arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(adatum))); // ensure not toasted
      if (arr.ndim !== 1 || arr.dataoffset !== 0 || arr.elemtype !== INT2OID) {
        throw elog(21, $c, 1644, 'DeconstructFkConstraintRow')("confdelsetcols is not a 1-D smallint array");
      }
      num_delete_cols = readI32(arr.$add(ArrayType.$size));
      copyAs(fk_del_set_cols, "i16", arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "mem", num_delete_cols * 2);
      if (!samePtr(arr, ArrayType.of(DatumGetPointer(adatum)))) {
        pfree(arr); // free de-toasted copy, if any
      }
      num_fk_del_set_cols[0] = num_delete_cols;
    }
  }
  numfks[0] = numkeys;
}

/**
 * FindFKPeriodOpers -
 *
 * Looks up the operator oids used for the PERIOD part of a temporal foreign key.
 * The opclass should be the opclass of that PERIOD element.
 * Everything else is an output: containedbyoperoid is the ContainedBy operator for
 * types matching the PERIOD element.
 * aggedcontainedbyoperoid is also a ContainedBy operator,
 * but one whose rhs is a multirange.
 * That way foreign keys can compare fkattr <@ range_agg(pkattr).
 * intersectoperoid is used by NO ACTION constraints to trim the range being considered
 * to just what was updated/deleted.
 */
export function FindFKPeriodOpers(opclass: Oid, containedbyoperoid: Arr<Oid>, aggedcontainedbyoperoid: Arr<Oid>, intersectoperoid: Arr<Oid>): void {
  const opfamily = [InvalidOid];
  const opcintype = [InvalidOid];
  const strat = [0];
  // Make sure we have a range or multirange.
  if (get_opclass_opfamily_and_input_type(opclass, opfamily, opcintype)) {
    if (opcintype[0] !== ANYRANGEOID && opcintype[0] !== ANYMULTIRANGEOID) {
      throw ereport(21, $c, 1684, 'FindFKPeriodOpers')(errcode(1088), errmsg("invalid type for PERIOD part of foreign key"), errdetail("Only range and multirange are supported."));
    }
  } else {
    throw elog(21, $c, 1691, 'FindFKPeriodOpers')("cache lookup failed for opclass %u", opclass);
  }
  // Look up the ContainedBy operator whose lhs and rhs are the opclass's
  // type. We use this to optimize RI checks: if the new value includes all
  // of the old value, then we can treat the attribute as if it didn't
  // change, and skip the RI check.
  GetOperatorFromCompareType(opclass, InvalidOid, COMPARE_CONTAINED_BY, containedbyoperoid, strat);
  // Now look up the ContainedBy operator. Its left arg must be the type of
  // the column (or rather of the opclass). Its right arg must match the
  // return type of the support proc.
  GetOperatorFromCompareType(opclass, ANYMULTIRANGEOID, COMPARE_CONTAINED_BY, aggedcontainedbyoperoid, strat);
  switch (opcintype[0]) {
    case ANYRANGEOID:
      intersectoperoid[0] = OID_RANGE_INTERSECT_RANGE_OP;
      break;
    case ANYMULTIRANGEOID:
      intersectoperoid[0] = OID_MULTIRANGE_INTERSECT_MULTIRANGE_OP;
      break;
    default:
      throw elog(21, $c, 1725, 'FindFKPeriodOpers')("unexpected opcintype: %u", opcintype[0]);
  }
}

/**
 * Determine whether a relation can be proven functionally dependent on
 * a set of grouping columns.  If so, return true and add the pg_constraint
 * OIDs of the constraints needed for the proof to the *constraintDeps list.
 *
 * grouping_columns is a list of grouping expressions, in which columns of
 * the rel of interest are Vars with the indicated varno/varlevelsup.
 *
 * Currently we only check to see if the rel has a primary key that is a
 * subset of the grouping_columns.  We could also use plain unique constraints
 * if all their columns are known not null, but there's a problem: we need
 * to be able to represent the not-null-ness as part of the constraints added
 * to *constraintDeps.  FIXME whenever not-null constraints get represented
 * in pg_constraint.
 */
export function check_functional_grouping(relid: Oid, varno: Index, varlevelsup: Index, grouping_columns: List, constraintDeps: Arr<List>): boolean {
  let pkattnos: Bitmapset = null;
  let groupbyattnos: Bitmapset = null;
  const constraintOid = [0];
  let gl: ListCell = null;
  // If the rel has no PK, then we can't prove functional dependency
  pkattnos = get_primary_key_attnos(relid, false, constraintOid);
  if (pkattnos === null) {
    return false;
  }
  // Identify all the rel's columns that appear in grouping_columns
  groupbyattnos = null;
  for (let gl__state = { l: grouping_columns, i: 0 } as ForEachState; gl__state.l !== null && gl__state.i < gl__state.l.length ? (gl = ListCell.at(gl__state.l.elements, gl__state.i), 1) : (gl = null, 0); gl__state.i++) {
    const gvar: Var = gl.ptr_value;
    if ((gvar as any as Node).type === T_Var && gvar.varno >>> 0 === varno && gvar.varlevelsup === varlevelsup) {
      groupbyattnos = bms_add_member(groupbyattnos, gvar.varattno - FirstLowInvalidHeapAttributeNumber);
    }
  }
  if (bms_is_subset(pkattnos, groupbyattnos)) {
    // The PK is a subset of grouping_columns, so we win
    constraintDeps[0] = lappend_oid(constraintDeps[0], constraintOid[0]);
    return true;
  }
  return false;
}
