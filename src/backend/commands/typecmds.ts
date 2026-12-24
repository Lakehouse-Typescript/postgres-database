// typecmds.c
//   Routines for SQL commands that manipulate types (and domains).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/typecmds.c
//
// DESCRIPTION
//   The "DefineFoo" routines take the parse tree and pick out the
//   appropriate arguments/flags, passing the results to the
//   corresponding "FooCreate" routines (in src/backend/catalog) that do
//   the actual catalog-munging.  These routines also verify permission
//   of the user to execute the command.
//
// NOTES
//   These things must be defined and committed in the following order:
//   "create function":
//       input/output, recv/send functions
//   "create type":
//       type
//   "create operator":
//       operators
import { heap_copytuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { relation_close, relation_open } from '../access/common/relation.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { table_slot_create } from '../access/table/tableam.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { aclcheck_error, aclcheck_error_type, object_aclcheck, object_ownercheck } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex } from '../catalog/catalog.ts';
import { CheckUsageOnTypesInExpr, add_exact_object_address, free_object_addresses, new_object_addresses, object_address_present, performDeletion } from '../catalog/dependency.ts';
import { cookDefault } from '../catalog/heap.ts';
import { CatalogTupleDelete, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { CheckSetNamespace, LookupCreationNamespace, NameListToString, QualifiedNameGetCreationNamespace, RangeVarAdjustRelationPersistence, RangeVarGetAndCheckCreationNamespace, get_collation_oid, isAnyTempNamespace } from '../catalog/namespace.ts';
import { RunObjectPostAlterHook, object_access_hook } from '../catalog/objectaccess.ts';
import { InvalidObjectAddress } from '../catalog/objectaddress.ts';
import { CastCreate } from '../catalog/pg_cast.ts';
import { AlterConstraintNamespaces, ChooseConstraintName, ConstraintNameIsUsed, CreateConstraintEntry, findDomainNotNullConstraint } from '../catalog/pg_constraint.ts';
import { changeDependencyFor, recordDependencyOn } from '../catalog/pg_depend.ts';
import { AddEnumLabel, EnumValuesCreate, EnumValuesDelete, RenameEnumLabel } from '../catalog/pg_enum.ts';
import { ProcedureCreate } from '../catalog/pg_proc.ts';
import { RangeCreate, RangeDelete } from '../catalog/pg_range.ts';
import { changeDependencyOnOwner } from '../catalog/pg_shdepend.ts';
import { GenerateTypeDependencies, RenameTypeInternal, TypeCreate, TypeShellMake, makeArrayTypeName, makeMultirangeTypeName, moveArrayTypeName } from '../catalog/pg_type.ts';
import { defGetBoolean, defGetQualifiedName, defGetString, defGetTypeLength, defGetTypeName, errorConflictingDefElem } from './define.ts';
import { GetDefaultOpClass } from './indexcmds.ts';
import { get_opclass_oid } from './opclasscmds.ts';
import { ATExecChangeOwner, AlterRelationNamespaceInternal, DefineRelation, RenameRelationInternal, find_composite_type_dependencies } from './tablecmds.ts';
import { ExecPrepareExpr } from '../executor/execExpr.ts';
import { ExecDropSingleTupleTableSlot } from '../executor/execTuples.ts';
import { CreateExecutorState, FreeExecutorState, MakePerTupleExprContext } from '../executor/execUtils.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, list_concat } from '../nodes/list.ts';
import { makeTypeNameFromNameList } from '../nodes/makefuncs.ts';
import { nodeToString } from '../nodes/outfuncs.ts';
import { stringToNode } from '../nodes/read.ts';
import { contain_var_clause } from '../optimizer/util/var.ts';
import { IsBinaryCoercible, coerce_to_boolean } from '../parser/parse_coerce.ts';
import { assign_expr_collations } from '../parser/parse_collate.ts';
import { transformExpr } from '../parser/parse_expr.ts';
import { LookupFuncName, func_signature_string } from '../parser/parse_func.ts';
import { make_parsestate, parser_errposition } from '../parser/parse_node.ts';
import { LookupTypeName, TypeNameToString, typeTypeId, typenameType, typenameTypeId } from '../parser/parse_type.ts';
import { aclnewowner, check_can_set_role } from '../utils/adt/acl.ts';
import { construct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { buildoidvector } from '../utils/adt/oid.ts';
import { deparse_expression } from '../utils/adt/ruleutils.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { CacheInvalidateHeapTuple } from '../utils/cache/inval.ts';
import { func_volatile, get_array_type, get_element_type, get_func_name, get_func_rettype, get_multirange_range, get_namespace_name, get_opclass_input_type, get_range_multirange, get_rel_relkind, get_typcollation, get_typisdefined, get_typlen, get_typlenbyvalalign, get_typtype, type_is_collatable } from '../utils/cache/lsyscache.ts';
import { errtablecol } from '../utils/cache/relcache.ts';
import { GetSysCacheOid, ReleaseSysCache, SearchSysCache1, SearchSysCacheCopy, SearchSysCacheExists, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { IsBinaryUpgrade } from '../utils/init/globals.ts';
import { GetUserId, InSecurityRestrictedOperation } from '../utils/init/miscinit.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { GetLatestSnapshot, RegisterSnapshot, UnregisterSnapshot } from '../utils/time/snapmgr.ts';
import { GETSTRUCT, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { SO_NONE } from '../../include/access/tableam.ts';
import { table_beginscan, table_endscan, table_scan_getnextslot } from '../../include/access/tableam.inline.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { DEPENDENCY_INTERNAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { BTREE_AM_OID } from '../../include/catalog/pg_am_d.ts';
import { BOOTSTRAP_SUPERUSERID } from '../../include/catalog/pg_authid_d.ts';
import { COERCION_CODE_EXPLICIT, COERCION_METHOD_FUNCTION } from '../../include/catalog/pg_cast_d.ts';
import { RELKIND_COMPOSITE_TYPE, RELKIND_MATVIEW, RELKIND_RELATION, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { CONSTRAINT_DOMAIN, FormData_pg_constraint } from '../../include/catalog/pg_constraint.ts';
import { Anum_pg_constraint_conbin, Anum_pg_constraint_conname, Anum_pg_constraint_conrelid, Anum_pg_constraint_contypid, CONSTRAINT_CHECK, CONSTRAINT_NOTNULL, ConstraintRelationId, ConstraintRelidTypidNameIndexId } from '../../include/catalog/pg_constraint_d.ts';
import { FormData_pg_depend } from '../../include/catalog/pg_depend.ts';
import { Anum_pg_depend_refclassid, Anum_pg_depend_refobjid, DependReferenceIndexId, DependRelationId } from '../../include/catalog/pg_depend_d.ts';
import { INTERNALlanguageId } from '../../include/catalog/pg_language_d.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { PROKIND_FUNCTION, PROPARALLEL_SAFE, PROVOLATILE_IMMUTABLE, PROVOLATILE_VOLATILE, ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { Anum_pg_type_oid, Anum_pg_type_typacl, Anum_pg_type_typanalyze, Anum_pg_type_typbasetype, Anum_pg_type_typdefault, Anum_pg_type_typdefaultbin, Anum_pg_type_typmodin, Anum_pg_type_typmodout, Anum_pg_type_typowner, Anum_pg_type_typreceive, Anum_pg_type_typsend, Anum_pg_type_typstorage, Anum_pg_type_typsubscript, BOOLOID, BYTEAOID, CHAROID, CSTRINGARRAYOID, CSTRINGOID, FLOAT8OID, INT4OID, INTERNALOID, OIDOID, TEXTOID, TYPALIGN_CHAR, TYPALIGN_DOUBLE, TYPALIGN_INT, TYPALIGN_SHORT, TYPCATEGORY_ARRAY, TYPCATEGORY_ENUM, TYPCATEGORY_RANGE, TYPCATEGORY_USER, TYPSTORAGE_EXTENDED, TYPSTORAGE_EXTERNAL, TYPSTORAGE_MAIN, TYPSTORAGE_PLAIN, TYPTYPE_BASE, TYPTYPE_COMPOSITE, TYPTYPE_DOMAIN, TYPTYPE_ENUM, TYPTYPE_MULTIRANGE, TYPTYPE_PSEUDO, TYPTYPE_RANGE, TypeOidIndexId, TypeRelationId } from '../../include/catalog/pg_type_d.ts';
import { CONSTROID, TYPENAMENSP, TYPEOID } from '../../include/catalog/syscache_ids.ts';
import { DEFAULT_TYPDELIM } from '../../include/commands/typecmds.ts';
import { ExecEvalExprSwitchContext } from '../../include/executor/executor.inline.ts';
import { slot_attisnull, slot_getattr } from '../../include/executor/tuptable.inline.ts';
import { T_CoerceToDomainValue, T_Const, T_Constraint, T_CreateStmt } from '../../include/nodes/nodes.ts';
import { ACL_CREATE, ACL_EXECUTE, ACL_USAGE, CONSTR_ATTR_DEFERRABLE, CONSTR_ATTR_DEFERRED, CONSTR_ATTR_ENFORCED, CONSTR_ATTR_IMMEDIATE, CONSTR_ATTR_NOT_DEFERRABLE, CONSTR_ATTR_NOT_ENFORCED, CONSTR_CHECK, CONSTR_DEFAULT, CONSTR_EXCLUSION, CONSTR_FOREIGN, CONSTR_GENERATED, CONSTR_IDENTITY, CONSTR_NOTNULL, CONSTR_NULL, CONSTR_PRIMARY, CONSTR_UNIQUE, Constraint, CreateStmt, DROP_RESTRICT, FUNC_PARAM_VARIADIC, OBJECT_DOMAIN, OBJECT_FUNCTION, OBJECT_SCHEMA } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { CoerceToDomainValue, ONCOMMIT_NOOP } from '../../include/nodes/primnodes.ts';
import { EXPR_KIND_DOMAIN_CHECK } from '../../include/parser/parse_node.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock, AccessShareLock, NoLock, RowExclusiveLock, ShareLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_OK } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { F_ARRAY_IN, F_ARRAY_OUT, F_ARRAY_RECV, F_ARRAY_SEND, F_ARRAY_SUBSCRIPT_HANDLER, F_ARRAY_TYPANALYZE, F_DOMAIN_IN, F_DOMAIN_RECV, F_ENUM_IN, F_ENUM_OUT, F_ENUM_RECV, F_ENUM_SEND, F_FMGR_INTERNAL_VALIDATOR, F_MULTIRANGE_IN, F_MULTIRANGE_OUT, F_MULTIRANGE_RECV, F_MULTIRANGE_SEND, F_MULTIRANGE_TYPANALYZE, F_NAMEEQ, F_OIDEQ, F_RANGE_IN, F_RANGE_OUT, F_RANGE_RECV, F_RANGE_SEND, F_RANGE_TYPANALYZE, F_RAW_ARRAY_SUBSCRIPT_HANDLER } from '../../include/utils/fmgroids.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocArray, assignAs, byteBox, cloneAs, elemAt, fillAs, firstOf, makeNode, newArray, numbers, padArray, toInt16, toInt8 } from '../../runtime/c.ts';
import { CStringGetDatum, CharGetDatum, DatumGetBool, DatumGetPointer, NameGetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { ObjectAddresses } from '../catalog/dependency.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData, TableScanDescData } from '../../include/access/relscan.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { oidvector, regproc } from '../../include/c.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, ExprState } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { AlterEnumStmt, AlterTypeStmt, ColumnRef, CreateDomainStmt, CreateEnumStmt, CreateRangeStmt, DefElem, DropBehavior, ObjectType, RenameStmt, TypeName } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Const, Expr, RangeVar } from '../../include/nodes/primnodes.ts';
import type { String } from '../../include/nodes/value.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';

/** result structure for get_rels_with_domain() */
export class RelToCheck extends Struct {
  /** opened and locked relation */
  rel: RelationData = null;
  /** number of attributes of interest */
  natts: number = 0;
  /** attribute numbers */
  atts: Arr<number> = null;
  $copy(s: any): void { this.rel = s.rel; this.natts = s.natts; this.atts = s.atts; }
  $clear(): void { this.rel = null; this.natts = 0; this.atts = null; }
  static at(p: RelToCheck, i: number): RelToCheck { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["rel", 0, "ptr", 0], ["natts", 8, "i32", 0], ["atts", 16, "ptr", 0]];
}

/** parameter structure for AlterTypeRecurse() */
export class AlterTypeRecurseParams extends Struct {
  updateStorage: boolean = false;
  updateReceive: boolean = false;
  updateSend: boolean = false;
  updateTypmodin: boolean = false;
  updateTypmodout: boolean = false;
  updateAnalyze: boolean = false;
  updateSubscript: boolean = false;
  storage: number = 0;
  receiveOid: Oid = 0;
  sendOid: Oid = 0;
  typmodinOid: Oid = 0;
  typmodoutOid: Oid = 0;
  analyzeOid: Oid = 0;
  subscriptOid: Oid = 0;
  $copy(s: any): void { this.updateStorage = s.updateStorage; this.updateReceive = s.updateReceive; this.updateSend = s.updateSend; this.updateTypmodin = s.updateTypmodin; this.updateTypmodout = s.updateTypmodout; this.updateAnalyze = s.updateAnalyze; this.updateSubscript = s.updateSubscript; this.storage = s.storage; this.receiveOid = s.receiveOid; this.sendOid = s.sendOid; this.typmodinOid = s.typmodinOid; this.typmodoutOid = s.typmodoutOid; this.analyzeOid = s.analyzeOid; this.subscriptOid = s.subscriptOid; }
  $clear(): void { this.updateStorage = false; this.updateReceive = false; this.updateSend = false; this.updateTypmodin = false; this.updateTypmodout = false; this.updateAnalyze = false; this.updateSubscript = false; this.storage = 0; this.receiveOid = 0; this.sendOid = 0; this.typmodinOid = 0; this.typmodoutOid = 0; this.analyzeOid = 0; this.subscriptOid = 0; }
  static at(p: AlterTypeRecurseParams, i: number): AlterTypeRecurseParams { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["updateStorage", 0, "bool", 0], ["updateReceive", 1, "bool", 0], ["updateSend", 2, "bool", 0], ["updateTypmodin", 3, "bool", 0], ["updateTypmodout", 4, "bool", 0], ["updateAnalyze", 5, "bool", 0], ["updateSubscript", 6, "bool", 0], ["storage", 7, "i8", 0], ["receiveOid", 8, "u32", 0], ["sendOid", 12, "u32", 0], ["typmodinOid", 16, "u32", 0], ["typmodoutOid", 20, "u32", 0], ["analyzeOid", 24, "u32", 0], ["subscriptOid", 28, "u32", 0]];
}

/** For error reports. */
const $c = 'typecmds.c';

// result structure for get_rels_with_domain()
// opened and locked relation
// number of attributes of interest
// attribute numbers
// atts[] is of allocated length RelationGetNumberOfAttributes(rel)
// parameter structure for AlterTypeRecurse()
// Flags indicating which type attributes to update
// New values for relevant attributes
// Potentially set by pg_upgrade_support functions
export let binary_upgrade_next_array_pg_type_oid: Oid = InvalidOid;
export function set_binary_upgrade_next_array_pg_type_oid(v: Oid): Oid { return (binary_upgrade_next_array_pg_type_oid = v); }

export let binary_upgrade_next_mrng_pg_type_oid: Oid = InvalidOid;
export function set_binary_upgrade_next_mrng_pg_type_oid(v: Oid): Oid { return (binary_upgrade_next_mrng_pg_type_oid = v); }

export let binary_upgrade_next_mrng_array_pg_type_oid: Oid = InvalidOid;
export function set_binary_upgrade_next_mrng_array_pg_type_oid(v: Oid): Oid { return (binary_upgrade_next_mrng_array_pg_type_oid = v); }

/**
 * DefineType
 *   Registers a new base type.
 */
export function DefineType(pstate: ParseState, names: List, parameters: List): ObjectAddress {
  const typeName = [null] as Arr<Ptr>;
  let typeNamespace: Oid = 0;
  let internalLength: number = -1; // default: variable-length
  let inputName: List = null;
  let outputName: List = null;
  let receiveName: List = null;
  let sendName: List = null;
  let typmodinName: List = null;
  let typmodoutName: List = null;
  let analyzeName: List = null;
  let subscriptName: List = null;
  let category: number = TYPCATEGORY_USER;
  let preferred: boolean = false;
  let delimiter: number = DEFAULT_TYPDELIM;
  let elemType: Oid = InvalidOid;
  let defaultValue: Ptr = null;
  let byValue: boolean = false;
  let alignment: number = TYPALIGN_INT; // default alignment
  let storage: number = TYPSTORAGE_PLAIN; // default TOAST storage method
  let collation: Oid = InvalidOid;
  const likeTypeEl = [null] as Arr<DefElem>;
  const internalLengthEl = [null] as Arr<DefElem>;
  const inputNameEl = [null] as Arr<DefElem>;
  const outputNameEl = [null] as Arr<DefElem>;
  const receiveNameEl = [null] as Arr<DefElem>;
  const sendNameEl = [null] as Arr<DefElem>;
  const typmodinNameEl = [null] as Arr<DefElem>;
  const typmodoutNameEl = [null] as Arr<DefElem>;
  const analyzeNameEl = [null] as Arr<DefElem>;
  const subscriptNameEl = [null] as Arr<DefElem>;
  const categoryEl = [null] as Arr<DefElem>;
  const preferredEl = [null] as Arr<DefElem>;
  const delimiterEl = [null] as Arr<DefElem>;
  const elemTypeEl = [null] as Arr<DefElem>;
  const defaultValueEl = [null] as Arr<DefElem>;
  const byValueEl = [null] as Arr<DefElem>;
  const alignmentEl = [null] as Arr<DefElem>;
  const storageEl = [null] as Arr<DefElem>;
  const collatableEl = [null] as Arr<DefElem>;
  let inputOid: Oid = 0;
  let outputOid: Oid = 0;
  let receiveOid: Oid = InvalidOid;
  let sendOid: Oid = InvalidOid;
  let typmodinOid: Oid = InvalidOid;
  let typmodoutOid: Oid = InvalidOid;
  let analyzeOid: Oid = InvalidOid;
  let subscriptOid: Oid = InvalidOid;
  let array_type: Ptr = null;
  let array_oid: Oid = 0;
  let typoid: Oid = 0;
  let pl: ListCell = null;
  // As of Postgres 8.4, we require superuser privilege to create a base
  // type.  This is simple paranoia: there are too many ways to mess up the
  // system with an incorrect type definition (for instance, representation
  // parameters that don't match what the C code expects).  In practice it
  // takes superuser privilege to create the I/O functions, and so the
  // former requirement that you own the I/O functions pretty much forced
  // superuserness anyway.  We're just making doubly sure here.
  //
  // XXX re-enable NOT_USED code sections below if you remove this test.
  if (!superuser()) {
    throw ereport(21, $c, 222, 'DefineType')(errcode(16797828), errmsg("must be superuser to create a base type"));
  }
  // Convert list of names to a name and namespace
  typeNamespace = QualifiedNameGetCreationNamespace(names, typeName);
  // Look to see if type already exists.
  typoid = GetSysCacheOid(TYPENAMENSP, 1, CStringGetDatum(typeName[0]), ObjectIdGetDatum(typeNamespace), 0, 0);
  // If it's not a shell, see if it's an autogenerated array type, and if so
  // rename it out of the way.
  if (typoid !== 0 && get_typisdefined(typoid)) {
    if (moveArrayTypeName(typoid, typeName[0], typeNamespace)) {
      typoid = InvalidOid;
    } else {
      throw ereport(21, $c, 254, 'DefineType')(errcode(290948), errmsg("type \"%s\" already exists", typeName[0]));
    }
  }
  let address = new ObjectAddress();
  // If this command is a parameterless CREATE TYPE, then we're just here to
  // make a shell type, so do that (or fail if there already is a shell).
  if (parameters === null) {
    if (typoid !== 0) {
      throw ereport(21, $c, 266, 'DefineType')(errcode(290948), errmsg("type \"%s\" already exists", typeName[0]));
    }
    assignAs(ObjectAddress, address, TypeShellMake(typeName[0], typeNamespace, GetUserId()));
    return address;
  }
  // Otherwise, we must already have a shell type, since there is no other
  // way that the I/O functions could have been created.
  if (typoid === 0) {
    throw ereport(21, $c, 279, 'DefineType')(errcode(290948), errmsg("type \"%s\" does not exist", typeName[0]), errhint("Create the type as a shell type, then create its I/O functions, then do a full CREATE TYPE."));
  }
  // Extract the parameters from the parameter list
  for (let pl__state = { l: parameters, i: 0 } as ForEachState; pl__state.l !== null && pl__state.i < pl__state.l.length ? (pl = ListCell.at(pl__state.l.elements, pl__state.i), 1) : (pl = null, 0); pl__state.i++) {
    const defel: DefElem = pl.ptr_value;
    let defelp: Arr<DefElem> = null;
    if (strcmp(defel.defname, $("like")) === 0) {
      defelp = likeTypeEl;
    } else if (strcmp(defel.defname, $("internallength")) === 0) {
      defelp = internalLengthEl;
    } else if (strcmp(defel.defname, $("input")) === 0) {
      defelp = inputNameEl;
    } else if (strcmp(defel.defname, $("output")) === 0) {
      defelp = outputNameEl;
    } else if (strcmp(defel.defname, $("receive")) === 0) {
      defelp = receiveNameEl;
    } else if (strcmp(defel.defname, $("send")) === 0) {
      defelp = sendNameEl;
    } else if (strcmp(defel.defname, $("typmod_in")) === 0) {
      defelp = typmodinNameEl;
    } else if (strcmp(defel.defname, $("typmod_out")) === 0) {
      defelp = typmodoutNameEl;
    } else if (strcmp(defel.defname, $("analyze")) === 0 || strcmp(defel.defname, $("analyse")) === 0) {
      defelp = analyzeNameEl;
    } else if (strcmp(defel.defname, $("subscript")) === 0) {
      defelp = subscriptNameEl;
    } else if (strcmp(defel.defname, $("category")) === 0) {
      defelp = categoryEl;
    } else if (strcmp(defel.defname, $("preferred")) === 0) {
      defelp = preferredEl;
    } else if (strcmp(defel.defname, $("delimiter")) === 0) {
      defelp = delimiterEl;
    } else if (strcmp(defel.defname, $("element")) === 0) {
      defelp = elemTypeEl;
    } else if (strcmp(defel.defname, $("default")) === 0) {
      defelp = defaultValueEl;
    } else if (strcmp(defel.defname, $("passedbyvalue")) === 0) {
      defelp = byValueEl;
    } else if (strcmp(defel.defname, $("alignment")) === 0) {
      defelp = alignmentEl;
    } else if (strcmp(defel.defname, $("storage")) === 0) {
      defelp = storageEl;
    } else if (strcmp(defel.defname, $("collatable")) === 0) {
      defelp = collatableEl;
    } else {
      // WARNING, not ERROR, for historical backwards-compatibility
      ereport(19, $c, 332, 'DefineType')?.(errcode(16801924), errmsg("type attribute \"%s\" not recognized", defel.defname), parser_errposition(pstate, defel.location));
      continue;
    }
    if (defelp[0] !== null) {
      errorConflictingDefElem(defel, pstate);
    }
    defelp[0] = defel;
  }
  // Now interpret the options; we do this separately so that LIKE can be
  // overridden by other options regardless of the ordering in the parameter
  // list.
  if (likeTypeEl[0]) {
    let likeType: HeapTupleData = null;
    let likeForm: FormData_pg_type = null;
    likeType = typenameType(pstate, defGetTypeName(likeTypeEl[0]), null);
    likeForm = FormData_pg_type.of(GETSTRUCT(likeType));
    internalLength = likeForm.typlen;
    byValue = likeForm.typbyval;
    alignment = likeForm.typalign;
    storage = likeForm.typstorage;
    ReleaseSysCache(likeType);
  }
  if (internalLengthEl[0]) {
    internalLength = toInt16(defGetTypeLength(internalLengthEl[0]));
  }
  if (inputNameEl[0]) {
    inputName = defGetQualifiedName(inputNameEl[0]);
  }
  if (outputNameEl[0]) {
    outputName = defGetQualifiedName(outputNameEl[0]);
  }
  if (receiveNameEl[0]) {
    receiveName = defGetQualifiedName(receiveNameEl[0]);
  }
  if (sendNameEl[0]) {
    sendName = defGetQualifiedName(sendNameEl[0]);
  }
  if (typmodinNameEl[0]) {
    typmodinName = defGetQualifiedName(typmodinNameEl[0]);
  }
  if (typmodoutNameEl[0]) {
    typmodoutName = defGetQualifiedName(typmodoutNameEl[0]);
  }
  if (analyzeNameEl[0]) {
    analyzeName = defGetQualifiedName(analyzeNameEl[0]);
  }
  if (subscriptNameEl[0]) {
    subscriptName = defGetQualifiedName(subscriptNameEl[0]);
  }
  if (categoryEl[0]) {
    const p: Ptr = defGetString(categoryEl[0]);
    category = p.$m.i8[p.$o];
    // restrict to non-control ASCII
    if (category < 32 || category > 126) {
      throw ereport(21, $c, 387, 'DefineType')(errcode(50856066), errmsg("invalid type category \"%s\": must be simple ASCII", p));
    }
  }
  if (preferredEl[0]) {
    preferred = defGetBoolean(preferredEl[0]);
  }
  if (delimiterEl[0]) {
    const p: Ptr = defGetString(delimiterEl[0]);
    delimiter = p.$m.i8[p.$o];
    // XXX shouldn't we restrict the delimiter?
  }
  if (elemTypeEl[0]) {
    elemType = typenameTypeId(null, defGetTypeName(elemTypeEl[0]));
    // disallow arrays of pseudotypes
    if (get_typtype(elemType) === TYPTYPE_PSEUDO) {
      throw ereport(21, $c, 406, 'DefineType')(errcode(67141764), errmsg("array element type cannot be %s", format_type_be(elemType)));
    }
  }
  if (defaultValueEl[0]) {
    defaultValue = defGetString(defaultValueEl[0]);
  }
  if (byValueEl[0]) {
    byValue = defGetBoolean(byValueEl[0]);
  }
  if (alignmentEl[0]) {
    const a: Ptr = defGetString(alignmentEl[0]);
    // Note: if argument was an unquoted identifier, parser will have
    // applied translations to it, so be prepared to recognize translated
    // type names as well as the nominal form.
    if (pg_strcasecmp(a, $("double")) === 0 || pg_strcasecmp(a, $("float8")) === 0 || pg_strcasecmp(a, $("pg_catalog.float8")) === 0) {
      alignment = TYPALIGN_DOUBLE;
    } else if (pg_strcasecmp(a, $("int4")) === 0 || pg_strcasecmp(a, $("pg_catalog.int4")) === 0) {
      alignment = TYPALIGN_INT;
    } else if (pg_strcasecmp(a, $("int2")) === 0 || pg_strcasecmp(a, $("pg_catalog.int2")) === 0) {
      alignment = TYPALIGN_SHORT;
    } else if (pg_strcasecmp(a, $("char")) === 0 || pg_strcasecmp(a, $("pg_catalog.bpchar")) === 0) {
      alignment = TYPALIGN_CHAR;
    } else {
      throw ereport(21, $c, 438, 'DefineType')(errcode(50856066), errmsg("alignment \"%s\" not recognized", a));
    }
  }
  if (storageEl[0]) {
    const a: Ptr = defGetString(storageEl[0]);
    if (pg_strcasecmp(a, $("plain")) === 0) {
      storage = TYPSTORAGE_PLAIN;
    } else if (pg_strcasecmp(a, $("external")) === 0) {
      storage = TYPSTORAGE_EXTERNAL;
    } else if (pg_strcasecmp(a, $("extended")) === 0) {
      storage = TYPSTORAGE_EXTENDED;
    } else if (pg_strcasecmp(a, $("main")) === 0) {
      storage = TYPSTORAGE_MAIN;
    } else {
      throw ereport(21, $c, 455, 'DefineType')(errcode(50856066), errmsg("storage \"%s\" not recognized", a));
    }
  }
  if (collatableEl[0]) {
    collation = defGetBoolean(collatableEl[0]) ? DEFAULT_COLLATION_OID : InvalidOid;
  }
  // make sure we have our required definitions
  if (inputName === null) {
    throw ereport(21, $c, 466, 'DefineType')(errcode(117833860), errmsg("type input function must be specified"));
  }
  if (outputName === null) {
    throw ereport(21, $c, 470, 'DefineType')(errcode(117833860), errmsg("type output function must be specified"));
  }
  if (typmodinName === null && typmodoutName !== null) {
    throw ereport(21, $c, 475, 'DefineType')(errcode(117833860), errmsg("type modifier output function is useless without a type modifier input function"));
  }
  // Convert I/O proc names to OIDs
  inputOid = findTypeInputFunction(inputName, typoid);
  outputOid = findTypeOutputFunction(outputName, typoid);
  if (receiveName) {
    receiveOid = findTypeReceiveFunction(receiveName, typoid);
  }
  if (sendName) {
    sendOid = findTypeSendFunction(sendName, typoid);
  }
  // Convert typmodin/out function proc names to OIDs.
  if (typmodinName) {
    typmodinOid = findTypeTypmodinFunction(typmodinName);
  }
  if (typmodoutName) {
    typmodoutOid = findTypeTypmodoutFunction(typmodoutName);
  }
  // Convert analysis function proc name to an OID. If no analysis function
  // is specified, we'll use zero to select the built-in default algorithm.
  if (analyzeName) {
    analyzeOid = findTypeAnalyzeFunction(analyzeName, typoid);
  }
  // Likewise look up the subscripting function if any.  If it is not
  // specified, but a typelem is specified, allow that if
  // raw_array_subscript_handler can be used.  (This is for backwards
  // compatibility; maybe someday we should throw an error instead.)
  if (subscriptName) {
    subscriptOid = findTypeSubscriptingFunction(subscriptName, typoid);
  } else if (elemType !== 0) {
    if (internalLength > 0 && !byValue && get_typlen(elemType) > 0) {
      subscriptOid = F_RAW_ARRAY_SUBSCRIPT_HANDLER;
    } else {
      throw ereport(21, $c, 517, 'DefineType')(errcode(50856066), errmsg("element type cannot be specified without a subscripting function"));
    }
  }
  // Check permissions on functions.  We choose to require the creator/owner
  // of a type to also own the underlying functions.  Since creating a type
  // is tantamount to granting public execute access on the functions, the
  // minimum sane check would be for execute-with-grant-option.  But we
  // don't have a way to make the type go away if the grant option is
  // revoked, so ownership seems better.
  //
  // XXX For now, this is all unnecessary given the superuser check above.
  // If we ever relax that, these calls likely should be moved into
  // findTypeInputFunction et al, where they could be shared by AlterType.
  // OK, we're done checking, time to make the type.  We must assign the
  // array type OID ahead of calling TypeCreate, since the base type and
  // array type each refer to the other.
  array_oid = AssignTypeArrayOid();
  // now have TypeCreate do all the real work.
  //
  // Note: the pg_type.oid is stored in user tables as array elements (base
  // types) in ArrayType and in composite types in DatumTupleFields.  This
  // oid must be preserved by binary upgrades.
  assignAs(ObjectAddress, address, TypeCreate(InvalidOid, typeName[0], typeNamespace, InvalidOid, 0, GetUserId(), internalLength, TYPTYPE_BASE, category, preferred, delimiter, inputOid, outputOid, receiveOid, sendOid, typmodinOid, typmodoutOid, analyzeOid, subscriptOid, elemType, false, array_oid, InvalidOid, defaultValue, null, byValue, alignment, storage, -1, 0, false, collation));
  // no predetermined type OID
  // type name
  // namespace
  // relation oid (n/a here)
  // relation kind (ditto)
  // owner's ID
  // internal size
  // type-type (base type)
  // type-category
  // is it a preferred type?
  // array element delimiter
  // input procedure
  // output procedure
  // receive procedure
  // send procedure
  // typmodin procedure
  // typmodout procedure
  // analyze procedure
  // subscript procedure
  // element type ID
  // this is not an implicit array type
  // array type we are about to create
  // base type ID (only for domains)
  // default type value
  // no binary form available
  // passed by value
  // required alignment
  // TOAST strategy
  // typMod (Domains only)
  // Array Dimensions of typbasetype
  // Type NOT NULL
  // type's collation
  // Create the array type that goes with it.
  array_type = makeArrayTypeName(typeName[0], typeNamespace);
  // alignment must be TYPALIGN_INT or TYPALIGN_DOUBLE for arrays
  alignment = toInt8(alignment === TYPALIGN_DOUBLE ? TYPALIGN_DOUBLE : TYPALIGN_INT);
  TypeCreate(array_oid, array_type, typeNamespace, InvalidOid, 0, GetUserId(), -1, TYPTYPE_BASE, TYPCATEGORY_ARRAY, false, delimiter, F_ARRAY_IN, F_ARRAY_OUT, F_ARRAY_RECV, F_ARRAY_SEND, typmodinOid, typmodoutOid, F_ARRAY_TYPANALYZE, F_ARRAY_SUBSCRIPT_HANDLER, typoid, true, InvalidOid, InvalidOid, null, null, false, alignment, TYPSTORAGE_EXTENDED, -1, 0, false, collation);
  // force assignment of this type OID
  // type name
  // namespace
  // relation oid (n/a here)
  // relation kind (ditto)
  // owner's ID
  // internal size (always varlena)
  // type-type (base type)
  // type-category (array)
  // array types are never preferred
  // array element delimiter
  // input procedure
  // output procedure
  // receive procedure
  // send procedure
  // typmodin procedure
  // typmodout procedure
  // analyze procedure
  // array subscript procedure
  // element type ID
  // yes this is an array type
  // no further array type
  // base type ID
  // never a default type value
  // binary default isn't sent either
  // never passed by value
  // see above
  // ARRAY is always toastable
  // typMod (Domains only)
  // Array dimensions of typbasetype
  // Type NOT NULL
  // type's collation
  pfree(array_type);
  return address;
}

/** Guts of type deletion. */
export function RemoveTypeById(typeOid: Oid): void {
  let relation: RelationData = null;
  let tup: HeapTupleData = null;
  relation = table_open(TypeRelationId, RowExclusiveLock);
  tup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typeOid));
  if (tup === null) {
    throw elog(21, $c, 669, 'RemoveTypeById')("cache lookup failed for type %u", typeOid);
  }
  CatalogTupleDelete(relation, tup.t_self);
  // If it is an enum, delete the pg_enum entries too; we don't bother with
  // making dependency entries for those, so it has to be done "by hand"
  // here.
  if (FormData_pg_type.of(GETSTRUCT(tup)).typtype === TYPTYPE_ENUM) {
    EnumValuesDelete(typeOid);
  }
  // If it is a range type, delete the pg_range entry too; we don't bother
  // with making a dependency entry for that, so it has to be done "by hand"
  // here.
  if (FormData_pg_type.of(GETSTRUCT(tup)).typtype === TYPTYPE_RANGE) {
    RangeDelete(typeOid);
  }
  ReleaseSysCache(tup);
  table_close(relation, RowExclusiveLock);
}

/**
 * DefineDomain
 *   Registers a new domain.
 */
export function DefineDomain(pstate: ParseState, stmt: CreateDomainStmt): ObjectAddress {
  const domainName = [null] as Arr<Ptr>;
  let domainArrayName: Ptr = null;
  let domainNamespace: Oid = 0;
  let aclresult: AclResult = 0;
  let internalLength: number = 0;
  let inputProcedure: Oid = 0;
  let outputProcedure: Oid = 0;
  let receiveProcedure: Oid = 0;
  let sendProcedure: Oid = 0;
  let analyzeProcedure: Oid = 0;
  let byValue: boolean = false;
  let category: number = 0;
  let delimiter: number = 0;
  let alignment: number = 0;
  let storage: number = 0;
  let typtype: number = 0;
  let datum: Datum = 0;
  const isnull = [false];
  let defaultValue: Ptr = null;
  let defaultValueBin: Ptr = null;
  let saw_default: boolean = false;
  let typNotNull: boolean = false;
  let nullDefined: boolean = false;
  const typNDims: number = list_length(stmt.typeName.arrayBounds);
  let typeTup: HeapTupleData = null;
  const schema: List = stmt.constraints;
  let listptr: ListCell = null;
  let basetypeoid: Oid = 0;
  let old_type_oid: Oid = 0;
  let domaincoll: Oid = 0;
  let domainArrayOid: Oid = 0;
  let baseType: FormData_pg_type = null;
  const basetypeMod = [0];
  let baseColl: Oid = 0;
  // Convert list of names to a name and namespace
  domainNamespace = QualifiedNameGetCreationNamespace(stmt.domainname, domainName);
  // Check we have creation rights in target namespace
  aclresult = object_aclcheck(NamespaceRelationId, domainNamespace, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(domainNamespace));
  }
  if (InSecurityRestrictedOperation() && isAnyTempNamespace(domainNamespace)) {
    throw ereport(21, $c, 751, 'DefineDomain')(errcode(16797828), errmsg("cannot create a type in a temporary schema within security-restricted operation"));
  }
  // Check for collision with an existing type name.  If there is one and
  // it's an autogenerated array, we can rename it out of the way.
  old_type_oid = GetSysCacheOid(TYPENAMENSP, 1, CStringGetDatum(domainName[0]), ObjectIdGetDatum(domainNamespace), 0, 0);
  if (old_type_oid !== 0) {
    if (!moveArrayTypeName(old_type_oid, domainName[0], domainNamespace)) {
      throw ereport(21, $c, 765, 'DefineDomain')(errcode(290948), errmsg("type \"%s\" already exists", domainName[0]));
    }
  }
  // Look up the base type.
  typeTup = typenameType(pstate, stmt.typeName, basetypeMod);
  baseType = FormData_pg_type.of(GETSTRUCT(typeTup));
  basetypeoid = baseType.oid;
  // Base type must be a plain base type, a composite type, another domain,
  // an enum or a range type.  Domains over pseudotypes would create a
  // security hole.  (It would be shorter to code this to just check for
  // pseudotypes; but it seems safer to call out the specific typtypes that
  // are supported, rather than assume that all future typtypes would be
  // automatically supported.)
  typtype = baseType.typtype;
  if (typtype !== TYPTYPE_BASE && typtype !== TYPTYPE_COMPOSITE && typtype !== TYPTYPE_DOMAIN && typtype !== TYPTYPE_ENUM && typtype !== TYPTYPE_RANGE && typtype !== TYPTYPE_MULTIRANGE) {
    throw ereport(21, $c, 792, 'DefineDomain')(errcode(67141764), errmsg("\"%s\" is not a valid base type for a domain", TypeNameToString(stmt.typeName)), parser_errposition(pstate, stmt.typeName.location));
  }
  aclresult = object_aclcheck(TypeRelationId, basetypeoid, GetUserId(), 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error_type(aclresult, basetypeoid);
  }
  // Collect the properties of the new domain.  Some are inherited from the
  // base type, some are not.  If you change any of this inheritance
  // behavior, be sure to update AlterTypeRecurse() to match!
  // Identify the collation if any
  baseColl = baseType.typcollation;
  if (stmt.collClause) {
    domaincoll = get_collation_oid(stmt.collClause.collname, false);
  } else {
    domaincoll = baseColl;
  }
  // Complain if COLLATE is applied to an uncollatable type
  if (domaincoll !== 0 && baseColl === 0) {
    throw ereport(21, $c, 819, 'DefineDomain')(errcode(67141764), errmsg("collations are not supported by type %s", format_type_be(basetypeoid)), parser_errposition(pstate, stmt.typeName.location));
  }
  // passed by value
  byValue = baseType.typbyval;
  // Required Alignment
  alignment = baseType.typalign;
  // TOAST Strategy
  storage = baseType.typstorage;
  // Storage Length
  internalLength = baseType.typlen;
  // Type Category
  category = baseType.typcategory;
  // Array element Delimiter
  delimiter = baseType.typdelim;
  // I/O Functions
  inputProcedure = F_DOMAIN_IN;
  outputProcedure = baseType.typoutput;
  receiveProcedure = F_DOMAIN_RECV;
  sendProcedure = baseType.typsend;
  // Domains never accept typmods, so no typmodin/typmodout needed
  // Analysis function
  analyzeProcedure = baseType.typanalyze;
  // Domains don't need a subscript function, since they are not
  // subscriptable on their own.  If the base type is subscriptable, the
  // parser will reduce the type to the base type before subscripting.
  // Inherited default value
  datum = SysCacheGetAttr(TYPEOID, typeTup, Anum_pg_type_typdefault, isnull);
  if (!isnull[0]) {
    defaultValue = text_to_cstring(DatumGetPointer(datum));
  }
  // Inherited default binary value
  datum = SysCacheGetAttr(TYPEOID, typeTup, Anum_pg_type_typdefaultbin, isnull);
  if (!isnull[0]) {
    defaultValueBin = text_to_cstring(DatumGetPointer(datum));
  }
  // Run through constraints manually to avoid the additional processing
  // conducted by DefineRelation() and friends.
  for (let listptr__state = { l: schema, i: 0 } as ForEachState; listptr__state.l !== null && listptr__state.i < listptr__state.l.length ? (listptr = ListCell.at(listptr__state.l.elements, listptr__state.i), 1) : (listptr = null, 0); listptr__state.i++) {
    const constr: Constraint = listptr.ptr_value;
    if ((constr as any as Node).type !== T_Constraint) {
      throw elog(21, $c, 881, 'DefineDomain')("unrecognized node type: %d", (constr as any as Node).type | 0);
    }
    switch (constr.contype) {
      case CONSTR_DEFAULT:
        // The inherited default value may be overridden by the user
        // with the DEFAULT <expr> clause ... but only once.
        if (saw_default) {
          throw ereport(21, $c, 892, 'DefineDomain')(errcode(16801924), errmsg("multiple default expressions"), parser_errposition(pstate, constr.location));
        }
        saw_default = true;
        if (constr.raw_expr) {
          let defaultExpr: Node = null;
          // Cook the constr->raw_expr into an expression. Note:
          // name is strictly for error message
          defaultExpr = cookDefault(pstate, constr.raw_expr, basetypeoid, basetypeMod[0], domainName[0], 0);
          // If the expression is just a NULL constant, we treat it
          // like not having a default.
          //
          // Note that if the basetype is another domain, we'll see
          // a CoerceToDomain expr here and not discard the default.
          // This is critical because the domain default needs to be
          // retained to override any default that the base domain
          // might have.
          if (defaultExpr === null || defaultExpr.type === T_Const && (defaultExpr as any as Const).constisnull) {
            defaultValue = null;
            defaultValueBin = null;
          } else {
            // Expression must be stored as a nodeToString result,
            // but we also require a valid textual representation
            // (mainly to make life easier for pg_dump).
            defaultValue = deparse_expression(defaultExpr, null, false, false);
            defaultValueBin = nodeToString(defaultExpr);
          }
        } else {
          // No default (can this still happen?)
          defaultValue = null;
          defaultValueBin = null;
        }
        break;
      case CONSTR_NOTNULL:
        if (nullDefined) {
          if (!typNotNull) {
            throw ereport(21, $c, 954, 'DefineDomain')(errcode(16801924), errmsg("conflicting NULL/NOT NULL constraints"), parser_errposition(pstate, constr.location));
          }
          throw ereport(21, $c, 959, 'DefineDomain')(errcode(117833860), errmsg("redundant NOT NULL constraint definition"), parser_errposition(pstate, constr.location));
        }
        if (constr.is_no_inherit) {
          throw ereport(21, $c, 965, 'DefineDomain')(errcode(117833860), errmsg("not-null constraints for domains cannot be marked NO INHERIT"), parser_errposition(pstate, constr.location));
        }
        typNotNull = true;
        nullDefined = true;
        break;
      case CONSTR_NULL:
        if (nullDefined && typNotNull) {
          throw ereport(21, $c, 975, 'DefineDomain')(errcode(16801924), errmsg("conflicting NULL/NOT NULL constraints"), parser_errposition(pstate, constr.location));
        }
        typNotNull = false;
        nullDefined = true;
        break;
      case CONSTR_CHECK:
        // Check constraints are handled after domain creation, as
        // they require the Oid of the domain; at this point we can
        // only check that they're not marked NO INHERIT, because that
        // would be bogus.
        if (constr.is_no_inherit) {
          throw ereport(21, $c, 992, 'DefineDomain')(errcode(117833860), errmsg("check constraints for domains cannot be marked NO INHERIT"), parser_errposition(pstate, constr.location));
        }
        break;
      // All else are error cases
      case CONSTR_UNIQUE:
        throw ereport(21, $c, 1003, 'DefineDomain')(errcode(16801924), errmsg("unique constraints not possible for domains"), parser_errposition(pstate, constr.location));
        break;
      case CONSTR_PRIMARY:
        throw ereport(21, $c, 1010, 'DefineDomain')(errcode(16801924), errmsg("primary key constraints not possible for domains"), parser_errposition(pstate, constr.location));
        break;
      case CONSTR_EXCLUSION:
        throw ereport(21, $c, 1017, 'DefineDomain')(errcode(16801924), errmsg("exclusion constraints not possible for domains"), parser_errposition(pstate, constr.location));
        break;
      case CONSTR_FOREIGN:
        throw ereport(21, $c, 1024, 'DefineDomain')(errcode(16801924), errmsg("foreign key constraints not possible for domains"), parser_errposition(pstate, constr.location));
        break;
      case CONSTR_ATTR_DEFERRABLE:
      case CONSTR_ATTR_NOT_DEFERRABLE:
      case CONSTR_ATTR_DEFERRED:
      case CONSTR_ATTR_IMMEDIATE:
        throw ereport(21, $c, 1034, 'DefineDomain')(errcode(1088), errmsg("specifying constraint deferrability not supported for domains"), parser_errposition(pstate, constr.location));
        break;
      case CONSTR_GENERATED:
      case CONSTR_IDENTITY:
        throw ereport(21, $c, 1042, 'DefineDomain')(errcode(1088), errmsg("specifying GENERATED not supported for domains"), parser_errposition(pstate, constr.location));
        break;
      case CONSTR_ATTR_ENFORCED:
      case CONSTR_ATTR_NOT_ENFORCED:
        throw ereport(21, $c, 1050, 'DefineDomain')(errcode(117833860), errmsg("specifying constraint enforceability not supported for domains"), parser_errposition(pstate, constr.location));
        break;
    }
    // no default, to let compiler warn about missing case
  }
  // The below call to TypeCreate() calls GenerateTypeDependencies(), which
  // adds the dependencies on types.  We are responsible for checking USAGE.
  if (defaultValueBin) {
    CheckUsageOnTypesInExpr(stringToNode(defaultValueBin), null, GetUserId());
  }
  // Allocate OID for array type
  domainArrayOid = AssignTypeArrayOid();
  let address = new ObjectAddress();
  // Have TypeCreate do all the real work.
  assignAs(ObjectAddress, address, TypeCreate(InvalidOid, domainName[0], domainNamespace, InvalidOid, 0, GetUserId(), internalLength, TYPTYPE_DOMAIN, category, false, delimiter, inputProcedure, outputProcedure, receiveProcedure, sendProcedure, InvalidOid, InvalidOid, analyzeProcedure, InvalidOid, InvalidOid, false, domainArrayOid, basetypeoid, defaultValue, defaultValueBin, byValue, alignment, storage, basetypeMod[0], typNDims, typNotNull, domaincoll));
  // no predetermined type OID
  // type name
  // namespace
  // relation oid (n/a here)
  // relation kind (ditto)
  // owner's ID
  // internal size
  // type-type (domain type)
  // type-category
  // domain types are never preferred
  // array element delimiter
  // input procedure
  // output procedure
  // receive procedure
  // send procedure
  // typmodin procedure - none
  // typmodout procedure - none
  // analyze procedure
  // subscript procedure - none
  // no array element type
  // this isn't an array
  // array type we are about to create
  // base type ID
  // default type value (text)
  // default type value (binary)
  // passed by value
  // required alignment
  // TOAST strategy
  // typeMod value
  // Array dimensions for base type
  // Type NOT NULL
  // type's collation
  // Create the array type that goes with it.
  domainArrayName = makeArrayTypeName(domainName[0], domainNamespace);
  // alignment must be TYPALIGN_INT or TYPALIGN_DOUBLE for arrays
  alignment = toInt8(alignment === TYPALIGN_DOUBLE ? TYPALIGN_DOUBLE : TYPALIGN_INT);
  TypeCreate(domainArrayOid, domainArrayName, domainNamespace, InvalidOid, 0, GetUserId(), -1, TYPTYPE_BASE, TYPCATEGORY_ARRAY, false, delimiter, F_ARRAY_IN, F_ARRAY_OUT, F_ARRAY_RECV, F_ARRAY_SEND, InvalidOid, InvalidOid, F_ARRAY_TYPANALYZE, F_ARRAY_SUBSCRIPT_HANDLER, address.objectId, true, InvalidOid, InvalidOid, null, null, false, alignment, TYPSTORAGE_EXTENDED, -1, 0, false, domaincoll);
  // force assignment of this type OID
  // type name
  // namespace
  // relation oid (n/a here)
  // relation kind (ditto)
  // owner's ID
  // internal size (always varlena)
  // type-type (base type)
  // type-category (array)
  // array types are never preferred
  // array element delimiter
  // input procedure
  // output procedure
  // receive procedure
  // send procedure
  // typmodin procedure - none
  // typmodout procedure - none
  // analyze procedure
  // array subscript procedure
  // element type ID
  // yes this is an array type
  // no further array type
  // base type ID
  // never a default type value
  // binary default isn't sent either
  // never passed by value
  // see above
  // ARRAY is always toastable
  // typMod (Domains only)
  // Array dimensions of typbasetype
  // Type NOT NULL
  // type's collation
  pfree(domainArrayName);
  // Process constraints which refer to the domain ID returned by TypeCreate
  for (let listptr__state = { l: schema, i: 0 } as ForEachState; listptr__state.l !== null && listptr__state.i < listptr__state.l.length ? (listptr = ListCell.at(listptr__state.l.elements, listptr__state.i), 1) : (listptr = null, 0); listptr__state.i++) {
    const constr: Constraint = listptr.ptr_value;
    // it must be a Constraint, per check above
    switch (constr.contype) {
      case CONSTR_CHECK:
        domainAddCheckConstraint(address.objectId, domainNamespace, basetypeoid, basetypeMod[0], constr, domainName[0], null, false);
        break;
      case CONSTR_NOTNULL:
        domainAddNotNullConstraint(address.objectId, domainNamespace, basetypeoid, basetypeMod[0], constr, domainName[0], null);
        break;
      // Other constraint types were fully processed above
      default:
        break;
    }
    // CCI so we can detect duplicate constraint names
    CommandCounterIncrement();
  }
  // Now we can clean up.
  ReleaseSysCache(typeTup);
  return address;
}

/**
 * DefineEnum
 *   Registers a new enum.
 */
export function DefineEnum(stmt: CreateEnumStmt): ObjectAddress {
  const enumName = [null] as Arr<Ptr>;
  let enumArrayName: Ptr = null;
  let enumNamespace: Oid = 0;
  let aclresult: AclResult = 0;
  let old_type_oid: Oid = 0;
  let enumArrayOid: Oid = 0;
  // Convert list of names to a name and namespace
  enumNamespace = QualifiedNameGetCreationNamespace(stmt.typeName, enumName);
  // Check we have creation rights in target namespace
  aclresult = object_aclcheck(NamespaceRelationId, enumNamespace, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(enumNamespace));
  }
  if (InSecurityRestrictedOperation() && isAnyTempNamespace(enumNamespace)) {
    throw ereport(21, $c, 1219, 'DefineEnum')(errcode(16797828), errmsg("cannot create a type in a temporary schema within security-restricted operation"));
  }
  // Check for collision with an existing type name.  If there is one and
  // it's an autogenerated array, we can rename it out of the way.
  old_type_oid = GetSysCacheOid(TYPENAMENSP, 1, CStringGetDatum(enumName[0]), ObjectIdGetDatum(enumNamespace), 0, 0);
  if (old_type_oid !== 0) {
    if (!moveArrayTypeName(old_type_oid, enumName[0], enumNamespace)) {
      throw ereport(21, $c, 1233, 'DefineEnum')(errcode(290948), errmsg("type \"%s\" already exists", enumName[0]));
    }
  }
  // Allocate OID for array type
  enumArrayOid = AssignTypeArrayOid();
  let enumTypeAddr = new ObjectAddress();
  // Create the pg_type entry
  assignAs(ObjectAddress, enumTypeAddr, TypeCreate(InvalidOid, enumName[0], enumNamespace, InvalidOid, 0, GetUserId(), 4, TYPTYPE_ENUM, TYPCATEGORY_ENUM, false, DEFAULT_TYPDELIM, F_ENUM_IN, F_ENUM_OUT, F_ENUM_RECV, F_ENUM_SEND, InvalidOid, InvalidOid, InvalidOid, InvalidOid, InvalidOid, false, enumArrayOid, InvalidOid, null, null, true, TYPALIGN_INT, TYPSTORAGE_PLAIN, -1, 0, false, InvalidOid));
  // no predetermined type OID
  // type name
  // namespace
  // relation oid (n/a here)
  // relation kind (ditto)
  // owner's ID
  // internal size
  // type-type (enum type)
  // type-category (enum type)
  // enum types are never preferred
  // array element delimiter
  // input procedure
  // output procedure
  // receive procedure
  // send procedure
  // typmodin procedure - none
  // typmodout procedure - none
  // analyze procedure - default
  // subscript procedure - none
  // element type ID
  // this is not an array type
  // array type we are about to create
  // base type ID (only for domains)
  // never a default type value
  // binary default isn't sent either
  // always passed by value
  // int alignment
  // TOAST strategy always plain
  // typMod (Domains only)
  // Array dimensions of typbasetype
  // Type NOT NULL
  // type's collation
  // Enter the enum's values into pg_enum
  EnumValuesCreate(enumTypeAddr.objectId, stmt.vals);
  // Create the array type that goes with it.
  enumArrayName = makeArrayTypeName(enumName[0], enumNamespace);
  TypeCreate(enumArrayOid, enumArrayName, enumNamespace, InvalidOid, 0, GetUserId(), -1, TYPTYPE_BASE, TYPCATEGORY_ARRAY, false, DEFAULT_TYPDELIM, F_ARRAY_IN, F_ARRAY_OUT, F_ARRAY_RECV, F_ARRAY_SEND, InvalidOid, InvalidOid, F_ARRAY_TYPANALYZE, F_ARRAY_SUBSCRIPT_HANDLER, enumTypeAddr.objectId, true, InvalidOid, InvalidOid, null, null, false, TYPALIGN_INT, TYPSTORAGE_EXTENDED, -1, 0, false, InvalidOid);
  // force assignment of this type OID
  // type name
  // namespace
  // relation oid (n/a here)
  // relation kind (ditto)
  // owner's ID
  // internal size (always varlena)
  // type-type (base type)
  // type-category (array)
  // array types are never preferred
  // array element delimiter
  // input procedure
  // output procedure
  // receive procedure
  // send procedure
  // typmodin procedure - none
  // typmodout procedure - none
  // analyze procedure
  // array subscript procedure
  // element type ID
  // yes this is an array type
  // no further array type
  // base type ID
  // never a default type value
  // binary default isn't sent either
  // never passed by value
  // enums have int align, so do their arrays
  // ARRAY is always toastable
  // typMod (Domains only)
  // Array dimensions of typbasetype
  // Type NOT NULL
  // type's collation
  pfree(enumArrayName);
  return enumTypeAddr;
}

/**
 * AlterEnum
 *   Adds a new label to an existing enum.
 */
export function AlterEnum(stmt: AlterEnumStmt): ObjectAddress {
  let enum_type_oid: Oid = 0;
  let typename: TypeName = null;
  let tup: HeapTupleData = null;
  // Make a TypeName so we can use standard type lookup machinery
  typename = makeTypeNameFromNameList(stmt.typeName);
  enum_type_oid = typenameTypeId(null, typename);
  tup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(enum_type_oid));
  if (tup === null) {
    throw elog(21, $c, 1340, 'AlterEnum')("cache lookup failed for type %u", enum_type_oid);
  }
  // Check it's an enum and check user has permission to ALTER the enum
  checkEnumOwner(tup);
  ReleaseSysCache(tup);
  if (stmt.oldVal) {
    // Rename an existing label
    RenameEnumLabel(enum_type_oid, stmt.oldVal, stmt.newVal);
  } else {
    // Add a new label
    AddEnumLabel(enum_type_oid, stmt.newVal, stmt.newValNeighbor, stmt.newValIsAfter, stmt.skipIfNewValExists);
  }
  if (object_access_hook) {
    RunObjectPostAlterHook(1247, enum_type_oid, 0, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1247;
  address.objectId = enum_type_oid;
  address.objectSubId = 0;
  return address;
}

/**
 * checkEnumOwner
 *
 * Check that the type is actually an enum and that the current user
 * has permission to do ALTER TYPE on it.  Throw an error if not.
 */
export function checkEnumOwner(tup: HeapTupleData): void {
  const typTup: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(tup));
  // Check that this is actually an enum
  if (typTup.typtype !== TYPTYPE_ENUM) {
    throw ereport(21, $c, 1381, 'checkEnumOwner')(errcode(151027844), errmsg("%s is not an enum", format_type_be(typTup.oid)));
  }
  // Permission check: must own type
  if (!object_ownercheck(TypeRelationId, typTup.oid, GetUserId())) {
    aclcheck_error_type(ACLCHECK_NOT_OWNER, typTup.oid);
  }
}

/**
 * DefineRange
 *   Registers a new range type.
 *
 * Perhaps it might be worthwhile to set pg_type.typelem to the base type,
 * and likewise on multiranges to set it to the range type. But having a
 * non-zero typelem is treated elsewhere as a synonym for being an array,
 * and users might have queries with that same assumption.
 */
export function DefineRange(pstate: ParseState, stmt: CreateRangeStmt): ObjectAddress {
  const typeName = [null] as Arr<Ptr>;
  let typeNamespace: Oid = 0;
  let typoid: Oid = 0;
  let rangeArrayName: Ptr = null;
  const multirangeTypeName = [null] as Arr<Ptr>;
  let multirangeArrayName: Ptr = null;
  let multirangeNamespace: Oid = InvalidOid;
  let rangeArrayOid: Oid = 0;
  let multirangeOid: Oid = 0;
  let multirangeArrayOid: Oid = 0;
  let rangeSubtype: Oid = InvalidOid;
  let rangeSubOpclassName: List = null;
  let rangeCollationName: List = null;
  let rangeCanonicalName: List = null;
  let rangeSubtypeDiffName: List = null;
  let rangeSubOpclass: Oid = 0;
  let rangeCollation: Oid = 0;
  let rangeCanonical: regproc = 0;
  let rangeSubtypeDiff: regproc = 0;
  const subtyplen = [0];
  const subtypbyval = [false];
  const subtypalign = byteBox(0);
  let alignment: number = 0;
  let aclresult: AclResult = 0;
  let lc: ListCell = null;
  const rangeConstruct2Oid = [InvalidOid];
  const rangeConstruct3Oid = [InvalidOid];
  const mltrngConstruct0Oid = [InvalidOid];
  const mltrngConstruct1Oid = [InvalidOid];
  const mltrngConstruct2Oid = [InvalidOid];
  let castFuncOid: Oid = 0;
  // Convert list of names to a name and namespace
  typeNamespace = QualifiedNameGetCreationNamespace(stmt.typeName, typeName);
  // Check we have creation rights in target namespace
  aclresult = object_aclcheck(NamespaceRelationId, typeNamespace, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(typeNamespace));
  }
  if (InSecurityRestrictedOperation() && isAnyTempNamespace(typeNamespace)) {
    throw ereport(21, $c, 1450, 'DefineRange')(errcode(16797828), errmsg("cannot create a type in a temporary schema within security-restricted operation"));
  }
  // Look to see if type already exists.
  typoid = GetSysCacheOid(TYPENAMENSP, 1, CStringGetDatum(typeName[0]), ObjectIdGetDatum(typeNamespace), 0, 0);
  // If it's not a shell, see if it's an autogenerated array type, and if so
  // rename it out of the way.
  if (typoid !== 0 && get_typisdefined(typoid)) {
    if (moveArrayTypeName(typoid, typeName[0], typeNamespace)) {
      typoid = InvalidOid;
    } else {
      throw ereport(21, $c, 1470, 'DefineRange')(errcode(290948), errmsg("type \"%s\" already exists", typeName[0]));
    }
  }
  // Unlike DefineType(), we don't insist on a shell type existing first, as
  // it's only needed if the user wants to specify a canonical function.
  // Extract the parameters from the parameter list
  for (let lc__state = { l: stmt.params, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const defel: DefElem = lc.ptr_value;
    if (strcmp(defel.defname, $("subtype")) === 0) {
      if (rangeSubtype !== 0) {
        errorConflictingDefElem(defel, pstate);
      }
      // we can look up the subtype name immediately
      rangeSubtype = typenameTypeId(null, defGetTypeName(defel));
    } else if (strcmp(defel.defname, $("subtype_opclass")) === 0) {
      if (rangeSubOpclassName !== null) {
        errorConflictingDefElem(defel, pstate);
      }
      rangeSubOpclassName = defGetQualifiedName(defel);
    } else if (strcmp(defel.defname, $("collation")) === 0) {
      if (rangeCollationName !== null) {
        errorConflictingDefElem(defel, pstate);
      }
      rangeCollationName = defGetQualifiedName(defel);
    } else if (strcmp(defel.defname, $("canonical")) === 0) {
      if (rangeCanonicalName !== null) {
        errorConflictingDefElem(defel, pstate);
      }
      rangeCanonicalName = defGetQualifiedName(defel);
    } else if (strcmp(defel.defname, $("subtype_diff")) === 0) {
      if (rangeSubtypeDiffName !== null) {
        errorConflictingDefElem(defel, pstate);
      }
      rangeSubtypeDiffName = defGetQualifiedName(defel);
    } else if (strcmp(defel.defname, $("multirange_type_name")) === 0) {
      if (multirangeTypeName[0] !== null) {
        errorConflictingDefElem(defel, pstate);
      }
      // we can look up the subtype name immediately
      multirangeNamespace = QualifiedNameGetCreationNamespace(defGetQualifiedName(defel), multirangeTypeName);
      // Check we have creation rights in target namespace
      aclresult = object_aclcheck(NamespaceRelationId, multirangeNamespace, GetUserId(), 512n);
      if (aclresult !== ACLCHECK_OK) {
        aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(multirangeNamespace));
      }
      if (InSecurityRestrictedOperation() && isAnyTempNamespace(multirangeNamespace)) {
        throw ereport(21, $c, 1533, 'DefineRange')(errcode(16797828), errmsg("cannot create a type in a temporary schema within security-restricted operation"));
      }
    } else {
      throw ereport(21, $c, 1538, 'DefineRange')(errcode(16801924), errmsg("type attribute \"%s\" not recognized", defel.defname));
    }
  }
  // Must have a subtype
  if (rangeSubtype === 0) {
    throw ereport(21, $c, 1546, 'DefineRange')(errcode(16801924), errmsg("type attribute \"subtype\" is required"));
  }
  // disallow ranges of pseudotypes
  if (get_typtype(rangeSubtype) === TYPTYPE_PSEUDO) {
    throw ereport(21, $c, 1551, 'DefineRange')(errcode(67141764), errmsg("range subtype cannot be %s", format_type_be(rangeSubtype)));
  }
  aclresult = object_aclcheck(TypeRelationId, rangeSubtype, GetUserId(), 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error_type(aclresult, rangeSubtype);
  }
  // Identify subopclass
  rangeSubOpclass = findRangeSubOpclass(rangeSubOpclassName, rangeSubtype);
  // Identify collation to use, if any
  if (type_is_collatable(rangeSubtype)) {
    if (rangeCollationName !== null) {
      rangeCollation = get_collation_oid(rangeCollationName, false);
    } else {
      rangeCollation = get_typcollation(rangeSubtype);
    }
  } else {
    if (rangeCollationName !== null) {
      throw ereport(21, $c, 1574, 'DefineRange')(errcode(151027844), errmsg("range collation specified but subtype does not support collation"));
    }
    rangeCollation = InvalidOid;
  }
  // Identify support functions, if provided
  if (rangeCanonicalName !== null) {
    if (typoid === 0) {
      throw ereport(21, $c, 1584, 'DefineRange')(errcode(117833860), errmsg("cannot specify a canonical function without a pre-created shell type"), errhint("Create the type as a shell type, then create its canonicalization function, then do a full CREATE TYPE."));
    }
    rangeCanonical = findRangeCanonicalFunction(rangeCanonicalName, typoid);
  } else {
    rangeCanonical = InvalidOid;
  }
  if (rangeSubtypeDiffName !== null) {
    rangeSubtypeDiff = findRangeSubtypeDiffFunction(rangeSubtypeDiffName, rangeSubtype);
  } else {
    rangeSubtypeDiff = InvalidOid;
  }
  get_typlenbyvalalign(rangeSubtype, subtyplen, subtypbyval, subtypalign);
  // alignment must be TYPALIGN_INT or TYPALIGN_DOUBLE for ranges
  alignment = toInt8(subtypalign.$m.i8[subtypalign.$o] === TYPALIGN_DOUBLE ? TYPALIGN_DOUBLE : TYPALIGN_INT);
  // Allocate OID for array type, its multirange, and its multirange array
  rangeArrayOid = AssignTypeArrayOid();
  multirangeOid = AssignTypeMultirangeOid();
  multirangeArrayOid = AssignTypeMultirangeArrayOid();
  let address = new ObjectAddress();
  // Create the pg_type entry
  assignAs(ObjectAddress, address, TypeCreate(InvalidOid, typeName[0], typeNamespace, InvalidOid, 0, GetUserId(), -1, TYPTYPE_RANGE, TYPCATEGORY_RANGE, false, DEFAULT_TYPDELIM, F_RANGE_IN, F_RANGE_OUT, F_RANGE_RECV, F_RANGE_SEND, InvalidOid, InvalidOid, F_RANGE_TYPANALYZE, InvalidOid, InvalidOid, false, rangeArrayOid, InvalidOid, null, null, false, alignment, TYPSTORAGE_EXTENDED, -1, 0, false, InvalidOid));
  // no predetermined type OID
  // type name
  // namespace
  // relation oid (n/a here)
  // relation kind (ditto)
  // owner's ID
  // internal size (always varlena)
  // type-type (range type)
  // type-category (range type)
  // range types are never preferred
  // array element delimiter
  // input procedure
  // output procedure
  // receive procedure
  // send procedure
  // typmodin procedure - none
  // typmodout procedure - none
  // analyze procedure
  // subscript procedure - none
  // element type ID - none
  // this is not an array type
  // array type we are about to create
  // base type ID (only for domains)
  // never a default type value
  // no binary form available either
  // never passed by value
  // alignment
  // TOAST strategy (always extended)
  // typMod (Domains only)
  // Array dimensions of typbasetype
  // Type NOT NULL
  // type's collation (ranges never have one)
  typoid = address.objectId;
  // Create the multirange that goes with it
  if (multirangeTypeName[0]) {
    let old_typoid: Oid = 0;
    // Look to see if multirange type already exists.
    old_typoid = GetSysCacheOid(TYPENAMENSP, 1, CStringGetDatum(multirangeTypeName[0]), ObjectIdGetDatum(multirangeNamespace), 0, 0);
    // If it's not a shell, see if it's an autogenerated array type, and
    // if so rename it out of the way.
    if (old_typoid !== 0 && get_typisdefined(old_typoid)) {
      if (!moveArrayTypeName(old_typoid, multirangeTypeName[0], multirangeNamespace)) {
        throw ereport(21, $c, 1667, 'DefineRange')(errcode(290948), errmsg("type \"%s\" already exists", multirangeTypeName[0]));
      }
    }
  } else {
    // Generate multirange name automatically
    multirangeNamespace = typeNamespace;
    multirangeTypeName[0] = makeMultirangeTypeName(typeName[0], multirangeNamespace);
  }
  let mltrngaddress = new ObjectAddress();
  assignAs(ObjectAddress, mltrngaddress, TypeCreate(multirangeOid, multirangeTypeName[0], multirangeNamespace, InvalidOid, 0, GetUserId(), -1, TYPTYPE_MULTIRANGE, TYPCATEGORY_RANGE, false, DEFAULT_TYPDELIM, F_MULTIRANGE_IN, F_MULTIRANGE_OUT, F_MULTIRANGE_RECV, F_MULTIRANGE_SEND, InvalidOid, InvalidOid, F_MULTIRANGE_TYPANALYZE, InvalidOid, InvalidOid, false, multirangeArrayOid, InvalidOid, null, null, false, alignment, 120 /* 'x' */, -1, 0, false, InvalidOid));
  // force assignment of this type OID
  // type name
  // namespace
  // relation oid (n/a here)
  // relation kind (ditto)
  // owner's ID
  // internal size (always varlena)
  // type-type (multirange type)
  // type-category (range type)
  // multirange types are never preferred
  // array element delimiter
  // input procedure
  // output procedure
  // receive procedure
  // send procedure
  // typmodin procedure - none
  // typmodout procedure - none
  // analyze procedure
  // subscript procedure - none
  // element type ID - none
  // this is not an array type
  // array type we are about to create
  // base type ID (only for domains)
  // never a default type value
  // no binary form available either
  // never passed by value
  // alignment
  // TOAST strategy (always extended)
  // typMod (Domains only)
  // Array dimensions of typbasetype
  // Type NOT NULL
  // type's collation (ranges never have one)
  // Create the array type that goes with it.
  rangeArrayName = makeArrayTypeName(typeName[0], typeNamespace);
  TypeCreate(rangeArrayOid, rangeArrayName, typeNamespace, InvalidOid, 0, GetUserId(), -1, TYPTYPE_BASE, TYPCATEGORY_ARRAY, false, DEFAULT_TYPDELIM, F_ARRAY_IN, F_ARRAY_OUT, F_ARRAY_RECV, F_ARRAY_SEND, InvalidOid, InvalidOid, F_ARRAY_TYPANALYZE, F_ARRAY_SUBSCRIPT_HANDLER, typoid, true, InvalidOid, InvalidOid, null, null, false, alignment, TYPSTORAGE_EXTENDED, -1, 0, false, InvalidOid);
  // force assignment of this type OID
  // type name
  // namespace
  // relation oid (n/a here)
  // relation kind (ditto)
  // owner's ID
  // internal size (always varlena)
  // type-type (base type)
  // type-category (array)
  // array types are never preferred
  // array element delimiter
  // input procedure
  // output procedure
  // receive procedure
  // send procedure
  // typmodin procedure - none
  // typmodout procedure - none
  // analyze procedure
  // array subscript procedure
  // element type ID
  // yes this is an array type
  // no further array type
  // base type ID
  // never a default type value
  // binary default isn't sent either
  // never passed by value
  // alignment - same as range's
  // ARRAY is always toastable
  // typMod (Domains only)
  // Array dimensions of typbasetype
  // Type NOT NULL
  // typcollation
  pfree(rangeArrayName);
  // Create the multirange's array type
  multirangeArrayName = makeArrayTypeName(multirangeTypeName[0], typeNamespace);
  TypeCreate(multirangeArrayOid, multirangeArrayName, multirangeNamespace, InvalidOid, 0, GetUserId(), -1, TYPTYPE_BASE, TYPCATEGORY_ARRAY, false, DEFAULT_TYPDELIM, F_ARRAY_IN, F_ARRAY_OUT, F_ARRAY_RECV, F_ARRAY_SEND, InvalidOid, InvalidOid, F_ARRAY_TYPANALYZE, F_ARRAY_SUBSCRIPT_HANDLER, multirangeOid, true, InvalidOid, InvalidOid, null, null, false, alignment, 120 /* 'x' */, -1, 0, false, InvalidOid);
  // force assignment of this type OID
  // type name
  // namespace
  // relation oid (n/a here)
  // relation kind (ditto)
  // owner's ID
  // internal size (always varlena)
  // type-type (base type)
  // type-category (array)
  // array types are never preferred
  // array element delimiter
  // input procedure
  // output procedure
  // receive procedure
  // send procedure
  // typmodin procedure - none
  // typmodout procedure - none
  // analyze procedure
  // array subscript procedure
  // element type ID
  // yes this is an array type
  // no further array type
  // base type ID
  // never a default type value
  // binary default isn't sent either
  // never passed by value
  // alignment - same as range's
  // ARRAY is always toastable
  // typMod (Domains only)
  // Array dimensions of typbasetype
  // Type NOT NULL
  // typcollation
  // Ensure these new types are visible to ProcedureCreate
  CommandCounterIncrement();
  // And create the constructor functions for this range type
  makeRangeConstructors(typeName[0], typeNamespace, typoid, rangeSubtype, rangeConstruct2Oid, rangeConstruct3Oid);
  makeMultirangeConstructors(multirangeTypeName[0], typeNamespace, multirangeOid, typoid, rangeArrayOid, mltrngConstruct0Oid, mltrngConstruct1Oid, mltrngConstruct2Oid);
  castFuncOid = mltrngConstruct1Oid[0];
  // Create the entry in pg_range
  RangeCreate(typoid, rangeSubtype, rangeCollation, rangeSubOpclass, rangeCanonical, rangeSubtypeDiff, multirangeOid, rangeConstruct2Oid[0], rangeConstruct3Oid[0], mltrngConstruct0Oid[0], mltrngConstruct1Oid[0], mltrngConstruct2Oid[0]);
  // Create cast from the range type to its multirange type
  CastCreate(typoid, multirangeOid, castFuncOid, InvalidOid, InvalidOid, COERCION_CODE_EXPLICIT, COERCION_METHOD_FUNCTION, DEPENDENCY_INTERNAL);
  pfree(multirangeArrayName);
  return address;
}

/**
 * Because there may exist several range types over the same subtype, the
 * range type can't be uniquely determined from the subtype.  So it's
 * impossible to define a polymorphic constructor; we have to generate new
 * constructor functions explicitly for each range type.
 *
 * We actually define 2 functions, with 2 through 3 arguments.  This is just
 * to offer more convenience for the user.
 *
 * The OIDs of the created functions are returned through the pointer
 * arguments.
 */
let makeRangeConstructors$prosrc: Arr<Ptr> = [$("range_constructor2"), $("range_constructor3")];
let makeRangeConstructors$pronargs: Arr<number> = new Int32Array([2, 3]);

export function makeRangeConstructors(name: Ptr, namespace: Oid, rangeOid: Oid, subtype: Oid, rangeConstruct2_p: Arr<Oid>, rangeConstruct3_p: Arr<Oid>): void {
  let i: number = 0;
  const constructorArgTypes = new Uint32Array(3);
  constructorArgTypes[0] = subtype;
  constructorArgTypes[1] = subtype;
  constructorArgTypes[2] = TEXTOID;
  const referenced = new ObjectAddress();
  referenced.classId = TypeRelationId;
  referenced.objectId = rangeOid;
  referenced.objectSubId = 0;
  let myself = new ObjectAddress();
  for (i = 0; i < 2; i++) {
    let constructorArgTypesVector: oidvector = null;
    constructorArgTypesVector = buildoidvector(constructorArgTypes, makeRangeConstructors$pronargs[i]);
    assignAs(ObjectAddress, myself, ProcedureCreate(name, namespace, false, false, rangeOid, BOOTSTRAP_SUPERUSERID, INTERNALlanguageId, F_FMGR_INTERNAL_VALIDATOR, makeRangeConstructors$prosrc[i], null, null, PROKIND_FUNCTION, false, false, false, PROVOLATILE_IMMUTABLE, PROPARALLEL_SAFE, constructorArgTypesVector, 0, 0, 0, null, 0, null, 0, InvalidOid, Math.fround(1), Math.fround(0)));
    // name: same as range type
    // namespace
    // replace
    // returns set
    // return type
    // proowner
    // language
    // language validator
    // prosrc
    // probin
    // prosqlbody
    // security_definer
    // leakproof
    // isStrict
    // volatility
    // parallel safety
    // parameterTypes
    // allParameterTypes
    // parameterModes
    // parameterNames
    // parameterDefaults
    // trftypes
    // trfoids
    // proconfig
    // prosupport
    // procost
    // prorows
    // Make the constructors internally-dependent on the range type so
    // that they go away silently when the type is dropped.  Note that
    // pg_dump depends on this choice to avoid dumping the constructors.
    recordDependencyOn(myself, referenced, DEPENDENCY_INTERNAL);
    if (makeRangeConstructors$pronargs[i] === 2) {
      rangeConstruct2_p[0] = myself.objectId;
    } else if (makeRangeConstructors$pronargs[i] === 3) {
      rangeConstruct3_p[0] = myself.objectId;
    }
  }
}

/**
 * We make a separate multirange constructor for each range type
 * so its name can include the base type, like range constructors do.
 * If we had an anyrangearray polymorphic type we could use it here,
 * but since each type has its own constructor name there's no need.
 *
 * The OIDs of the created functions are returned through the pointer
 * arguments.
 */
export function makeMultirangeConstructors(name: Ptr, namespace: Oid, multirangeOid: Oid, rangeOid_in: Oid, rangeArrayOid_in: Oid, mltrngConstruct0_p: Arr<Oid>, mltrngConstruct1_p: Arr<Oid>, mltrngConstruct2_p: Arr<Oid>): void {
  const rangeOid = [rangeOid_in];
  const rangeArrayOid = [rangeArrayOid_in];
  let argtypes: oidvector = null;
  const allParamTypes: Datum[] = [0];
  let allParameterTypes: ArrayType = null;
  const paramModes: Datum[] = [0];
  let parameterModes: ArrayType = null;
  const referenced = new ObjectAddress();
  referenced.classId = TypeRelationId;
  referenced.objectId = multirangeOid;
  referenced.objectSubId = 0;
  // 0-arg constructor - for empty multiranges
  argtypes = buildoidvector(null, 0);
  let myself = new ObjectAddress();
  assignAs(ObjectAddress, myself, ProcedureCreate(name, namespace, false, false, multirangeOid, BOOTSTRAP_SUPERUSERID, INTERNALlanguageId, F_FMGR_INTERNAL_VALIDATOR, $("multirange_constructor0"), null, null, PROKIND_FUNCTION, false, false, true, PROVOLATILE_IMMUTABLE, PROPARALLEL_SAFE, argtypes, 0, 0, 0, null, 0, null, 0, InvalidOid, Math.fround(1), Math.fround(0)));
  // name: same as multirange type
  // replace
  // returns set
  // return type
  // proowner
  // language
  // prosrc
  // probin
  // prosqlbody
  // security_definer
  // leakproof
  // isStrict
  // volatility
  // parallel safety
  // parameterTypes
  // allParameterTypes
  // parameterModes
  // parameterNames
  // parameterDefaults
  // trftypes
  // trfoids
  // proconfig
  // prosupport
  // procost
  // prorows
  // Make the constructor internally-dependent on the multirange type so
  // that they go away silently when the type is dropped.  Note that pg_dump
  // depends on this choice to avoid dumping the constructors.
  recordDependencyOn(myself, referenced, DEPENDENCY_INTERNAL);
  mltrngConstruct0_p[0] = myself.objectId;
  pfree(argtypes);
  // 1-arg constructor - for casts
  //
  // In theory we shouldn't need both this and the vararg (n-arg)
  // constructor, but having a separate 1-arg function lets us define casts
  // against it.
  argtypes = buildoidvector(rangeOid, 1);
  assignAs(ObjectAddress, myself, ProcedureCreate(name, namespace, false, false, multirangeOid, BOOTSTRAP_SUPERUSERID, INTERNALlanguageId, F_FMGR_INTERNAL_VALIDATOR, $("multirange_constructor1"), null, null, PROKIND_FUNCTION, false, false, true, PROVOLATILE_IMMUTABLE, PROPARALLEL_SAFE, argtypes, 0, 0, 0, null, 0, null, 0, InvalidOid, Math.fround(1), Math.fround(0)));
  // name: same as multirange type
  // replace
  // returns set
  // return type
  // proowner
  // language
  // prosrc
  // probin
  // prosqlbody
  // security_definer
  // leakproof
  // isStrict
  // volatility
  // parallel safety
  // parameterTypes
  // allParameterTypes
  // parameterModes
  // parameterNames
  // parameterDefaults
  // trftypes
  // trfoids
  // proconfig
  // prosupport
  // procost
  // prorows
  // ditto
  recordDependencyOn(myself, referenced, DEPENDENCY_INTERNAL);
  mltrngConstruct1_p[0] = myself.objectId;
  pfree(argtypes);
  // n-arg constructor - vararg
  argtypes = buildoidvector(rangeArrayOid, 1);
  allParamTypes[0] = ObjectIdGetDatum(rangeArrayOid[0]);
  allParameterTypes = construct_array_builtin(allParamTypes, 1, OIDOID);
  paramModes[0] = CharGetDatum(FUNC_PARAM_VARIADIC);
  parameterModes = construct_array_builtin(paramModes, 1, CHAROID);
  assignAs(ObjectAddress, myself, ProcedureCreate(name, namespace, false, false, multirangeOid, BOOTSTRAP_SUPERUSERID, INTERNALlanguageId, F_FMGR_INTERNAL_VALIDATOR, $("multirange_constructor2"), null, null, PROKIND_FUNCTION, false, false, true, PROVOLATILE_IMMUTABLE, PROPARALLEL_SAFE, argtypes, allParameterTypes ?? 0, parameterModes ?? 0, 0, null, 0, null, 0, InvalidOid, Math.fround(1), Math.fround(0)));
  // name: same as multirange type
  // replace
  // returns set
  // return type
  // proowner
  // language
  // prosrc
  // probin
  // prosqlbody
  // security_definer
  // leakproof
  // isStrict
  // volatility
  // parallel safety
  // parameterTypes
  // allParameterTypes
  // parameterModes
  // parameterNames
  // parameterDefaults
  // trftypes
  // trfoids
  // proconfig
  // prosupport
  // procost
  // prorows
  // ditto
  recordDependencyOn(myself, referenced, DEPENDENCY_INTERNAL);
  mltrngConstruct2_p[0] = myself.objectId;
  pfree(argtypes);
  pfree(allParameterTypes);
  pfree(parameterModes);
}

/**
 * Find suitable I/O and other support functions for a type.
 *
 * typeOid is the type's OID (which will already exist, if only as a shell
 * type).
 */
export function findTypeInputFunction(procname: List, typeOid: Oid): Oid {
  let procOid: Oid = 0;
  let procOid2: Oid = 0;
  const argList = new Uint32Array(3);
  // Input functions can take a single argument of type CSTRING, or three
  // arguments (string, typioparam OID, typmod).  Whine about ambiguity if
  // both forms exist.
  argList[0] = CSTRINGOID;
  argList[1] = OIDOID;
  argList[2] = INT4OID;
  procOid = LookupFuncName(procname, 1, argList, true);
  procOid2 = LookupFuncName(procname, 3, argList, true);
  if (procOid !== 0) {
    if (procOid2 !== 0) {
      throw ereport(21, $c, 2079, 'findTypeInputFunction')(errcode(84439172), errmsg("type input function %s has multiple matches", NameListToString(procname)));
    }
  } else {
    procOid = procOid2;
    // If not found, reference the 1-argument signature in error msg
    if (procOid === 0) {
      throw ereport(21, $c, 2089, 'findTypeInputFunction')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(procname, 1, null, argList)));
    }
  }
  // Input functions must return the target type.
  if (get_func_rettype(procOid) !== typeOid) {
    throw ereport(21, $c, 2097, 'findTypeInputFunction')(errcode(117833860), errmsg("type input function %s must return type %s", NameListToString(procname), format_type_be(typeOid)));
  }
  // Print warnings if any of the type's I/O functions are marked volatile.
  // There is a general assumption that I/O functions are stable or
  // immutable; this allows us for example to mark record_in/record_out
  // stable rather than volatile.  Ideally we would throw errors not just
  // warnings here; but since this check is new as of 9.5, and since the
  // volatility marking might be just an error-of-omission and not a true
  // indication of how the function behaves, we'll let it pass as a warning
  // for now.
  if (func_volatile(procOid) === PROVOLATILE_VOLATILE) {
    ereport(19, $c, 2113, 'findTypeInputFunction')?.(errcode(117833860), errmsg("type input function %s should not be volatile", NameListToString(procname)));
  }
  return procOid;
}

export function findTypeOutputFunction(procname: List, typeOid: Oid): Oid {
  let procOid: Oid = 0;
  const argList = new Uint32Array(1);
  // Output functions always take a single argument of the type and return
  // cstring.
  argList[0] = typeOid;
  procOid = LookupFuncName(procname, 1, argList, true);
  if (procOid === 0) {
    throw ereport(21, $c, 2135, 'findTypeOutputFunction')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(procname, 1, null, argList)));
  }
  if (get_func_rettype(procOid) !== CSTRINGOID) {
    throw ereport(21, $c, 2141, 'findTypeOutputFunction')(errcode(117833860), errmsg("type output function %s must return type %s", NameListToString(procname), "cstring"));
  }
  // Just a warning for now, per comments in findTypeInputFunction
  if (func_volatile(procOid) === PROVOLATILE_VOLATILE) {
    ereport(19, $c, 2148, 'findTypeOutputFunction')?.(errcode(117833860), errmsg("type output function %s should not be volatile", NameListToString(procname)));
  }
  return procOid;
}

export function findTypeReceiveFunction(procname: List, typeOid: Oid): Oid {
  let procOid: Oid = 0;
  let procOid2: Oid = 0;
  const argList = new Uint32Array(3);
  // Receive functions can take a single argument of type INTERNAL, or three
  // arguments (internal, typioparam OID, typmod).  Whine about ambiguity if
  // both forms exist.
  argList[0] = INTERNALOID;
  argList[1] = OIDOID;
  argList[2] = INT4OID;
  procOid = LookupFuncName(procname, 1, argList, true);
  procOid2 = LookupFuncName(procname, 3, argList, true);
  if (procOid !== 0) {
    if (procOid2 !== 0) {
      throw ereport(21, $c, 2177, 'findTypeReceiveFunction')(errcode(84439172), errmsg("type receive function %s has multiple matches", NameListToString(procname)));
    }
  } else {
    procOid = procOid2;
    // If not found, reference the 1-argument signature in error msg
    if (procOid === 0) {
      throw ereport(21, $c, 2187, 'findTypeReceiveFunction')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(procname, 1, null, argList)));
    }
  }
  // Receive functions must return the target type.
  if (get_func_rettype(procOid) !== typeOid) {
    throw ereport(21, $c, 2195, 'findTypeReceiveFunction')(errcode(117833860), errmsg("type receive function %s must return type %s", NameListToString(procname), format_type_be(typeOid)));
  }
  // Just a warning for now, per comments in findTypeInputFunction
  if (func_volatile(procOid) === PROVOLATILE_VOLATILE) {
    ereport(19, $c, 2202, 'findTypeReceiveFunction')?.(errcode(117833860), errmsg("type receive function %s should not be volatile", NameListToString(procname)));
  }
  return procOid;
}

export function findTypeSendFunction(procname: List, typeOid: Oid): Oid {
  let procOid: Oid = 0;
  const argList = new Uint32Array(1);
  // Send functions always take a single argument of the type and return
  // bytea.
  argList[0] = typeOid;
  procOid = LookupFuncName(procname, 1, argList, true);
  if (procOid === 0) {
    throw ereport(21, $c, 2224, 'findTypeSendFunction')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(procname, 1, null, argList)));
  }
  if (get_func_rettype(procOid) !== BYTEAOID) {
    throw ereport(21, $c, 2230, 'findTypeSendFunction')(errcode(117833860), errmsg("type send function %s must return type %s", NameListToString(procname), "bytea"));
  }
  // Just a warning for now, per comments in findTypeInputFunction
  if (func_volatile(procOid) === PROVOLATILE_VOLATILE) {
    ereport(19, $c, 2237, 'findTypeSendFunction')?.(errcode(117833860), errmsg("type send function %s should not be volatile", NameListToString(procname)));
  }
  return procOid;
}

export function findTypeTypmodinFunction(procname: List): Oid {
  let procOid: Oid = 0;
  const argList = new Uint32Array(1);
  // typmodin functions always take one cstring[] argument and return int4.
  argList[0] = CSTRINGARRAYOID;
  procOid = LookupFuncName(procname, 1, argList, true);
  if (procOid === 0) {
    throw ereport(21, $c, 2258, 'findTypeTypmodinFunction')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(procname, 1, null, argList)));
  }
  if (get_func_rettype(procOid) !== INT4OID) {
    throw ereport(21, $c, 2264, 'findTypeTypmodinFunction')(errcode(117833860), errmsg("typmod_in function %s must return type %s", NameListToString(procname), "integer"));
  }
  // Just a warning for now, per comments in findTypeInputFunction
  if (func_volatile(procOid) === PROVOLATILE_VOLATILE) {
    ereport(19, $c, 2271, 'findTypeTypmodinFunction')?.(errcode(117833860), errmsg("type modifier input function %s should not be volatile", NameListToString(procname)));
  }
  return procOid;
}

export function findTypeTypmodoutFunction(procname: List): Oid {
  let procOid: Oid = 0;
  const argList = new Uint32Array(1);
  // typmodout functions always take one int4 argument and return cstring.
  argList[0] = INT4OID;
  procOid = LookupFuncName(procname, 1, argList, true);
  if (procOid === 0) {
    throw ereport(21, $c, 2292, 'findTypeTypmodoutFunction')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(procname, 1, null, argList)));
  }
  if (get_func_rettype(procOid) !== CSTRINGOID) {
    throw ereport(21, $c, 2298, 'findTypeTypmodoutFunction')(errcode(117833860), errmsg("typmod_out function %s must return type %s", NameListToString(procname), "cstring"));
  }
  // Just a warning for now, per comments in findTypeInputFunction
  if (func_volatile(procOid) === PROVOLATILE_VOLATILE) {
    ereport(19, $c, 2305, 'findTypeTypmodoutFunction')?.(errcode(117833860), errmsg("type modifier output function %s should not be volatile", NameListToString(procname)));
  }
  return procOid;
}

export function findTypeAnalyzeFunction(procname: List, typeOid: Oid): Oid {
  let procOid: Oid = 0;
  const argList = new Uint32Array(1);
  // Analyze functions always take one INTERNAL argument and return bool.
  argList[0] = INTERNALOID;
  procOid = LookupFuncName(procname, 1, argList, true);
  if (procOid === 0) {
    throw ereport(21, $c, 2326, 'findTypeAnalyzeFunction')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(procname, 1, null, argList)));
  }
  if (get_func_rettype(procOid) !== BOOLOID) {
    throw ereport(21, $c, 2332, 'findTypeAnalyzeFunction')(errcode(117833860), errmsg("type analyze function %s must return type %s", NameListToString(procname), "boolean"));
  }
  return procOid;
}

export function findTypeSubscriptingFunction(procname: List, typeOid: Oid): Oid {
  let procOid: Oid = 0;
  const argList = new Uint32Array(1);
  // Subscripting support functions always take one INTERNAL argument and
  // return INTERNAL.  (The argument is not used, but we must have it to
  // maintain type safety.)
  argList[0] = INTERNALOID;
  procOid = LookupFuncName(procname, 1, argList, true);
  if (procOid === 0) {
    throw ereport(21, $c, 2355, 'findTypeSubscriptingFunction')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(procname, 1, null, argList)));
  }
  if (get_func_rettype(procOid) !== INTERNALOID) {
    throw ereport(21, $c, 2361, 'findTypeSubscriptingFunction')(errcode(117833860), errmsg("type subscripting function %s must return type %s", NameListToString(procname), "internal"));
  }
  // We disallow array_subscript_handler() from being selected explicitly,
  // since that must only be applied to autogenerated array types.
  if (procOid === F_ARRAY_SUBSCRIPT_HANDLER) {
    throw ereport(21, $c, 2371, 'findTypeSubscriptingFunction')(errcode(117833860), errmsg("user-defined types cannot use subscripting function %s", NameListToString(procname)));
  }
  return procOid;
}

// Find suitable support functions and opclasses for a range type.

/**
 * Find named btree opclass for subtype, or default btree opclass if
 * opcname is NIL.
 */
export function findRangeSubOpclass(opcname: List, subtype: Oid): Oid {
  let opcid: Oid = 0;
  let opInputType: Oid = 0;
  if (opcname !== null) {
    opcid = get_opclass_oid(BTREE_AM_OID, opcname, false);
    // Verify that the operator class accepts this datatype. Note we will
    // accept binary compatibility.
    opInputType = get_opclass_input_type(opcid);
    if (!IsBinaryCoercible(subtype, opInputType)) {
      throw ereport(21, $c, 2403, 'findRangeSubOpclass')(errcode(67141764), errmsg("operator class \"%s\" does not accept data type %s", NameListToString(opcname), format_type_be(subtype)));
    }
  } else {
    opcid = GetDefaultOpClass(subtype, BTREE_AM_OID);
    if (opcid === 0) {
      // We spell the error message identically to ResolveOpClass
      throw ereport(21, $c, 2415, 'findRangeSubOpclass')(errcode(67137668), errmsg("data type %s has no default operator class for access method \"%s\"", format_type_be(subtype), "btree"), errhint("You must specify an operator class for the range type or define a default operator class for the subtype."));
    }
  }
  return opcid;
}

export function findRangeCanonicalFunction(procname: List, typeOid: Oid): Oid {
  let procOid: Oid = 0;
  let aclresult: AclResult = 0;
  const argList = new Uint32Array(1);
  // Range canonical functions must take and return the range type, and must
  // be immutable.
  argList[0] = typeOid;
  procOid = LookupFuncName(procname, 1, argList, true);
  if (procOid === 0) {
    throw ereport(21, $c, 2442, 'findRangeCanonicalFunction')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(procname, 1, null, argList)));
  }
  if (get_func_rettype(procOid) !== typeOid) {
    throw ereport(21, $c, 2448, 'findRangeCanonicalFunction')(errcode(117833860), errmsg("range canonical function %s must return range type", func_signature_string(procname, 1, null, argList)));
  }
  if (func_volatile(procOid) !== PROVOLATILE_IMMUTABLE) {
    throw ereport(21, $c, 2454, 'findRangeCanonicalFunction')(errcode(117833860), errmsg("range canonical function %s must be immutable", func_signature_string(procname, 1, null, argList)));
  }
  // Also, range type's creator must have permission to call function
  aclresult = object_aclcheck(ProcedureRelationId, procOid, GetUserId(), 128n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(procOid));
  }
  return procOid;
}

export function findRangeSubtypeDiffFunction(procname: List, subtype: Oid): Oid {
  let procOid: Oid = 0;
  let aclresult: AclResult = 0;
  const argList = new Uint32Array(2);
  // Range subtype diff functions must take two arguments of the subtype,
  // must return float8, and must be immutable.
  argList[0] = subtype;
  argList[1] = subtype;
  procOid = LookupFuncName(procname, 2, argList, true);
  if (procOid === 0) {
    throw ereport(21, $c, 2484, 'findRangeSubtypeDiffFunction')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(procname, 2, null, argList)));
  }
  if (get_func_rettype(procOid) !== FLOAT8OID) {
    throw ereport(21, $c, 2490, 'findRangeSubtypeDiffFunction')(errcode(117833860), errmsg("range subtype diff function %s must return type %s", func_signature_string(procname, 2, null, argList), "double precision"));
  }
  if (func_volatile(procOid) !== PROVOLATILE_IMMUTABLE) {
    throw ereport(21, $c, 2497, 'findRangeSubtypeDiffFunction')(errcode(117833860), errmsg("range subtype diff function %s must be immutable", func_signature_string(procname, 2, null, argList)));
  }
  // Also, range type's creator must have permission to call function
  aclresult = object_aclcheck(ProcedureRelationId, procOid, GetUserId(), 128n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(procOid));
  }
  return procOid;
}

/**
 * AssignTypeArrayOid
 *
 * Pre-assign the type's array OID for use in pg_type.typarray
 */
export function AssignTypeArrayOid(): Oid {
  let type_array_oid: Oid = 0;
  // Use binary-upgrade override for pg_type.typarray?
  if (IsBinaryUpgrade) {
    if (binary_upgrade_next_array_pg_type_oid === 0) {
      throw ereport(21, $c, 2524, 'AssignTypeArrayOid')(errcode(50856066), errmsg("pg_type array OID value not set when in binary upgrade mode"));
    }
    type_array_oid = binary_upgrade_next_array_pg_type_oid;
    binary_upgrade_next_array_pg_type_oid = InvalidOid;
  } else {
    const pg_type: RelationData = table_open(TypeRelationId, AccessShareLock);
    type_array_oid = GetNewOidWithIndex(pg_type, TypeOidIndexId, Anum_pg_type_oid);
    table_close(pg_type, AccessShareLock);
  }
  return type_array_oid;
}

/**
 * AssignTypeMultirangeOid
 *
 * Pre-assign the range type's multirange OID for use in pg_type.oid
 */
export function AssignTypeMultirangeOid(): Oid {
  let type_multirange_oid: Oid = 0;
  // Use binary-upgrade override for pg_type.oid?
  if (IsBinaryUpgrade) {
    if (binary_upgrade_next_mrng_pg_type_oid === 0) {
      throw ereport(21, $c, 2557, 'AssignTypeMultirangeOid')(errcode(50856066), errmsg("pg_type multirange OID value not set when in binary upgrade mode"));
    }
    type_multirange_oid = binary_upgrade_next_mrng_pg_type_oid;
    binary_upgrade_next_mrng_pg_type_oid = InvalidOid;
  } else {
    const pg_type: RelationData = table_open(TypeRelationId, AccessShareLock);
    type_multirange_oid = GetNewOidWithIndex(pg_type, TypeOidIndexId, Anum_pg_type_oid);
    table_close(pg_type, AccessShareLock);
  }
  return type_multirange_oid;
}

/**
 * AssignTypeMultirangeArrayOid
 *
 * Pre-assign the range type's multirange array OID for use in pg_type.typarray
 */
export function AssignTypeMultirangeArrayOid(): Oid {
  let type_multirange_array_oid: Oid = 0;
  // Use binary-upgrade override for pg_type.oid?
  if (IsBinaryUpgrade) {
    if (binary_upgrade_next_mrng_array_pg_type_oid === 0) {
      throw ereport(21, $c, 2590, 'AssignTypeMultirangeArrayOid')(errcode(50856066), errmsg("pg_type multirange array OID value not set when in binary upgrade mode"));
    }
    type_multirange_array_oid = binary_upgrade_next_mrng_array_pg_type_oid;
    binary_upgrade_next_mrng_array_pg_type_oid = InvalidOid;
  } else {
    const pg_type: RelationData = table_open(TypeRelationId, AccessShareLock);
    type_multirange_array_oid = GetNewOidWithIndex(pg_type, TypeOidIndexId, Anum_pg_type_oid);
    table_close(pg_type, AccessShareLock);
  }
  return type_multirange_array_oid;
}

/**
 * DefineCompositeType
 *
 * Create a Composite Type relation.
 * `DefineRelation' does all the work, we just provide the correct
 * arguments!
 *
 * If the relation already exists, then 'DefineRelation' will abort
 * the xact...
 *
 * Return type is the new type's object address.
 */
export function DefineCompositeType(typevar: RangeVar, coldeflist: List): ObjectAddress {
  const createStmt: CreateStmt = makeNode(CreateStmt, T_CreateStmt);
  let old_type_oid: Oid = 0;
  let typeNamespace: Oid = 0;
  // now set the parameters for keys/inheritance etc. All of these are
  // uninteresting for composite types...
  createStmt.relation = typevar;
  createStmt.tableElts = coldeflist;
  createStmt.inhRelations = null;
  createStmt.constraints = null;
  createStmt.options = null;
  createStmt.oncommit = ONCOMMIT_NOOP;
  createStmt.tablespacename = null;
  createStmt.if_not_exists = false;
  // Check for collision with an existing type name. If there is one and
  // it's an autogenerated array, we can rename it out of the way.  This
  // check is here mainly to get a better error message about a "type"
  // instead of below about a "relation".
  typeNamespace = RangeVarGetAndCheckCreationNamespace(createStmt.relation, NoLock, null);
  RangeVarAdjustRelationPersistence(createStmt.relation, typeNamespace);
  old_type_oid = GetSysCacheOid(TYPENAMENSP, 1, CStringGetDatum(createStmt.relation.relname), ObjectIdGetDatum(typeNamespace), 0, 0);
  if (old_type_oid !== 0) {
    if (!moveArrayTypeName(old_type_oid, createStmt.relation.relname, typeNamespace)) {
      throw ereport(21, $c, 2660, 'DefineCompositeType')(errcode(290948), errmsg("type \"%s\" already exists", createStmt.relation.relname));
    }
  }
  const address = new ObjectAddress();
  // Finally create the relation.  This also creates the type.
  DefineRelation(createStmt, RELKIND_COMPOSITE_TYPE, InvalidOid, address, null);
  return address;
}

/**
 * AlterDomainDefault
 *
 * Routine implementing ALTER DOMAIN SET/DROP DEFAULT statements.
 *
 * Returns ObjectAddress of the modified domain.
 */
export function AlterDomainDefault(names: List, defaultRaw: Node): ObjectAddress {
  let typename: TypeName = null;
  let domainoid: Oid = 0;
  let tup: HeapTupleData = null;
  let pstate: ParseState = null;
  let rel: RelationData = null;
  let defaultValue: Ptr = null;
  let defaultExpr: Node = null; // NULL if no default specified
  let newtuple: HeapTupleData = null;
  let typTup: FormData_pg_type = null;
  // Make a TypeName so we can use standard type lookup machinery
  typename = makeTypeNameFromNameList(names);
  domainoid = typenameTypeId(null, typename);
  // Look up the domain in the type table
  rel = table_open(TypeRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(TYPEOID, ObjectIdGetDatum(domainoid), 0, 0, 0);
  if (tup === null) {
    throw elog(21, $c, 2707, 'AlterDomainDefault')("cache lookup failed for type %u", domainoid);
  }
  typTup = FormData_pg_type.of(GETSTRUCT(tup));
  // Check it's a domain and check user has permission for ALTER DOMAIN
  checkDomainOwner(tup);
  const new_record_repl = padArray(newArray(32, false), [false]);
  const new_record_nulls = padArray(newArray(32, false), [false]);
  const new_record = padArray(newArray<Datum>(32, 0), [0]);
  // Setup new tuple
  // Store the new default into the tuple
  if (defaultRaw) {
    // Create a dummy ParseState for transformExpr
    pstate = make_parsestate(null);
    // Cook the colDef->raw_expr into an expression. Note: Name is
    // strictly for error message
    defaultExpr = cookDefault(pstate, defaultRaw, typTup.typbasetype, typTup.typtypmod, typTup.typname.data, 0);
    // If the expression is just a NULL constant, we treat the command
    // like ALTER ... DROP DEFAULT.  (But see note for same test in
    // DefineDomain.)
    if (defaultExpr === null || defaultExpr.type === T_Const && (defaultExpr as any as Const).constisnull) {
      // Default is NULL, drop it
      defaultExpr = null;
      new_record_nulls[Anum_pg_type_typdefaultbin - 1] = true;
      new_record_repl[Anum_pg_type_typdefaultbin - 1] = true;
      new_record_nulls[Anum_pg_type_typdefault - 1] = true;
      new_record_repl[Anum_pg_type_typdefault - 1] = true;
    } else {
      // The below call to GenerateTypeDependencies() creates the
      // dependencies on types.  We are responsible for checking USAGE.
      CheckUsageOnTypesInExpr(defaultExpr, null, GetUserId());
      // Expression must be stored as a nodeToString result, but we also
      // require a valid textual representation (mainly to make life
      // easier for pg_dump).
      defaultValue = deparse_expression(defaultExpr, null, false, false);
      // Form an updated tuple with the new default and write it back.
      new_record[Anum_pg_type_typdefaultbin - 1] = cstring_to_text(nodeToString(defaultExpr)) ?? 0;
      new_record_repl[Anum_pg_type_typdefaultbin - 1] = true;
      new_record[Anum_pg_type_typdefault - 1] = cstring_to_text(defaultValue) ?? 0;
      new_record_repl[Anum_pg_type_typdefault - 1] = true;
    }
  } else {
    // ALTER ... DROP DEFAULT
    new_record_nulls[Anum_pg_type_typdefaultbin - 1] = true;
    new_record_repl[Anum_pg_type_typdefaultbin - 1] = true;
    new_record_nulls[Anum_pg_type_typdefault - 1] = true;
    new_record_repl[Anum_pg_type_typdefault - 1] = true;
  }
  newtuple = heap_modify_tuple(tup, rel.rd_att, new_record, new_record_nulls, new_record_repl);
  CatalogTupleUpdate(rel, tup.t_self, newtuple);
  // Rebuild dependencies
  GenerateTypeDependencies(newtuple, rel, defaultExpr, null, 0, false, false, false, true);
  // don't have typacl handy
  // relation kind is n/a
  // a domain isn't an implicit array
  // nor is it any kind of dependent type
  // don't touch extension membership
  // We do need to rebuild dependencies
  if (object_access_hook) {
    RunObjectPostAlterHook(1247, domainoid, 0, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1247;
  address.objectId = domainoid;
  address.objectSubId = 0;
  // Clean up
  table_close(rel, RowExclusiveLock);
  heap_freetuple(newtuple);
  return address;
}

/**
 * AlterDomainNotNull
 *
 * Routine implementing ALTER DOMAIN SET/DROP NOT NULL statements.
 *
 * Returns ObjectAddress of the modified domain.
 */
export function AlterDomainNotNull(names: List, notNull: boolean): ObjectAddress {
  let typename: TypeName = null;
  let domainoid: Oid = 0;
  let typrel: RelationData = null;
  let tup: HeapTupleData = null;
  let typTup: FormData_pg_type = null;
  const address = cloneAs(ObjectAddress, InvalidObjectAddress);
  // Make a TypeName so we can use standard type lookup machinery
  typename = makeTypeNameFromNameList(names);
  domainoid = typenameTypeId(null, typename);
  // Look up the domain in the type table
  typrel = table_open(TypeRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(TYPEOID, ObjectIdGetDatum(domainoid), 0, 0, 0);
  if (tup === null) {
    throw elog(21, $c, 2835, 'AlterDomainNotNull')("cache lookup failed for type %u", domainoid);
  }
  typTup = FormData_pg_type.of(GETSTRUCT(tup));
  // Check it's a domain and check user has permission for ALTER DOMAIN
  checkDomainOwner(tup);
  // Is the domain already set to the desired constraint?
  if (typTup.typnotnull === notNull) {
    table_close(typrel, RowExclusiveLock);
    return address;
  }
  if (notNull) {
    let constr: Constraint = null;
    constr = makeNode(Constraint, T_Constraint);
    constr.contype = CONSTR_NOTNULL;
    constr.initially_valid = true;
    constr.location = -1;
    domainAddNotNullConstraint(domainoid, typTup.typnamespace, typTup.typbasetype, typTup.typtypmod, constr, typTup.typname.data, null);
    validateDomainNotNullConstraint(domainoid);
  } else {
    let conTup: HeapTupleData = null;
    conTup = findDomainNotNullConstraint(domainoid);
    if (conTup === null) {
      throw elog(21, $c, 2870, 'AlterDomainNotNull')("could not find not-null constraint on domain \"%s\"", typTup.typname.data);
    }
    const conobj = new ObjectAddress();
    conobj.classId = 2606;
    conobj.objectId = FormData_pg_constraint.of(GETSTRUCT(conTup)).oid;
    conobj.objectSubId = 0;
    performDeletion(conobj, DROP_RESTRICT, 0);
  }
  // Okay to update pg_type row.  We can scribble on typTup because it's a
  // copy.
  typTup.typnotnull = notNull;
  CatalogTupleUpdate(typrel, tup.t_self, tup);
  if (object_access_hook) {
    RunObjectPostAlterHook(1247, domainoid, 0, 0, false);
  }
  address.classId = 1247;
  address.objectId = domainoid;
  address.objectSubId = 0;
  // Clean up
  heap_freetuple(tup);
  table_close(typrel, RowExclusiveLock);
  return address;
}

/**
 * AlterDomainDropConstraint
 *
 * Implements the ALTER DOMAIN DROP CONSTRAINT statement
 *
 * Returns ObjectAddress of the modified domain.
 */
export function AlterDomainDropConstraint(names: List, constrName: Ptr, behavior: DropBehavior, missing_ok: boolean): ObjectAddress {
  let typename: TypeName = null;
  let domainoid: Oid = 0;
  let tup: HeapTupleData = null;
  let rel: RelationData = null;
  let conrel: RelationData = null;
  let conscan: SysScanDescData = null;
  let contup: HeapTupleData = null;
  let found: boolean = false;
  // Make a TypeName so we can use standard type lookup machinery
  typename = makeTypeNameFromNameList(names);
  domainoid = typenameTypeId(null, typename);
  // Look up the domain in the type table
  rel = table_open(TypeRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(TYPEOID, ObjectIdGetDatum(domainoid), 0, 0, 0);
  if (tup === null) {
    throw elog(21, $c, 2926, 'AlterDomainDropConstraint')("cache lookup failed for type %u", domainoid);
  }
  // Check it's a domain and check user has permission for ALTER DOMAIN
  checkDomainOwner(tup);
  // Grab an appropriate lock on the pg_constraint relation
  conrel = table_open(ConstraintRelationId, RowExclusiveLock);
  const skey = allocArray(ScanKeyData, 3);
  // Find and remove the target constraint
  ScanKeyInit(skey[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(InvalidOid));
  ScanKeyInit(skey[1], Anum_pg_constraint_contypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(domainoid));
  ScanKeyInit(skey[2], Anum_pg_constraint_conname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(constrName));
  conscan = systable_beginscan(conrel, ConstraintRelidTypidNameIndexId, true, null, 3, firstOf(skey));
  // There can be at most one matching row
  if ((contup = systable_getnext(conscan)) !== null) {
    const construct: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(contup));
    if (construct.contype === CONSTRAINT_NOTNULL) {
      FormData_pg_type.of(GETSTRUCT(tup)).typnotnull = false;
      CatalogTupleUpdate(rel, tup.t_self, tup);
    }
    const conobj = new ObjectAddress();
    conobj.classId = ConstraintRelationId;
    conobj.objectId = construct.oid;
    conobj.objectSubId = 0;
    performDeletion(conobj, behavior, 0);
    found = true;
  }
  // Clean up after the scan
  systable_endscan(conscan);
  table_close(conrel, RowExclusiveLock);
  if (!found) {
    if (!missing_ok) {
      throw ereport(21, $c, 2978, 'AlterDomainDropConstraint')(errcode(67137668), errmsg("constraint \"%s\" of domain \"%s\" does not exist", constrName, TypeNameToString(typename)));
    } else {
      ereport(18, $c, 2983, 'AlterDomainDropConstraint')?.(errmsg("constraint \"%s\" of domain \"%s\" does not exist, skipping", constrName, TypeNameToString(typename)));
    }
  }
  // We must send out an sinval message for the domain, to ensure that any
  // dependent plans get rebuilt.  Since this command doesn't change the
  // domain's pg_type row, that won't happen automatically; do it manually.
  CacheInvalidateHeapTuple(rel, tup, null);
  const address = new ObjectAddress();
  address.classId = 1247;
  address.objectId = domainoid;
  address.objectSubId = 0;
  // Clean up
  table_close(rel, RowExclusiveLock);
  return address;
}

/**
 * AlterDomainAddConstraint
 *
 * Implements the ALTER DOMAIN .. ADD CONSTRAINT statement.
 */
export function AlterDomainAddConstraint(names: List, newConstraint: Node, constrAddr: ObjectAddress, is_readd: boolean): ObjectAddress {
  let typename: TypeName = null;
  let domainoid: Oid = 0;
  let typrel: RelationData = null;
  let tup: HeapTupleData = null;
  let typTup: FormData_pg_type = null;
  let constr: Constraint = null;
  let ccbin: Ptr = null;
  const address = cloneAs(ObjectAddress, InvalidObjectAddress);
  // Make a TypeName so we can use standard type lookup machinery
  typename = makeTypeNameFromNameList(names);
  domainoid = typenameTypeId(null, typename);
  // Look up the domain in the type table
  typrel = table_open(TypeRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(TYPEOID, ObjectIdGetDatum(domainoid), 0, 0, 0);
  if (tup === null) {
    throw elog(21, $c, 3030, 'AlterDomainAddConstraint')("cache lookup failed for type %u", domainoid);
  }
  typTup = FormData_pg_type.of(GETSTRUCT(tup));
  // Check it's a domain and check user has permission for ALTER DOMAIN
  checkDomainOwner(tup);
  if (newConstraint.type !== T_Constraint) {
    throw elog(21, $c, 3037, 'AlterDomainAddConstraint')("unrecognized node type: %d", newConstraint.type | 0);
  }
  constr = newConstraint as any as Constraint;
  // enforced by parser
  if (constr.contype === CONSTR_CHECK) {
    // First, process the constraint expression and add an entry to
    // pg_constraint.
    ccbin = domainAddCheckConstraint(domainoid, typTup.typnamespace, typTup.typbasetype, typTup.typtypmod, constr, typTup.typname.data, constrAddr, is_readd);
    // If requested to validate the constraint, test all values stored in
    // the attributes based on the domain the constraint is being added
    // to.
    if (!constr.skip_validation) {
      validateDomainCheckConstraint(domainoid, ccbin);
    }
    // We must send out an sinval message for the domain, to ensure that
    // any dependent plans get rebuilt.  Since this command doesn't change
    // the domain's pg_type row, that won't happen automatically; do it
    // manually.
    CacheInvalidateHeapTuple(typrel, tup, null);
  } else if (constr.contype === CONSTR_NOTNULL) {
    // Is the domain already set NOT NULL?
    if (typTup.typnotnull) {
      table_close(typrel, RowExclusiveLock);
      return address;
    }
    domainAddNotNullConstraint(domainoid, typTup.typnamespace, typTup.typbasetype, typTup.typtypmod, constr, typTup.typname.data, constrAddr);
    if (!constr.skip_validation) {
      validateDomainNotNullConstraint(domainoid);
    }
    typTup.typnotnull = true;
    CatalogTupleUpdate(typrel, tup.t_self, tup);
  }
  address.classId = 1247;
  address.objectId = domainoid;
  address.objectSubId = 0;
  // Clean up
  table_close(typrel, RowExclusiveLock);
  return address;
}

/**
 * AlterDomainValidateConstraint
 *
 * Implements the ALTER DOMAIN .. VALIDATE CONSTRAINT statement.
 *
 * Return value is the address of the validated constraint.  If the constraint
 * was already validated, InvalidObjectAddress is returned.
 */
export function AlterDomainValidateConstraint(names: List, constrName: Ptr): ObjectAddress {
  let typename: TypeName = null;
  let domainoid: Oid = 0;
  let typrel: RelationData = null;
  let conrel: RelationData = null;
  let tup: HeapTupleData = null;
  let con: FormData_pg_constraint = null;
  let copy_con: FormData_pg_constraint = null;
  let conbin: Ptr = null;
  let scan: SysScanDescData = null;
  let val: Datum = 0;
  let tuple: HeapTupleData = null;
  let copyTuple: HeapTupleData = null;
  const address = cloneAs(ObjectAddress, InvalidObjectAddress);
  // Make a TypeName so we can use standard type lookup machinery
  typename = makeTypeNameFromNameList(names);
  domainoid = typenameTypeId(null, typename);
  // Look up the domain in the type table
  typrel = table_open(TypeRelationId, AccessShareLock);
  tup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(domainoid));
  if (tup === null) {
    throw elog(21, $c, 3136, 'AlterDomainValidateConstraint')("cache lookup failed for type %u", domainoid);
  }
  // Check it's a domain and check user has permission for ALTER DOMAIN
  checkDomainOwner(tup);
  // Find and check the target constraint
  conrel = table_open(ConstraintRelationId, RowExclusiveLock);
  const skey = allocArray(ScanKeyData, 3);
  ScanKeyInit(skey[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(InvalidOid));
  ScanKeyInit(skey[1], Anum_pg_constraint_contypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(domainoid));
  ScanKeyInit(skey[2], Anum_pg_constraint_conname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(constrName));
  scan = systable_beginscan(conrel, ConstraintRelidTypidNameIndexId, true, null, 3, firstOf(skey));
  // There can be at most one matching row
  if ((tuple = systable_getnext(scan)) === null) {
    throw ereport(21, $c, 3164, 'AlterDomainValidateConstraint')(errcode(67137668), errmsg("constraint \"%s\" of domain \"%s\" does not exist", constrName, TypeNameToString(typename)));
  }
  con = FormData_pg_constraint.of(GETSTRUCT(tuple));
  if (con.contype !== CONSTRAINT_CHECK) {
    throw ereport(21, $c, 3171, 'AlterDomainValidateConstraint')(errcode(151027844), errmsg("constraint \"%s\" of domain \"%s\" is not a check constraint", constrName, TypeNameToString(typename)));
  }
  if (!con.convalidated) {
    val = SysCacheGetAttrNotNull(CONSTROID, tuple, Anum_pg_constraint_conbin);
    conbin = text_to_cstring(DatumGetPointer(val));
    validateDomainCheckConstraint(domainoid, conbin);
    // Now update the catalog, while we have the door open.
    copyTuple = heap_copytuple(tuple);
    copy_con = FormData_pg_constraint.of(GETSTRUCT(copyTuple));
    copy_con.convalidated = true;
    CatalogTupleUpdate(conrel, copyTuple.t_self, copyTuple);
    if (object_access_hook) {
      RunObjectPostAlterHook(2606, con.oid, 0, 0, false);
    }
    address.classId = 1247;
    address.objectId = domainoid;
    address.objectSubId = 0;
    heap_freetuple(copyTuple);
  }
  systable_endscan(scan);
  table_close(typrel, AccessShareLock);
  table_close(conrel, RowExclusiveLock);
  ReleaseSysCache(tup);
  return address;
}

/** Verify that all columns currently using the domain are not null. */
export function validateDomainNotNullConstraint(domainoid: Oid): void {
  let rels: List = null;
  let rt: ListCell = null;
  // Fetch relation list with attributes based on this domain
  // ShareLock is sufficient to prevent concurrent data changes
  rels = get_rels_with_domain(domainoid, ShareLock);
  for (let rt__state = { l: rels, i: 0 } as ForEachState; rt__state.l !== null && rt__state.i < rt__state.l.length ? (rt = ListCell.at(rt__state.l.elements, rt__state.i), 1) : (rt = null, 0); rt__state.i++) {
    const rtc: RelToCheck = rt.ptr_value;
    const testrel: RelationData = rtc.rel;
    const tupdesc: TupleDescData = testrel.rd_att;
    let slot: TupleTableSlot = null;
    let scan: TableScanDescData = null;
    let snapshot: SnapshotData = null;
    // Scan all tuples in this relation
    snapshot = RegisterSnapshot(GetLatestSnapshot());
    scan = table_beginscan(testrel, snapshot, 0, null, SO_NONE);
    slot = table_slot_create(testrel, null);
    while (table_scan_getnextslot(scan, ForwardScanDirection, slot)) {
      let i: number = 0;
      // Test attributes that are of the domain
      for (i = 0; i < rtc.natts; i++) {
        const attnum: number = rtc.atts[i];
        const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, attnum - 1);
        if (slot_attisnull(slot, attnum)) {
          // In principle the auxiliary information for this error
          // should be errdatatype(), but errtablecol() seems
          // considerably more useful in practice.  Since this code
          // only executes in an ALTER DOMAIN command, the client
          // should already know which domain is in question.
          throw ereport(21, $c, 3255, 'validateDomainNotNullConstraint')(errcode(33575106), errmsg("column \"%s\" of table \"%s\" contains null values", attr.attname.data, testrel.rd_rel.relname.data), errtablecol(testrel, attnum));
        }
      }
    }
    ExecDropSingleTupleTableSlot(slot);
    table_endscan(scan);
    UnregisterSnapshot(snapshot);
    // Close each rel after processing, but keep lock
    table_close(testrel, NoLock);
  }
}

/**
 * Verify that all columns currently using the domain satisfy the given check
 * constraint expression.
 */
export function validateDomainCheckConstraint(domainoid: Oid, ccbin: Ptr): void {
  const expr: Expr = stringToNode(ccbin);
  let rels: List = null;
  let rt: ListCell = null;
  let estate: EState = null;
  let econtext: ExprContext = null;
  let exprstate: ExprState = null;
  // Need an EState to run ExecEvalExpr
  estate = CreateExecutorState();
  econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
  // build execution state for expr
  exprstate = ExecPrepareExpr(expr, estate);
  // Fetch relation list with attributes based on this domain
  // ShareLock is sufficient to prevent concurrent data changes
  rels = get_rels_with_domain(domainoid, ShareLock);
  for (let rt__state = { l: rels, i: 0 } as ForEachState; rt__state.l !== null && rt__state.i < rt__state.l.length ? (rt = ListCell.at(rt__state.l.elements, rt__state.i), 1) : (rt = null, 0); rt__state.i++) {
    const rtc: RelToCheck = rt.ptr_value;
    const testrel: RelationData = rtc.rel;
    const tupdesc: TupleDescData = testrel.rd_att;
    let slot: TupleTableSlot = null;
    let scan: TableScanDescData = null;
    let snapshot: SnapshotData = null;
    // Scan all tuples in this relation
    snapshot = RegisterSnapshot(GetLatestSnapshot());
    scan = table_beginscan(testrel, snapshot, 0, null, SO_NONE);
    slot = table_slot_create(testrel, null);
    while (table_scan_getnextslot(scan, ForwardScanDirection, slot)) {
      let i: number = 0;
      // Test attributes that are of the domain
      for (i = 0; i < rtc.natts; i++) {
        const attnum: number = rtc.atts[i];
        let d: Datum = 0;
        const isNull = [false];
        let conResult: Datum = 0;
        d = slot_getattr(slot, attnum, isNull);
        econtext.domainValue_datum = d;
        econtext.domainValue_isNull = isNull[0];
        conResult = ExecEvalExprSwitchContext(exprstate, econtext, isNull);
        if (!isNull[0] && !DatumGetBool(conResult)) {
          const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, attnum - 1);
          // In principle the auxiliary information for this error
          // should be errdomainconstraint(), but errtablecol()
          // seems considerably more useful in practice.  Since this
          // code only executes in an ALTER DOMAIN command, the
          // client should already know which domain is in question,
          // and which constraint too.
          throw ereport(21, $c, 3346, 'validateDomainCheckConstraint')(errcode(67391682), errmsg("column \"%s\" of table \"%s\" contains values that violate the new constraint", attr.attname.data, testrel.rd_rel.relname.data), errtablecol(testrel, attnum));
        }
      }
      MemoryContextReset(econtext.ecxt_per_tuple_memory);
    }
    ExecDropSingleTupleTableSlot(slot);
    table_endscan(scan);
    UnregisterSnapshot(snapshot);
    // Hold relation lock till commit (XXX bad for concurrency)
    table_close(testrel, NoLock);
  }
  FreeExecutorState(estate);
}

/**
 * get_rels_with_domain
 *
 * Fetch all relations / attributes which are using the domain
 *
 * The result is a list of RelToCheck structs, one for each distinct
 * relation, each containing one or more attribute numbers that are of
 * the domain type.  We have opened each rel and acquired the specified lock
 * type on it.
 *
 * We support nested domains by including attributes that are of derived
 * domain types.  Current callers do not need to distinguish between attributes
 * that are of exactly the given domain and those that are of derived domains.
 *
 * XXX this is completely broken because there is no way to lock the domain
 * to prevent columns from being added or dropped while our command runs.
 * We can partially protect against column drops by locking relations as we
 * come across them, but there is still a race condition (the window between
 * seeing a pg_depend entry and acquiring lock on the relation it references).
 * Also, holding locks on all these relations simultaneously creates a non-
 * trivial risk of deadlock.  We can minimize but not eliminate the deadlock
 * risk by using the weakest suitable lock (ShareLock for most callers).
 *
 * XXX the API for this is not sufficient to support checking domain values
 * that are inside container types, such as composite types, arrays, or
 * ranges.  Currently we just error out if a container type containing the
 * target domain is stored anywhere.
 *
 * Generally used for retrieving a list of tests when adding
 * new constraints to a domain.
 */
export function get_rels_with_domain(domainOid: Oid, lockmode: LOCKMODE): List {
  let result: List = null;
  const domainTypeName: Ptr = format_type_be(domainOid);
  let depRel: RelationData = null;
  let depScan: SysScanDescData = null;
  let depTup: HeapTupleData = null;
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  // We scan pg_depend to find those things that depend on the domain. (We
  // assume we can ignore refobjsubid for a domain.)
  depRel = table_open(DependRelationId, AccessShareLock);
  const key = allocArray(ScanKeyData, 2);
  ScanKeyInit(key[0], Anum_pg_depend_refclassid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(TypeRelationId));
  ScanKeyInit(key[1], Anum_pg_depend_refobjid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(domainOid));
  depScan = systable_beginscan(depRel, DependReferenceIndexId, true, null, 2, firstOf(key));
  while ((depTup = systable_getnext(depScan)) !== null) {
    const pg_depend: FormData_pg_depend = FormData_pg_depend.of(GETSTRUCT(depTup));
    let rtc: RelToCheck = null;
    let rellist: ListCell = null;
    let pg_att: FormData_pg_attribute = null;
    let ptr: number = 0;
    // Check for directly dependent types
    if (pg_depend.classid === TypeRelationId) {
      if (get_typtype(pg_depend.objid) === TYPTYPE_DOMAIN) {
        // This is a sub-domain, so recursively add dependent columns
        // to the output list.  This is a bit inefficient since we may
        // fail to combine RelToCheck entries when attributes of the
        // same rel have different derived domain types, but it's
        // probably not worth improving.
        result = list_concat(result, get_rels_with_domain(pg_depend.objid, lockmode));
      } else {
        // Otherwise, it is some container type using the domain, so
        // fail if there are any columns of this type.
        find_composite_type_dependencies(pg_depend.objid, null, domainTypeName);
      }
      continue;
    }
    // Else, ignore dependees that aren't user columns of relations
    // (we assume system columns are never of domain types)
    if (pg_depend.classid !== RelationRelationId || pg_depend.objsubid <= 0) {
      continue;
    }
    // See if we already have an entry for this relation
    for (let rellist__state = { l: result, i: 0 } as ForEachState; rellist__state.l !== null && rellist__state.i < rellist__state.l.length ? (rellist = ListCell.at(rellist__state.l.elements, rellist__state.i), 1) : (rellist = null, 0); rellist__state.i++) {
      const rt: RelToCheck = rellist.ptr_value;
      if (rt.rel.rd_id === pg_depend.objid) {
        rtc = rt;
        break;
      }
    }
    if (rtc === null) {
      // First attribute found for this relation
      let rel: RelationData = null;
      // Acquire requested lock on relation
      rel = relation_open(pg_depend.objid, lockmode);
      // Check to see if rowtype is stored anyplace as a composite-type
      // column; if so we have to fail, for now anyway.
      if (rel.rd_rel.reltype !== 0) {
        find_composite_type_dependencies(rel.rd_rel.reltype, null, domainTypeName);
      }
      // Otherwise, we can ignore relations except those with both
      // storage and user-chosen column types.
      //
      // XXX If an index-only scan could satisfy "col::some_domain" from
      // a suitable expression index, this should also check expression
      // index columns.
      if (rel.rd_rel.relkind !== RELKIND_RELATION && rel.rd_rel.relkind !== RELKIND_MATVIEW) {
        relation_close(rel, lockmode);
        continue;
      }
      // Build the RelToCheck entry with enough space for all atts
      rtc = new RelToCheck();
      rtc.rel = rel;
      rtc.natts = 0;
      rtc.atts = numbers(Int32Array, rel.rd_rel.relnatts);
      result = lappend(result, rtc);
    }
    // Confirm column has not been dropped, and is of the expected type.
    // This defends against an ALTER DROP COLUMN occurring just before we
    // acquired lock ... but if the whole table were dropped, we'd still
    // have a problem.
    if (pg_depend.objsubid > rtc.rel.rd_rel.relnatts) {
      continue;
    }
    pg_att = TupleDescAttr(rtc.rel.rd_att, pg_depend.objsubid - 1);
    if (pg_att.attisdropped || pg_att.atttypid !== domainOid) {
      continue;
    }
    // Okay, add column to result.  We store the columns in column-number
    // order; this is just a hack to improve predictability of regression
    // test output ...
    ptr = rtc.natts++;
    while (ptr > 0 && rtc.atts[ptr - 1] > pg_depend.objsubid) {
      rtc.atts[ptr] = rtc.atts[ptr - 1];
      ptr--;
    }
    rtc.atts[ptr] = pg_depend.objsubid;
  }
  systable_endscan(depScan);
  relation_close(depRel, AccessShareLock);
  return result;
}

/**
 * checkDomainOwner
 *
 * Check that the type is actually a domain and that the current user
 * has permission to do ALTER DOMAIN on it.  Throw an error if not.
 */
export function checkDomainOwner(tup: HeapTupleData): void {
  const typTup: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(tup));
  // Check that this is actually a domain
  if (typTup.typtype !== TYPTYPE_DOMAIN) {
    throw ereport(21, $c, 3575, 'checkDomainOwner')(errcode(151027844), errmsg("%s is not a domain", format_type_be(typTup.oid)));
  }
  // Permission check: must own type
  if (!object_ownercheck(TypeRelationId, typTup.oid, GetUserId())) {
    aclcheck_error_type(ACLCHECK_NOT_OWNER, typTup.oid);
  }
}

/** domainAddCheckConstraint - code shared between CREATE and ALTER DOMAIN */
export function domainAddCheckConstraint(domainOid: Oid, domainNamespace: Oid, baseTypeOid: Oid, typMod: number, constr: Constraint, domainName: Ptr, constrAddr: ObjectAddress, is_readd: boolean): Ptr {
  let expr: Node = null;
  let ccbin: Ptr = null;
  let pstate: ParseState = null;
  let domVal: CoerceToDomainValue = null;
  let ccoid: Oid = 0;
  // Assign or validate constraint name
  if (constr.conname) {
    if (ConstraintNameIsUsed(CONSTRAINT_DOMAIN, domainOid, constr.conname)) {
      throw ereport(21, $c, 3610, 'domainAddCheckConstraint')(errcode(290948), errmsg("constraint \"%s\" for domain \"%s\" already exists", constr.conname, domainName));
    }
  } else {
    constr.conname = ChooseConstraintName(domainName, null, $("check"), domainNamespace, null);
  }
  // Convert the A_EXPR in raw_expr into an EXPR
  pstate = make_parsestate(null);
  // Set up a CoerceToDomainValue to represent the occurrence of VALUE in
  // the expression.  Note that it will appear to have the type of the base
  // type, not the domain.  This seems correct since within the check
  // expression, we should not assume the input value can be considered a
  // member of the domain.
  domVal = makeNode(CoerceToDomainValue, T_CoerceToDomainValue);
  domVal.typeId = baseTypeOid;
  domVal.typeMod = typMod;
  domVal.collation = get_typcollation(baseTypeOid);
  domVal.location = -1; // will be set when/if used
  pstate.p_pre_columnref_hook = replace_domain_constraint_value;
  pstate.p_ref_hook_state = domVal;
  expr = transformExpr(pstate, constr.raw_expr, EXPR_KIND_DOMAIN_CHECK);
  // Make sure it yields a boolean result.
  expr = coerce_to_boolean(pstate, expr, $("CHECK"));
  // Fix up collation information.
  assign_expr_collations(pstate, expr);
  // The below call to CreateConstraintEntry() creates the dependencies on
  // types.  We are responsible for checking USAGE.
  if (!is_readd) {
    CheckUsageOnTypesInExpr(expr, null, GetUserId());
  }
  // Domains don't allow variables (this is probably dead code now that
  // add_missing_from is history, but let's be sure).
  if (pstate.p_rtable !== null || contain_var_clause(expr)) {
    throw ereport(21, $c, 3668, 'domainAddCheckConstraint')(errcode(393348), errmsg("cannot use table references in domain check constraint"));
  }
  // Convert to string form for storage.
  ccbin = nodeToString(expr);
  // Store the constraint in pg_constraint
  ccoid = CreateConstraintEntry(constr.conname, domainNamespace, CONSTRAINT_CHECK, false, false, true, !constr.skip_validation, InvalidOid, InvalidOid, null, 0, 0, domainOid, InvalidOid, InvalidOid, null, null, null, null, 0, 32 /* ' ' */, 32 /* ' ' */, null, 0, 32 /* ' ' */, null, expr, ccbin, true, 0, false, false, false);
  // Constraint Name
  // namespace
  // Constraint Type
  // Is Deferrable
  // Is Deferred
  // Is Enforced
  // Is Validated
  // no parent constraint
  // not a relation constraint
  // domain constraint
  // no associated index
  // Foreign key fields
  // not an exclusion constraint
  // Tree form of check constraint
  // Binary form of check constraint
  // is local
  // inhcount
  // connoinherit
  // conperiod
  // is_internal
  if (constrAddr) {
    constrAddr.classId = 2606;
    constrAddr.objectId = ccoid;
    constrAddr.objectSubId = 0;
  }
  // Return the compiled constraint expression so the calling routine can
  // perform any additional required tests.
  return ccbin;
}

/** Parser pre_columnref_hook for domain CHECK constraint parsing */
export function replace_domain_constraint_value(pstate: ParseState, cref: ColumnRef): Node {
  // Check for a reference to "value", and if that's what it is, replace
  // with a CoerceToDomainValue as prepared for us by
  // domainAddCheckConstraint. (We handle VALUE as a name, not a keyword, to
  // avoid breaking a lot of applications that have used VALUE as a column
  // name in the past.)
  if (list_length(cref.fields) === 1) {
    const field1: Node = list_nth_cell(cref.fields, 0).ptr_value;
    let colname: Ptr = null;
    colname = (field1 as any as String).sval;
    if (strcmp(colname, $("value")) === 0) {
      const domVal: CoerceToDomainValue = copyObjectImpl(pstate.p_ref_hook_state);
      // Propagate location knowledge, if any
      domVal.location = cref.location;
      return domVal as any as Node;
    }
  }
  return null;
}

/** domainAddNotNullConstraint - code shared between CREATE and ALTER DOMAIN */
export function domainAddNotNullConstraint(domainOid: Oid, domainNamespace: Oid, baseTypeOid: Oid, typMod: number, constr: Constraint, domainName: Ptr, constrAddr: ObjectAddress): void {
  let ccoid: Oid = 0;
  // Assign or validate constraint name
  if (constr.conname) {
    if (ConstraintNameIsUsed(CONSTRAINT_DOMAIN, domainOid, constr.conname)) {
      throw ereport(21, $c, 3773, 'domainAddNotNullConstraint')(errcode(290948), errmsg("constraint \"%s\" for domain \"%s\" already exists", constr.conname, domainName));
    }
  } else {
    constr.conname = ChooseConstraintName(domainName, null, $("not_null"), domainNamespace, null);
  }
  // Store the constraint in pg_constraint
  ccoid = CreateConstraintEntry(constr.conname, domainNamespace, CONSTRAINT_NOTNULL, false, false, true, !constr.skip_validation, InvalidOid, InvalidOid, null, 0, 0, domainOid, InvalidOid, InvalidOid, null, null, null, null, 0, 32 /* ' ' */, 32 /* ' ' */, null, 0, 32 /* ' ' */, null, null, null, true, 0, false, false, false);
  // Constraint Name
  // namespace
  // Constraint Type
  // Is Deferrable
  // Is Deferred
  // Is Enforced
  // Is Validated
  // no parent constraint
  // not a relation constraint
  // domain constraint
  // no associated index
  // Foreign key fields
  // not an exclusion constraint
  // is local
  // inhcount
  // connoinherit
  // conperiod
  // is_internal
  if (constrAddr) {
    constrAddr.classId = 2606;
    constrAddr.objectId = ccoid;
    constrAddr.objectSubId = 0;
  }
}

/** Execute ALTER TYPE RENAME */
export function RenameType(stmt: RenameStmt): ObjectAddress {
  const names: List = stmt.object as any as List;
  const newTypeName: Ptr = stmt.newname;
  let typename: TypeName = null;
  let typeOid: Oid = 0;
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let typTup: FormData_pg_type = null;
  // Make a TypeName so we can use standard type lookup machinery
  typename = makeTypeNameFromNameList(names);
  typeOid = typenameTypeId(null, typename);
  // Look up the type in the type table
  rel = table_open(TypeRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(TYPEOID, ObjectIdGetDatum(typeOid), 0, 0, 0);
  if (tup === null) {
    throw elog(21, $c, 3852, 'RenameType')("cache lookup failed for type %u", typeOid);
  }
  typTup = FormData_pg_type.of(GETSTRUCT(tup));
  // check permissions on type
  if (!object_ownercheck(TypeRelationId, typeOid, GetUserId())) {
    aclcheck_error_type(ACLCHECK_NOT_OWNER, typeOid);
  }
  // ALTER DOMAIN used on a non-domain?
  if (stmt.renameType === OBJECT_DOMAIN && typTup.typtype !== TYPTYPE_DOMAIN) {
    throw ereport(21, $c, 3861, 'RenameType')(errcode(151027844), errmsg("%s is not a domain", format_type_be(typeOid)));
  }
  // If it's a composite type, we need to check that it really is a
  // free-standing composite type, and not a table's rowtype. We want people
  // to use ALTER TABLE not ALTER TYPE for that case.
  if (typTup.typtype === TYPTYPE_COMPOSITE && get_rel_relkind(typTup.typrelid) !== RELKIND_COMPOSITE_TYPE) {
    throw ereport(21, $c, 3873, 'RenameType')(errcode(151027844), errmsg("%s is a table's row type", format_type_be(typeOid)), errhint("Use %s instead.", "ALTER TABLE"));
  }
  // translator: %s is an SQL ALTER command
  // don't allow direct alteration of array types, either
  if (typTup.typelem !== 0 && typTup.typsubscript === 6179) {
    throw ereport(21, $c, 3883, 'RenameType')(errcode(151027844), errmsg("cannot alter array type %s", format_type_be(typeOid)), errhint("You can alter type %s, which will alter the array type as well.", format_type_be(typTup.typelem)));
  }
  // we do allow separate renaming of multirange types, though
  // If type is composite we need to rename associated pg_class entry too.
  // RenameRelationInternal will call RenameTypeInternal automatically.
  if (typTup.typtype === TYPTYPE_COMPOSITE) {
    RenameRelationInternal(typTup.typrelid, newTypeName, false, false);
  } else {
    RenameTypeInternal(typeOid, newTypeName, typTup.typnamespace);
  }
  const address = new ObjectAddress();
  address.classId = 1247;
  address.objectId = typeOid;
  address.objectSubId = 0;
  // Clean up
  table_close(rel, RowExclusiveLock);
  return address;
}

/** Change the owner of a type. */
export function AlterTypeOwner(names: List, newOwnerId: Oid, objecttype: ObjectType): ObjectAddress {
  let typename: TypeName = null;
  let typeOid: Oid = 0;
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let newtup: HeapTupleData = null;
  let typTup: FormData_pg_type = null;
  let aclresult: AclResult = 0;
  rel = table_open(TypeRelationId, RowExclusiveLock);
  // Make a TypeName so we can use standard type lookup machinery
  typename = makeTypeNameFromNameList(names);
  // Use LookupTypeName here so that shell types can be processed
  tup = LookupTypeName(null, typename, null, false);
  if (tup === null) {
    throw ereport(21, $c, 3932, 'AlterTypeOwner')(errcode(67137668), errmsg("type \"%s\" does not exist", TypeNameToString(typename)));
  }
  typeOid = typeTypeId(tup);
  // Copy the syscache entry so we can scribble on it below
  newtup = heap_copytuple(tup);
  ReleaseSysCache(tup);
  tup = newtup;
  typTup = FormData_pg_type.of(GETSTRUCT(tup));
  // Don't allow ALTER DOMAIN on a type
  if (objecttype === OBJECT_DOMAIN && typTup.typtype !== TYPTYPE_DOMAIN) {
    throw ereport(21, $c, 3946, 'AlterTypeOwner')(errcode(151027844), errmsg("%s is not a domain", format_type_be(typeOid)));
  }
  // If it's a composite type, we need to check that it really is a
  // free-standing composite type, and not a table's rowtype. We want people
  // to use ALTER TABLE not ALTER TYPE for that case.
  if (typTup.typtype === TYPTYPE_COMPOSITE && get_rel_relkind(typTup.typrelid) !== RELKIND_COMPOSITE_TYPE) {
    throw ereport(21, $c, 3958, 'AlterTypeOwner')(errcode(151027844), errmsg("%s is a table's row type", format_type_be(typeOid)), errhint("Use %s instead.", "ALTER TABLE"));
  }
  // translator: %s is an SQL ALTER command
  // don't allow direct alteration of array types, either
  if (typTup.typelem !== 0 && typTup.typsubscript === 6179) {
    throw ereport(21, $c, 3968, 'AlterTypeOwner')(errcode(151027844), errmsg("cannot alter array type %s", format_type_be(typeOid)), errhint("You can alter type %s, which will alter the array type as well.", format_type_be(typTup.typelem)));
  }
  // don't allow direct alteration of multirange types, either
  if (typTup.typtype === TYPTYPE_MULTIRANGE) {
    const rangetype: Oid = get_multirange_range(typeOid);
    // We don't expect get_multirange_range to fail, but cope if so
    throw ereport(21, $c, 3981, 'AlterTypeOwner')(errcode(151027844), errmsg("cannot alter multirange type %s", format_type_be(typeOid)), rangetype !== 0 ? errhint("You can alter type %s, which will alter the multirange type as well.", format_type_be(rangetype)) : 0);
  }
  // If the new owner is the same as the existing owner, consider the
  // command to have succeeded.  This is for dump restoration purposes.
  if (typTup.typowner !== newOwnerId) {
    // Superusers can always do it
    if (!superuser()) {
      // Otherwise, must be owner of the existing object
      if (!object_ownercheck(TypeRelationId, typTup.oid, GetUserId())) {
        aclcheck_error_type(ACLCHECK_NOT_OWNER, typTup.oid);
      }
      // Must be able to become new owner
      check_can_set_role(GetUserId(), newOwnerId);
      // New owner must have CREATE privilege on namespace
      aclresult = object_aclcheck(NamespaceRelationId, typTup.typnamespace, newOwnerId, 512n);
      if (aclresult !== ACLCHECK_OK) {
        aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(typTup.typnamespace));
      }
    }
    AlterTypeOwner_oid(typeOid, newOwnerId, true);
  }
  const address = new ObjectAddress();
  address.classId = 1247;
  address.objectId = typeOid;
  address.objectSubId = 0;
  // Clean up
  table_close(rel, RowExclusiveLock);
  return address;
}

/**
 * AlterTypeOwner_oid - change type owner unconditionally
 *
 * This function recurses to handle dependent types (arrays and multiranges).
 * It invokes any necessary access object hooks.  If hasDependEntry is true,
 * this function modifies the pg_shdepend entry appropriately (this should be
 * passed as false only for table rowtypes and dependent types).
 *
 * This is used by ALTER TABLE/TYPE OWNER commands, as well as by REASSIGN
 * OWNED BY.  It assumes the caller has done all needed checks.
 */
export function AlterTypeOwner_oid(typeOid: Oid, newOwnerId: Oid, hasDependEntry: boolean): void {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let typTup: FormData_pg_type = null;
  rel = table_open(TypeRelationId, RowExclusiveLock);
  tup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typeOid));
  if (tup === null) {
    throw elog(21, $c, 4048, 'AlterTypeOwner_oid')("cache lookup failed for type %u", typeOid);
  }
  typTup = FormData_pg_type.of(GETSTRUCT(tup));
  // If it's a composite type, invoke ATExecChangeOwner so that we fix up
  // the pg_class entry properly.  That will call back to
  // AlterTypeOwnerInternal to take care of the pg_type entry(s).
  if (typTup.typtype === TYPTYPE_COMPOSITE) {
    ATExecChangeOwner(typTup.typrelid, newOwnerId, true, AccessExclusiveLock);
  } else {
    AlterTypeOwnerInternal(typeOid, newOwnerId);
  }
  // Update owner dependency reference
  if (hasDependEntry) {
    changeDependencyOnOwner(TypeRelationId, typeOid, newOwnerId);
  }
  if (object_access_hook) {
    RunObjectPostAlterHook(1247, typeOid, 0, 0, false);
  }
  ReleaseSysCache(tup);
  table_close(rel, RowExclusiveLock);
}

/**
 * AlterTypeOwnerInternal - bare-bones type owner change.
 *
 * This routine simply modifies the owner of a pg_type entry, and recurses
 * to handle any dependent types.
 */
export function AlterTypeOwnerInternal(typeOid: Oid, newOwnerId: Oid): void {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let typTup: FormData_pg_type = null;
  let newAcl: ArrayType = null;
  let aclDatum: Datum = 0;
  const isNull = [false];
  rel = table_open(TypeRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(TYPEOID, ObjectIdGetDatum(typeOid), 0, 0, 0);
  if (tup === null) {
    throw elog(21, $c, 4094, 'AlterTypeOwnerInternal')("cache lookup failed for type %u", typeOid);
  }
  typTup = FormData_pg_type.of(GETSTRUCT(tup));
  const repl_null = newArray(32, false);
  fillAs(repl_null, "bool", 0, 32);
  const repl_repl = newArray(32, false);
  fillAs(repl_repl, "bool", 0, 32);
  repl_repl[Anum_pg_type_typowner - 1] = true;
  const repl_val = newArray<Datum>(32, 0);
  repl_val[Anum_pg_type_typowner - 1] = ObjectIdGetDatum(newOwnerId);
  aclDatum = heap_getattr(tup, Anum_pg_type_typacl, rel.rd_att, isNull);
  // Null ACLs do not require changes
  if (!isNull[0]) {
    newAcl = aclnewowner(ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum))), typTup.typowner, newOwnerId);
    repl_repl[Anum_pg_type_typacl - 1] = true;
    repl_val[Anum_pg_type_typacl - 1] = newAcl ?? 0;
  }
  tup = heap_modify_tuple(tup, rel.rd_att, repl_val, repl_null, repl_repl);
  CatalogTupleUpdate(rel, tup.t_self, tup);
  // If it has an array type, update that too
  if (typTup.typarray !== 0) {
    AlterTypeOwnerInternal(typTup.typarray, newOwnerId);
  }
  // If it is a range type, update the associated multirange too
  if (typTup.typtype === TYPTYPE_RANGE) {
    const multirange_typeid: Oid = get_range_multirange(typeOid);
    if (multirange_typeid === 0) {
      throw ereport(21, $c, 4131, 'AlterTypeOwnerInternal')(errcode(67137668), errmsg("could not find multirange type for data type %s", format_type_be(typeOid)));
    }
    AlterTypeOwnerInternal(multirange_typeid, newOwnerId);
  }
  // Clean up
  table_close(rel, RowExclusiveLock);
}

/** Execute ALTER TYPE SET SCHEMA */
export function AlterTypeNamespace(names: List, newschema: Ptr, objecttype: ObjectType, oldschema: Arr<Oid>): ObjectAddress {
  let typename: TypeName = null;
  let typeOid: Oid = 0;
  let nspOid: Oid = 0;
  let oldNspOid: Oid = 0;
  let objsMoved: ObjectAddresses = null;
  // Make a TypeName so we can use standard type lookup machinery
  typename = makeTypeNameFromNameList(names);
  typeOid = typenameTypeId(null, typename);
  // Don't allow ALTER DOMAIN on a non-domain type
  if (objecttype === OBJECT_DOMAIN && get_typtype(typeOid) !== TYPTYPE_DOMAIN) {
    throw ereport(21, $c, 4162, 'AlterTypeNamespace')(errcode(151027844), errmsg("%s is not a domain", format_type_be(typeOid)));
  }
  // get schema OID and check its permissions
  nspOid = LookupCreationNamespace(newschema);
  objsMoved = new_object_addresses();
  oldNspOid = AlterTypeNamespace_oid(typeOid, nspOid, false, objsMoved);
  free_object_addresses(objsMoved);
  if (oldschema) {
    oldschema[0] = oldNspOid;
  }
  const myself = new ObjectAddress();
  myself.classId = 1247;
  myself.objectId = typeOid;
  myself.objectSubId = 0;
  return myself;
}

/**
 * ALTER TYPE SET SCHEMA, where the caller has already looked up the OIDs
 * of the type and the target schema and checked the schema's privileges.
 *
 * If ignoreDependent is true, we silently ignore dependent types
 * (array types and table rowtypes) rather than raising errors.
 *
 * This entry point is exported for use by AlterObjectNamespace_oid,
 * which doesn't want errors when it passes OIDs of dependent types.
 *
 * Returns the type's old namespace OID, or InvalidOid if we did nothing.
 */
export function AlterTypeNamespace_oid(typeOid: Oid, nspOid: Oid, ignoreDependent: boolean, objsMoved: ObjectAddresses): Oid {
  let elemOid: Oid = 0;
  // check permissions on type
  if (!object_ownercheck(TypeRelationId, typeOid, GetUserId())) {
    aclcheck_error_type(ACLCHECK_NOT_OWNER, typeOid);
  }
  // don't allow direct alteration of array types
  elemOid = get_element_type(typeOid);
  if (elemOid !== 0 && get_array_type(elemOid) === typeOid) {
    if (ignoreDependent) {
      return InvalidOid;
    }
    throw ereport(21, $c, 4210, 'AlterTypeNamespace_oid')(errcode(151027844), errmsg("cannot alter array type %s", format_type_be(typeOid)), errhint("You can alter type %s, which will alter the array type as well.", format_type_be(elemOid)));
  }
  // and do the work
  return AlterTypeNamespaceInternal(typeOid, nspOid, false, ignoreDependent, true, objsMoved);
  // isImplicitArray
  // ignoreDependent
  // errorOnTableType
}

/**
 * Move specified type to new namespace.
 *
 * Caller must have already checked privileges.
 *
 * The function automatically recurses to process the type's array type,
 * if any.  isImplicitArray should be true only when doing this internal
 * recursion (outside callers must never try to move an array type directly).
 *
 * If ignoreDependent is true, we silently don't process table types.
 *
 * If errorOnTableType is true, the function errors out if the type is
 * a table type.  ALTER TABLE has to be used to move a table to a new
 * namespace.  (This flag is ignored if ignoreDependent is true.)
 *
 * We also do nothing if the type is already listed in *objsMoved.
 * After a successful move, we add the type to *objsMoved.
 *
 * Returns the type's old namespace OID, or InvalidOid if we did nothing.
 */
export function AlterTypeNamespaceInternal(typeOid: Oid, nspOid: Oid, isImplicitArray: boolean, ignoreDependent: boolean, errorOnTableType: boolean, objsMoved: ObjectAddresses): Oid {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let typform: FormData_pg_type = null;
  let oldNspOid: Oid = 0;
  let arrayOid: Oid = 0;
  let isCompositeType: boolean = false;
  const thisobj = new ObjectAddress();
  // Make sure we haven't moved this object previously.
  thisobj.classId = TypeRelationId;
  thisobj.objectId = typeOid;
  thisobj.objectSubId = 0;
  if (object_address_present(thisobj, objsMoved)) {
    return InvalidOid;
  }
  rel = table_open(TypeRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(TYPEOID, ObjectIdGetDatum(typeOid), 0, 0, 0);
  if (tup === null) {
    throw elog(21, $c, 4275, 'AlterTypeNamespaceInternal')("cache lookup failed for type %u", typeOid);
  }
  typform = FormData_pg_type.of(GETSTRUCT(tup));
  oldNspOid = typform.typnamespace;
  arrayOid = typform.typarray;
  // If the type is already there, we scan skip these next few checks.
  if (oldNspOid !== nspOid) {
    // common checks on switching namespaces
    CheckSetNamespace(oldNspOid, nspOid);
    // check for duplicate name (more friendly than unique-index failure)
    if (SearchSysCacheExists(TYPENAMENSP, NameGetDatum(typform.typname), ObjectIdGetDatum(nspOid), 0, 0)) {
      throw ereport(21, $c, 4291, 'AlterTypeNamespaceInternal')(errcode(290948), errmsg("type \"%s\" already exists in schema \"%s\"", typform.typname.data, get_namespace_name(nspOid)));
    }
  }
  // Detect whether type is a composite type (but not a table rowtype)
  isCompositeType = typform.typtype === TYPTYPE_COMPOSITE && get_rel_relkind(typform.typrelid) === RELKIND_COMPOSITE_TYPE;
  // Enforce not-table-type if requested
  if (typform.typtype === TYPTYPE_COMPOSITE && !isCompositeType) {
    if (ignoreDependent) {
      table_close(rel, RowExclusiveLock);
      return InvalidOid;
    }
    if (errorOnTableType) {
      throw ereport(21, $c, 4312, 'AlterTypeNamespaceInternal')(errcode(151027844), errmsg("%s is a table's row type", format_type_be(typeOid)), errhint("Use %s instead.", "ALTER TABLE"));
    }
    // translator: %s is an SQL ALTER command
  }
  if (oldNspOid !== nspOid) {
    // OK, modify the pg_type row
    // tup is a copy, so we can scribble directly on it
    typform.typnamespace = nspOid;
    CatalogTupleUpdate(rel, tup.t_self, tup);
  }
  // Composite types have pg_class entries.
  //
  // We need to modify the pg_class tuple as well to reflect the change of
  // schema.
  if (isCompositeType) {
    let classRel: RelationData = null;
    classRel = table_open(RelationRelationId, RowExclusiveLock);
    AlterRelationNamespaceInternal(classRel, typform.typrelid, oldNspOid, nspOid, false, objsMoved);
    table_close(classRel, RowExclusiveLock);
    // Check for constraints associated with the composite type (we don't
    // currently support this, but probably will someday).
    AlterConstraintNamespaces(typform.typrelid, oldNspOid, nspOid, false, objsMoved);
  } else {
    // If it's a domain, it might have constraints
    if (typform.typtype === TYPTYPE_DOMAIN) {
      AlterConstraintNamespaces(typeOid, oldNspOid, nspOid, true, objsMoved);
    }
  }
  // Update dependency on schema, if any --- a table rowtype has not got
  // one, and neither does an implicit array.
  if (oldNspOid !== nspOid && (isCompositeType || typform.typtype !== TYPTYPE_COMPOSITE) && !isImplicitArray) {
    if (changeDependencyFor(TypeRelationId, typeOid, NamespaceRelationId, oldNspOid, nspOid) !== 1) {
      throw elog(21, $c, 4372, 'AlterTypeNamespaceInternal')("could not change schema dependency for type \"%s\"", format_type_be(typeOid));
    }
  }
  if (object_access_hook) {
    RunObjectPostAlterHook(1247, typeOid, 0, 0, false);
  }
  heap_freetuple(tup);
  table_close(rel, RowExclusiveLock);
  add_exact_object_address(thisobj, objsMoved);
  // Recursively alter the associated array type, if any
  if (arrayOid !== 0) {
    AlterTypeNamespaceInternal(arrayOid, nspOid, true, false, true, objsMoved);
  }
  // isImplicitArray
  // ignoreDependent
  // errorOnTableType
  return oldNspOid;
}

/**
 * AlterType
 *   ALTER TYPE <type> SET (option = ...)
 *
 * NOTE: the set of changes that can be allowed here is constrained by many
 * non-obvious implementation restrictions.  Tread carefully when considering
 * adding new flexibility.
 */
export function AlterType(stmt: AlterTypeStmt): ObjectAddress {
  let catalog: RelationData = null;
  let typename: TypeName = null;
  let tup: HeapTupleData = null;
  let typeOid: Oid = 0;
  let typForm: FormData_pg_type = null;
  let requireSuper: boolean = false;
  let pl: ListCell = null;
  catalog = table_open(TypeRelationId, RowExclusiveLock);
  // Make a TypeName so we can use standard type lookup machinery
  typename = makeTypeNameFromNameList(stmt.typeName);
  tup = typenameType(null, typename, null);
  typeOid = typeTypeId(tup);
  typForm = FormData_pg_type.of(GETSTRUCT(tup));
  const atparams = new AlterTypeRecurseParams();
  // Process options
  for (let pl__state = { l: stmt.options, i: 0 } as ForEachState; pl__state.l !== null && pl__state.i < pl__state.l.length ? (pl = ListCell.at(pl__state.l.elements, pl__state.i), 1) : (pl = null, 0); pl__state.i++) {
    const defel: DefElem = pl.ptr_value;
    if (strcmp(defel.defname, $("storage")) === 0) {
      const a: Ptr = defGetString(defel);
      if (pg_strcasecmp(a, $("plain")) === 0) {
        atparams.storage = TYPSTORAGE_PLAIN;
      } else if (pg_strcasecmp(a, $("external")) === 0) {
        atparams.storage = TYPSTORAGE_EXTERNAL;
      } else if (pg_strcasecmp(a, $("extended")) === 0) {
        atparams.storage = TYPSTORAGE_EXTENDED;
      } else if (pg_strcasecmp(a, $("main")) === 0) {
        atparams.storage = TYPSTORAGE_MAIN;
      } else {
        throw ereport(21, $c, 4443, 'AlterType')(errcode(50856066), errmsg("storage \"%s\" not recognized", a));
      }
      // Validate the storage request.  If the type isn't varlena, it
      // certainly doesn't support non-PLAIN storage.
      if (atparams.storage !== TYPSTORAGE_PLAIN && typForm.typlen !== -1) {
        throw ereport(21, $c, 4452, 'AlterType')(errcode(117833860), errmsg("fixed-size types must have storage PLAIN"));
      }
      // Switching from PLAIN to non-PLAIN is allowed, but it requires
      // superuser, since we can't validate that the type's C functions
      // will support it.  Switching from non-PLAIN to PLAIN is
      // disallowed outright, because it's not practical to ensure that
      // no tables have toasted values of the type.  Switching among
      // different non-PLAIN settings is OK, since it just constitutes a
      // change in the strategy requested for columns created in the
      // future.
      if (atparams.storage !== TYPSTORAGE_PLAIN && typForm.typstorage === TYPSTORAGE_PLAIN) {
        requireSuper = true;
      } else if (atparams.storage === TYPSTORAGE_PLAIN && typForm.typstorage !== TYPSTORAGE_PLAIN) {
        throw ereport(21, $c, 4471, 'AlterType')(errcode(117833860), errmsg("cannot change type's storage to PLAIN"));
      }
      atparams.updateStorage = true;
    } else if (strcmp(defel.defname, $("receive")) === 0) {
      if (defel.arg !== null) {
        atparams.receiveOid = findTypeReceiveFunction(defGetQualifiedName(defel), typeOid);
      } else {
        atparams.receiveOid = InvalidOid; // NONE, remove function
      }
      atparams.updateReceive = true;
      // Replacing an I/O function requires superuser.
      requireSuper = true;
    } else if (strcmp(defel.defname, $("send")) === 0) {
      if (defel.arg !== null) {
        atparams.sendOid = findTypeSendFunction(defGetQualifiedName(defel), typeOid);
      } else {
        atparams.sendOid = InvalidOid; // NONE, remove function
      }
      atparams.updateSend = true;
      // Replacing an I/O function requires superuser.
      requireSuper = true;
    } else if (strcmp(defel.defname, $("typmod_in")) === 0) {
      if (defel.arg !== null) {
        atparams.typmodinOid = findTypeTypmodinFunction(defGetQualifiedName(defel));
      } else {
        atparams.typmodinOid = InvalidOid; // NONE, remove function
      }
      atparams.updateTypmodin = true;
      // Replacing an I/O function requires superuser.
      requireSuper = true;
    } else if (strcmp(defel.defname, $("typmod_out")) === 0) {
      if (defel.arg !== null) {
        atparams.typmodoutOid = findTypeTypmodoutFunction(defGetQualifiedName(defel));
      } else {
        atparams.typmodoutOid = InvalidOid; // NONE, remove function
      }
      atparams.updateTypmodout = true;
      // Replacing an I/O function requires superuser.
      requireSuper = true;
    } else if (strcmp(defel.defname, $("analyze")) === 0) {
      if (defel.arg !== null) {
        atparams.analyzeOid = findTypeAnalyzeFunction(defGetQualifiedName(defel), typeOid);
      } else {
        atparams.analyzeOid = InvalidOid; // NONE, remove function
      }
      atparams.updateAnalyze = true;
      // Replacing an analyze function requires superuser.
      requireSuper = true;
    } else if (strcmp(defel.defname, $("subscript")) === 0) {
      if (defel.arg !== null) {
        atparams.subscriptOid = findTypeSubscriptingFunction(defGetQualifiedName(defel), typeOid);
      } else {
        atparams.subscriptOid = InvalidOid; // NONE, remove function
      }
      atparams.updateSubscript = true;
      // Replacing a subscript function requires superuser.
      requireSuper = true;
    // The rest of the options that CREATE accepts cannot be changed.
    // Check for them so that we can give a meaningful error message.
    } else if (strcmp(defel.defname, $("input")) === 0 || strcmp(defel.defname, $("output")) === 0 || strcmp(defel.defname, $("internallength")) === 0 || strcmp(defel.defname, $("passedbyvalue")) === 0 || strcmp(defel.defname, $("alignment")) === 0 || strcmp(defel.defname, $("like")) === 0 || strcmp(defel.defname, $("category")) === 0 || strcmp(defel.defname, $("preferred")) === 0 || strcmp(defel.defname, $("default")) === 0 || strcmp(defel.defname, $("element")) === 0 || strcmp(defel.defname, $("delimiter")) === 0 || strcmp(defel.defname, $("collatable")) === 0) {
      throw ereport(21, $c, 4564, 'AlterType')(errcode(16801924), errmsg("type attribute \"%s\" cannot be changed", defel.defname));
    } else {
      throw ereport(21, $c, 4569, 'AlterType')(errcode(16801924), errmsg("type attribute \"%s\" not recognized", defel.defname));
    }
  }
  // Permissions check.  Require superuser if we decided the command
  // requires that, else must own the type.
  if (requireSuper) {
    if (!superuser()) {
      throw ereport(21, $c, 4582, 'AlterType')(errcode(16797828), errmsg("must be superuser to alter a type"));
    }
  } else {
    if (!object_ownercheck(TypeRelationId, typeOid, GetUserId())) {
      aclcheck_error_type(ACLCHECK_NOT_OWNER, typeOid);
    }
  }
  // We disallow all forms of ALTER TYPE SET on types that aren't plain base
  // types.  It would for example be highly unsafe, not to mention
  // pointless, to change the send/receive functions for a composite type.
  // Moreover, pg_dump has no support for changing these properties on
  // non-base types.  We might weaken this someday, but not now.
  //
  // Note: if you weaken this enough to allow composite types, be sure to
  // adjust the GenerateTypeDependencies call in AlterTypeRecurse.
  if (typForm.typtype !== TYPTYPE_BASE) {
    throw ereport(21, $c, 4603, 'AlterType')(errcode(151027844), errmsg("%s is not a base type", format_type_be(typeOid)));
  }
  // For the same reasons, don't allow direct alteration of array types.
  if (typForm.typelem !== 0 && typForm.typsubscript === 6179) {
    throw ereport(21, $c, 4612, 'AlterType')(errcode(151027844), errmsg("%s is not a base type", format_type_be(typeOid)));
  }
  // OK, recursively update this type and any arrays/domains over it
  AlterTypeRecurse(typeOid, false, tup, catalog, atparams);
  // Clean up
  ReleaseSysCache(tup);
  table_close(catalog, RowExclusiveLock);
  const address = new ObjectAddress();
  address.classId = 1247;
  address.objectId = typeOid;
  address.objectSubId = 0;
  return address;
}

/**
 * AlterTypeRecurse: one recursion step for AlterType()
 *
 * Apply the changes specified by "atparams" to the type identified by
 * "typeOid", whose existing pg_type tuple is "tup".  If necessary,
 * recursively update its array type as well.  Then search for any domains
 * over this type, and recursively apply (most of) the same changes to those
 * domains.
 *
 * We need this because the system generally assumes that a domain inherits
 * many properties from its base type.  See DefineDomain() above for details
 * of what is inherited.  Arrays inherit a smaller number of properties,
 * but not none.
 *
 * There's a race condition here, in that some other transaction could
 * concurrently add another domain atop this base type; we'd miss updating
 * that one.  Hence, be wary of allowing ALTER TYPE to change properties for
 * which it'd be really fatal for a domain to be out of sync with its base
 * type (typlen, for example).  In practice, races seem unlikely to be an
 * issue for plausible use-cases for ALTER TYPE.  If one does happen, it could
 * be fixed by re-doing the same ALTER TYPE once all prior transactions have
 * committed.
 */
export function AlterTypeRecurse(typeOid: Oid, isImplicitArray: boolean, tup: HeapTupleData, catalog: RelationData, atparams: AlterTypeRecurseParams): void {
  let newtup: HeapTupleData = null;
  let scan: SysScanDescData = null;
  let domainTup: HeapTupleData = null;
  // Since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  const values = newArray<Datum>(32, 0);
  // Update the current type's tuple
  fillAs(values, "datum", 0, 256);
  const nulls = newArray(32, false);
  fillAs(nulls, "bool", 0, 32);
  const replaces = newArray(32, false);
  fillAs(replaces, "bool", 0, 32);
  if (atparams.updateStorage) {
    replaces[Anum_pg_type_typstorage - 1] = true;
    values[Anum_pg_type_typstorage - 1] = CharGetDatum(atparams.storage);
  }
  if (atparams.updateReceive) {
    replaces[Anum_pg_type_typreceive - 1] = true;
    values[Anum_pg_type_typreceive - 1] = ObjectIdGetDatum(atparams.receiveOid);
  }
  if (atparams.updateSend) {
    replaces[Anum_pg_type_typsend - 1] = true;
    values[Anum_pg_type_typsend - 1] = ObjectIdGetDatum(atparams.sendOid);
  }
  if (atparams.updateTypmodin) {
    replaces[Anum_pg_type_typmodin - 1] = true;
    values[Anum_pg_type_typmodin - 1] = ObjectIdGetDatum(atparams.typmodinOid);
  }
  if (atparams.updateTypmodout) {
    replaces[Anum_pg_type_typmodout - 1] = true;
    values[Anum_pg_type_typmodout - 1] = ObjectIdGetDatum(atparams.typmodoutOid);
  }
  if (atparams.updateAnalyze) {
    replaces[Anum_pg_type_typanalyze - 1] = true;
    values[Anum_pg_type_typanalyze - 1] = ObjectIdGetDatum(atparams.analyzeOid);
  }
  if (atparams.updateSubscript) {
    replaces[Anum_pg_type_typsubscript - 1] = true;
    values[Anum_pg_type_typsubscript - 1] = ObjectIdGetDatum(atparams.subscriptOid);
  }
  newtup = heap_modify_tuple(tup, catalog.rd_att, values, nulls, replaces);
  CatalogTupleUpdate(catalog, newtup.t_self, newtup);
  // Rebuild dependencies for this type
  GenerateTypeDependencies(newtup, catalog, null, null, 0, isImplicitArray, isImplicitArray, false, true);
  // don't have defaultExpr handy
  // don't have typacl handy
  // we rejected composite types above
  // it might be an array
  // dependent iff it's array
  // don't touch extension membership
  if (object_access_hook) {
    RunObjectPostAlterHook(1247, typeOid, 0, 0, false);
  }
  // Arrays inherit their base type's typmodin and typmodout, but none of
  // the other properties we're concerned with here.  Recurse to the array
  // type if needed.
  if (!isImplicitArray && (atparams.updateTypmodin || atparams.updateTypmodout)) {
    const arrtypoid: Oid = FormData_pg_type.of(GETSTRUCT(newtup)).typarray;
    if (arrtypoid !== 0) {
      let arrtup: HeapTupleData = null;
      arrtup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(arrtypoid));
      if (arrtup === null) {
        throw elog(21, $c, 4745, 'AlterTypeRecurse')("cache lookup failed for type %u", arrtypoid);
      }
      const arrparams = new AlterTypeRecurseParams();
      arrparams.updateTypmodin = atparams.updateTypmodin;
      arrparams.updateTypmodout = atparams.updateTypmodout;
      arrparams.typmodinOid = atparams.typmodinOid;
      arrparams.typmodoutOid = atparams.typmodoutOid;
      AlterTypeRecurse(arrtypoid, true, arrtup, catalog, arrparams);
      ReleaseSysCache(arrtup);
    }
  }
  // Now we need to recurse to domains.  However, some properties are not
  // inherited by domains, so clear the update flags for those.
  atparams.updateReceive = false; // domains use F_DOMAIN_RECV
  atparams.updateTypmodin = false; // domains don't have typmods
  atparams.updateTypmodout = false;
  atparams.updateSubscript = false; // domains don't have subscriptors
  // Skip the scan if nothing remains to be done
  if (!(atparams.updateStorage || atparams.updateSend || atparams.updateAnalyze)) {
    return;
  }
  const key = allocArray(ScanKeyData, 1);
  // Search pg_type for possible domains over this type
  ScanKeyInit(key[0], Anum_pg_type_typbasetype, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(typeOid));
  scan = systable_beginscan(catalog, InvalidOid, false, null, 1, firstOf(key));
  while ((domainTup = systable_getnext(scan)) !== null) {
    const domainForm: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(domainTup));
    // Shouldn't have a nonzero typbasetype in a non-domain, but let's
    // check
    if (domainForm.typtype !== TYPTYPE_DOMAIN) {
      continue;
    }
    AlterTypeRecurse(domainForm.oid, false, domainTup, catalog, atparams);
  }
  systable_endscan(scan);
}
