// pg_operator.c
//   routines to support manipulation of the pg_operator relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_operator.c
//
// NOTES
//   these routines moved here from commands/define.c and somewhat cleaned up.
import { heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { aclcheck_error, object_aclcheck, object_ownercheck } from './aclchk.ts';
import { GetNewOidWithIndex } from './catalog.ts';
import { add_exact_object_address, free_object_addresses, new_object_addresses, record_object_address_dependencies } from './dependency.ts';
import { CatalogTupleInsert, CatalogTupleUpdate } from './indexing.ts';
import { NameListToString, QualifiedNameGetCreationNamespace } from './namespace.ts';
import { RunObjectPostCreateHook, object_access_hook } from './objectaccess.ts';
import { deleteDependencyRecordsFor, recordDependencyOnCurrentExtension } from './pg_depend.ts';
import { deleteSharedDependencyRecordsFor, recordDependencyOnOwner } from './pg_shdepend.ts';
import { LookupOperName } from '../parser/parse_oper.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { get_func_rettype, get_namespace_name, get_opcode, get_opname } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCache4, SearchSysCacheCopy } from '../utils/cache/syscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { NameData } from '../../include/c.ts';
import { DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { FormData_pg_operator } from '../../include/catalog/pg_operator.ts';
import { Anum_pg_operator_oid, Anum_pg_operator_oprcanhash, Anum_pg_operator_oprcanmerge, Anum_pg_operator_oprcode, Anum_pg_operator_oprcom, Anum_pg_operator_oprjoin, Anum_pg_operator_oprkind, Anum_pg_operator_oprleft, Anum_pg_operator_oprname, Anum_pg_operator_oprnamespace, Anum_pg_operator_oprnegate, Anum_pg_operator_oprowner, Anum_pg_operator_oprrest, Anum_pg_operator_oprresult, Anum_pg_operator_oprright, Natts_pg_operator, OperatorOidIndexId, OperatorRelationId } from '../../include/catalog/pg_operator_d.ts';
import { BOOLOID } from '../../include/catalog/pg_type_d.ts';
import { OPERNAMENSP, OPEROID } from '../../include/catalog/syscache_ids.ts';
import { ACL_CREATE, OBJECT_OPERATOR, OBJECT_SCHEMA } from '../../include/nodes/parsenodes.ts';
import { NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_OK } from '../../include/utils/acl.ts';
import { $, Arr, Datum, Ptr, assignAs, newArray, toInt8 } from '../../runtime/c.ts';
import { BoolGetDatum, CharGetDatum, NameGetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strchr, strcmp, strlen, strspn, strstr } from '../../runtime/libc.ts';
import type { ObjectAddresses } from './dependency.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { RegProcedure } from '../../include/c.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'pg_operator.c';

/**
 * Check whether a proposed operator name is legal
 *
 * This had better match the behavior of parser/scan.l!
 *
 * We need this because the parser is not smart enough to check that
 * the arguments of CREATE OPERATOR's COMMUTATOR, NEGATOR, etc clauses
 * are operator names rather than some other lexical entity.
 */
export function validOperatorName(name: Ptr): boolean {
  const len: number = strlen(name);
  // Can't be empty or too long
  if (len === 0 || len >= NAMEDATALEN) {
    return false;
  }
  // Can't contain any invalid characters
  // Test string here should match op_chars in scan.l
  if (strspn(name, $("~!@#^&|`?+-*/%<>=")) !== len) {
    return false;
  }
  // Can't contain slash-star or dash-dash (comment starts)
  if (strstr(name, $("/*")) !== null || strstr(name, $("--")) !== null) {
    return false;
  }
  // For SQL standard compatibility, '+' and '-' cannot be the last char of
  // a multi-char operator unless the operator contains chars that are not
  // in SQL operators. The idea is to lex '=-' as two operators, but not to
  // forbid operator names like '?-' that could not be sequences of standard
  // SQL operators.
  if (len > 1 && (name.$m.i8[name.$o + (len - 1)] === 43 /* '+' */ || name.$m.i8[name.$o + (len - 1)] === 45 /* '-' */)) {
    let ic: number = 0;
    for (ic = len - 2 | 0; ic >= 0; ic--) {
      if (strchr($("~!@#^&|`?%"), name.$m.i8[name.$o + ic])) {
        break;
      }
    }
    if (ic < 0) {
      return false; // nope, not valid
    }
  }
  // != isn't valid either, because parser will convert it to <>
  if (strcmp(name, $("!=")) === 0) {
    return false;
  }
  return true;
}

/**
 * OperatorGet
 *
 *   finds an operator given an exact specification (name, namespace,
 *   left and right type IDs).
 *
 *   *defined is set true if defined (not a shell)
 */
export function OperatorGet(operatorName: Ptr, operatorNamespace: Oid, leftObjectId: Oid, rightObjectId: Oid, defined: Arr<boolean>): Oid {
  let tup: HeapTupleData = null;
  let operatorObjectId: Oid = 0;
  tup = SearchSysCache4(OPERNAMENSP, operatorName ?? 0, ObjectIdGetDatum(leftObjectId), ObjectIdGetDatum(rightObjectId), ObjectIdGetDatum(operatorNamespace));
  if (tup !== null) {
    const oprform: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(tup));
    operatorObjectId = oprform.oid;
    defined[0] = oprform.oprcode !== 0;
    ReleaseSysCache(tup);
  } else {
    operatorObjectId = InvalidOid;
    defined[0] = false;
  }
  return operatorObjectId;
}

/**
 * OperatorLookup
 *
 *   looks up an operator given a possibly-qualified name and
 *   left and right type IDs.
 *
 *   *defined is set true if defined (not a shell)
 */
export function OperatorLookup(operatorName: List, leftObjectId: Oid, rightObjectId: Oid, defined: Arr<boolean>): Oid {
  let operatorObjectId: Oid = 0;
  let oprcode: RegProcedure = 0;
  operatorObjectId = LookupOperName(null, operatorName, leftObjectId, rightObjectId, true, -1);
  if (operatorObjectId === 0) {
    defined[0] = false;
    return InvalidOid;
  }
  oprcode = get_opcode(operatorObjectId);
  defined[0] = oprcode !== 0;
  return operatorObjectId;
}

/**
 * OperatorShellMake
 *   Make a "shell" entry for a not-yet-existing operator.
 */
export function OperatorShellMake(operatorName: Ptr, operatorNamespace: Oid, leftTypeId: Oid, rightTypeId: Oid): Oid {
  let pg_operator_desc: RelationData = null;
  let operatorObjectId: Oid = 0;
  let i: number = 0;
  let tup: HeapTupleData = null;
  let tupDesc: TupleDescData = null;
  // validate operator name
  if (!validOperatorName(operatorName)) {
    throw ereport(21, $c, 213, 'OperatorShellMake')(errcode(33579140), errmsg("\"%s\" is not a valid operator name", operatorName));
  }
  // open pg_operator
  pg_operator_desc = table_open(OperatorRelationId, RowExclusiveLock);
  tupDesc = pg_operator_desc.rd_att;
  const nulls = newArray(15, false);
  const values = newArray<Datum>(15, 0);
  // initialize our *nulls and *values arrays
  for (i = 0; i < Natts_pg_operator; ++i) {
    nulls[i] = false;
    values[i] = 0; // redundant, but safe
  }
  // initialize values[] with the operator name and input data types. Note
  // that oprcode is set to InvalidOid, indicating it's a shell.
  operatorObjectId = GetNewOidWithIndex(pg_operator_desc, OperatorOidIndexId, Anum_pg_operator_oid);
  values[Anum_pg_operator_oid - 1] = ObjectIdGetDatum(operatorObjectId);
  const oname = NameData.alloc();
  namestrcpy(oname, operatorName);
  values[Anum_pg_operator_oprname - 1] = NameGetDatum(oname);
  values[Anum_pg_operator_oprnamespace - 1] = ObjectIdGetDatum(operatorNamespace);
  values[Anum_pg_operator_oprowner - 1] = ObjectIdGetDatum(GetUserId());
  values[Anum_pg_operator_oprkind - 1] = CharGetDatum(toInt8(leftTypeId ? 98 /* 'b' */ : 108 /* 'l' */));
  values[Anum_pg_operator_oprcanmerge - 1] = BoolGetDatum(false);
  values[Anum_pg_operator_oprcanhash - 1] = BoolGetDatum(false);
  values[Anum_pg_operator_oprleft - 1] = ObjectIdGetDatum(leftTypeId);
  values[Anum_pg_operator_oprright - 1] = ObjectIdGetDatum(rightTypeId);
  values[Anum_pg_operator_oprresult - 1] = ObjectIdGetDatum(InvalidOid);
  values[Anum_pg_operator_oprcom - 1] = ObjectIdGetDatum(InvalidOid);
  values[Anum_pg_operator_oprnegate - 1] = ObjectIdGetDatum(InvalidOid);
  values[Anum_pg_operator_oprcode - 1] = ObjectIdGetDatum(InvalidOid);
  values[Anum_pg_operator_oprrest - 1] = ObjectIdGetDatum(InvalidOid);
  values[Anum_pg_operator_oprjoin - 1] = ObjectIdGetDatum(InvalidOid);
  // create a new operator tuple
  tup = heap_form_tuple(tupDesc, values, nulls);
  // insert our "shell" operator tuple
  CatalogTupleInsert(pg_operator_desc, tup);
  // Add dependencies for the entry
  makeOperatorDependencies(tup, true, false);
  heap_freetuple(tup);
  // Post creation hook for new shell operator
  if (object_access_hook) {
    RunObjectPostCreateHook(2617, operatorObjectId, 0, false);
  }
  // Make sure the tuple is visible for subsequent lookups/updates.
  CommandCounterIncrement();
  // close the operator relation and return the oid.
  table_close(pg_operator_desc, RowExclusiveLock);
  return operatorObjectId;
}

/**
 * OperatorCreate
 *
 * "X" indicates an optional argument (i.e. one that can be NULL or 0)
 *   operatorName      name for new operator
 *   operatorNamespace    namespace for new operator
 *   leftTypeId        X left type ID
 *   rightTypeId        right type ID
 *   procedureId        procedure ID for operator
 *   commutatorName      X commutator operator
 *   negatorName        X negator operator
 *   restrictionId      X restriction selectivity procedure ID
 *   joinId          X join selectivity procedure ID
 *   canMerge        merge join can be used with this operator
 *   canHash          hash join can be used with this operator
 *
 * The caller should have validated properties and permissions for the
 * objects passed as OID references.  We must handle the commutator and
 * negator operator references specially, however, since those need not
 * exist beforehand.
 *
 * This routine gets complicated because it allows the user to
 * specify operators that do not exist.  For example, if operator
 * "op" is being defined, the negator operator "negop" and the
 * commutator "commop" can also be defined without specifying
 * any information other than their names.  Since in order to
 * add "op" to the PG_OPERATOR catalog, all the Oid's for these
 * operators must be placed in the fields of "op", a forward
 * declaration is done on the commutator and negator operators.
 * This is called creating a shell, and its main effect is to
 * create a tuple in the PG_OPERATOR catalog with minimal
 * information about the operator (just its name and types).
 * Forward declaration is used only for this purpose, it is
 * not available to the user as it is for type definition.
 */
export function OperatorCreate(operatorName: Ptr, operatorNamespace: Oid, leftTypeId: Oid, rightTypeId: Oid, procedureId: Oid, commutatorName: List, negatorName: List, restrictionId: Oid, joinId: Oid, canMerge: boolean, canHash: boolean): ObjectAddress {
  let pg_operator_desc: RelationData = null;
  let tup: HeapTupleData = null;
  let isUpdate: boolean = false;
  let operatorObjectId: Oid = 0;
  const operatorAlreadyDefined = [false];
  let operResultType: Oid = 0;
  let commutatorId: Oid = 0;
  let negatorId: Oid = 0;
  let oldCommutatorId: Oid = 0;
  let oldNegatorId: Oid = 0;
  let selfCommutator: boolean = false;
  let i: number = 0;
  pg_operator_desc = table_open(OperatorRelationId, RowExclusiveLock);
  // Sanity checks
  if (!validOperatorName(operatorName)) {
    throw ereport(21, $c, 359, 'OperatorCreate')(errcode(33579140), errmsg("\"%s\" is not a valid operator name", operatorName));
  }
  operResultType = get_func_rettype(procedureId);
  operatorObjectId = OperatorGet(operatorName, operatorNamespace, leftTypeId, rightTypeId, operatorAlreadyDefined);
  if (operatorAlreadyDefined[0]) {
    throw ereport(21, $c, 373, 'OperatorCreate')(errcode(50884740), errmsg("operator %s already exists", operatorName));
  }
  // At this point, if operatorObjectId is not InvalidOid then we are
  // filling in a previously-created shell.  Insist that the user own any
  // such shell.
  //
  // We used to test object_ownercheck() here, allowing a superuser to
  // overwrite shells created by ordinary users, and also allowing those
  // users to mount trojan-horse attacks against the superuser by installing
  // unexpected commutator/negator links.  Now we insist that both sides of
  // a commutator/negator pair be created by exactly the same role.  They
  // can be reassigned to other owners later, however, so the tests below
  // are still object_ownercheck().  This is important to avoid breaking
  // pg_dump.
  if (operatorObjectId !== 0 && get_opowner(operatorObjectId) !== GetUserId()) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_OPERATOR, operatorName);
  }
  // If we are replacing an operator shell, it's highly likely that it has
  // oprcom and/or oprnegate filled in already (else there would have been
  // no reason to make the shell).  Fetch a copy of the shell tuple, which
  // we'll need below anyway to do heap_modify_tuple, and grab the old
  // commutator/negator values out of it.
  if (operatorObjectId !== 0) {
    let t: FormData_pg_operator = null;
    tup = SearchSysCacheCopy(OPEROID, ObjectIdGetDatum(operatorObjectId), 0, 0, 0);
    if (tup === null) {
      throw elog(21, $c, 411, 'OperatorCreate')("cache lookup failed for operator %u", operatorObjectId);
    }
    t = FormData_pg_operator.of(GETSTRUCT(tup));
    oldCommutatorId = t.oprcom;
    oldNegatorId = t.oprnegate;
  } else {
    tup = null;
    oldCommutatorId = oldNegatorId = InvalidOid;
  }
  // Set up the other operators.  If they do not currently exist, create
  // shells in order to get ObjectId's.
  if (commutatorName) {
    // commutator has reversed arg types
    commutatorId = get_other_operator(commutatorName, rightTypeId, leftTypeId, operatorName, operatorNamespace, leftTypeId, rightTypeId);
    // Permission check: must own other operator
    if (commutatorId !== 0 && !object_ownercheck(OperatorRelationId, commutatorId, GetUserId())) {
      aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_OPERATOR, NameListToString(commutatorName));
    }
    // If self-linkage to the new operator is requested, we'll fix it
    // below.  (In case of self-linkage to an existing shell operator, we
    // need do nothing special.)
    if (commutatorId === 0) {
      selfCommutator = true;
    }
  } else {
    commutatorId = InvalidOid;
  }
  if (negatorName) {
    // negator has same arg types
    negatorId = get_other_operator(negatorName, leftTypeId, rightTypeId, operatorName, operatorNamespace, leftTypeId, rightTypeId);
    // Permission check: must own other operator
    if (negatorId !== 0 && !object_ownercheck(OperatorRelationId, negatorId, GetUserId())) {
      aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_OPERATOR, NameListToString(negatorName));
    }
    // Prevent self negation, as it doesn't make sense.  It's self
    // negation if result is InvalidOid (negator would be the same
    // operator but it doesn't exist yet) or operatorObjectId (we are
    // replacing a shell that would need to be its own negator).
    if (negatorId === 0 || negatorId === operatorObjectId) {
      throw ereport(21, $c, 474, 'OperatorCreate')(errcode(50724996), errmsg("operator cannot be its own negator"));
    }
  } else {
    negatorId = InvalidOid;
  }
  // If we had a pre-existing oprcom setting, we must not change it, else
  // we'd break the reciprocal linkage to whatever oprcom points at.
  if (oldCommutatorId !== 0) {
    if (commutatorId === 0) {
      commutatorId = oldCommutatorId;
    } else if (oldCommutatorId !== commutatorId) {
      // Be paranoid about the possibility that it's a dangling link
      const otherop: Ptr = get_opname(oldCommutatorId);
      if (otherop !== null) {
        throw ereport(21, $c, 495, 'OperatorCreate')(errcode(50724996), errmsg("commutator operator %s is already the commutator of operator %s", otherop, operatorName));
      } else {
        throw ereport(21, $c, 500, 'OperatorCreate')(errcode(50724996), errmsg("commutator operator %u is already the commutator of operator %s", oldCommutatorId, operatorName));
      }
    }
  }
  // If we had a pre-existing oprnegate setting, we must not change it, else
  // we'd break the reciprocal linkage to whatever oprnegate points at.
  if (oldNegatorId !== 0) {
    if (negatorId === 0) {
      negatorId = oldNegatorId;
    } else if (oldNegatorId !== negatorId) {
      // Be paranoid about the possibility that it's a dangling link
      const otherop: Ptr = get_opname(oldNegatorId);
      if (otherop !== null) {
        throw ereport(21, $c, 521, 'OperatorCreate')(errcode(50724996), errmsg("negator operator %s is already the negator of operator %s", otherop, operatorName));
      } else {
        throw ereport(21, $c, 526, 'OperatorCreate')(errcode(50724996), errmsg("negator operator %u is already the negator of operator %s", oldNegatorId, operatorName));
      }
    }
  }
  // Now that we know commutatorId and negatorId for sure, we can finish our
  // sanity checks.
  OperatorValidateParams(leftTypeId, rightTypeId, operResultType, commutatorId !== 0, negatorId !== 0, restrictionId !== 0, joinId !== 0, canMerge, canHash);
  const values = newArray<Datum>(15, 0);
  const replaces = newArray(15, false);
  const nulls = newArray(15, false);
  // set up values in the operator tuple
  for (i = 0; i < Natts_pg_operator; ++i) {
    values[i] = 0;
    replaces[i] = true;
    nulls[i] = false;
  }
  const oname = NameData.alloc();
  namestrcpy(oname, operatorName);
  values[Anum_pg_operator_oprname - 1] = NameGetDatum(oname);
  values[Anum_pg_operator_oprnamespace - 1] = ObjectIdGetDatum(operatorNamespace);
  values[Anum_pg_operator_oprowner - 1] = ObjectIdGetDatum(GetUserId());
  values[Anum_pg_operator_oprkind - 1] = CharGetDatum(toInt8(leftTypeId ? 98 /* 'b' */ : 108 /* 'l' */));
  values[Anum_pg_operator_oprcanmerge - 1] = BoolGetDatum(canMerge);
  values[Anum_pg_operator_oprcanhash - 1] = BoolGetDatum(canHash);
  values[Anum_pg_operator_oprleft - 1] = ObjectIdGetDatum(leftTypeId);
  values[Anum_pg_operator_oprright - 1] = ObjectIdGetDatum(rightTypeId);
  values[Anum_pg_operator_oprresult - 1] = ObjectIdGetDatum(operResultType);
  values[Anum_pg_operator_oprcom - 1] = ObjectIdGetDatum(commutatorId);
  values[Anum_pg_operator_oprnegate - 1] = ObjectIdGetDatum(negatorId);
  values[Anum_pg_operator_oprcode - 1] = ObjectIdGetDatum(procedureId);
  values[Anum_pg_operator_oprrest - 1] = ObjectIdGetDatum(restrictionId);
  values[Anum_pg_operator_oprjoin - 1] = ObjectIdGetDatum(joinId);
  // If we are replacing an operator shell, update; else insert
  if (operatorObjectId) {
    isUpdate = true;
    // tup was fetched above
    replaces[Anum_pg_operator_oid - 1] = false;
    tup = heap_modify_tuple(tup, pg_operator_desc.rd_att, values, nulls, replaces);
    CatalogTupleUpdate(pg_operator_desc, tup.t_self, tup);
  } else {
    isUpdate = false;
    operatorObjectId = GetNewOidWithIndex(pg_operator_desc, OperatorOidIndexId, Anum_pg_operator_oid);
    values[Anum_pg_operator_oid - 1] = ObjectIdGetDatum(operatorObjectId);
    tup = heap_form_tuple(pg_operator_desc.rd_att, values, nulls);
    CatalogTupleInsert(pg_operator_desc, tup);
  }
  let address = new ObjectAddress();
  // Add dependencies for the entry
  assignAs(ObjectAddress, address, makeOperatorDependencies(tup, true, isUpdate));
  // If a commutator and/or negator link is provided, update the other
  // operator(s) to point at this one, if they don't already have a link.
  // This supports an alternative style of operator definition wherein the
  // user first defines one operator without giving negator or commutator,
  // then defines the other operator of the pair with the proper commutator
  // or negator attribute.  That style doesn't require creation of a shell,
  // and it's the only style that worked right before Postgres version 6.5.
  // This code also takes care of the situation where the new operator is
  // its own commutator.
  if (selfCommutator) {
    commutatorId = operatorObjectId;
  }
  if (commutatorId !== 0 || negatorId !== 0) {
    UpdateOperatorLinks(operatorObjectId, commutatorId, negatorId, operResultType, false);
  }
  // Post creation hook for new operator
  if (object_access_hook) {
    RunObjectPostCreateHook(2617, operatorObjectId, 0, false);
  }
  table_close(pg_operator_desc, RowExclusiveLock);
  return address;
}

/**
 * OperatorValidateParams
 *
 * Check that an operator with argument types leftTypeId and rightTypeId,
 * returning operResultType, can have the attributes that are set to true.
 * Raise an error for any disallowed attribute.
 *
 * Note: in ALTER OPERATOR, we only bother to pass "true" for attributes
 * the command is trying to set, not those that may already be set.
 * This is OK as long as the attribute checks are independent.
 */
export function OperatorValidateParams(leftTypeId: Oid, rightTypeId: Oid, operResultType: Oid, hasCommutator: boolean, hasNegator: boolean, hasRestrictionSelectivity: boolean, hasJoinSelectivity: boolean, canMerge: boolean, canHash: boolean): void {
  if (!(leftTypeId !== 0 && rightTypeId !== 0)) {
    // If it's not a binary op, these things mustn't be set:
    if (hasCommutator) {
      throw ereport(21, $c, 661, 'OperatorValidateParams')(errcode(50724996), errmsg("only binary operators can have commutators"));
    }
    if (hasJoinSelectivity) {
      throw ereport(21, $c, 665, 'OperatorValidateParams')(errcode(50724996), errmsg("only binary operators can have join selectivity"));
    }
    if (canMerge) {
      throw ereport(21, $c, 669, 'OperatorValidateParams')(errcode(50724996), errmsg("only binary operators can merge join"));
    }
    if (canHash) {
      throw ereport(21, $c, 673, 'OperatorValidateParams')(errcode(50724996), errmsg("only binary operators can hash"));
    }
  }
  if (operResultType !== BOOLOID) {
    // If it's not a boolean op, these things mustn't be set:
    if (hasNegator) {
      throw ereport(21, $c, 682, 'OperatorValidateParams')(errcode(50724996), errmsg("only boolean operators can have negators"));
    }
    if (hasRestrictionSelectivity) {
      throw ereport(21, $c, 686, 'OperatorValidateParams')(errcode(50724996), errmsg("only boolean operators can have restriction selectivity"));
    }
    if (hasJoinSelectivity) {
      throw ereport(21, $c, 690, 'OperatorValidateParams')(errcode(50724996), errmsg("only boolean operators can have join selectivity"));
    }
    if (canMerge) {
      throw ereport(21, $c, 694, 'OperatorValidateParams')(errcode(50724996), errmsg("only boolean operators can merge join"));
    }
    if (canHash) {
      throw ereport(21, $c, 698, 'OperatorValidateParams')(errcode(50724996), errmsg("only boolean operators can hash"));
    }
  }
}

/**
 * Try to lookup another operator (commutator, etc); return its OID
 *
 * If not found, check to see if it would be the same operator we are trying
 * to define; if so, return InvalidOid.  (Caller must decide whether
 * that is sensible.)  If it is not the same operator, create a shell
 * operator.
 */
export function get_other_operator(otherOp: List, otherLeftTypeId: Oid, otherRightTypeId: Oid, operatorName: Ptr, operatorNamespace: Oid, leftTypeId: Oid, rightTypeId: Oid): Oid {
  let other_oid: Oid = 0;
  const otherDefined = [false];
  const otherName = [null] as Arr<Ptr>;
  let otherNamespace: Oid = 0;
  let aclresult: AclResult = 0;
  other_oid = OperatorLookup(otherOp, otherLeftTypeId, otherRightTypeId, otherDefined);
  if (other_oid !== 0) {
    // other op already in catalogs
    return other_oid;
  }
  otherNamespace = QualifiedNameGetCreationNamespace(otherOp, otherName);
  if (strcmp(otherName[0], operatorName) === 0 && otherNamespace === operatorNamespace && otherLeftTypeId === leftTypeId && otherRightTypeId === rightTypeId) {
    // self-linkage to new operator; caller must handle this
    return InvalidOid;
  }
  // not in catalogs, different from operator, so make shell
  aclresult = object_aclcheck(NamespaceRelationId, otherNamespace, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(otherNamespace));
  }
  other_oid = OperatorShellMake(otherName[0], otherNamespace, otherLeftTypeId, otherRightTypeId);
  return other_oid;
}

/**
 * UpdateOperatorLinks
 * Update the commutator and negator back-links for an operator being
 * created/altered/deleted.
 *
 * baseId: OID of the operator that is the direct target of the change
 * commId: its oprcom value (possibly InvalidOid)
 * negId: its oprnegate value (possibly InvalidOid)
 * oprResultId: its oprresult value (InvalidOid if a shell)
 * isDelete: true if we are deleting the baseId operator
 *
 * When isDelete is false, we update the referenced operators to link
 * back to the given operator, after checking that they return the
 * same data type as the given operator.
 * When isDelete is true, update those operators' links to be InvalidOid.
 *
 * The !isDelete case solves a problem for users who need to insert two new
 * operators that are the negator or commutator of each other, while the
 * isDelete case is needed so as not to leave dangling OID links behind
 * after dropping an operator.
 */
export function UpdateOperatorLinks(baseId: Oid, commId: Oid, negId: Oid, oprResultId: Oid, isDelete: boolean): void {
  let pg_operator_desc: RelationData = null;
  let tup: HeapTupleData = null;
  // If we're making an operator into its own commutator, then we need a
  // command-counter increment here, since we've just inserted the tuple
  // we're about to update.  But when we're dropping an operator, we can
  // skip this because we're at the beginning of the command.
  if (!isDelete) {
    CommandCounterIncrement();
  }
  // Open the relation.
  pg_operator_desc = table_open(OperatorRelationId, RowExclusiveLock);
  // Get a writable copy of the commutator's tuple.
  if (commId !== 0) {
    tup = SearchSysCacheCopy(OPEROID, ObjectIdGetDatum(commId), 0, 0, 0);
  } else {
    tup = null;
  }
  // Check and update the commutator's tuple if need be.
  if (tup !== null) {
    const t: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(tup));
    let update_commutator: boolean = false;
    // We can skip doing an update if the commutator's oprcom field is
    // already what we want.  While that's not expected in the isDelete
    // case, it's perfectly possible when filling in a shell operator.
    if (isDelete && t.oprcom !== 0) {
      t.oprcom = InvalidOid;
      update_commutator = true;
    } else if (!isDelete && t.oprcom !== baseId) {
      // If commutator's oprcom field is already set to point to some
      // third operator, it's an error.  Changing its link would be
      // unsafe, and letting the inconsistency stand would not be good
      // either.  This might be indicative of catalog corruption, so
      // don't assume t->oprcom is necessarily a valid operator.
      if (t.oprcom !== 0) {
        const thirdop: Ptr = get_opname(t.oprcom);
        if (thirdop !== null) {
          throw ereport(21, $c, 837, 'UpdateOperatorLinks')(errcode(50724996), errmsg("commutator operator %s is already the commutator of operator %s", t.oprname.data, thirdop));
        } else {
          throw ereport(21, $c, 842, 'UpdateOperatorLinks')(errcode(50724996), errmsg("commutator operator %s is already the commutator of operator %u", t.oprname.data, t.oprcom));
        }
      }
      t.oprcom = baseId;
      update_commutator = true;
    }
    // If we are installing an oprcom link, or one is already present,
    // verify that the operators return the same data type; unless one or
    // both is a shell, in which case we can't check yet.  (We'll check in
    // some future pass through this code when both become defined.  Since
    // this might indeed be that call, we must check even if not changing
    // the tuple.)
    if (t.oprcom === baseId && oprResultId !== 0 && t.oprresult !== 0 && oprResultId !== t.oprresult) {
      throw ereport(21, $c, 863, 'UpdateOperatorLinks')(errcode(50724996), errmsg("commutator operator %s does not return the same data type as operator %s", t.oprname.data, get_opname(baseId)));
    }
    // If any columns were found to need modification, update tuple.
    if (update_commutator) {
      CatalogTupleUpdate(pg_operator_desc, tup.t_self, tup);
      // Do CCI to make the updated tuple visible.  We must do this in
      // case the commutator is also the negator.  (Which would be a
      // logic error on the operator definer's part, but that's not a
      // good reason to fail here.)  We would need a CCI anyway in the
      // deletion case for a self-commutator with no negator.
      CommandCounterIncrement();
    }
  }
  // Similarly find, check, and update the negator, if any.
  if (negId !== 0) {
    tup = SearchSysCacheCopy(OPEROID, ObjectIdGetDatum(negId), 0, 0, 0);
  } else {
    tup = null;
  }
  if (tup !== null) {
    const t: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(tup));
    let update_negator: boolean = false;
    // We can skip doing an update if the negator's oprnegate field is
    // already what we want.  While that's not expected in the isDelete
    // case, it's perfectly possible when filling in a shell operator.
    if (isDelete && t.oprnegate !== 0) {
      t.oprnegate = InvalidOid;
      update_negator = true;
    } else if (!isDelete && t.oprnegate !== baseId) {
      // If negator's oprnegate field is already set to point to some
      // third operator, it's an error.  Changing its link would be
      // unsafe, and letting the inconsistency stand would not be good
      // either.  This might be indicative of catalog corruption, so
      // don't assume t->oprnegate is necessarily a valid operator.
      if (t.oprnegate !== 0) {
        const thirdop: Ptr = get_opname(t.oprnegate);
        if (thirdop !== null) {
          throw ereport(21, $c, 921, 'UpdateOperatorLinks')(errcode(50724996), errmsg("negator operator %s is already the negator of operator %s", t.oprname.data, thirdop));
        } else {
          throw ereport(21, $c, 926, 'UpdateOperatorLinks')(errcode(50724996), errmsg("negator operator %s is already the negator of operator %u", t.oprname.data, t.oprnegate));
        }
      }
      t.oprnegate = baseId;
      update_negator = true;
    }
    // If we are installing an oprnegate link, or one is already present,
    // verify that the operators return the same data type; unless one or
    // both is a shell, in which case we can't check yet.  (We'll check in
    // some future pass through this code when both become defined.  Since
    // this might indeed be that call, we must check even if not changing
    // the tuple.)
    if (t.oprnegate === baseId && oprResultId !== 0 && t.oprresult !== 0 && oprResultId !== t.oprresult) {
      throw ereport(21, $c, 947, 'UpdateOperatorLinks')(errcode(50724996), errmsg("negator operator %s does not return the same data type as operator %s", t.oprname.data, get_opname(baseId)));
    }
    // If any columns were found to need modification, update tuple.
    if (update_negator) {
      CatalogTupleUpdate(pg_operator_desc, tup.t_self, tup);
      // In the deletion case, do CCI to make the updated tuple visible.
      // We must do this in case the operator is its own negator. (Which
      // would be a logic error on the operator definer's part, but
      // that's not a good reason to fail here.)
      if (isDelete) {
        CommandCounterIncrement();
      }
    }
  }
  // Close relation and release catalog lock.
  table_close(pg_operator_desc, RowExclusiveLock);
}

/**
 * OperatorUpd
 * Legacy function to avoid an ABI break.
 *
 * This is the same as UpdateOperatorLinks except it will not make any
 * result-datatype cross-checks.  It will be dropped in v20.
 */
export function OperatorUpd(baseId: Oid, commId: Oid, negId: Oid, isDelete: boolean): void {
  UpdateOperatorLinks(baseId, commId, negId, InvalidOid, isDelete);
}

/**
 * Create dependencies for an operator (either a freshly inserted
 * complete operator, a new shell operator, a just-updated shell,
 * or an operator that's being modified by ALTER OPERATOR).
 *
 * makeExtensionDep should be true when making a new operator or
 * replacing a shell, false for ALTER OPERATOR.  Passing false
 * will prevent any change in the operator's extension membership.
 *
 * NB: the OidIsValid tests in this routine are necessary, in case
 * the given operator is a shell.
 */
export function makeOperatorDependencies(tuple: HeapTupleData, makeExtensionDep: boolean, isUpdate: boolean): ObjectAddress {
  const oper: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(tuple));
  let addrs: ObjectAddresses = null;
  const myself = new ObjectAddress();
  myself.classId = 2617;
  myself.objectId = oper.oid;
  myself.objectSubId = 0;
  // If we are updating the operator, delete any existing entries, except
  // for extension membership which should remain the same.
  if (isUpdate) {
    deleteDependencyRecordsFor(myself.classId, myself.objectId, true);
    deleteSharedDependencyRecordsFor(myself.classId, myself.objectId, 0);
  }
  addrs = new_object_addresses();
  const referenced = new ObjectAddress();
  // Dependency on namespace
  if (oper.oprnamespace !== 0) {
    referenced.classId = 2615;
    referenced.objectId = oper.oprnamespace;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // Dependency on left type
  if (oper.oprleft !== 0) {
    referenced.classId = 1247;
    referenced.objectId = oper.oprleft;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // Dependency on right type
  if (oper.oprright !== 0) {
    referenced.classId = 1247;
    referenced.objectId = oper.oprright;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // Dependency on result type
  if (oper.oprresult !== 0) {
    referenced.classId = 1247;
    referenced.objectId = oper.oprresult;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // NOTE: we do not consider the operator to depend on the associated
  // operators oprcom and oprnegate.  We do not want to delete this operator
  // if those go away, but only reset the link fields; which is not a
  // function that the dependency logic can handle.  (It's taken care of
  // manually within RemoveOperatorById, instead.)
  // Dependency on implementation function
  if (oper.oprcode !== 0) {
    referenced.classId = 1255;
    referenced.objectId = oper.oprcode;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // Dependency on restriction selectivity function
  if (oper.oprrest !== 0) {
    referenced.classId = 1255;
    referenced.objectId = oper.oprrest;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // Dependency on join selectivity function
  if (oper.oprjoin !== 0) {
    referenced.classId = 1255;
    referenced.objectId = oper.oprjoin;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  record_object_address_dependencies(myself, addrs, DEPENDENCY_NORMAL);
  free_object_addresses(addrs);
  // Dependency on owner
  recordDependencyOnOwner(OperatorRelationId, oper.oid, oper.oprowner);
  // Dependency on extension
  if (makeExtensionDep) {
    recordDependencyOnCurrentExtension(myself, isUpdate);
  }
  return myself;
}

/**
 * get_opowner
 *
 *   Returns the oid of the operator's owner role, given the operator oid.
 *   Returns InvalidOid if no such operator.
 *
 * If this is ever needed anywhere else, it should move to lsyscache.c.
 */
export function get_opowner(opno: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(OPEROID, ObjectIdGetDatum(opno));
  if (tp !== null) {
    const optup: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(tp));
    let result: Oid = 0;
    result = optup.oprowner;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}
