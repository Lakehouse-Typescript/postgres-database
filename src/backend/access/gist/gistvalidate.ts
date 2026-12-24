// gistvalidate.c
//   Opclass validator for GiST.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/gist/gistvalidate.c
import { check_amop_signature, check_amoptsproc_signature, check_amproc_signature, identify_opfamily_groups, opfamily_can_sort_type } from '../index/amvalidate.ts';
import { format_operator, format_procedure } from '../../utils/adt/regproc.ts';
import { ReleaseCatCacheList } from '../../utils/cache/catcache.ts';
import { get_op_rettype, get_opfamily_name, get_opfamily_proc } from '../../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheList } from '../../utils/cache/syscache.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { GISTNProcs, GIST_COMPRESS_PROC, GIST_CONSISTENT_PROC, GIST_DECOMPRESS_PROC, GIST_DISTANCE_PROC, GIST_EQUAL_PROC, GIST_FETCH_PROC, GIST_OPTIONS_PROC, GIST_PENALTY_PROC, GIST_PICKSPLIT_PROC, GIST_SORTSUPPORT_PROC, GIST_TRANSLATE_CMPTYPE_PROC, GIST_UNION_PROC } from '../../../include/access/gist.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { FormData_pg_amop } from '../../../include/catalog/pg_amop.ts';
import { AMOP_SEARCH } from '../../../include/catalog/pg_amop_d.ts';
import { FormData_pg_amproc } from '../../../include/catalog/pg_amproc.ts';
import { FormData_pg_opclass } from '../../../include/catalog/pg_opclass.ts';
import { ANYOID, BOOLOID, FLOAT8OID, INT2OID, INT4OID, INTERNALOID, OIDOID, VOIDOID } from '../../../include/catalog/pg_type_d.ts';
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
const $c = 'gistvalidate.c';

/** Validator for a GiST opclass. */
export function gistvalidate(opclassoid: Oid): boolean {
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
    throw elog(21, $c, 52, 'gistvalidate')("cache lookup failed for operator class %u", opclassoid);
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
    // All GiST support functions should be registered with matching
    // left/right types
    if (procform.amproclefttype !== procform.amprocrighttype) {
      ereport(17, $c, 82, 'gistvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains support function %s with different left and right input types", opfamilyname, "gist", format_procedure(procform.amproc)));
      result = false;
    }
    // We can't check signatures except within the specific opclass, since
    // we need to know the associated opckeytype in many cases.
    if (procform.amproclefttype !== opcintype) {
      continue;
    }
    // Check procedure numbers and function signatures
    switch (procform.amprocnum) {
      case GIST_CONSISTENT_PROC:
        ok = check_amproc_signature(procform.amproc, BOOLOID, false, 5, 5, INTERNALOID, opcintype, INT2OID, OIDOID, INTERNALOID);
        break;
      case GIST_UNION_PROC:
        ok = check_amproc_signature(procform.amproc, opckeytype, false, 2, 2, INTERNALOID, INTERNALOID);
        break;
      case GIST_COMPRESS_PROC:
      case GIST_DECOMPRESS_PROC:
      case GIST_FETCH_PROC:
        ok = check_amproc_signature(procform.amproc, INTERNALOID, true, 1, 1, INTERNALOID);
        break;
      case GIST_PENALTY_PROC:
        ok = check_amproc_signature(procform.amproc, INTERNALOID, true, 3, 3, INTERNALOID, INTERNALOID, INTERNALOID);
        break;
      case GIST_PICKSPLIT_PROC:
        ok = check_amproc_signature(procform.amproc, INTERNALOID, true, 2, 2, INTERNALOID, INTERNALOID);
        break;
      case GIST_EQUAL_PROC:
        ok = check_amproc_signature(procform.amproc, INTERNALOID, false, 3, 3, opckeytype, opckeytype, INTERNALOID);
        break;
      case GIST_DISTANCE_PROC:
        ok = check_amproc_signature(procform.amproc, FLOAT8OID, false, 5, 5, INTERNALOID, opcintype, INT2OID, OIDOID, INTERNALOID);
        break;
      case GIST_OPTIONS_PROC:
        ok = check_amoptsproc_signature(procform.amproc);
        break;
      case GIST_SORTSUPPORT_PROC:
        ok = check_amproc_signature(procform.amproc, VOIDOID, true, 1, 1, INTERNALOID);
        break;
      case GIST_TRANSLATE_CMPTYPE_PROC:
        ok = check_amproc_signature(procform.amproc, INT2OID, true, 1, 1, INT4OID) && procform.amproclefttype === ANYOID && procform.amprocrighttype === ANYOID;
        break;
      default:
        ereport(17, $c, 148, 'gistvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains function %s with invalid support number %d", opfamilyname, "gist", format_procedure(procform.amproc), procform.amprocnum));
        result = false;
        continue;
    }
    // don't want additional message
    if (!ok) {
      ereport(17, $c, 160, 'gistvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains function %s with wrong signature for support number %d", opfamilyname, "gist", format_procedure(procform.amproc), procform.amprocnum));
      result = false;
    }
  }
  // Check individual operators
  for (i = 0; i < oprlist.n_members; i++) {
    const oprtup: HeapTupleData = oprlist.members[i].tuple;
    const oprform: FormData_pg_amop = FormData_pg_amop.of(GETSTRUCT(oprtup));
    let op_rettype: Oid = 0;
    // TODO: Check that only allowed strategy numbers exist
    if (oprform.amopstrategy < 1) {
      ereport(17, $c, 180, 'gistvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains operator %s with invalid strategy number %d", opfamilyname, "gist", format_operator(oprform.amopopr), oprform.amopstrategy));
      result = false;
    }
    // GiST supports ORDER BY operators
    if (oprform.amoppurpose !== AMOP_SEARCH) {
      // ... but must have matching distance proc
      if (!(get_opfamily_proc(opfamilyoid, oprform.amoplefttype, oprform.amoplefttype, 8) !== 0)) {
        ereport(17, $c, 198, 'gistvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains unsupported ORDER BY specification for operator %s", opfamilyname, "gist", format_operator(oprform.amopopr)));
        result = false;
      }
      // ... and operator result must match the claimed btree opfamily
      op_rettype = get_op_rettype(oprform.amopopr);
      if (!opfamily_can_sort_type(oprform.amopsortfamily, op_rettype)) {
        ereport(17, $c, 209, 'gistvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains incorrect ORDER BY opfamily specification for operator %s", opfamilyname, "gist", format_operator(oprform.amopopr)));
        result = false;
      }
    } else {
      // Search operators must always return bool
      op_rettype = BOOLOID;
    }
    // Check operator signature
    if (!check_amop_signature(oprform.amopopr, op_rettype, oprform.amoplefttype, oprform.amoprighttype)) {
      ereport(17, $c, 228, 'gistvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains operator %s with wrong signature", opfamilyname, "gist", format_operator(oprform.amopopr)));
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
    // GiST opclass is more or less a law unto itself, and some contain
    // only operators that are binary-compatible with the opclass datatype
    // (meaning that empty operator sets can be OK).  That case also means
    // that we shouldn't insist on nonempty function sets except for the
    // opclass's own group.
  }
  // Check that the originally-named opclass is complete
  for (i = 1; i <= GISTNProcs; i++) {
    if (opclassgroup !== null && (opclassgroup.functionset & BigInt.asUintN(64, 1n << BigInt(i & 63))) !== 0n) {
      continue;
    }
    // got it
    if (i === GIST_DISTANCE_PROC || i === GIST_FETCH_PROC || i === GIST_COMPRESS_PROC || i === GIST_DECOMPRESS_PROC || i === GIST_OPTIONS_PROC || i === GIST_SORTSUPPORT_PROC || i === GIST_TRANSLATE_CMPTYPE_PROC) {
      continue;
    }
    // optional methods
    ereport(17, $c, 270, 'gistvalidate')?.(errcode(117833860), errmsg("operator class \"%s\" of access method %s is missing support function %d", opclassname, "gist", i));
    result = false;
  }
  ReleaseCatCacheList(proclist);
  ReleaseCatCacheList(oprlist);
  ReleaseSysCache(classtup);
  return result;
}

/** Prechecking function for adding operators/functions to a GiST opfamily. */
export function gistadjustmembers(opfamilyoid: Oid, opclassoid: Oid, operators: List, functions: List): void {
  let lc: ListCell = null;
  // Operator members of a GiST opfamily should never have hard
  // dependencies, since their connection to the opfamily depends only on
  // what the support functions think, and that can be altered.  For
  // consistency, we make all soft dependencies point to the opfamily,
  // though a soft dependency on the opclass would work as well in the
  // CREATE OPERATOR CLASS case.
  for (let lc__state = { l: operators, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const op: OpFamilyMember = lc.ptr_value;
    op.ref_is_hard = false;
    op.ref_is_family = true;
    op.refobjid = opfamilyoid;
  }
  // Required support functions should have hard dependencies.  Preferably
  // those are just dependencies on the opclass, but if we're in ALTER
  // OPERATOR FAMILY, we leave the dependency pointing at the whole
  // opfamily.  (Given that GiST opclasses generally don't share opfamilies,
  // it seems unlikely to be worth working harder.)
  for (let lc__state = { l: functions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const op: OpFamilyMember = lc.ptr_value;
    switch (op.number) {
      case GIST_CONSISTENT_PROC:
      case GIST_UNION_PROC:
      case GIST_PENALTY_PROC:
      case GIST_PICKSPLIT_PROC:
      case GIST_EQUAL_PROC:
        // Required support function
        op.ref_is_hard = true;
        break;
      case GIST_COMPRESS_PROC:
      case GIST_DECOMPRESS_PROC:
      case GIST_DISTANCE_PROC:
      case GIST_FETCH_PROC:
      case GIST_OPTIONS_PROC:
      case GIST_SORTSUPPORT_PROC:
      case GIST_TRANSLATE_CMPTYPE_PROC:
        // Optional, so force it to be a soft family dependency
        op.ref_is_hard = false;
        op.ref_is_family = true;
        op.refobjid = opfamilyoid;
        break;
      default:
        throw ereport(21, $c, 346, 'gistadjustmembers')(errcode(117833860), errmsg("support function number %d is invalid for access method %s", op.number, "gist"));
        break;
    }
  }
}
