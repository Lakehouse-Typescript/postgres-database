// amvalidate.c
//   Support routines for index access methods' amvalidate and
//   amadjustmembers functions.
//
// Copyright (c) 2016-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/access/index/amvalidate.c
import { lappend } from '../../nodes/list.ts';
import { IsBinaryCoercible } from '../../parser/parse_coerce.ts';
import { ReleaseCatCacheList } from '../../utils/cache/catcache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheList } from '../../utils/cache/syscache.ts';
import { OpFamilyOpFuncGroup } from '../../../include/access/amvalidate.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { FormData_pg_amop } from '../../../include/catalog/pg_amop.ts';
import { FormData_pg_amproc } from '../../../include/catalog/pg_amproc.ts';
import { FormData_pg_opclass } from '../../../include/catalog/pg_opclass.ts';
import { FormData_pg_operator } from '../../../include/catalog/pg_operator.ts';
import { FormData_pg_proc } from '../../../include/catalog/pg_proc.ts';
import { INTERNALOID, VOIDOID } from '../../../include/catalog/pg_type_d.ts';
import { CLAAMNAMENSP, OPEROID, PROCOID } from '../../../include/catalog/syscache_ids.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { VaList } from '../../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { CatCList } from '../../../include/utils/catcache.ts';

/** For error reports. */
const $c = 'amvalidate.c';

/**
 * identify_opfamily_groups() returns a List of OpFamilyOpFuncGroup structs,
 * one for each combination of lefttype/righttype present in the family's
 * operator and support function lists.  If amopstrategy K is present for
 * this datatype combination, we set bit 1 << K in operatorset, and similarly
 * for the support functions.  With uint64 fields we can handle operator and
 * function numbers up to 63, which is plenty for the foreseeable future.
 *
 * The given CatCLists are expected to represent a single opfamily fetched
 * from the AMOPSTRATEGY and AMPROCNUM caches, so that they will be in
 * order by those caches' second and third cache keys, namely the datatypes.
 */
export function identify_opfamily_groups(oprlist: CatCList, proclist: CatCList): List {
  let result: List = null;
  let thisgroup: OpFamilyOpFuncGroup = null;
  let oprform: FormData_pg_amop = null;
  let procform: FormData_pg_amproc = null;
  let io: number = 0;
  let ip: number = 0;
  // We need the lists to be ordered; should be true in normal operation
  if (!oprlist.ordered || !proclist.ordered) {
    throw elog(21, $c, 54, 'identify_opfamily_groups')("cannot validate operator family without ordered data");
  }
  // Advance through the lists concurrently.  Thanks to the ordering, we
  // should see all operators and functions of a given datatype pair
  // consecutively.
  thisgroup = null;
  io = ip = 0;
  if (io < oprlist.n_members) {
    oprform = FormData_pg_amop.of(GETSTRUCT(oprlist.members[io].tuple));
    io++;
  } else {
    oprform = null;
  }
  if (ip < proclist.n_members) {
    procform = FormData_pg_amproc.of(GETSTRUCT(proclist.members[ip].tuple));
    ip++;
  } else {
    procform = null;
  }
  while (oprform !== null || procform !== null) {
    if (oprform !== null && thisgroup !== null && oprform.amoplefttype === thisgroup.lefttype && oprform.amoprighttype === thisgroup.righttype) {
      // Operator belongs to current group; include it and advance
      // Ignore strategy numbers outside supported range
      if (oprform.amopstrategy > 0 && oprform.amopstrategy < 64) {
        thisgroup.operatorset = thisgroup.operatorset | BigInt.asUintN(64, 1n << BigInt(oprform.amopstrategy & 63));
      }
      if (io < oprlist.n_members) {
        oprform = FormData_pg_amop.of(GETSTRUCT(oprlist.members[io].tuple));
        io++;
      } else {
        oprform = null;
      }
      continue;
    }
    if (procform !== null && thisgroup !== null && procform.amproclefttype === thisgroup.lefttype && procform.amprocrighttype === thisgroup.righttype) {
      // Procedure belongs to current group; include it and advance
      // Ignore function numbers outside supported range
      if (procform.amprocnum > 0 && procform.amprocnum < 64) {
        thisgroup.functionset = thisgroup.functionset | BigInt.asUintN(64, 1n << BigInt(procform.amprocnum & 63));
      }
      if (ip < proclist.n_members) {
        procform = FormData_pg_amproc.of(GETSTRUCT(proclist.members[ip].tuple));
        ip++;
      } else {
        procform = null;
      }
      continue;
    }
    // Time for a new group
    thisgroup = new OpFamilyOpFuncGroup();
    if (oprform !== null && (procform === null || (oprform.amoplefttype < procform.amproclefttype || oprform.amoplefttype === procform.amproclefttype && oprform.amoprighttype < procform.amprocrighttype))) {
      thisgroup.lefttype = oprform.amoplefttype;
      thisgroup.righttype = oprform.amoprighttype;
    } else {
      thisgroup.lefttype = procform.amproclefttype;
      thisgroup.righttype = procform.amprocrighttype;
    }
    thisgroup.operatorset = thisgroup.functionset = 0n;
    result = lappend(result, thisgroup);
  }
  return result;
}

/**
 * Validate the signature (argument and result types) of an opclass support
 * function.  Return true if OK, false if not.
 *
 * The "..." represents maxargs argument-type OIDs.  If "exact" is true, they
 * must match the function arg types exactly, else only binary-coercibly.
 * In any case the function result type must match restype exactly.
 */
export function check_amproc_signature(funcid: Oid, restype: Oid, exact: boolean, minargs: number, maxargs: number, ...$args: any[]): boolean {
  let result: boolean = true;
  let tp: HeapTupleData = null;
  let procform: FormData_pg_proc = null;
  let ap: VaList = null;
  let i: number = 0;
  tp = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (tp === null) {
    throw elog(21, $c, 163, 'check_amproc_signature')("cache lookup failed for function %u", funcid);
  }
  procform = FormData_pg_proc.of(GETSTRUCT(tp));
  if (procform.prorettype !== restype || procform.proretset || procform.pronargs < minargs || procform.pronargs > maxargs) {
    result = false;
  }
  ap = new VaList($args);
  for (i = 0; i < maxargs; i++) {
    const argtype: Oid = ap.next();
    if (i >= procform.pronargs) {
      continue;
    }
    if (exact ? argtype !== procform.proargtypes.values$at(i) : !IsBinaryCoercible(argtype, procform.proargtypes.values$at(i))) {
      result = false;
    }
  }
  void 0;
  ReleaseSysCache(tp);
  return result;
}

/**
 * Validate the signature of an opclass options support function, that should
 * be 'void(internal)'.
 */
export function check_amoptsproc_signature(funcid: Oid): boolean {
  return check_amproc_signature(funcid, VOIDOID, true, 1, 1, INTERNALOID);
}

/**
 * Validate the signature (argument and result types) of an opclass operator.
 * Return true if OK, false if not.
 *
 * Currently, we can hard-wire this as accepting only binary operators.  Also,
 * we can insist on exact type matches, since the given lefttype/righttype
 * come from pg_amop and should always match the operator exactly.
 */
export function check_amop_signature(opno: Oid, restype: Oid, lefttype: Oid, righttype: Oid): boolean {
  let result: boolean = true;
  let tp: HeapTupleData = null;
  let opform: FormData_pg_operator = null;
  tp = SearchSysCache1(OPEROID, ObjectIdGetDatum(opno));
  if (tp === null) { // shouldn't happen
    throw elog(21, $c, 214, 'check_amop_signature')("cache lookup failed for operator %u", opno);
  }
  opform = FormData_pg_operator.of(GETSTRUCT(tp));
  if (opform.oprresult !== restype || opform.oprkind !== 98 /* 'b' */ || opform.oprleft !== lefttype || opform.oprright !== righttype) {
    result = false;
  }
  ReleaseSysCache(tp);
  return result;
}

/**
 * Get the OID of the opclass belonging to an opfamily and accepting
 * the specified type as input type.  Returns InvalidOid if no such opclass.
 *
 * If there is more than one such opclass, you get a random one of them.
 * Since that shouldn't happen, we don't waste cycles checking.
 *
 * We could look up the AM's OID from the opfamily, but all existing callers
 * know that or can get it without an extra lookup, so we make them pass it.
 */
export function opclass_for_family_datatype(amoid: Oid, opfamilyoid: Oid, datatypeoid: Oid): Oid {
  let result: Oid = InvalidOid;
  let opclist: CatCList = null;
  let i: number = 0;
  // We search through all the AM's opclasses to see if one matches.  This
  // is a bit inefficient but there is no better index available.  It also
  // saves making an explicit check that the opfamily belongs to the AM.
  opclist = SearchSysCacheList(CLAAMNAMENSP, 1, ObjectIdGetDatum(amoid), 0, 0);
  for (i = 0; i < opclist.n_members; i++) {
    const classtup: HeapTupleData = opclist.members[i].tuple;
    const classform: FormData_pg_opclass = FormData_pg_opclass.of(GETSTRUCT(classtup));
    if (classform.opcfamily === opfamilyoid && classform.opcintype === datatypeoid) {
      result = classform.oid;
      break;
    }
  }
  ReleaseCatCacheList(opclist);
  return result;
}

/** Is the datatype a legitimate input type for the btree opfamily? */
export function opfamily_can_sort_type(opfamilyoid: Oid, datatypeoid: Oid): boolean {
  return opclass_for_family_datatype(403, opfamilyoid, datatypeoid) !== 0;
}
