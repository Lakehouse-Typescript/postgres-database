// nbtvalidate.c
//   Opclass validator for btree.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/nbtree/nbtvalidate.c
import { check_amop_signature, check_amoptsproc_signature, check_amproc_signature, identify_opfamily_groups, opclass_for_family_datatype } from '../index/amvalidate.ts';
import { CommandCounterIncrement } from '../transam/xact.ts';
import { list_append_unique_oid, list_concat_copy } from '../../nodes/list.ts';
import { format_type_be } from '../../utils/adt/format_type.ts';
import { format_operator, format_procedure } from '../../utils/adt/regproc.ts';
import { ReleaseCatCacheList } from '../../utils/cache/catcache.ts';
import { get_opclass_input_type, get_opfamily_name } from '../../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheList } from '../../utils/cache/syscache.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { BTEQUALIMAGE_PROC, BTINRANGE_PROC, BTOPTIONS_PROC, BTORDER_PROC, BTSKIPSUPPORT_PROC, BTSORTSUPPORT_PROC } from '../../../include/access/nbtree.ts';
import { BTEqualStrategyNumber, BTGreaterEqualStrategyNumber, BTGreaterStrategyNumber, BTLessEqualStrategyNumber, BTLessStrategyNumber, BTMaxStrategyNumber } from '../../../include/access/stratnum.ts';
import { BTREE_AM_OID } from '../../../include/catalog/pg_am_d.ts';
import { FormData_pg_amop } from '../../../include/catalog/pg_amop.ts';
import { AMOP_SEARCH } from '../../../include/catalog/pg_amop_d.ts';
import { FormData_pg_amproc } from '../../../include/catalog/pg_amproc.ts';
import { FormData_pg_opclass } from '../../../include/catalog/pg_opclass.ts';
import { BOOLOID, INT4OID, INTERNALOID, OIDOID, VOIDOID } from '../../../include/catalog/pg_type_d.ts';
import { AMOPSTRATEGY, AMPROCNUM, CLAOID } from '../../../include/catalog/syscache_ids.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length } from '../../../include/nodes/pg_list.inline.ts';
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
const $c = 'nbtvalidate.c';

/**
 * Validator for a btree opclass.
 *
 * Some of the checks done here cover the whole opfamily, and therefore are
 * redundant when checking each opclass in a family.  But they don't run long
 * enough to be much of a problem, so we accept the duplication rather than
 * complicate the amvalidate API.
 */
export function btvalidate(opclassoid: Oid): boolean {
  let result: boolean = true;
  let classtup: HeapTupleData = null;
  let classform: FormData_pg_opclass = null;
  let opfamilyoid: Oid = 0;
  let opcintype: Oid = 0;
  let opclassname: Ptr = null;
  let opfamilyname: Ptr = null;
  let proclist: CatCList = null;
  let oprlist: CatCList = null;
  let grouplist: List = null;
  let opclassgroup: OpFamilyOpFuncGroup = null;
  let familytypes: List = null;
  let usefulgroups: number = 0;
  let i: number = 0;
  let lc: ListCell = null;
  // Fetch opclass information
  classtup = SearchSysCache1(CLAOID, ObjectIdGetDatum(opclassoid));
  if (classtup === null) {
    throw elog(21, $c, 61, 'btvalidate')("cache lookup failed for operator class %u", opclassoid);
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
      case BTORDER_PROC:
        ok = check_amproc_signature(procform.amproc, INT4OID, true, 2, 2, procform.amproclefttype, procform.amprocrighttype);
        break;
      case BTSORTSUPPORT_PROC:
        ok = check_amproc_signature(procform.amproc, VOIDOID, true, 1, 1, INTERNALOID);
        break;
      case BTINRANGE_PROC:
        ok = check_amproc_signature(procform.amproc, BOOLOID, true, 5, 5, procform.amproclefttype, procform.amproclefttype, procform.amprocrighttype, BOOLOID, BOOLOID);
        break;
      case BTEQUALIMAGE_PROC:
        ok = check_amproc_signature(procform.amproc, BOOLOID, true, 1, 1, OIDOID);
        break;
      case BTOPTIONS_PROC:
        ok = check_amoptsproc_signature(procform.amproc);
        break;
      case BTSKIPSUPPORT_PROC:
        ok = check_amproc_signature(procform.amproc, VOIDOID, true, 1, 1, INTERNALOID);
        break;
      default:
        ereport(17, $c, 114, 'btvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains function %s with invalid support number %d", opfamilyname, "btree", format_procedure(procform.amproc), procform.amprocnum));
        result = false;
        continue;
    }
    // don't want additional message
    if (!ok) {
      ereport(17, $c, 126, 'btvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains function %s with wrong signature for support number %d", opfamilyname, "btree", format_procedure(procform.amproc), procform.amprocnum));
      result = false;
    }
  }
  // Check individual operators
  for (i = 0; i < oprlist.n_members; i++) {
    const oprtup: HeapTupleData = oprlist.members[i].tuple;
    const oprform: FormData_pg_amop = FormData_pg_amop.of(GETSTRUCT(oprtup));
    // Check that only allowed strategy numbers exist
    if (oprform.amopstrategy < 1 || oprform.amopstrategy > BTMaxStrategyNumber) {
      ereport(17, $c, 146, 'btvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains operator %s with invalid strategy number %d", opfamilyname, "btree", format_operator(oprform.amopopr), oprform.amopstrategy));
      result = false;
    }
    // btree doesn't support ORDER BY operators
    if (oprform.amoppurpose !== AMOP_SEARCH || oprform.amopsortfamily !== 0) {
      ereport(17, $c, 159, 'btvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains invalid ORDER BY specification for operator %s", opfamilyname, "btree", format_operator(oprform.amopopr)));
      result = false;
    }
    // Check operator signature --- same for all btree strategies
    if (!check_amop_signature(oprform.amopopr, BOOLOID, oprform.amoplefttype, oprform.amoprighttype)) {
      ereport(17, $c, 172, 'btvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s contains operator %s with wrong signature", opfamilyname, "btree", format_operator(oprform.amopopr)));
      result = false;
    }
  }
  // Now check for inconsistent groups of operators/functions
  grouplist = identify_opfamily_groups(oprlist, proclist);
  usefulgroups = 0;
  opclassgroup = null;
  familytypes = null;
  for (let lc__state = { l: grouplist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const thisgroup: OpFamilyOpFuncGroup = lc.ptr_value;
    // It is possible for an in_range support function to have a RHS type
    // that is otherwise irrelevant to the opfamily --- for instance, SQL
    // requires the datetime_ops opclass to have range support with an
    // interval offset.  So, if this group appears to contain only an
    // in_range function, ignore it: it doesn't represent a pair of
    // supported types.
    if (thisgroup.operatorset === 0n && thisgroup.functionset === 8n) {
      continue;
    }
    // Else count it as a relevant group
    usefulgroups++;
    // Remember the group exactly matching the test opclass
    if (thisgroup.lefttype === opcintype && thisgroup.righttype === opcintype) {
      opclassgroup = thisgroup;
    }
    // Identify all distinct data types handled in this opfamily.  This
    // implementation is O(N^2), but there aren't likely to be enough
    // types in the family for it to matter.
    familytypes = list_append_unique_oid(familytypes, thisgroup.lefttype);
    familytypes = list_append_unique_oid(familytypes, thisgroup.righttype);
    // Complain if there seems to be an incomplete set of either operators
    // or support functions for this datatype pair.  The sortsupport,
    // in_range, and equalimage functions are considered optional.
    if (thisgroup.operatorset !== 62n) {
      ereport(17, $c, 230, 'btvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s is missing operator(s) for types %s and %s", opfamilyname, "btree", format_type_be(thisgroup.lefttype), format_type_be(thisgroup.righttype)));
      result = false;
    }
    if ((thisgroup.functionset & 2n) === 0n) {
      ereport(17, $c, 240, 'btvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s is missing support function for types %s and %s", opfamilyname, "btree", format_type_be(thisgroup.lefttype), format_type_be(thisgroup.righttype)));
      result = false;
    }
  }
  // Check that the originally-named opclass is supported
  // (if group is there, we already checked it adequately above)
  if (opclassgroup === null) {
    ereport(17, $c, 254, 'btvalidate')?.(errcode(117833860), errmsg("operator class \"%s\" of access method %s is missing operator(s)", opclassname, "btree"));
    result = false;
  }
  // Complain if the opfamily doesn't have entries for all possible
  // combinations of its supported datatypes.  While missing cross-type
  // operators are not fatal, they do limit the planner's ability to derive
  // additional qual clauses from equivalence classes, so it seems
  // reasonable to insist that all built-in btree opfamilies be complete.
  if (usefulgroups !== list_length(familytypes) * list_length(familytypes)) {
    ereport(17, $c, 270, 'btvalidate')?.(errcode(117833860), errmsg("operator family \"%s\" of access method %s is missing cross-type operator(s)", opfamilyname, "btree"));
    result = false;
  }
  ReleaseCatCacheList(proclist);
  ReleaseCatCacheList(oprlist);
  ReleaseSysCache(classtup);
  return result;
}

/** Prechecking function for adding operators/functions to a btree opfamily. */
export function btadjustmembers(opfamilyoid: Oid, opclassoid: Oid, operators: List, functions: List): void {
  let opcintype: Oid = 0;
  let lc: ListCell = null;
  // Btree operators and comparison support functions are always "loose"
  // members of the opfamily if they are cross-type.  If they are not
  // cross-type, we prefer to tie them to the appropriate opclass ... but if
  // the user hasn't created one, we can't do that, and must fall back to
  // using the opfamily dependency.  (We mustn't force creation of an
  // opclass in such a case, as leaving an incomplete opclass laying about
  // would be bad.  Throwing an error is another undesirable alternative.)
  //
  // This behavior results in a bit of a dump/reload hazard, in that the
  // order of restoring objects could affect what dependencies we end up
  // with.  pg_dump's existing behavior will preserve the dependency choices
  // in most cases, but not if a cross-type operator has been bound tightly
  // into an opclass.  That's a mistake anyway, so silently "fixing" it
  // isn't awful.
  //
  // Optional support functions are always "loose" family members.
  //
  // To avoid repeated lookups, we remember the most recently used opclass's
  // input type.
  if (opclassoid !== 0) {
    // During CREATE OPERATOR CLASS, need CCI to see the pg_opclass row
    CommandCounterIncrement();
    opcintype = get_opclass_input_type(opclassoid);
  } else {
    opcintype = InvalidOid;
  }
  // We handle operators and support functions almost identically, so rather
  // than duplicate this code block, just join the lists.
  for (let lc__state = { l: list_concat_copy(operators, functions), i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const op: OpFamilyMember = lc.ptr_value;
    if (op.is_func && op.number !== BTORDER_PROC) {
      // Optional support proc, so always a soft family dependency
      op.ref_is_hard = false;
      op.ref_is_family = true;
      op.refobjid = opfamilyoid;
    } else if (op.lefttype !== op.righttype) {
      // Cross-type, so always a soft family dependency
      op.ref_is_hard = false;
      op.ref_is_family = true;
      op.refobjid = opfamilyoid;
    } else {
      // Not cross-type; is there a suitable opclass?
      if (op.lefttype !== opcintype) {
        // Avoid repeating this expensive lookup, even if it fails
        opcintype = op.lefttype;
        opclassoid = opclass_for_family_datatype(BTREE_AM_OID, opfamilyoid, opcintype);
      }
      if (opclassoid !== 0) {
        // Hard dependency on opclass
        op.ref_is_hard = true;
        op.ref_is_family = false;
        op.refobjid = opclassoid;
      } else {
        // We're stuck, so make a soft dependency on the opfamily
        op.ref_is_hard = false;
        op.ref_is_family = true;
        op.refobjid = opfamilyoid;
      }
    }
  }
}
