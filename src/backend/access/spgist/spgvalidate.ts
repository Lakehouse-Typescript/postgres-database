// spgvalidate.c
//   Opclass validator for SP-GiST.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/spgist/spgvalidate.c
import { check_amop_signature, check_amoptsproc_signature, check_amproc_signature, identify_opfamily_groups, opfamily_can_sort_type } from '../index/amvalidate.ts';
import { format_type_be } from '../../utils/adt/format_type.ts';
import { format_operator, format_procedure } from '../../utils/adt/regproc.ts';
import { ReleaseCatCacheList } from '../../utils/cache/catcache.ts';
import { get_op_rettype, get_opfamily_name } from '../../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheList } from '../../utils/cache/syscache.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { OidFunctionCall2Coll } from '../../utils/fmgr/fmgr.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { SPGISTNProc, SPGIST_CHOOSE_PROC, SPGIST_COMPRESS_PROC, SPGIST_CONFIG_PROC, SPGIST_INNER_CONSISTENT_PROC, SPGIST_LEAF_CONSISTENT_PROC, SPGIST_OPTIONS_PROC, SPGIST_PICKSPLIT_PROC, spgConfigIn, spgConfigOut } from '../../../include/access/spgist.ts';
import { FormData_pg_amop } from '../../../include/catalog/pg_amop.ts';
import { AMOP_SEARCH } from '../../../include/catalog/pg_amop_d.ts';
import { FormData_pg_amproc } from '../../../include/catalog/pg_amproc.ts';
import { FormData_pg_opclass } from '../../../include/catalog/pg_opclass.ts';
import { BOOLOID, INTERNALOID, VOIDOID } from '../../../include/catalog/pg_type_d.ts';
import { AMOPSTRATEGY, AMPROCNUM, CLAOID } from '../../../include/catalog/syscache_ids.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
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
const $c = 'spgvalidate.c';

/**
 * Validator for an SP-GiST opclass.
 *
 * Some of the checks done here cover the whole opfamily, and therefore are
 * redundant when checking each opclass in a family.  But they don't run long
 * enough to be much of a problem, so we accept the duplication rather than
 * complicate the amvalidate API.
 */
export function spgvalidate(opclassoid: Oid): boolean {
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
  let configOutLefttype: Oid = InvalidOid;
  let configOutRighttype: Oid = InvalidOid;
  let configOutLeafType: Oid = InvalidOid;
  // Fetch opclass information
  classtup = SearchSysCache1(CLAOID, ObjectIdGetDatum(opclassoid));
  if (classtup === null) {
    throw elog(21, $c, 63, 'spgvalidate')("cache lookup failed for operator class %u", opclassoid);
  }
  classform = FormData_pg_opclass.of(GETSTRUCT(classtup));
  opfamilyoid = classform.opcfamily;
  opcintype = classform.opcintype;
  opckeytype = classform.opckeytype;
  opclassname = classform.opcname.data;
  // Fetch opfamily information
  opfamilyname = get_opfamily_name(opfamilyoid, false);
  // Fetch all operators and support functions of the opfamily
  oprlist = SearchSysCacheList(AMOPSTRATEGY, 1, ObjectIdGetDatum(opfamilyoid), 0, 0);
  proclist = SearchSysCacheList(AMPROCNUM, 1, ObjectIdGetDatum(opfamilyoid), 0, 0);
  grouplist = identify_opfamily_groups(oprlist, proclist);
  const configOut = new spgConfigOut();
  const configIn = new spgConfigIn();
  // Check individual support functions
  for (i = 0; i < proclist.n_members; i++) {
    const proctup: HeapTupleData = proclist.members[i].tuple;
    const procform: FormData_pg_amproc = FormData_pg_amproc.of(GETSTRUCT(proctup));
    let ok: boolean = false;
    // All SP-GiST support functions should be registered with matching
    // left/right types
    if (procform.amproclefttype !== procform.amprocrighttype) {
      ereport(17, $c, 92, 'spgvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains support function %s with different left and right input types", opfamilyname, "spgist", format_procedure(procform.amproc)));
      result = false;
    }
    // Check procedure numbers and function signatures
    switch (procform.amprocnum) {
      case SPGIST_CONFIG_PROC:
        ok = check_amproc_signature(procform.amproc, VOIDOID, true, 2, 2, INTERNALOID, INTERNALOID);
        configIn.attType = procform.amproclefttype;
        configOut.$zero();
        OidFunctionCall2Coll(procform.amproc, 0, configIn ?? 0, configOut ?? 0);
        configOutLefttype = procform.amproclefttype;
        configOutRighttype = procform.amprocrighttype;
        // Default leaf type is opckeytype or input type
        if (opckeytype !== 0) {
          configOutLeafType = opckeytype;
        } else {
          configOutLeafType = procform.amproclefttype;
        }
        // If some other leaf datum type is specified, warn
        if (configOut.leafType !== 0 && configOutLeafType !== configOut.leafType) {
          ereport(17, $c, 126, 'spgvalidate')?.(errcode(117833860), errmsg("SP-GiST leaf data type %s does not match declared type %s", format_type_be(configOut.leafType), format_type_be(configOutLeafType)));
          result = false;
          configOutLeafType = configOut.leafType;
        }
        // When leaf and attribute types are the same, compress
        // function is not required and we set corresponding bit in
        // functionset for later group consistency check.
        if (configOutLeafType === configIn.attType) {
          for (let lc__state = { l: grouplist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
            const group_: OpFamilyOpFuncGroup = lc.ptr_value;
            if (group_.lefttype === procform.amproclefttype && group_.righttype === procform.amprocrighttype) {
              group_.functionset = group_.functionset | BigInt.asUintN(64, 1n << 6n);
              break;
            }
          }
        }
        break;
      case SPGIST_CHOOSE_PROC:
      case SPGIST_PICKSPLIT_PROC:
      case SPGIST_INNER_CONSISTENT_PROC:
        ok = check_amproc_signature(procform.amproc, VOIDOID, true, 2, 2, INTERNALOID, INTERNALOID);
        break;
      case SPGIST_LEAF_CONSISTENT_PROC:
        ok = check_amproc_signature(procform.amproc, BOOLOID, true, 2, 2, INTERNALOID, INTERNALOID);
        break;
      case SPGIST_COMPRESS_PROC:
        if (configOutLefttype !== procform.amproclefttype || configOutRighttype !== procform.amprocrighttype) {
          ok = false;
        } else {
          ok = check_amproc_signature(procform.amproc, configOutLeafType, true, 1, 1, procform.amproclefttype);
        }
        break;
      case SPGIST_OPTIONS_PROC:
        ok = check_amoptsproc_signature(procform.amproc);
        break;
      default:
        ereport(17, $c, 179, 'spgvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains function %s with invalid support number %d", opfamilyname, "spgist", format_procedure(procform.amproc), procform.amprocnum));
        result = false;
        continue;
    }
    // don't want additional message
    if (!ok) {
      ereport(17, $c, 191, 'spgvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains function %s with wrong signature for support number %d", opfamilyname, "spgist", format_procedure(procform.amproc), procform.amprocnum));
      result = false;
    }
  }
  // Check individual operators
  for (i = 0; i < oprlist.n_members; i++) {
    const oprtup: HeapTupleData = oprlist.members[i].tuple;
    const oprform: FormData_pg_amop = FormData_pg_amop.of(GETSTRUCT(oprtup));
    let op_rettype: Oid = 0;
    // TODO: Check that only allowed strategy numbers exist
    if (oprform.amopstrategy < 1 || oprform.amopstrategy > 63) {
      ereport(17, $c, 211, 'spgvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains operator %s with invalid strategy number %d", opfamilyname, "spgist", format_operator(oprform.amopopr), oprform.amopstrategy));
      result = false;
    }
    // spgist supports ORDER BY operators
    if (oprform.amoppurpose !== AMOP_SEARCH) {
      // ... and operator result must match the claimed btree opfamily
      op_rettype = get_op_rettype(oprform.amopopr);
      if (!opfamily_can_sort_type(oprform.amopsortfamily, op_rettype)) {
        ereport(17, $c, 227, 'spgvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains invalid ORDER BY specification for operator %s", opfamilyname, "spgist", format_operator(oprform.amopopr)));
        result = false;
      }
    } else {
      op_rettype = BOOLOID;
    }
    // Check operator signature --- same for all spgist strategies
    if (!check_amop_signature(oprform.amopopr, op_rettype, oprform.amoplefttype, oprform.amoprighttype)) {
      ereport(17, $c, 243, 'spgvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains operator %s with wrong signature", opfamilyname, "spgist", format_operator(oprform.amopopr)));
      result = false;
    }
  }
  // Now check for inconsistent groups of operators/functions
  opclassgroup = null;
  for (let lc__state = { l: grouplist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const thisgroup: OpFamilyOpFuncGroup = lc.ptr_value;
    // Remember the group exactly matching the test opclass
    if (thisgroup.lefttype === opcintype && thisgroup.righttype === opcintype) {
      opclassgroup = thisgroup;
    }
    // Complain if there are any datatype pairs with functions but no
    // operators.  This is about the best we can do for now to detect
    // missing operators.
    if (thisgroup.operatorset === 0n) {
      ereport(17, $c, 270, 'spgvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s is missing operator(s) for types %s and %s", opfamilyname, "spgist", format_type_be(thisgroup.lefttype), format_type_be(thisgroup.righttype)));
      result = false;
    }
    // Complain if we're missing functions for any datatype, remembering
    // that SP-GiST doesn't use cross-type support functions.
    if (thisgroup.lefttype !== thisgroup.righttype) {
      continue;
    }
    for (i = 1; i <= SPGISTNProc; i++) {
      if ((thisgroup.functionset & BigInt.asUintN(64, 1n << BigInt(i & 63))) !== 0n) {
        continue;
      }
      // got it
      if (i === SPGIST_OPTIONS_PROC) {
        continue;
      }
      // optional method
      ereport(17, $c, 292, 'spgvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s is missing support function %d for type %s", opfamilyname, "spgist", i, format_type_be(thisgroup.lefttype)));
      result = false;
    }
  }
  // Check that the originally-named opclass is supported
  // (if group is there, we already checked it adequately above)
  if (opclassgroup === null) {
    ereport(17, $c, 305, 'spgvalidate')?.(errcode(117833860), errmsg("operator class \"%s\" of access method %s is missing operator(s)", opclassname, "spgist"));
    result = false;
  }
  ReleaseCatCacheList(proclist);
  ReleaseCatCacheList(oprlist);
  ReleaseSysCache(classtup);
  return result;
}

/** Prechecking function for adding operators/functions to an SP-GiST opfamily. */
export function spgadjustmembers(opfamilyoid: Oid, opclassoid: Oid, operators: List, functions: List): void {
  let lc: ListCell = null;
  // Operator members of an SP-GiST opfamily should never have hard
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
  // opfamily.  (Given that SP-GiST opclasses generally don't share
  // opfamilies, it seems unlikely to be worth working harder.)
  for (let lc__state = { l: functions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const op: OpFamilyMember = lc.ptr_value;
    switch (op.number) {
      case SPGIST_CONFIG_PROC:
      case SPGIST_CHOOSE_PROC:
      case SPGIST_PICKSPLIT_PROC:
      case SPGIST_INNER_CONSISTENT_PROC:
      case SPGIST_LEAF_CONSISTENT_PROC:
        // Required support function
        op.ref_is_hard = true;
        break;
      case SPGIST_COMPRESS_PROC:
      case SPGIST_OPTIONS_PROC:
        // Optional, so force it to be a soft family dependency
        op.ref_is_hard = false;
        op.ref_is_family = true;
        op.refobjid = opfamilyoid;
        break;
      default:
        throw ereport(21, $c, 376, 'spgadjustmembers')(errcode(117833860), errmsg("support function number %d is invalid for access method %s", op.number, "spgist"));
        break;
    }
  }
}
