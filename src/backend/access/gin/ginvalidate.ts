// ginvalidate.c
//   Opclass validator for GIN.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/gin/ginvalidate.c
import { check_amop_signature, check_amoptsproc_signature, check_amproc_signature, identify_opfamily_groups } from '../index/amvalidate.ts';
import { format_operator, format_procedure } from '../../utils/adt/regproc.ts';
import { ReleaseCatCacheList } from '../../utils/cache/catcache.ts';
import { get_opfamily_name } from '../../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheList } from '../../utils/cache/syscache.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { GINNProcs, GIN_COMPARE_PARTIAL_PROC, GIN_COMPARE_PROC, GIN_CONSISTENT_PROC, GIN_EXTRACTQUERY_PROC, GIN_EXTRACTVALUE_PROC, GIN_OPTIONS_PROC, GIN_TRICONSISTENT_PROC } from '../../../include/access/gin.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { FormData_pg_amop } from '../../../include/catalog/pg_amop.ts';
import { AMOP_SEARCH } from '../../../include/catalog/pg_amop_d.ts';
import { FormData_pg_amproc } from '../../../include/catalog/pg_amproc.ts';
import { FormData_pg_opclass } from '../../../include/catalog/pg_opclass.ts';
import { BOOLOID, CHAROID, INT2OID, INT4OID, INTERNALOID } from '../../../include/catalog/pg_type_d.ts';
import { AMOPSTRATEGY, AMPROCNUM, CLAOID } from '../../../include/catalog/syscache_ids.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { Ptr } from '../../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import type { OpFamilyMember } from '../../../include/access/amapi.ts';
import type { OpFamilyOpFuncGroup } from '../../../include/access/amvalidate.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { CatCList } from '../../../include/utils/catcache.ts';

/** For error reports. */
const $c = 'ginvalidate.c';

/** Validator for a GIN opclass. */
export function ginvalidate(opclassoid: Oid): boolean {
  let result: boolean = true;
  let classtup: HeapTupleData = null;
  let classform: FormData_pg_opclass = null;
  let opfamilyoid: Oid = 0;
  let opcintype: Oid = 0;
  let opckeytype: Oid = 0;
  let opclassname: Ptr = null;
  let opfamilyname: Ptr = null;
  let proclist: CatCList = null;
  let oprlist: CatCList = null;
  let grouplist: List = null;
  let opclassgroup: OpFamilyOpFuncGroup = null;
  let i: number = 0;
  let lc: ListCell = null;
  // Fetch opclass information
  classtup = SearchSysCache1(CLAOID, ObjectIdGetDatum(opclassoid));
  if (classtup === null) {
    throw elog(21, $c, 51, 'ginvalidate')("cache lookup failed for operator class %u", opclassoid);
  }
  classform = FormData_pg_opclass.of(GETSTRUCT(classtup));
  opfamilyoid = classform.opcfamily;
  opcintype = classform.opcintype;
  opckeytype = classform.opckeytype;
  if (opckeytype === 0) {
    opckeytype = opcintype;
  }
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
    // All GIN support functions should be registered with matching
    // left/right types
    if (procform.amproclefttype !== procform.amprocrighttype) {
      ereport(17, $c, 81, 'ginvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains support function %s with different left and right input types", opfamilyname, "gin", format_procedure(procform.amproc)));
      result = false;
    }
    // We can't check signatures except within the specific opclass, since
    // we need to know the associated opckeytype in many cases.
    if (procform.amproclefttype !== opcintype) {
      continue;
    }
    // Check procedure numbers and function signatures
    switch (procform.amprocnum) {
      case GIN_COMPARE_PROC:
        ok = check_amproc_signature(procform.amproc, INT4OID, false, 2, 2, opckeytype, opckeytype);
        break;
      case GIN_EXTRACTVALUE_PROC:
        // Some opclasses omit nullFlags
        ok = check_amproc_signature(procform.amproc, INTERNALOID, false, 2, 3, opcintype, INTERNALOID, INTERNALOID);
        break;
      case GIN_EXTRACTQUERY_PROC:
        // Some opclasses omit nullFlags and searchMode
        ok = check_amproc_signature(procform.amproc, INTERNALOID, false, 5, 7, opcintype, INTERNALOID, INT2OID, INTERNALOID, INTERNALOID, INTERNALOID, INTERNALOID);
        break;
      case GIN_CONSISTENT_PROC:
        // Some opclasses omit queryKeys and nullFlags
        ok = check_amproc_signature(procform.amproc, BOOLOID, false, 6, 8, INTERNALOID, INT2OID, opcintype, INT4OID, INTERNALOID, INTERNALOID, INTERNALOID, INTERNALOID);
        break;
      case GIN_COMPARE_PARTIAL_PROC:
        ok = check_amproc_signature(procform.amproc, INT4OID, false, 4, 4, opckeytype, opckeytype, INT2OID, INTERNALOID);
        break;
      case GIN_TRICONSISTENT_PROC:
        ok = check_amproc_signature(procform.amproc, CHAROID, false, 7, 7, INTERNALOID, INT2OID, opcintype, INT4OID, INTERNALOID, INTERNALOID, INTERNALOID);
        break;
      case GIN_OPTIONS_PROC:
        ok = check_amoptsproc_signature(procform.amproc);
        break;
      default:
        ereport(17, $c, 140, 'ginvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains function %s with invalid support number %d", opfamilyname, "gin", format_procedure(procform.amproc), procform.amprocnum));
        result = false;
        continue;
    }
    // don't want additional message
    if (!ok) {
      ereport(17, $c, 152, 'ginvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains function %s with wrong signature for support number %d", opfamilyname, "gin", format_procedure(procform.amproc), procform.amprocnum));
      result = false;
    }
  }
  // Check individual operators
  for (i = 0; i < oprlist.n_members; i++) {
    const oprtup: HeapTupleData = oprlist.members[i].tuple;
    const oprform: FormData_pg_amop = FormData_pg_amop.of(GETSTRUCT(oprtup));
    // TODO: Check that only allowed strategy numbers exist
    if (oprform.amopstrategy < 1 || oprform.amopstrategy > 63) {
      ereport(17, $c, 171, 'ginvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains operator %s with invalid strategy number %d", opfamilyname, "gin", format_operator(oprform.amopopr), oprform.amopstrategy));
      result = false;
    }
    // gin doesn't support ORDER BY operators
    if (oprform.amoppurpose !== AMOP_SEARCH || oprform.amopsortfamily !== 0) {
      ereport(17, $c, 184, 'ginvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains invalid ORDER BY specification for operator %s", opfamilyname, "gin", format_operator(oprform.amopopr)));
      result = false;
    }
    // Check operator signature --- same for all gin strategies
    if (!check_amop_signature(oprform.amopopr, BOOLOID, oprform.amoplefttype, oprform.amoprighttype)) {
      ereport(17, $c, 197, 'ginvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains operator %s with wrong signature", opfamilyname, "gin", format_operator(oprform.amopopr)));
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
    // There is not a lot we can do to check the operator sets, since each
    // GIN opclass is more or less a law unto itself, and some contain
    // only operators that are binary-compatible with the opclass datatype
    // (meaning that empty operator sets can be OK).  That case also means
    // that we shouldn't insist on nonempty function sets except for the
    // opclass's own group.
  }
  // Check that the originally-named opclass is complete
  for (i = 1; i <= GINNProcs; i++) {
    if (opclassgroup !== null && (opclassgroup.functionset & BigInt.asUintN(64, 1n << BigInt(i & 63))) !== 0n) {
      continue;
    }
    // got it
    if (i === GIN_COMPARE_PROC || i === GIN_COMPARE_PARTIAL_PROC || i === GIN_OPTIONS_PROC) {
      continue;
    }
    // optional method
    if (i === GIN_CONSISTENT_PROC || i === GIN_TRICONSISTENT_PROC) {
      continue;
    }
    // don't need both, see check below loop
    ereport(17, $c, 239, 'ginvalidate')?.(errcode(117833860), errmsg("operator class \"%s\" of access method %s is missing support function %d", opclassname, "gin", i));
    result = false;
  }
  if (opclassgroup === null || (opclassgroup.functionset & 16n) === 0n && (opclassgroup.functionset & 64n) === 0n) {
    ereport(17, $c, 249, 'ginvalidate')?.(errcode(117833860), errmsg("operator class \"%s\" of access method %s is missing support function %d or %d", opclassname, "gin", 4, 6));
    result = false;
  }
  ReleaseCatCacheList(proclist);
  ReleaseCatCacheList(oprlist);
  ReleaseSysCache(classtup);
  return result;
}

/** Prechecking function for adding operators/functions to a GIN opfamily. */
export function ginadjustmembers(opfamilyoid: Oid, opclassoid: Oid, operators: List, functions: List): void {
  let lc: ListCell = null;
  // Operator members of a GIN opfamily should never have hard dependencies,
  // since their connection to the opfamily depends only on what the support
  // functions think, and that can be altered.  For consistency, we make all
  // soft dependencies point to the opfamily, though a soft dependency on
  // the opclass would work as well in the CREATE OPERATOR CLASS case.
  for (let lc__state = { l: operators, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const op: OpFamilyMember = lc.ptr_value;
    op.ref_is_hard = false;
    op.ref_is_family = true;
    op.refobjid = opfamilyoid;
  }
  // Required support functions should have hard dependencies.  Preferably
  // those are just dependencies on the opclass, but if we're in ALTER
  // OPERATOR FAMILY, we leave the dependency pointing at the whole
  // opfamily.  (Given that GIN opclasses generally don't share opfamilies,
  // it seems unlikely to be worth working harder.)
  for (let lc__state = { l: functions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const op: OpFamilyMember = lc.ptr_value;
    switch (op.number) {
      case GIN_EXTRACTVALUE_PROC:
      case GIN_EXTRACTQUERY_PROC:
        // Required support function
        op.ref_is_hard = true;
        break;
      case GIN_COMPARE_PROC:
      case GIN_CONSISTENT_PROC:
      case GIN_COMPARE_PARTIAL_PROC:
      case GIN_TRICONSISTENT_PROC:
      case GIN_OPTIONS_PROC:
        // Optional, so force it to be a soft family dependency
        op.ref_is_hard = false;
        op.ref_is_family = true;
        op.refobjid = opfamilyoid;
        break;
      default:
        throw ereport(21, $c, 321, 'ginadjustmembers')(errcode(117833860), errmsg("support function number %d is invalid for access method %s", op.number, "gin"));
        break;
    }
  }
}
