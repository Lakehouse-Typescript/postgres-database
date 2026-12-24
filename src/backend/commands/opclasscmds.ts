// opclasscmds.c
//
//   Routines for opclass (and opfamily) manipulation commands
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/opclasscmds.c
import { heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { GetIndexAmRoutineByAmId } from '../access/index/amapi.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { aclcheck_error, object_aclcheck } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex, IsPinnedObject } from '../catalog/catalog.ts';
import { performDeletion } from '../catalog/dependency.ts';
import { CatalogTupleInsert } from '../catalog/indexing.ts';
import { DeconstructQualifiedName, LookupExplicitNamespace, NameListToString, OpclassnameGetOpcid, OpfamilynameGetOpfid, QualifiedNameGetCreationNamespace } from '../catalog/namespace.ts';
import { RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { InvalidObjectAddress } from '../catalog/objectaddress.ts';
import { recordDependencyOn, recordDependencyOnCurrentExtension } from '../catalog/pg_depend.ts';
import { recordDependencyOnOwner } from '../catalog/pg_shdepend.ts';
import { get_am_name, get_index_am_oid } from './amcmds.ts';
import { EventTriggerCollectAlterOpFam, EventTriggerCollectCreateOpClass, EventTriggerCollectSimpleCommand } from './event_trigger.ts';
import { lappend } from '../nodes/list.ts';
import { LookupFuncWithArgs } from '../parser/parse_func.ts';
import { LookupOperName, LookupOperWithArgs } from '../parser/parse_oper.ts';
import { TypeNameToString, typenameTypeId } from '../parser/parse_type.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { get_func_signature, get_namespace_name, op_input_types } from '../utils/cache/lsyscache.ts';
import { GetSysCacheOid, ReleaseSysCache, SearchSysCache1, SearchSysCache3, SearchSysCacheExists } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { IsBinaryUpgrade } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { OpFamilyMember } from '../../include/access/amapi.ts';
import { HASHEXTENDED_PROC, HASHSTANDARD_PROC } from '../../include/access/hash.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { BTEQUALIMAGE_PROC, BTINRANGE_PROC, BTORDER_PROC, BTSKIPSUPPORT_PROC, BTSORTSUPPORT_PROC } from '../../include/access/nbtree.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { NameData } from '../../include/c.ts';
import { DEPENDENCY_AUTO, DEPENDENCY_INTERNAL, DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_am } from '../../include/catalog/pg_am.ts';
import { AccessMethodRelationId, BTREE_AM_OID, GIST_AM_OID } from '../../include/catalog/pg_am_d.ts';
import { AMOP_ORDER, AMOP_SEARCH, AccessMethodOperatorOidIndexId, AccessMethodOperatorRelationId, Anum_pg_amop_amopfamily, Anum_pg_amop_amoplefttype, Anum_pg_amop_amopmethod, Anum_pg_amop_amopopr, Anum_pg_amop_amoppurpose, Anum_pg_amop_amoprighttype, Anum_pg_amop_amopsortfamily, Anum_pg_amop_amopstrategy, Anum_pg_amop_oid } from '../../include/catalog/pg_amop_d.ts';
import { AccessMethodProcedureOidIndexId, AccessMethodProcedureRelationId, Anum_pg_amproc_amproc, Anum_pg_amproc_amprocfamily, Anum_pg_amproc_amproclefttype, Anum_pg_amproc_amprocnum, Anum_pg_amproc_amprocrighttype, Anum_pg_amproc_oid } from '../../include/catalog/pg_amproc_d.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { FormData_pg_opclass } from '../../include/catalog/pg_opclass.ts';
import { Anum_pg_opclass_oid, Anum_pg_opclass_opcdefault, Anum_pg_opclass_opcfamily, Anum_pg_opclass_opcintype, Anum_pg_opclass_opckeytype, Anum_pg_opclass_opcmethod, Anum_pg_opclass_opcname, Anum_pg_opclass_opcnamespace, Anum_pg_opclass_opcowner, OpclassAmNameNspIndexId, OpclassOidIndexId, OperatorClassRelationId } from '../../include/catalog/pg_opclass_d.ts';
import { FormData_pg_operator } from '../../include/catalog/pg_operator.ts';
import { OperatorRelationId } from '../../include/catalog/pg_operator_d.ts';
import { FormData_pg_opfamily } from '../../include/catalog/pg_opfamily.ts';
import { Anum_pg_opfamily_oid, Anum_pg_opfamily_opfmethod, Anum_pg_opfamily_opfname, Anum_pg_opfamily_opfnamespace, Anum_pg_opfamily_opfowner, OperatorFamilyRelationId, OpfamilyOidIndexId } from '../../include/catalog/pg_opfamily_d.ts';
import { FormData_pg_proc } from '../../include/catalog/pg_proc.ts';
import { ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { BOOLOID, CIDROID, INETOID, INT4OID, INT8OID, INTERNALOID, TypeRelationId, VOIDOID } from '../../include/catalog/pg_type_d.ts';
import { AMNAME, AMOID, AMOPSTRATEGY, AMPROCNUM, CLAAMNAMENSP, CLAOID, OPEROID, OPFAMILYAMNAMENSP, OPFAMILYOID, PROCOID } from '../../include/catalog/syscache_ids.ts';
import { T_CreateOpFamilyStmt } from '../../include/nodes/nodes.ts';
import { ACL_CREATE, CreateOpFamilyStmt, DROP_RESTRICT, OBJECT_FUNCTION, OBJECT_SCHEMA, OPCLASS_ITEM_FUNCTION, OPCLASS_ITEM_OPERATOR, OPCLASS_ITEM_STORAGETYPE } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { SHRT_MAX } from '../../include/system.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { $, Arr, Datum, Ptr, allocArray, assignAs, cloneAs, fillAs, firstOf, makeNode, newArray, toInt16, toInt8 } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, CharGetDatum, Int16GetDatum, NameGetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import type { IndexAmRoutine } from '../../include/access/amapi.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { AlterOpFamilyStmt, CreateOpClassItem, CreateOpClassStmt, TypeName } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'opclasscmds.c';

/**
 * OpFamilyCacheLookup
 *   Look up an existing opfamily by name.
 *
 * Returns a syscache tuple reference, or NULL if not found.
 */
export function OpFamilyCacheLookup(amID: Oid, opfamilyname: List, missing_ok: boolean): HeapTupleData {
  const schemaname = [null] as Arr<Ptr>;
  const opfname = [null] as Arr<Ptr>;
  let htup: HeapTupleData = null;
  // deconstruct the name list
  DeconstructQualifiedName(opfamilyname, schemaname, opfname);
  if (schemaname[0]) {
    // Look in specific schema only
    let namespaceId: Oid = 0;
    namespaceId = LookupExplicitNamespace(schemaname[0], missing_ok);
    if (namespaceId === 0) {
      htup = null;
    } else {
      htup = SearchSysCache3(OPFAMILYAMNAMENSP, ObjectIdGetDatum(amID), opfname[0] ?? 0, ObjectIdGetDatum(namespaceId));
    }
  } else {
    // Unqualified opfamily name, so search the search path
    const opfID: Oid = OpfamilynameGetOpfid(amID, opfname[0]);
    if (opfID === 0) {
      htup = null;
    } else {
      htup = SearchSysCache1(OPFAMILYOID, ObjectIdGetDatum(opfID));
    }
  }
  if (htup === null && !missing_ok) {
    let amtup: HeapTupleData = null;
    amtup = SearchSysCache1(AMOID, ObjectIdGetDatum(amID));
    if (amtup === null) {
      throw elog(21, $c, 121, 'OpFamilyCacheLookup')("cache lookup failed for access method %u", amID);
    }
    throw ereport(21, $c, 122, 'OpFamilyCacheLookup')(errcode(67137668), errmsg("operator family \"%s\" does not exist for access method \"%s\"", NameListToString(opfamilyname), FormData_pg_am.of(GETSTRUCT(amtup)).amname.data));
  }
  return htup;
}

/**
 * get_opfamily_oid
 *   find an opfamily OID by possibly qualified name
 *
 * If not found, returns InvalidOid if missing_ok, else throws error.
 */
export function get_opfamily_oid(amID: Oid, opfamilyname: List, missing_ok: boolean): Oid {
  let htup: HeapTupleData = null;
  let opfamform: FormData_pg_opfamily = null;
  let opfID: Oid = 0;
  htup = OpFamilyCacheLookup(amID, opfamilyname, missing_ok);
  if (htup === null) {
    return InvalidOid;
  }
  opfamform = FormData_pg_opfamily.of(GETSTRUCT(htup));
  opfID = opfamform.oid;
  ReleaseSysCache(htup);
  return opfID;
}

/**
 * OpClassCacheLookup
 *   Look up an existing opclass by name.
 *
 * Returns a syscache tuple reference, or NULL if not found.
 */
export function OpClassCacheLookup(amID: Oid, opclassname: List, missing_ok: boolean): HeapTupleData {
  const schemaname = [null] as Arr<Ptr>;
  const opcname = [null] as Arr<Ptr>;
  let htup: HeapTupleData = null;
  // deconstruct the name list
  DeconstructQualifiedName(opclassname, schemaname, opcname);
  if (schemaname[0]) {
    // Look in specific schema only
    let namespaceId: Oid = 0;
    namespaceId = LookupExplicitNamespace(schemaname[0], missing_ok);
    if (namespaceId === 0) {
      htup = null;
    } else {
      htup = SearchSysCache3(CLAAMNAMENSP, ObjectIdGetDatum(amID), opcname[0] ?? 0, ObjectIdGetDatum(namespaceId));
    }
  } else {
    // Unqualified opclass name, so search the search path
    const opcID: Oid = OpclassnameGetOpcid(amID, opcname[0]);
    if (opcID === 0) {
      htup = null;
    } else {
      htup = SearchSysCache1(CLAOID, ObjectIdGetDatum(opcID));
    }
  }
  if (htup === null && !missing_ok) {
    let amtup: HeapTupleData = null;
    amtup = SearchSysCache1(AMOID, ObjectIdGetDatum(amID));
    if (amtup === null) {
      throw elog(21, $c, 202, 'OpClassCacheLookup')("cache lookup failed for access method %u", amID);
    }
    throw ereport(21, $c, 203, 'OpClassCacheLookup')(errcode(67137668), errmsg("operator class \"%s\" does not exist for access method \"%s\"", NameListToString(opclassname), FormData_pg_am.of(GETSTRUCT(amtup)).amname.data));
  }
  return htup;
}

/**
 * get_opclass_oid
 *   find an opclass OID by possibly qualified name
 *
 * If not found, returns InvalidOid if missing_ok, else throws error.
 */
export function get_opclass_oid(amID: Oid, opclassname: List, missing_ok: boolean): Oid {
  let htup: HeapTupleData = null;
  let opcform: FormData_pg_opclass = null;
  let opcID: Oid = 0;
  htup = OpClassCacheLookup(amID, opclassname, missing_ok);
  if (htup === null) {
    return InvalidOid;
  }
  opcform = FormData_pg_opclass.of(GETSTRUCT(htup));
  opcID = opcform.oid;
  ReleaseSysCache(htup);
  return opcID;
}

/**
 * CreateOpFamily
 *   Internal routine to make the catalog entry for a new operator family.
 *
 * Caller must have done permissions checks etc. already.
 */
export function CreateOpFamily(stmt: CreateOpFamilyStmt, opfname: Ptr, namespaceoid: Oid, amoid: Oid): ObjectAddress {
  let opfamilyoid: Oid = 0;
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  rel = table_open(OperatorFamilyRelationId, RowExclusiveLock);
  // Make sure there is no existing opfamily of this name (this is just to
  // give a more friendly error message than "duplicate key").
  if (SearchSysCacheExists(OPFAMILYAMNAMENSP, ObjectIdGetDatum(amoid), CStringGetDatum(opfname), ObjectIdGetDatum(namespaceoid), 0)) {
    throw ereport(21, $c, 265, 'CreateOpFamily')(errcode(290948), errmsg("operator family \"%s\" for access method \"%s\" already exists", opfname, stmt.amname));
  }
  const values = newArray<Datum>(5, 0);
  // Okay, let's create the pg_opfamily entry.
  fillAs(values, "datum", 0, 40);
  const nulls = newArray(5, false);
  fillAs(nulls, "bool", 0, 5);
  opfamilyoid = GetNewOidWithIndex(rel, OpfamilyOidIndexId, Anum_pg_opfamily_oid);
  values[Anum_pg_opfamily_oid - 1] = ObjectIdGetDatum(opfamilyoid);
  values[Anum_pg_opfamily_opfmethod - 1] = ObjectIdGetDatum(amoid);
  const opfName = NameData.alloc();
  namestrcpy(opfName, opfname);
  values[Anum_pg_opfamily_opfname - 1] = NameGetDatum(opfName);
  values[Anum_pg_opfamily_opfnamespace - 1] = ObjectIdGetDatum(namespaceoid);
  values[Anum_pg_opfamily_opfowner - 1] = ObjectIdGetDatum(GetUserId());
  tup = heap_form_tuple(rel.rd_att, values, nulls);
  CatalogTupleInsert(rel, tup);
  heap_freetuple(tup);
  const myself = new ObjectAddress();
  // Create dependencies for the opfamily proper.
  myself.classId = OperatorFamilyRelationId;
  myself.objectId = opfamilyoid;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  // dependency on access method
  referenced.classId = AccessMethodRelationId;
  referenced.objectId = amoid;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_AUTO);
  // dependency on namespace
  referenced.classId = NamespaceRelationId;
  referenced.objectId = namespaceoid;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  // dependency on owner
  recordDependencyOnOwner(OperatorFamilyRelationId, opfamilyoid, GetUserId());
  // dependency on extension
  recordDependencyOnCurrentExtension(myself, false);
  // Report the new operator family to possibly interested event triggers
  EventTriggerCollectSimpleCommand(cloneAs(ObjectAddress, myself), cloneAs(ObjectAddress, InvalidObjectAddress), stmt as any as Node);
  // Post creation hook for new operator family
  if (object_access_hook) {
    RunObjectPostCreateHook(2753, opfamilyoid, 0, false);
  }
  table_close(rel, RowExclusiveLock);
  return myself;
}

/**
 * DefineOpClass
 *   Define a new index operator class.
 */
export function DefineOpClass(stmt: CreateOpClassStmt): ObjectAddress {
  const opcname = [null] as Arr<Ptr>; // name of opclass we're creating
  let amoid: Oid = 0;
  let typeoid: Oid = 0;
  let storageoid: Oid = 0;
  let namespaceoid: Oid = 0;
  let opfamilyoid: Oid = 0;
  let opclassoid: Oid = 0;
  // our AM's oid
  // indexable datatype oid
  // storage datatype oid, if any
  // namespace to create opclass in
  // oid of containing opfamily
  // oid of opclass we create
  let maxOpNumber: number = 0;
  let optsProcNumber: number = 0;
  let maxProcNumber: number = 0;
  // amstrategies value
  // amoptsprocnum value
  // amsupport value
  let amstorage: boolean = false; // amstorage flag
  let isDefault: boolean = stmt.isDefault;
  const operators = [null] as Arr<List>; // OpFamilyMember list for operators
  const procedures = [null] as Arr<List>; // OpFamilyMember list for support procs
  let l: ListCell = null;
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let amform: FormData_pg_am = null;
  let amroutine: IndexAmRoutine = null;
  let aclresult: AclResult = 0;
  // Convert list of names to a name and namespace
  namespaceoid = QualifiedNameGetCreationNamespace(stmt.opclassname, opcname);
  // Check we have creation rights in target namespace
  aclresult = object_aclcheck(NamespaceRelationId, namespaceoid, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(namespaceoid));
  }
  // Get necessary info about access method
  tup = SearchSysCache1(AMNAME, CStringGetDatum(stmt.amname));
  if (tup === null) {
    throw ereport(21, $c, 374, 'DefineOpClass')(errcode(67137668), errmsg("access method \"%s\" does not exist", stmt.amname));
  }
  amform = FormData_pg_am.of(GETSTRUCT(tup));
  amoid = amform.oid;
  amroutine = GetIndexAmRoutineByAmId(amoid, false);
  ReleaseSysCache(tup);
  maxOpNumber = amroutine.amstrategies;
  // if amstrategies is zero, just enforce that op numbers fit in int16
  if (maxOpNumber <= 0) {
    maxOpNumber = SHRT_MAX;
  }
  maxProcNumber = amroutine.amsupport;
  optsProcNumber = amroutine.amoptsprocnum;
  amstorage = amroutine.amstorage;
  // XXX Should we make any privilege check against the AM?
  // The question of appropriate permissions for CREATE OPERATOR CLASS is
  // interesting.  Creating an opclass is tantamount to granting public
  // execute access on the functions involved, since the index machinery
  // generally does not check access permission before using the functions.
  // A minimum expectation therefore is that the caller have execute
  // privilege with grant option.  Since we don't have a way to make the
  // opclass go away if the grant option is revoked, we choose instead to
  // require ownership of the functions.  It's also not entirely clear what
  // permissions should be required on the datatype, but ownership seems
  // like a safe choice.
  //
  // Currently, we require superuser privileges to create an opclass. This
  // seems necessary because we have no way to validate that the offered set
  // of operators and functions are consistent with the AM's expectations.
  // It would be nice to provide such a check someday, if it can be done
  // without solving the halting problem :-(
  //
  // XXX re-enable NOT_USED code sections below if you remove this test.
  if (!superuser()) {
    throw ereport(21, $c, 415, 'DefineOpClass')(errcode(16797828), errmsg("must be superuser to create an operator class"));
  }
  // Look up the datatype
  typeoid = typenameTypeId(null, stmt.datatype);
  // Look up the containing operator family, or create one if FAMILY option
  // was omitted and there's not a match already.
  if (stmt.opfamilyname) {
    opfamilyoid = get_opfamily_oid(amoid, stmt.opfamilyname, false);
  } else {
    // Lookup existing family of same name and namespace
    tup = SearchSysCache3(OPFAMILYAMNAMENSP, ObjectIdGetDatum(amoid), opcname[0] ?? 0, ObjectIdGetDatum(namespaceoid));
    if (tup !== null) {
      opfamilyoid = FormData_pg_opfamily.of(GETSTRUCT(tup)).oid;
      // XXX given the superuser check above, there's no need for an
      // ownership check here
      ReleaseSysCache(tup);
    } else {
      let opfstmt: CreateOpFamilyStmt = null;
      opfstmt = makeNode(CreateOpFamilyStmt, T_CreateOpFamilyStmt);
      opfstmt.opfamilyname = stmt.opclassname;
      opfstmt.amname = stmt.amname;
      let tmpAddr = new ObjectAddress();
      // Create it ... again no need for more permissions ...
      assignAs(ObjectAddress, tmpAddr, CreateOpFamily(opfstmt, opcname[0], namespaceoid, amoid));
      opfamilyoid = tmpAddr.objectId;
    }
  }
  operators[0] = null;
  procedures[0] = null;
  // Storage datatype is optional
  storageoid = InvalidOid;
  // Scan the "items" list to obtain additional info.
  for (let l__state = { l: stmt.items, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const item: CreateOpClassItem = l.ptr_value;
    let operOid: Oid = 0;
    let funcOid: Oid = 0;
    let sortfamilyOid: Oid = 0;
    let member: OpFamilyMember = null;
    switch (item.itemtype) {
      case OPCLASS_ITEM_OPERATOR:
        if (item.number <= 0 || item.number > maxOpNumber) {
          throw ereport(21, $c, 492, 'DefineOpClass')(errcode(117833860), errmsg("invalid operator number %d, must be between 1 and %d", item.number, maxOpNumber));
        }
        if (item.name.objargs !== null) {
          operOid = LookupOperWithArgs(item.name, false);
        } else {
          // Default to binary op on input datatype
          operOid = LookupOperName(null, item.name.objname, typeoid, typeoid, false, -1);
        }
        if (item.order_family) {
          sortfamilyOid = get_opfamily_oid(BTREE_AM_OID, item.order_family, false);
        } else {
          sortfamilyOid = InvalidOid;
        }
        // Save the info
        member = new OpFamilyMember();
        member.is_func = false;
        member.object = operOid;
        member.number = item.number;
        member.sortfamily = sortfamilyOid;
        assignOperTypes(member, amoid, typeoid);
        addFamilyMember(operators, member);
        break;
      case OPCLASS_ITEM_FUNCTION:
        if (item.number <= 0 || item.number > maxProcNumber) {
          throw ereport(21, $c, 537, 'DefineOpClass')(errcode(117833860), errmsg("invalid function number %d, must be between 1 and %d", item.number, maxProcNumber));
        }
        funcOid = LookupFuncWithArgs(OBJECT_FUNCTION, item.name, false);
        // Save the info
        member = new OpFamilyMember();
        member.is_func = true;
        member.object = funcOid;
        member.number = item.number;
        // allow overriding of the function's actual arg types
        if (item.class_args) {
          processTypesSpec(item.class_args, member.lefttype$, member.righttype$);
        }
        assignProcTypes(member, amoid, typeoid, optsProcNumber);
        addFamilyMember(procedures, member);
        break;
      case OPCLASS_ITEM_STORAGETYPE:
        if (storageoid !== 0) {
          throw ereport(21, $c, 566, 'DefineOpClass')(errcode(117833860), errmsg("storage type specified more than once"));
        }
        storageoid = typenameTypeId(null, item.storedtype);
        break;
      default:
        throw elog(21, $c, 579, 'DefineOpClass')("unrecognized item type: %d", item.itemtype);
        break;
    }
  }
  // If storagetype is specified, make sure it's legal.
  if (storageoid !== 0) {
    // Just drop the spec if same as column datatype
    if (storageoid === typeoid) {
      storageoid = InvalidOid;
    } else if (!amstorage) {
      throw ereport(21, $c, 593, 'DefineOpClass')(errcode(117833860), errmsg("storage type cannot be different from data type for access method \"%s\"", stmt.amname));
    }
  }
  rel = table_open(OperatorClassRelationId, RowExclusiveLock);
  // Make sure there is no existing opclass of this name (this is just to
  // give a more friendly error message than "duplicate key").
  if (SearchSysCacheExists(CLAAMNAMENSP, ObjectIdGetDatum(amoid), CStringGetDatum(opcname[0]), ObjectIdGetDatum(namespaceoid), 0)) {
    throw ereport(21, $c, 609, 'DefineOpClass')(errcode(290948), errmsg("operator class \"%s\" for access method \"%s\" already exists", opcname[0], stmt.amname));
  }
  // HACK: if we're trying to create btree_gist's gist_inet_ops or
  // gist_cidr_ops during a binary upgrade, avoid failure in the next stanza
  // by silently making the new opclass non-default.  Without this kluge, we
  // would fail to upgrade databases containing pre-1.9 versions of
  // contrib/btree_gist.  We can remove it sometime in the far future when
  // we don't expect any such databases to exist.  (The result of this hack
  // is that the installed version of btree_gist will approximate btree_gist
  // 1.9, how closely depending on whether it's 1.8 or something older.
  // ALTER EXTENSION UPDATE can be used to bring it up to real 1.9.)
  if (isDefault && IsBinaryUpgrade) {
    if (amoid === GIST_AM_OID && (typeoid === INETOID && strcmp(opcname[0], $("gist_inet_ops")) === 0 || typeoid === CIDROID && strcmp(opcname[0], $("gist_cidr_ops")) === 0)) {
      isDefault = false;
    }
  }
  // If we are creating a default opclass, check there isn't one already.
  // (Note we do not restrict this test to visible opclasses; this ensures
  // that typcache.c can find unique solutions to its questions.)
  if (isDefault) {
    let scan: SysScanDescData = null;
    const skey = allocArray(ScanKeyData, 1);
    ScanKeyInit(skey[0], Anum_pg_opclass_opcmethod, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(amoid));
    scan = systable_beginscan(rel, OpclassAmNameNspIndexId, true, null, 1, firstOf(skey));
    while ((tup = systable_getnext(scan)) !== null) {
      const opclass: FormData_pg_opclass = FormData_pg_opclass.of(GETSTRUCT(tup));
      if (opclass.opcintype === typeoid && opclass.opcdefault) {
        throw ereport(21, $c, 656, 'DefineOpClass')(errcode(290948), errmsg("could not make operator class \"%s\" be default for type %s", opcname[0], TypeNameToString(stmt.datatype)), errdetail("Operator class \"%s\" already is the default.", opclass.opcname.data));
      }
    }
    systable_endscan(scan);
  }
  const values = newArray<Datum>(9, 0);
  // Okay, let's create the pg_opclass entry.
  fillAs(values, "datum", 0, 72);
  const nulls = newArray(9, false);
  fillAs(nulls, "bool", 0, 9);
  opclassoid = GetNewOidWithIndex(rel, OpclassOidIndexId, Anum_pg_opclass_oid);
  values[Anum_pg_opclass_oid - 1] = ObjectIdGetDatum(opclassoid);
  values[Anum_pg_opclass_opcmethod - 1] = ObjectIdGetDatum(amoid);
  const opcName = NameData.alloc();
  namestrcpy(opcName, opcname[0]);
  values[Anum_pg_opclass_opcname - 1] = NameGetDatum(opcName);
  values[Anum_pg_opclass_opcnamespace - 1] = ObjectIdGetDatum(namespaceoid);
  values[Anum_pg_opclass_opcowner - 1] = ObjectIdGetDatum(GetUserId());
  values[Anum_pg_opclass_opcfamily - 1] = ObjectIdGetDatum(opfamilyoid);
  values[Anum_pg_opclass_opcintype - 1] = ObjectIdGetDatum(typeoid);
  values[Anum_pg_opclass_opcdefault - 1] = BoolGetDatum(isDefault);
  values[Anum_pg_opclass_opckeytype - 1] = ObjectIdGetDatum(storageoid);
  tup = heap_form_tuple(rel.rd_att, values, nulls);
  CatalogTupleInsert(rel, tup);
  heap_freetuple(tup);
  // Now that we have the opclass OID, set up default dependency info for
  // the pg_amop and pg_amproc entries.  Historically, CREATE OPERATOR CLASS
  // has created hard dependencies on the opclass, so that's what we use.
  for (let l__state = { l: operators[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const op: OpFamilyMember = l.ptr_value;
    op.ref_is_hard = true;
    op.ref_is_family = false;
    op.refobjid = opclassoid;
  }
  for (let l__state = { l: procedures[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const proc: OpFamilyMember = l.ptr_value;
    proc.ref_is_hard = true;
    proc.ref_is_family = false;
    proc.refobjid = opclassoid;
  }
  // Let the index AM editorialize on the dependency choices.  It could also
  // do further validation on the operators and functions, if it likes.
  if (amroutine.amadjustmembers) {
    amroutine.amadjustmembers(opfamilyoid, opclassoid, operators[0], procedures[0]);
  }
  // Now add tuples to pg_amop and pg_amproc tying in the operators and
  // functions.  Dependencies on them are inserted, too.
  storeOperators(stmt.opfamilyname, amoid, opfamilyoid, operators[0], false);
  storeProcedures(stmt.opfamilyname, amoid, opfamilyoid, procedures[0], false);
  // let event triggers know what happened
  EventTriggerCollectCreateOpClass(stmt, opclassoid, operators[0], procedures[0]);
  const myself = new ObjectAddress();
  // Create dependencies for the opclass proper.  Note: we do not need a
  // dependency link to the AM, because that exists through the opfamily.
  myself.classId = OperatorClassRelationId;
  myself.objectId = opclassoid;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  // dependency on namespace
  referenced.classId = NamespaceRelationId;
  referenced.objectId = namespaceoid;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  // dependency on opfamily
  referenced.classId = OperatorFamilyRelationId;
  referenced.objectId = opfamilyoid;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_AUTO);
  // dependency on indexed datatype
  referenced.classId = TypeRelationId;
  referenced.objectId = typeoid;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  // dependency on storage datatype
  if (storageoid !== 0) {
    referenced.classId = TypeRelationId;
    referenced.objectId = storageoid;
    referenced.objectSubId = 0;
    recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  }
  // dependency on owner
  recordDependencyOnOwner(OperatorClassRelationId, opclassoid, GetUserId());
  // dependency on extension
  recordDependencyOnCurrentExtension(myself, false);
  // Post creation hook for new operator class
  if (object_access_hook) {
    RunObjectPostCreateHook(2616, opclassoid, 0, false);
  }
  table_close(rel, RowExclusiveLock);
  return myself;
}

/**
 * DefineOpFamily
 *   Define a new index operator family.
 */
export function DefineOpFamily(stmt: CreateOpFamilyStmt): ObjectAddress {
  const opfname = [null] as Arr<Ptr>; // name of opfamily we're creating
  let amoid: Oid = 0;
  let namespaceoid: Oid = 0;
  // our AM's oid
  // namespace to create opfamily in
  let aclresult: AclResult = 0;
  // Convert list of names to a name and namespace
  namespaceoid = QualifiedNameGetCreationNamespace(stmt.opfamilyname, opfname);
  // Check we have creation rights in target namespace
  aclresult = object_aclcheck(NamespaceRelationId, namespaceoid, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(namespaceoid));
  }
  // Get access method OID, throwing an error if it doesn't exist.
  amoid = get_index_am_oid(stmt.amname, false);
  // XXX Should we make any privilege check against the AM?
  // Currently, we require superuser privileges to create an opfamily. See
  // comments in DefineOpClass.
  if (!superuser()) {
    throw ereport(21, $c, 819, 'DefineOpFamily')(errcode(16797828), errmsg("must be superuser to create an operator family"));
  }
  // Insert pg_opfamily catalog entry
  return CreateOpFamily(stmt, opfname[0], namespaceoid, amoid);
}

/**
 * AlterOpFamily
 *   Add or remove operators/procedures within an existing operator family.
 *
 * Note: this implements only ALTER OPERATOR FAMILY ... ADD/DROP.  Some
 * other commands called ALTER OPERATOR FAMILY exist, but go through
 * different code paths.
 */
export function AlterOpFamily(stmt: AlterOpFamilyStmt): Oid {
  let amoid: Oid = 0;
  let opfamilyoid: Oid = 0;
  // our AM's oid
  // oid of opfamily
  let maxOpNumber: number = 0;
  let optsProcNumber: number = 0;
  let maxProcNumber: number = 0;
  // amstrategies value
  // amoptsprocnum value
  // amsupport value
  let tup: HeapTupleData = null;
  let amform: FormData_pg_am = null;
  let amroutine: IndexAmRoutine = null;
  // Get necessary info about access method
  tup = SearchSysCache1(AMNAME, CStringGetDatum(stmt.amname));
  if (tup === null) {
    throw ereport(21, $c, 851, 'AlterOpFamily')(errcode(67137668), errmsg("access method \"%s\" does not exist", stmt.amname));
  }
  amform = FormData_pg_am.of(GETSTRUCT(tup));
  amoid = amform.oid;
  amroutine = GetIndexAmRoutineByAmId(amoid, false);
  ReleaseSysCache(tup);
  maxOpNumber = amroutine.amstrategies;
  // if amstrategies is zero, just enforce that op numbers fit in int16
  if (maxOpNumber <= 0) {
    maxOpNumber = SHRT_MAX;
  }
  maxProcNumber = amroutine.amsupport;
  optsProcNumber = amroutine.amoptsprocnum;
  // XXX Should we make any privilege check against the AM?
  // Look up the opfamily
  opfamilyoid = get_opfamily_oid(amoid, stmt.opfamilyname, false);
  // Currently, we require superuser privileges to alter an opfamily.
  //
  // XXX re-enable NOT_USED code sections below if you remove this test.
  if (!superuser()) {
    throw ereport(21, $c, 879, 'AlterOpFamily')(errcode(16797828), errmsg("must be superuser to alter an operator family"));
  }
  // ADD and DROP cases need separate code from here on down.
  if (stmt.isDrop) {
    AlterOpFamilyDrop(stmt, amoid, opfamilyoid, maxOpNumber, maxProcNumber, stmt.items);
  } else {
    AlterOpFamilyAdd(stmt, amoid, opfamilyoid, maxOpNumber, maxProcNumber, optsProcNumber, stmt.items);
  }
  return opfamilyoid;
}

/** ADD part of ALTER OP FAMILY */
export function AlterOpFamilyAdd(stmt: AlterOpFamilyStmt, amoid: Oid, opfamilyoid: Oid, maxOpNumber: number, maxProcNumber: number, optsProcNumber: number, items: List): void {
  const amroutine: IndexAmRoutine = GetIndexAmRoutineByAmId(amoid, false);
  const operators = [null] as Arr<List>; // OpFamilyMember list for operators
  const procedures = [null] as Arr<List>; // OpFamilyMember list for support procs
  let l: ListCell = null;
  operators[0] = null;
  procedures[0] = null;
  // Scan the "items" list to obtain additional info.
  for (let l__state = { l: items, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const item: CreateOpClassItem = l.ptr_value;
    let operOid: Oid = 0;
    let funcOid: Oid = 0;
    let sortfamilyOid: Oid = 0;
    let member: OpFamilyMember = null;
    switch (item.itemtype) {
      case OPCLASS_ITEM_OPERATOR:
        if (item.number <= 0 || item.number > maxOpNumber) {
          throw ereport(21, $c, 928, 'AlterOpFamilyAdd')(errcode(117833860), errmsg("invalid operator number %d, must be between 1 and %d", item.number, maxOpNumber));
        }
        if (item.name.objargs !== null) {
          operOid = LookupOperWithArgs(item.name, false);
        } else {
          throw ereport(21, $c, 937, 'AlterOpFamilyAdd')(errcode(16801924), errmsg("operator argument types must be specified in ALTER OPERATOR FAMILY"));
          operOid = InvalidOid; // keep compiler quiet
        }
        if (item.order_family) {
          sortfamilyOid = get_opfamily_oid(BTREE_AM_OID, item.order_family, false);
        } else {
          sortfamilyOid = InvalidOid;
        }
        // Save the info
        member = new OpFamilyMember();
        member.is_func = false;
        member.object = operOid;
        member.number = item.number;
        member.sortfamily = sortfamilyOid;
        // We can set up dependency fields immediately
        // Historically, ALTER ADD has created soft dependencies
        member.ref_is_hard = false;
        member.ref_is_family = true;
        member.refobjid = opfamilyoid;
        assignOperTypes(member, amoid, InvalidOid);
        addFamilyMember(operators, member);
        break;
      case OPCLASS_ITEM_FUNCTION:
        if (item.number <= 0 || item.number > maxProcNumber) {
          throw ereport(21, $c, 978, 'AlterOpFamilyAdd')(errcode(117833860), errmsg("invalid function number %d, must be between 1 and %d", item.number, maxProcNumber));
        }
        funcOid = LookupFuncWithArgs(OBJECT_FUNCTION, item.name, false);
        // Save the info
        member = new OpFamilyMember();
        member.is_func = true;
        member.object = funcOid;
        member.number = item.number;
        // We can set up dependency fields immediately
        // Historically, ALTER ADD has created soft dependencies
        member.ref_is_hard = false;
        member.ref_is_family = true;
        member.refobjid = opfamilyoid;
        // allow overriding of the function's actual arg types
        if (item.class_args) {
          processTypesSpec(item.class_args, member.lefttype$, member.righttype$);
        }
        assignProcTypes(member, amoid, InvalidOid, optsProcNumber);
        addFamilyMember(procedures, member);
        break;
      case OPCLASS_ITEM_STORAGETYPE:
        throw ereport(21, $c, 1012, 'AlterOpFamilyAdd')(errcode(16801924), errmsg("STORAGE cannot be specified in ALTER OPERATOR FAMILY"));
        break;
      default:
        throw elog(21, $c, 1017, 'AlterOpFamilyAdd')("unrecognized item type: %d", item.itemtype);
        break;
    }
  }
  // Let the index AM editorialize on the dependency choices.  It could also
  // do further validation on the operators and functions, if it likes.
  if (amroutine.amadjustmembers) {
    amroutine.amadjustmembers(opfamilyoid, InvalidOid, operators[0], procedures[0]);
  }
  // no specific opclass
  // Add tuples to pg_amop and pg_amproc tying in the operators and
  // functions.  Dependencies on them are inserted, too.
  storeOperators(stmt.opfamilyname, amoid, opfamilyoid, operators[0], true);
  storeProcedures(stmt.opfamilyname, amoid, opfamilyoid, procedures[0], true);
  // make information available to event triggers
  EventTriggerCollectAlterOpFam(stmt, opfamilyoid, operators[0], procedures[0]);
}

/** DROP part of ALTER OP FAMILY */
export function AlterOpFamilyDrop(stmt: AlterOpFamilyStmt, amoid: Oid, opfamilyoid: Oid, maxOpNumber: number, maxProcNumber: number, items: List): void {
  const operators = [null] as Arr<List>; // OpFamilyMember list for operators
  const procedures = [null] as Arr<List>; // OpFamilyMember list for support procs
  let l: ListCell = null;
  operators[0] = null;
  procedures[0] = null;
  // Scan the "items" list to obtain additional info.
  for (let l__state = { l: items, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const item: CreateOpClassItem = l.ptr_value;
    const lefttype = [0];
    const righttype = [0];
    let member: OpFamilyMember = null;
    switch (item.itemtype) {
      case OPCLASS_ITEM_OPERATOR:
        if (item.number <= 0 || item.number > maxOpNumber) {
          throw ereport(21, $c, 1074, 'AlterOpFamilyDrop')(errcode(117833860), errmsg("invalid operator number %d, must be between 1 and %d", item.number, maxOpNumber));
        }
        processTypesSpec(item.class_args, lefttype, righttype);
        // Save the info
        member = new OpFamilyMember();
        member.is_func = false;
        member.number = item.number;
        member.lefttype = lefttype[0];
        member.righttype = righttype[0];
        addFamilyMember(operators, member);
        break;
      case OPCLASS_ITEM_FUNCTION:
        if (item.number <= 0 || item.number > maxProcNumber) {
          throw ereport(21, $c, 1090, 'AlterOpFamilyDrop')(errcode(117833860), errmsg("invalid function number %d, must be between 1 and %d", item.number, maxProcNumber));
        }
        processTypesSpec(item.class_args, lefttype, righttype);
        // Save the info
        member = new OpFamilyMember();
        member.is_func = true;
        member.number = item.number;
        member.lefttype = lefttype[0];
        member.righttype = righttype[0];
        addFamilyMember(procedures, member);
        break;
      case OPCLASS_ITEM_STORAGETYPE:
      // grammar prevents this from appearing
      default:
        throw elog(21, $c, 1107, 'AlterOpFamilyDrop')("unrecognized item type: %d", item.itemtype);
        break;
    }
  }
  // Remove tuples from pg_amop and pg_amproc.
  dropOperators(stmt.opfamilyname, amoid, opfamilyoid, operators[0]);
  dropProcedures(stmt.opfamilyname, amoid, opfamilyoid, procedures[0]);
  // make information available to event triggers
  EventTriggerCollectAlterOpFam(stmt, opfamilyoid, operators[0], procedures[0]);
}

/** Deal with explicit arg types used in ALTER ADD/DROP */
export function processTypesSpec(args: List, lefttype: Arr<Oid>, righttype: Arr<Oid>): void {
  let typeName: TypeName = null;
  typeName = list_nth_cell(args, 0).ptr_value;
  lefttype[0] = typenameTypeId(null, typeName);
  if (list_length(args) > 1) {
    typeName = list_nth_cell(args, 1).ptr_value;
    righttype[0] = typenameTypeId(null, typeName);
  } else {
    righttype[0] = lefttype[0];
  }
  if (list_length(args) > 2) {
    throw ereport(21, $c, 1146, 'processTypesSpec')(errcode(16801924), errmsg("one or two argument types must be specified"));
  }
}

/**
 * Determine the lefttype/righttype to assign to an operator,
 * and do any validity checking we can manage.
 */
export function assignOperTypes(member: OpFamilyMember, amoid: Oid, typeoid: Oid): void {
  let optup: HeapTupleData = null;
  let opform: FormData_pg_operator = null;
  // Fetch the operator definition
  optup = SearchSysCache1(OPEROID, ObjectIdGetDatum(member.object));
  if (optup === null) {
    throw elog(21, $c, 1165, 'assignOperTypes')("cache lookup failed for operator %u", member.object);
  }
  opform = FormData_pg_operator.of(GETSTRUCT(optup));
  // Opfamily operators must be binary.
  if (opform.oprkind !== 98 /* 'b' */) {
    throw ereport(21, $c, 1172, 'assignOperTypes')(errcode(117833860), errmsg("index operators must be binary"));
  }
  if (member.sortfamily !== 0) {
    // Ordering op, check index supports that.  (We could perhaps also
    // check that the operator returns a type supported by the sortfamily,
    // but that seems more trouble than it's worth here.  If it does not,
    // the operator will never be matchable to any ORDER BY clause, but no
    // worse consequences can ensue.  Also, trying to check that would
    // create an ordering hazard during dump/reload: it's possible that
    // the family has been created but not yet populated with the required
    // operators.)
    if (!GetIndexAmRoutineByAmId(amoid, false).amcanorderbyop) {
      throw ereport(21, $c, 1189, 'assignOperTypes')(errcode(117833860), errmsg("access method \"%s\" does not support ordering operators", get_am_name(amoid)));
    }
  } else {
    // Search operators must return boolean.
    if (opform.oprresult !== BOOLOID) {
      throw ereport(21, $c, 1200, 'assignOperTypes')(errcode(117833860), errmsg("index search operators must return boolean"));
    }
  }
  // If lefttype/righttype isn't specified, use the operator's input types
  if (member.lefttype === 0) {
    member.lefttype = opform.oprleft;
  }
  if (member.righttype === 0) {
    member.righttype = opform.oprright;
  }
  ReleaseSysCache(optup);
}

/**
 * Determine the lefttype/righttype to assign to a support procedure,
 * and do any validity checking we can manage.
 */
export function assignProcTypes(member: OpFamilyMember, amoid: Oid, typeoid: Oid, opclassOptsProcNum: number): void {
  let proctup: HeapTupleData = null;
  let procform: FormData_pg_proc = null;
  // Fetch the procedure definition
  proctup = SearchSysCache1(PROCOID, ObjectIdGetDatum(member.object));
  if (proctup === null) {
    throw elog(21, $c, 1230, 'assignProcTypes')("cache lookup failed for function %u", member.object);
  }
  procform = FormData_pg_proc.of(GETSTRUCT(proctup));
  // Check the signature of the opclass options parsing function
  if (member.number === opclassOptsProcNum) {
    if (typeoid !== 0) {
      if (member.lefttype !== 0 && member.lefttype !== typeoid || member.righttype !== 0 && member.righttype !== typeoid) {
        throw ereport(21, $c, 1240, 'assignProcTypes')(errcode(117833860), errmsg("associated data types for operator class options parsing functions must match opclass input type"));
      }
    } else {
      if (member.lefttype !== member.righttype) {
        throw ereport(21, $c, 1247, 'assignProcTypes')(errcode(117833860), errmsg("left and right associated data types for operator class options parsing functions must match"));
      }
    }
    if (procform.prorettype !== VOIDOID || procform.pronargs !== 1 || procform.proargtypes.values$at(0) !== INTERNALOID) {
      throw ereport(21, $c, 1255, 'assignProcTypes')(errcode(117833860), errmsg("invalid operator class options parsing function"), errhint("Valid signature of operator class options parsing function is %s.", "(internal) RETURNS void"));
    }
  // Ordering comparison procs must be 2-arg procs returning int4.  Ordering
  // sortsupport procs must take internal and return void.  Ordering
  // in_range procs must be 5-arg procs returning bool.  Ordering equalimage
  // procs must take 1 arg and return bool.  Hashing support proc 1 must be
  // a 1-arg proc returning int4, while proc 2 must be a 2-arg proc
  // returning int8. Otherwise we don't know.
  } else if (GetIndexAmRoutineByAmId(amoid, false).amcanorder) {
    if (member.number === BTORDER_PROC) {
      if (procform.pronargs !== 2) {
        throw ereport(21, $c, 1275, 'assignProcTypes')(errcode(117833860), errmsg("ordering comparison functions must have two arguments"));
      }
      if (procform.prorettype !== INT4OID) {
        throw ereport(21, $c, 1279, 'assignProcTypes')(errcode(117833860), errmsg("ordering comparison functions must return integer"));
      }
      // If lefttype/righttype isn't specified, use the proc's input
      // types
      if (member.lefttype === 0) {
        member.lefttype = procform.proargtypes.values$at(0);
      }
      if (member.righttype === 0) {
        member.righttype = procform.proargtypes.values$at(1);
      }
    } else if (member.number === BTSORTSUPPORT_PROC) {
      if (procform.pronargs !== 1 || procform.proargtypes.values$at(0) !== INTERNALOID) {
        throw ereport(21, $c, 1296, 'assignProcTypes')(errcode(117833860), errmsg("ordering sort support functions must accept type \"internal\""));
      }
      if (procform.prorettype !== VOIDOID) {
        throw ereport(21, $c, 1300, 'assignProcTypes')(errcode(117833860), errmsg("ordering sort support functions must return void"));
      }
      // Can't infer lefttype/righttype from proc, so use default rule
    } else if (member.number === BTINRANGE_PROC) {
      if (procform.pronargs !== 5) {
        throw ereport(21, $c, 1311, 'assignProcTypes')(errcode(117833860), errmsg("ordering in_range functions must have five arguments"));
      }
      if (procform.prorettype !== BOOLOID) {
        throw ereport(21, $c, 1315, 'assignProcTypes')(errcode(117833860), errmsg("ordering in_range functions must return boolean"));
      }
      // If lefttype/righttype isn't specified, use the proc's input
      // types (we look at the test-value and offset arguments)
      if (member.lefttype === 0) {
        member.lefttype = procform.proargtypes.values$at(0);
      }
      if (member.righttype === 0) {
        member.righttype = procform.proargtypes.values$at(2);
      }
    } else if (member.number === BTEQUALIMAGE_PROC) {
      if (procform.pronargs !== 1) {
        throw ereport(21, $c, 1331, 'assignProcTypes')(errcode(117833860), errmsg("ordering equal image functions must have one argument"));
      }
      if (procform.prorettype !== BOOLOID) {
        throw ereport(21, $c, 1335, 'assignProcTypes')(errcode(117833860), errmsg("ordering equal image functions must return boolean"));
      }
      // pg_amproc functions are indexed by (lefttype, righttype), but
      // an equalimage function can only be called at CREATE INDEX time.
      // The same opclass opcintype OID is always used for lefttype and
      // righttype.  Providing a cross-type routine isn't sensible.
      // Reject cross-type ALTER OPERATOR FAMILY ...  ADD FUNCTION 4
      // statements here.
      if (member.lefttype !== member.righttype) {
        throw ereport(21, $c, 1348, 'assignProcTypes')(errcode(117833860), errmsg("ordering equal image functions must not be cross-type"));
      }
    } else if (member.number === BTSKIPSUPPORT_PROC) {
      if (procform.pronargs !== 1 || procform.proargtypes.values$at(0) !== INTERNALOID) {
        throw ereport(21, $c, 1356, 'assignProcTypes')(errcode(117833860), errmsg("btree skip support functions must accept type \"internal\""));
      }
      if (procform.prorettype !== VOIDOID) {
        throw ereport(21, $c, 1360, 'assignProcTypes')(errcode(117833860), errmsg("btree skip support functions must return void"));
      }
      // pg_amproc functions are indexed by (lefttype, righttype), but a
      // skip support function doesn't make sense in cross-type
      // scenarios.  The same opclass opcintype OID is always used for
      // lefttype and righttype.  Providing a cross-type routine isn't
      // sensible.  Reject cross-type ALTER OPERATOR FAMILY ...  ADD
      // FUNCTION 6 statements here.
      if (member.lefttype !== member.righttype) {
        throw ereport(21, $c, 1373, 'assignProcTypes')(errcode(117833860), errmsg("btree skip support functions must not be cross-type"));
      }
    }
  } else if (GetIndexAmRoutineByAmId(amoid, false).amcanhash) {
    if (member.number === HASHSTANDARD_PROC) {
      if (procform.pronargs !== 1) {
        throw ereport(21, $c, 1383, 'assignProcTypes')(errcode(117833860), errmsg("hash function 1 must have one argument"));
      }
      if (procform.prorettype !== INT4OID) {
        throw ereport(21, $c, 1387, 'assignProcTypes')(errcode(117833860), errmsg("hash function 1 must return integer"));
      }
    } else if (member.number === HASHEXTENDED_PROC) {
      if (procform.pronargs !== 2) {
        throw ereport(21, $c, 1394, 'assignProcTypes')(errcode(117833860), errmsg("hash function 2 must have two arguments"));
      }
      if (procform.prorettype !== INT8OID) {
        throw ereport(21, $c, 1398, 'assignProcTypes')(errcode(117833860), errmsg("hash function 2 must return bigint"));
      }
    }
    // If lefttype/righttype isn't specified, use the proc's input type
    if (member.lefttype === 0) {
      member.lefttype = procform.proargtypes.values$at(0);
    }
    if (member.righttype === 0) {
      member.righttype = procform.proargtypes.values$at(0);
    }
  }
  // The default in CREATE OPERATOR CLASS is to use the class' opcintype as
  // lefttype and righttype.  In CREATE or ALTER OPERATOR FAMILY, opcintype
  // isn't available, so make the user specify the types.
  if (member.lefttype === 0) {
    member.lefttype = typeoid;
  }
  if (member.righttype === 0) {
    member.righttype = typeoid;
  }
  if (member.lefttype === 0 || member.righttype === 0) {
    throw ereport(21, $c, 1423, 'assignProcTypes')(errcode(117833860), errmsg("associated data types must be specified for index support function"));
  }
  ReleaseSysCache(proctup);
}

/**
 * Add a new family member to the appropriate list, after checking for
 * duplicated strategy or proc number.
 */
export function addFamilyMember(list: Arr<List>, member: OpFamilyMember): void {
  let l: ListCell = null;
  for (let l__state = { l: list[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const old: OpFamilyMember = l.ptr_value;
    if (old.number === member.number && old.lefttype === member.lefttype && old.righttype === member.righttype) {
      if (member.is_func) {
        throw ereport(21, $c, 1448, 'addFamilyMember')(errcode(117833860), errmsg("function number %d for (%s,%s) appears more than once", member.number, format_type_be(member.lefttype), format_type_be(member.righttype)));
      } else {
        throw ereport(21, $c, 1455, 'addFamilyMember')(errcode(117833860), errmsg("operator number %d for (%s,%s) appears more than once", member.number, format_type_be(member.lefttype), format_type_be(member.righttype)));
      }
    }
  }
  list[0] = lappend(list[0], member);
}

/**
 * Dump the operators to pg_amop
 *
 * We also make dependency entries in pg_depend for the pg_amop entries.
 */
export function storeOperators(opfamilyname: List, amoid: Oid, opfamilyoid: Oid, operators: List, isAdd: boolean): void {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let entryoid: Oid = 0;
  let l: ListCell = null;
  rel = table_open(AccessMethodOperatorRelationId, RowExclusiveLock);
  const myself = new ObjectAddress();
  const referenced = new ObjectAddress();
  const nulls = newArray(9, false);
  const values = newArray<Datum>(9, 0);
  for (let l__state = { l: operators, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const op: OpFamilyMember = l.ptr_value;
    let oppurpose: number = 0;
    // If adding to an existing family, check for conflict with an
    // existing pg_amop entry (just to give a nicer error message)
    if (isAdd && SearchSysCacheExists(AMOPSTRATEGY, ObjectIdGetDatum(opfamilyoid), ObjectIdGetDatum(op.lefttype), ObjectIdGetDatum(op.righttype), Int16GetDatum(toInt16(op.number)))) {
      throw ereport(21, $c, 1501, 'storeOperators')(errcode(290948), errmsg("operator %d(%s,%s) already exists in operator family \"%s\"", op.number, format_type_be(op.lefttype), format_type_be(op.righttype), NameListToString(opfamilyname)));
    }
    oppurpose = toInt8(op.sortfamily !== 0 ? AMOP_ORDER : AMOP_SEARCH);
    // Create the pg_amop entry
    fillAs(values, "datum", 0, 72);
    fillAs(nulls, "bool", 0, 9);
    entryoid = GetNewOidWithIndex(rel, AccessMethodOperatorOidIndexId, Anum_pg_amop_oid);
    values[Anum_pg_amop_oid - 1] = ObjectIdGetDatum(entryoid);
    values[Anum_pg_amop_amopfamily - 1] = ObjectIdGetDatum(opfamilyoid);
    values[Anum_pg_amop_amoplefttype - 1] = ObjectIdGetDatum(op.lefttype);
    values[Anum_pg_amop_amoprighttype - 1] = ObjectIdGetDatum(op.righttype);
    values[Anum_pg_amop_amopstrategy - 1] = Int16GetDatum(toInt16(op.number));
    values[Anum_pg_amop_amoppurpose - 1] = CharGetDatum(oppurpose);
    values[Anum_pg_amop_amopopr - 1] = ObjectIdGetDatum(op.object);
    values[Anum_pg_amop_amopmethod - 1] = ObjectIdGetDatum(amoid);
    values[Anum_pg_amop_amopsortfamily - 1] = ObjectIdGetDatum(op.sortfamily);
    tup = heap_form_tuple(rel.rd_att, values, nulls);
    CatalogTupleInsert(rel, tup);
    heap_freetuple(tup);
    // Make its dependencies
    myself.classId = AccessMethodOperatorRelationId;
    myself.objectId = entryoid;
    myself.objectSubId = 0;
    referenced.classId = OperatorRelationId;
    referenced.objectId = op.object;
    referenced.objectSubId = 0;
    // see comments in amapi.h about dependency strength
    recordDependencyOn(myself, referenced, (op.ref_is_hard ? DEPENDENCY_NORMAL : DEPENDENCY_AUTO) >>> 0);
    referenced.classId = (op.ref_is_family ? OperatorFamilyRelationId : OperatorClassRelationId) >>> 0;
    referenced.objectId = op.refobjid;
    referenced.objectSubId = 0;
    recordDependencyOn(myself, referenced, (op.ref_is_hard ? DEPENDENCY_INTERNAL : DEPENDENCY_AUTO) >>> 0);
    if (typeDepNeeded(op.lefttype, op)) {
      referenced.classId = TypeRelationId;
      referenced.objectId = op.lefttype;
      referenced.objectSubId = 0;
      // see comments in amapi.h about dependency strength
      recordDependencyOn(myself, referenced, (op.ref_is_hard ? DEPENDENCY_NORMAL : DEPENDENCY_AUTO) >>> 0);
    }
    if (op.lefttype !== op.righttype && typeDepNeeded(op.righttype, op)) {
      referenced.classId = TypeRelationId;
      referenced.objectId = op.righttype;
      referenced.objectSubId = 0;
      // see comments in amapi.h about dependency strength
      recordDependencyOn(myself, referenced, (op.ref_is_hard ? DEPENDENCY_NORMAL : DEPENDENCY_AUTO) >>> 0);
    }
    // A search operator also needs a dep on the referenced opfamily
    if (op.sortfamily !== 0) {
      referenced.classId = OperatorFamilyRelationId;
      referenced.objectId = op.sortfamily;
      referenced.objectSubId = 0;
      recordDependencyOn(myself, referenced, (op.ref_is_hard ? DEPENDENCY_NORMAL : DEPENDENCY_AUTO) >>> 0);
    }
    // Post create hook of this access method operator
    if (object_access_hook) {
      RunObjectPostCreateHook(2602, entryoid, 0, false);
    }
  }
  table_close(rel, RowExclusiveLock);
}

/**
 * Dump the procedures (support routines) to pg_amproc
 *
 * We also make dependency entries in pg_depend for the pg_amproc entries.
 */
export function storeProcedures(opfamilyname: List, amoid: Oid, opfamilyoid: Oid, procedures: List, isAdd: boolean): void {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let entryoid: Oid = 0;
  let l: ListCell = null;
  rel = table_open(AccessMethodProcedureRelationId, RowExclusiveLock);
  const myself = new ObjectAddress();
  const referenced = new ObjectAddress();
  const nulls = newArray(6, false);
  const values = newArray<Datum>(6, 0);
  for (let l__state = { l: procedures, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const proc: OpFamilyMember = l.ptr_value;
    // If adding to an existing family, check for conflict with an
    // existing pg_amproc entry (just to give a nicer error message)
    if (isAdd && SearchSysCacheExists(AMPROCNUM, ObjectIdGetDatum(opfamilyoid), ObjectIdGetDatum(proc.lefttype), ObjectIdGetDatum(proc.righttype), Int16GetDatum(toInt16(proc.number)))) {
      throw ereport(21, $c, 1630, 'storeProcedures')(errcode(290948), errmsg("function %d(%s,%s) already exists in operator family \"%s\"", proc.number, format_type_be(proc.lefttype), format_type_be(proc.righttype), NameListToString(opfamilyname)));
    }
    // Create the pg_amproc entry
    fillAs(values, "datum", 0, 48);
    fillAs(nulls, "bool", 0, 6);
    entryoid = GetNewOidWithIndex(rel, AccessMethodProcedureOidIndexId, Anum_pg_amproc_oid);
    values[Anum_pg_amproc_oid - 1] = ObjectIdGetDatum(entryoid);
    values[Anum_pg_amproc_amprocfamily - 1] = ObjectIdGetDatum(opfamilyoid);
    values[Anum_pg_amproc_amproclefttype - 1] = ObjectIdGetDatum(proc.lefttype);
    values[Anum_pg_amproc_amprocrighttype - 1] = ObjectIdGetDatum(proc.righttype);
    values[Anum_pg_amproc_amprocnum - 1] = Int16GetDatum(toInt16(proc.number));
    values[Anum_pg_amproc_amproc - 1] = ObjectIdGetDatum(proc.object);
    tup = heap_form_tuple(rel.rd_att, values, nulls);
    CatalogTupleInsert(rel, tup);
    heap_freetuple(tup);
    // Make its dependencies
    myself.classId = AccessMethodProcedureRelationId;
    myself.objectId = entryoid;
    myself.objectSubId = 0;
    referenced.classId = ProcedureRelationId;
    referenced.objectId = proc.object;
    referenced.objectSubId = 0;
    // see comments in amapi.h about dependency strength
    recordDependencyOn(myself, referenced, (proc.ref_is_hard ? DEPENDENCY_NORMAL : DEPENDENCY_AUTO) >>> 0);
    referenced.classId = (proc.ref_is_family ? OperatorFamilyRelationId : OperatorClassRelationId) >>> 0;
    referenced.objectId = proc.refobjid;
    referenced.objectSubId = 0;
    recordDependencyOn(myself, referenced, (proc.ref_is_hard ? DEPENDENCY_INTERNAL : DEPENDENCY_AUTO) >>> 0);
    if (typeDepNeeded(proc.lefttype, proc)) {
      referenced.classId = TypeRelationId;
      referenced.objectId = proc.lefttype;
      referenced.objectSubId = 0;
      // see comments in amapi.h about dependency strength
      recordDependencyOn(myself, referenced, (proc.ref_is_hard ? DEPENDENCY_NORMAL : DEPENDENCY_AUTO) >>> 0);
    }
    if (proc.lefttype !== proc.righttype && typeDepNeeded(proc.righttype, proc)) {
      referenced.classId = TypeRelationId;
      referenced.objectId = proc.righttype;
      referenced.objectSubId = 0;
      // see comments in amapi.h about dependency strength
      recordDependencyOn(myself, referenced, (proc.ref_is_hard ? DEPENDENCY_NORMAL : DEPENDENCY_AUTO) >>> 0);
    }
    // Post create hook of access method procedure
    if (object_access_hook) {
      RunObjectPostCreateHook(2603, entryoid, 0, false);
    }
  }
  table_close(rel, RowExclusiveLock);
}

/**
 * Detect whether a pg_amop or pg_amproc entry needs an explicit dependency
 * on its lefttype or righttype.
 *
 * We make such a dependency unless the entry has an indirect dependency
 * via its referenced operator or function.  That's nearly always true
 * for operators, but might well not be true for support functions.
 */
export function typeDepNeeded(typid: Oid, member: OpFamilyMember): boolean {
  let result: boolean = true;
  // If the type is pinned, we don't need a dependency.  This is a bit of a
  // layering violation perhaps (recordDependencyOn would ignore the request
  // anyway), but it's a cheap test and will frequently save a syscache
  // lookup here.
  if (IsPinnedObject(TypeRelationId, typid)) {
    return false;
  }
  // Nope, so check the input types of the function or operator.
  if (member.is_func) {
    const argtypes = [null] as Arr<Arr<Oid>>;
    const nargs = [0];
    get_func_signature(member.object, argtypes, nargs);
    for (let i: number = 0; i < nargs[0]; i++) {
      if (typid === argtypes[0][i]) {
        result = false; // match, no dependency needed
        break;
      }
    }
    pfree(argtypes[0]);
  } else {
    const lefttype = [0];
    const righttype = [0];
    op_input_types(member.object, lefttype, righttype);
    if (typid === lefttype[0] || typid === righttype[0]) {
      result = false; // match, no dependency needed
    }
  }
  return result;
}

/**
 * Remove operator entries from an opfamily.
 *
 * Note: this is only allowed for "loose" members of an opfamily, hence
 * behavior is always RESTRICT.
 */
export function dropOperators(opfamilyname: List, amoid: Oid, opfamilyoid: Oid, operators: List): void {
  let l: ListCell = null;
  for (let l__state = { l: operators, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const op: OpFamilyMember = l.ptr_value;
    let amopid: Oid = 0;
    amopid = GetSysCacheOid(AMOPSTRATEGY, 1, ObjectIdGetDatum(opfamilyoid), ObjectIdGetDatum(op.lefttype), ObjectIdGetDatum(op.righttype), Int16GetDatum(toInt16(op.number)));
    if (amopid === 0) {
      throw ereport(21, $c, 1785, 'dropOperators')(errcode(67137668), errmsg("operator %d(%s,%s) does not exist in operator family \"%s\"", op.number, format_type_be(op.lefttype), format_type_be(op.righttype), NameListToString(opfamilyname)));
    }
    const object = new ObjectAddress();
    object.classId = AccessMethodOperatorRelationId;
    object.objectId = amopid;
    object.objectSubId = 0;
    performDeletion(object, DROP_RESTRICT, 0);
  }
}

/**
 * Remove procedure entries from an opfamily.
 *
 * Note: this is only allowed for "loose" members of an opfamily, hence
 * behavior is always RESTRICT.
 */
export function dropProcedures(opfamilyname: List, amoid: Oid, opfamilyoid: Oid, procedures: List): void {
  let l: ListCell = null;
  for (let l__state = { l: procedures, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const op: OpFamilyMember = l.ptr_value;
    let amprocid: Oid = 0;
    amprocid = GetSysCacheOid(AMPROCNUM, 1, ObjectIdGetDatum(opfamilyoid), ObjectIdGetDatum(op.lefttype), ObjectIdGetDatum(op.righttype), Int16GetDatum(toInt16(op.number)));
    if (amprocid === 0) {
      throw ereport(21, $c, 1825, 'dropProcedures')(errcode(67137668), errmsg("function %d(%s,%s) does not exist in operator family \"%s\"", op.number, format_type_be(op.lefttype), format_type_be(op.righttype), NameListToString(opfamilyname)));
    }
    const object = new ObjectAddress();
    object.classId = AccessMethodProcedureRelationId;
    object.objectId = amprocid;
    object.objectSubId = 0;
    performDeletion(object, DROP_RESTRICT, 0);
  }
}

/**
 * Subroutine for ALTER OPERATOR CLASS SET SCHEMA/RENAME
 *
 * Is there an operator class with the given name and signature already
 * in the given namespace?  If so, raise an appropriate error message.
 */
export function IsThereOpClassInNamespace(opcname: Ptr, opcmethod: Oid, opcnamespace: Oid): void {
  // make sure the new name doesn't exist
  if (SearchSysCacheExists(CLAAMNAMENSP, ObjectIdGetDatum(opcmethod), CStringGetDatum(opcname), ObjectIdGetDatum(opcnamespace), 0)) {
    throw ereport(21, $c, 1856, 'IsThereOpClassInNamespace')(errcode(290948), errmsg("operator class \"%s\" for access method \"%s\" already exists in schema \"%s\"", opcname, get_am_name(opcmethod), get_namespace_name(opcnamespace)));
  }
}

/**
 * Subroutine for ALTER OPERATOR FAMILY SET SCHEMA/RENAME
 *
 * Is there an operator family with the given name and signature already
 * in the given namespace?  If so, raise an appropriate error message.
 */
export function IsThereOpFamilyInNamespace(opfname: Ptr, opfmethod: Oid, opfnamespace: Oid): void {
  // make sure the new name doesn't exist
  if (SearchSysCacheExists(OPFAMILYAMNAMENSP, ObjectIdGetDatum(opfmethod), CStringGetDatum(opfname), ObjectIdGetDatum(opfnamespace), 0)) {
    throw ereport(21, $c, 1879, 'IsThereOpFamilyInNamespace')(errcode(290948), errmsg("operator family \"%s\" for access method \"%s\" already exists in schema \"%s\"", opfname, get_am_name(opfmethod), get_namespace_name(opfnamespace)));
  }
}
