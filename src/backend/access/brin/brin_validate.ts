// brin_validate.c
//   Opclass validator for BRIN.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/brin/brin_validate.c
import { check_amop_signature, check_amoptsproc_signature, check_amproc_signature, identify_opfamily_groups } from '../index/amvalidate.ts';
import { format_type_be } from '../../utils/adt/format_type.ts';
import { format_operator, format_procedure } from '../../utils/adt/regproc.ts';
import { ReleaseCatCacheList } from '../../utils/cache/catcache.ts';
import { get_opfamily_name } from '../../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheList } from '../../utils/cache/syscache.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { BRIN_FIRST_OPTIONAL_PROCNUM, BRIN_LAST_OPTIONAL_PROCNUM, BRIN_MANDATORY_NPROCS, BRIN_PROCNUM_ADDVALUE, BRIN_PROCNUM_CONSISTENT, BRIN_PROCNUM_OPCINFO, BRIN_PROCNUM_OPTIONS, BRIN_PROCNUM_UNION } from '../../../include/access/brin_internal.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { FormData_pg_amop } from '../../../include/catalog/pg_amop.ts';
import { AMOP_SEARCH } from '../../../include/catalog/pg_amop_d.ts';
import { FormData_pg_amproc } from '../../../include/catalog/pg_amproc.ts';
import { FormData_pg_opclass } from '../../../include/catalog/pg_opclass.ts';
import { BOOLOID, INT4OID, INTERNALOID } from '../../../include/catalog/pg_type_d.ts';
import { AMOPSTRATEGY, AMPROCNUM, CLAOID } from '../../../include/catalog/syscache_ids.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { Ptr } from '../../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import type { OpFamilyOpFuncGroup } from '../../../include/access/amvalidate.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { CatCList } from '../../../include/utils/catcache.ts';

/** For error reports. */
const $c = 'brin_validate.c';

/**
 * Validator for a BRIN opclass.
 *
 * Some of the checks done here cover the whole opfamily, and therefore are
 * redundant when checking each opclass in a family.  But they don't run long
 * enough to be much of a problem, so we accept the duplication rather than
 * complicate the amvalidate API.
 */
export function brinvalidate(opclassoid: Oid): boolean {
  let result: boolean = true;
  let classtup: HeapTupleData = null;
  let classform: FormData_pg_opclass = null;
  let opfamilyoid: Oid = 0;
  let opcintype: Oid = 0;
  let opclassname: Ptr = null;
  let opfamilyname: Ptr = null;
  let proclist: CatCList = null;
  let oprlist: CatCList = null;
  let allfuncs: bigint = 0n;
  let allops: bigint = 0n;
  let grouplist: List = null;
  let opclassgroup: OpFamilyOpFuncGroup = null;
  let i: number = 0;
  let lc: ListCell = null;
  // Fetch opclass information
  classtup = SearchSysCache1(CLAOID, ObjectIdGetDatum(opclassoid));
  if (classtup === null) {
    throw elog(21, $c, 58, 'brinvalidate')("cache lookup failed for operator class %u", opclassoid);
  }
  classform = FormData_pg_opclass.of(GETSTRUCT(classtup));
  opfamilyoid = classform.opcfamily;
  opcintype = classform.opcintype;
  opclassname = classform.opcname.data;
  // Fetch opfamily information
  opfamilyname = get_opfamily_name(opfamilyoid, false);
  // Fetch all operators and support functions of the opfamily
  oprlist = SearchSysCacheList(AMOPSTRATEGY, 1, ObjectIdGetDatum(opfamilyoid), 0, 0);
  proclist = SearchSysCacheList(AMPROCNUM, 1, ObjectIdGetDatum(opfamilyoid), 0, 0);
  // Check individual support functions
  for (i = 0; i < proclist.n_members; i++) {
    const proctup: HeapTupleData = proclist.members[i].tuple;
    const procform: FormData_pg_amproc = FormData_pg_amproc.of(GETSTRUCT(proctup));
    let ok: boolean = false;
    // Check procedure numbers and function signatures
    switch (procform.amprocnum) {
      case BRIN_PROCNUM_OPCINFO:
        ok = check_amproc_signature(procform.amproc, INTERNALOID, true, 1, 1, INTERNALOID);
        break;
      case BRIN_PROCNUM_ADDVALUE:
        ok = check_amproc_signature(procform.amproc, BOOLOID, true, 4, 4, INTERNALOID, INTERNALOID, INTERNALOID, INTERNALOID);
        break;
      case BRIN_PROCNUM_CONSISTENT:
        ok = check_amproc_signature(procform.amproc, BOOLOID, true, 3, 4, INTERNALOID, INTERNALOID, INTERNALOID, INT4OID);
        break;
      case BRIN_PROCNUM_UNION:
        ok = check_amproc_signature(procform.amproc, BOOLOID, true, 3, 3, INTERNALOID, INTERNALOID, INTERNALOID);
        break;
      case BRIN_PROCNUM_OPTIONS:
        ok = check_amoptsproc_signature(procform.amproc);
        break;
      default:
        // Complain if it's not a valid optional proc number
        if (procform.amprocnum < BRIN_FIRST_OPTIONAL_PROCNUM || procform.amprocnum > BRIN_LAST_OPTIONAL_PROCNUM) {
          ereport(17, $c, 109, 'brinvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains function %s with invalid support number %d", opfamilyname, "brin", format_procedure(procform.amproc), procform.amprocnum));
          result = false;
          continue;
          // omit bad proc numbers from allfuncs
        }
        // Can't check signatures of optional procs, so assume OK
        ok = true;
        break;
    }
    if (!ok) {
      ereport(17, $c, 125, 'brinvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains function %s with wrong signature for support number %d", opfamilyname, "brin", format_procedure(procform.amproc), procform.amprocnum));
      result = false;
    }
    // Track all valid procedure numbers seen in opfamily
    allfuncs = allfuncs | BigInt.asUintN(64, 1n << BigInt(procform.amprocnum & 63));
  }
  // Check individual operators
  for (i = 0; i < oprlist.n_members; i++) {
    const oprtup: HeapTupleData = oprlist.members[i].tuple;
    const oprform: FormData_pg_amop = FormData_pg_amop.of(GETSTRUCT(oprtup));
    // Check that only allowed strategy numbers exist
    if (oprform.amopstrategy < 1 || oprform.amopstrategy > 63) {
      ereport(17, $c, 147, 'brinvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains operator %s with invalid strategy number %d", opfamilyname, "brin", format_operator(oprform.amopopr), oprform.amopstrategy));
      result = false;
    } else {
      // The set of operators supplied varies across BRIN opfamilies.
      // Our plan is to identify all operator strategy numbers used in
      // the opfamily and then complain about datatype combinations that
      // are missing any operator(s).  However, consider only numbers
      // that appear in some non-cross-type case, since cross-type
      // operators may have unique strategies.  (This is not a great
      // heuristic, in particular an erroneous number used in a
      // cross-type operator will not get noticed; but the core BRIN
      // opfamilies are messy enough to make it necessary.)
      if (oprform.amoplefttype === oprform.amoprighttype) {
        allops = allops | BigInt.asUintN(64, 1n << BigInt(oprform.amopstrategy & 63));
      }
    }
    // brin doesn't support ORDER BY operators
    if (oprform.amoppurpose !== AMOP_SEARCH || oprform.amopsortfamily !== 0) {
      ereport(17, $c, 176, 'brinvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains invalid ORDER BY specification for operator %s", opfamilyname, "brin", format_operator(oprform.amopopr)));
      result = false;
    }
    // Check operator signature --- same for all brin strategies
    if (!check_amop_signature(oprform.amopopr, BOOLOID, oprform.amoplefttype, oprform.amoprighttype)) {
      ereport(17, $c, 189, 'brinvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains operator %s with wrong signature", opfamilyname, "brin", format_operator(oprform.amopopr)));
      result = false;
    }
  }
  // Now check for inconsistent groups of operators/functions
  grouplist = identify_opfamily_groups(oprlist, proclist);
  opclassgroup = null;
  for (let lc__state = { l: grouplist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const thisgroup: OpFamilyOpFuncGroup = lc.ptr_value;
    // Remember the group exactly matching the test opclass
    if (thisgroup.lefttype === opcintype && thisgroup.righttype === opcintype) {
      opclassgroup = thisgroup;
    }
    // Some BRIN opfamilies expect cross-type support functions to exist,
    // and some don't.  We don't know exactly which are which, so if we
    // find a cross-type operator for which there are no support functions
    // at all, let it pass.  (Don't expect that all operators exist for
    // such cross-type cases, either.)
    if (thisgroup.functionset === 0n && thisgroup.lefttype !== thisgroup.righttype) {
      continue;
    }
    // Else complain if there seems to be an incomplete set of either
    // operators or support functions for this datatype pair.
    if (thisgroup.operatorset !== allops) {
      ereport(17, $c, 227, 'brinvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s is missing operator(s) for types %s and %s", opfamilyname, "brin", format_type_be(thisgroup.lefttype), format_type_be(thisgroup.righttype)));
      result = false;
    }
    if (thisgroup.functionset !== allfuncs) {
      ereport(17, $c, 237, 'brinvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s is missing support function(s) for types %s and %s", opfamilyname, "brin", format_type_be(thisgroup.lefttype), format_type_be(thisgroup.righttype)));
      result = false;
    }
  }
  // Check that the originally-named opclass is complete
  if (opclassgroup === null || opclassgroup.operatorset !== allops) {
    ereport(17, $c, 250, 'brinvalidate')?.(errcode(117833860), errmsg("operator class \"%s\" of access method %s is missing operator(s)", opclassname, "brin"));
    result = false;
  }
  for (i = 1; i <= BRIN_MANDATORY_NPROCS; i++) {
    if (opclassgroup !== null && (opclassgroup.functionset & BigInt.asUintN(64, BigInt.asIntN(64, 1n << BigInt(i & 63)))) !== 0n) {
      continue;
    }
    // got it
    ereport(17, $c, 261, 'brinvalidate')?.(errcode(117833860), errmsg("operator class \"%s\" of access method %s is missing support function %d", opclassname, "brin", i));
    result = false;
  }
  ReleaseCatCacheList(proclist);
  ReleaseCatCacheList(oprlist);
  ReleaseSysCache(classtup);
  return result;
}
