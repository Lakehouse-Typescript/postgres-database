// lsyscache.c
//   Convenience routines for common queries in the system catalog cache.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/cache/lsyscache.c
//
// NOTES
//   Eventually, the index information should go through here, too.
import { GetIndexAmRoutineByAmId, IndexAmTranslateCompareType, IndexAmTranslateStrategy } from '../../access/index/amapi.ts';
import { boot_get_type_io_data } from '../../bootstrap/bootstrap.ts';
import { isTempNamespace } from '../../catalog/namespace.ts';
import { lappend, lappend_oid, list_member_oid } from '../../nodes/list.ts';
import { makeConst } from '../../nodes/makefuncs.ts';
import { stringToNode } from '../../nodes/read.ts';
import { deconstruct_array } from '../adt/arrayfuncs.ts';
import { datumCopy } from '../adt/datum.ts';
import { format_type_be, type_maximum_size } from '../adt/format_type.ts';
import { quote_qualified_identifier } from '../adt/ruleutils.ts';
import { text_to_cstring } from '../adt/varlena.ts';
import { ReleaseCatCacheList } from './catcache.ts';
import { GetSysCacheOid, ReleaseSysCache, SearchSysCache1, SearchSysCache2, SearchSysCache3, SearchSysCache4, SearchSysCacheAttName, SearchSysCacheExists, SearchSysCacheList, SysCacheGetAttr, SysCacheGetAttrNotNull } from './syscache.ts';
import { lookup_type_cache } from './typcache.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { OidFunctionCall0Coll, OidInputFunctionCall, pg_detoast_datum_copy } from '../fmgr/fmgr.ts';
import { MyDatabaseId } from '../init/globals.ts';
import { Mode } from '../init/miscinit.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../../include/access/attnum.ts';
import { COMPARE_EQ, COMPARE_GT, COMPARE_INVALID, COMPARE_LT, COMPARE_NE } from '../../../include/access/cmptype.ts';
import { HASHSTANDARD_PROC } from '../../../include/access/hash.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { HTEqualStrategyNumber } from '../../../include/access/stratnum.ts';
import { FirstGenbkiObjectId } from '../../../include/access/transam.ts';
import { oidvector } from '../../../include/c.ts';
import { BRIN_AM_OID, BTREE_AM_OID, GIN_AM_OID, GIST_AM_OID, HASH_AM_OID, SPGIST_AM_OID } from '../../../include/catalog/pg_am_d.ts';
import { FormData_pg_amop } from '../../../include/catalog/pg_amop.ts';
import { AMOP_ORDER, AMOP_SEARCH } from '../../../include/catalog/pg_amop_d.ts';
import { FormData_pg_amproc } from '../../../include/catalog/pg_amproc.ts';
import { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import { Anum_pg_attribute_attoptions } from '../../../include/catalog/pg_attribute_d.ts';
import { FormData_pg_class } from '../../../include/catalog/pg_class.ts';
import { FormData_pg_collation } from '../../../include/catalog/pg_collation.ts';
import { FormData_pg_constraint } from '../../../include/catalog/pg_constraint.ts';
import { CONSTRAINT_EXCLUSION, CONSTRAINT_PRIMARY, CONSTRAINT_UNIQUE } from '../../../include/catalog/pg_constraint_d.ts';
import { FormData_pg_database } from '../../../include/catalog/pg_database.ts';
import { FormData_pg_index } from '../../../include/catalog/pg_index.ts';
import { Anum_pg_index_indclass } from '../../../include/catalog/pg_index_d.ts';
import { FormData_pg_language } from '../../../include/catalog/pg_language.ts';
import { FormData_pg_namespace } from '../../../include/catalog/pg_namespace.ts';
import { FormData_pg_opclass } from '../../../include/catalog/pg_opclass.ts';
import { FormData_pg_operator } from '../../../include/catalog/pg_operator.ts';
import { ARRAY_EQ_OP, MULTIRANGE_EQ_OP, RANGE_EQ_OP, RECORD_EQ_OP } from '../../../include/catalog/pg_operator_d.ts';
import { FormData_pg_opfamily } from '../../../include/catalog/pg_opfamily.ts';
import { FormData_pg_proc } from '../../../include/catalog/pg_proc.ts';
import { FormData_pg_publication } from '../../../include/catalog/pg_publication.ts';
import { FormData_pg_range } from '../../../include/catalog/pg_range.ts';
import { FormData_pg_statistic, STATISTIC_NUM_SLOTS } from '../../../include/catalog/pg_statistic.ts';
import { Anum_pg_statistic_stanumbers1, Anum_pg_statistic_stavalues1 } from '../../../include/catalog/pg_statistic_d.ts';
import { FormData_pg_subscription } from '../../../include/catalog/pg_subscription.ts';
import { FormData_pg_transform } from '../../../include/catalog/pg_transform.ts';
import { FormData_pg_type } from '../../../include/catalog/pg_type.ts';
import { Anum_pg_type_typdefault, Anum_pg_type_typdefaultbin, BPCHAROID, FLOAT4OID, RECORDOID, TYPSTORAGE_PLAIN, TYPTYPE_COMPOSITE, TYPTYPE_DOMAIN, TYPTYPE_ENUM, TYPTYPE_MULTIRANGE, TYPTYPE_RANGE } from '../../../include/catalog/pg_type_d.ts';
import { AMOPOPID, AMOPSTRATEGY, AMPROCNUM, ATTNAME, ATTNUM, CASTSOURCETARGET, CLAOID, COLLOID, CONSTROID, DATABASEOID, INDEXRELID, LANGOID, NAMESPACEOID, OPEROID, OPFAMILYOID, PROCOID, PUBLICATIONNAME, PUBLICATIONOID, RANGEMULTIRANGE, RANGETYPE, RELNAMENSP, RELOID, STATRELATTINH, SUBSCRIPTIONNAME, SUBSCRIPTIONOID, TRFTYPELANG, TYPEOID } from '../../../include/catalog/syscache_ids.ts';
import { BootstrapProcessing } from '../../../include/miscadmin.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { F_BTARRAYCMP, F_BTRECORDCMP, F_HASH_ARRAY, F_HASH_MULTIRANGE, F_HASH_RANGE, F_HASH_RECORD } from '../../../include/utils/fmgroids.ts';
import { ATTSTATSSLOT_NUMBERS, ATTSTATSSLOT_VALUES, AttStatsSlot, IOFunc_input, IOFunc_output, IOFunc_receive, IOFunc_send, OpIndexInterpretation } from '../../../include/utils/lsyscache.ts';
import { TYPECACHE_CMP_PROC, TYPECACHE_HASH_PROC } from '../../../include/utils/typcache.ts';
import { $, Arr, Datum, Ptr, alignDown, arrAt, copyNumbers, numbers, readI32, refAt, toInt16, toInt8 } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, CharGetDatum, DatumGetPointer, Int16GetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { IndexAmRoutine } from '../../../include/access/amapi.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { CompareType } from '../../../include/access/cmptype.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { RegProcedure } from '../../../include/c.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { SubscriptRoutines } from '../../../include/nodes/subscripting.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { CatCList } from '../../../include/utils/catcache.ts';
import type { IOFuncSelector, get_attavgwidth_hook_type } from '../../../include/utils/lsyscache.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

/** For error reports. */
const $c = 'lsyscache.c';

// Hook for plugins to get control in get_attavgwidth()
export let get_attavgwidth_hook: get_attavgwidth_hook_type = null;
export function set_get_attavgwidth_hook(v: get_attavgwidth_hook_type): get_attavgwidth_hook_type { return (get_attavgwidth_hook = v); }

// ---------- AMOP CACHES ----------

/**
 * op_in_opfamily
 *
 *   Return t iff operator 'opno' is in operator family 'opfamily'.
 *
 * This function only considers search operators, not ordering operators.
 */
export function op_in_opfamily(opno: Oid, opfamily: Oid): boolean {
  return SearchSysCacheExists(AMOPOPID, ObjectIdGetDatum(opno), CharGetDatum(115 /* 's' */), ObjectIdGetDatum(opfamily), 0);
}

/**
 * get_op_opfamily_strategy
 *
 *   Get the operator's strategy number within the specified opfamily,
 *   or 0 if it's not a member of the opfamily.
 *
 * This function only considers search operators, not ordering operators.
 */
export function get_op_opfamily_strategy(opno: Oid, opfamily: Oid): number {
  let tp: HeapTupleData = null;
  let amop_tup: FormData_pg_amop = null;
  let result: number = 0;
  tp = SearchSysCache3(AMOPOPID, ObjectIdGetDatum(opno), CharGetDatum(AMOP_SEARCH), ObjectIdGetDatum(opfamily));
  if (tp === null) {
    return 0;
  }
  amop_tup = FormData_pg_amop.of(GETSTRUCT(tp));
  result = amop_tup.amopstrategy;
  ReleaseSysCache(tp);
  return result;
}

/**
 * get_op_opfamily_sortfamily
 *
 *   If the operator is an ordering operator within the specified opfamily,
 *   return its amopsortfamily OID; else return InvalidOid.
 */
export function get_op_opfamily_sortfamily(opno: Oid, opfamily: Oid): Oid {
  let tp: HeapTupleData = null;
  let amop_tup: FormData_pg_amop = null;
  let result: Oid = 0;
  tp = SearchSysCache3(AMOPOPID, ObjectIdGetDatum(opno), CharGetDatum(AMOP_ORDER), ObjectIdGetDatum(opfamily));
  if (tp === null) {
    return InvalidOid;
  }
  amop_tup = FormData_pg_amop.of(GETSTRUCT(tp));
  result = amop_tup.amopsortfamily;
  ReleaseSysCache(tp);
  return result;
}

/**
 * get_op_opfamily_properties
 *
 *   Get the operator's strategy number and declared input data types
 *   within the specified opfamily.
 *
 * Caller should already have verified that opno is a member of opfamily,
 * therefore we raise an error if the tuple is not found.
 */
export function get_op_opfamily_properties(opno: Oid, opfamily: Oid, ordering_op: boolean, strategy: Arr<number>, lefttype: Arr<Oid>, righttype: Arr<Oid>): void {
  let tp: HeapTupleData = null;
  let amop_tup: FormData_pg_amop = null;
  tp = SearchSysCache3(AMOPOPID, ObjectIdGetDatum(opno), CharGetDatum(toInt8(ordering_op ? AMOP_ORDER : AMOP_SEARCH)), ObjectIdGetDatum(opfamily));
  if (tp === null) {
    throw elog(21, $c, 151, 'get_op_opfamily_properties')("operator %u is not a member of opfamily %u", opno, opfamily);
  }
  amop_tup = FormData_pg_amop.of(GETSTRUCT(tp));
  strategy[0] = amop_tup.amopstrategy;
  lefttype[0] = amop_tup.amoplefttype;
  righttype[0] = amop_tup.amoprighttype;
  ReleaseSysCache(tp);
}

/**
 * get_opfamily_member
 *   Get the OID of the operator that implements the specified strategy
 *   with the specified datatypes for the specified opfamily.
 *
 * Returns InvalidOid if there is no pg_amop entry for the given keys.
 */
export function get_opfamily_member(opfamily: Oid, lefttype: Oid, righttype: Oid, strategy: number): Oid {
  let tp: HeapTupleData = null;
  let amop_tup: FormData_pg_amop = null;
  let result: Oid = 0;
  tp = SearchSysCache4(AMOPSTRATEGY, ObjectIdGetDatum(opfamily), ObjectIdGetDatum(lefttype), ObjectIdGetDatum(righttype), Int16GetDatum(strategy));
  if (tp === null) {
    return InvalidOid;
  }
  amop_tup = FormData_pg_amop.of(GETSTRUCT(tp));
  result = amop_tup.amopopr;
  ReleaseSysCache(tp);
  return result;
}

/**
 * get_opfamily_member_for_cmptype
 *   Get the OID of the operator that implements the specified comparison
 *   type with the specified datatypes for the specified opfamily.
 *
 * Returns InvalidOid if there is no mapping for the comparison type or no
 * pg_amop entry for the given keys.
 */
export function get_opfamily_member_for_cmptype(opfamily: Oid, lefttype: Oid, righttype: Oid, cmptype: CompareType): Oid {
  let opmethod: Oid = 0;
  let strategy: StrategyNumber = 0;
  opmethod = get_opfamily_method(opfamily);
  strategy = IndexAmTranslateCompareType(cmptype, opmethod, opfamily, true);
  if (strategy === 0) {
    return InvalidOid;
  }
  return get_opfamily_member(opfamily, lefttype, righttype, toInt16(strategy));
}

/**
 * get_opmethod_canorder
 *   Return amcanorder field for given index AM.
 *
 * To speed things up in the common cases, we're hardcoding the results from
 * the built-in index types.  Note that we also need to hardcode the negative
 * results from the built-in non-btree index types, since you'll usually get a
 * few hits for those as well.  It would be nice to organize and cache this a
 * bit differently to avoid the hardcoding.
 */
export function get_opmethod_canorder(amoid: Oid): boolean {
  switch (amoid) {
    case BTREE_AM_OID:
      return true;
    case HASH_AM_OID:
    case GIST_AM_OID:
    case GIN_AM_OID:
    case SPGIST_AM_OID:
    case BRIN_AM_OID:
      return false;
    default:
      return GetIndexAmRoutineByAmId(amoid, false).amcanorder;
  }
}

/**
 * get_ordering_op_properties
 *   Given the OID of an ordering operator (a "<" or ">" operator),
 *   determine its opfamily, its declared input datatype, and its
 *   comparison type.
 *
 * Returns true if successful, false if no matching pg_amop entry exists.
 * (This indicates that the operator is not a valid ordering operator.)
 *
 * Note: the operator could be registered in multiple families, for example
 * if someone were to build a "reverse sort" opfamily.  This would result in
 * uncertainty as to whether "ORDER BY USING op" would default to NULLS FIRST
 * or NULLS LAST, as well as inefficient planning due to failure to match up
 * pathkeys that should be the same.  So we want a determinate result here.
 * Because of the way the syscache search works, we'll use the interpretation
 * associated with the opfamily with smallest OID, which is probably
 * determinate enough.  Since there is no longer any particularly good reason
 * to build reverse-sort opfamilies, it doesn't seem worth expending any
 * additional effort on ensuring consistency.
 */
export function get_ordering_op_properties(opno: Oid, opfamily: Arr<Oid>, opcintype: Arr<Oid>, cmptype: Arr<CompareType>): boolean {
  let result: boolean = false;
  let catlist: CatCList = null;
  let i: number = 0;
  // ensure outputs are initialized on failure
  opfamily[0] = InvalidOid;
  opcintype[0] = InvalidOid;
  cmptype[0] = COMPARE_INVALID;
  // Search pg_amop to see if the target operator is registered as the "<"
  // or ">" operator of any btree opfamily.
  catlist = SearchSysCacheList(AMOPOPID, 1, ObjectIdGetDatum(opno), 0, 0);
  for (i = 0; i < catlist.n_members; i++) {
    const tuple: HeapTupleData = catlist.members[i].tuple;
    const aform: FormData_pg_amop = FormData_pg_amop.of(GETSTRUCT(tuple));
    let am_cmptype: CompareType = 0;
    // must be ordering index
    if (!get_opmethod_canorder(aform.amopmethod)) {
      continue;
    }
    am_cmptype = IndexAmTranslateStrategy(aform.amopstrategy & 0xffff, aform.amopmethod, aform.amopfamily, true);
    if (am_cmptype === COMPARE_LT || am_cmptype === COMPARE_GT) {
      // Found it ... should have consistent input types
      if (aform.amoplefttype === aform.amoprighttype) {
        // Found a suitable opfamily, return info
        opfamily[0] = aform.amopfamily;
        opcintype[0] = aform.amoplefttype;
        cmptype[0] = am_cmptype;
        result = true;
        break;
      }
    }
  }
  ReleaseCatCacheList(catlist);
  return result;
}

/**
 * get_equality_op_for_ordering_op
 *   Get the OID of the datatype-specific equality operator
 *   associated with an ordering operator (a "<" or ">" operator).
 *
 * If "reverse" isn't NULL, also set *reverse to false if the operator is "<",
 * true if it's ">"
 *
 * Returns InvalidOid if no matching equality operator can be found.
 * (This indicates that the operator is not a valid ordering operator.)
 */
export function get_equality_op_for_ordering_op(opno: Oid, reverse: Arr<boolean>): Oid {
  let result: Oid = InvalidOid;
  const opfamily = [0];
  const opcintype = [0];
  const cmptype = [0];
  // Find the operator in pg_amop
  if (get_ordering_op_properties(opno, opfamily, opcintype, cmptype)) {
    // Found a suitable opfamily, get matching equality operator
    result = get_opfamily_member_for_cmptype(opfamily[0], opcintype[0], opcintype[0], COMPARE_EQ);
    if (reverse) {
      reverse[0] = cmptype[0] === COMPARE_GT;
    }
  }
  return result;
}

/**
 * get_ordering_op_for_equality_op
 *   Get the OID of a datatype-specific "less than" ordering operator
 *   associated with an equality operator.  (If there are multiple
 *   possibilities, assume any one will do.)
 *
 * This function is used when we have to sort data before unique-ifying,
 * and don't much care which sorting op is used as long as it's compatible
 * with the intended equality operator.  Since we need a sorting operator,
 * it should be single-data-type even if the given operator is cross-type.
 * The caller specifies whether to find an op for the LHS or RHS data type.
 *
 * Returns InvalidOid if no matching ordering operator can be found.
 */
export function get_ordering_op_for_equality_op(opno: Oid, use_lhs_type: boolean): Oid {
  let result: Oid = InvalidOid;
  let catlist: CatCList = null;
  let i: number = 0;
  // Search pg_amop to see if the target operator is registered as the "="
  // operator of any btree opfamily.
  catlist = SearchSysCacheList(AMOPOPID, 1, ObjectIdGetDatum(opno), 0, 0);
  for (i = 0; i < catlist.n_members; i++) {
    const tuple: HeapTupleData = catlist.members[i].tuple;
    const aform: FormData_pg_amop = FormData_pg_amop.of(GETSTRUCT(tuple));
    let cmptype: CompareType = 0;
    // must be ordering index
    if (!get_opmethod_canorder(aform.amopmethod)) {
      continue;
    }
    cmptype = IndexAmTranslateStrategy(aform.amopstrategy & 0xffff, aform.amopmethod, aform.amopfamily, true);
    if (cmptype === COMPARE_EQ) {
      // Found a suitable opfamily, get matching ordering operator
      let typid: Oid = 0;
      typid = use_lhs_type ? aform.amoplefttype : aform.amoprighttype;
      result = get_opfamily_member_for_cmptype(aform.amopfamily, typid, typid, COMPARE_LT);
      if (result !== 0) {
        break;
      }
      // failure probably shouldn't happen, but keep looking if so
    }
  }
  ReleaseCatCacheList(catlist);
  return result;
}

/**
 * get_mergejoin_opfamilies
 *   Given a putatively mergejoinable operator, return a list of the OIDs
 *   of the amcanorder opfamilies in which it represents equality.
 *
 * It is possible (though at present unusual) for an operator to be equality
 * in more than one opfamily, hence the result is a list.  This also lets us
 * return NIL if the operator is not found in any opfamilies.
 *
 * The planner currently uses simple equal() tests to compare the lists
 * returned by this function, which makes the list order relevant, though
 * strictly speaking it should not be.  Because of the way syscache list
 * searches are handled, in normal operation the result will be sorted by OID
 * so everything works fine.  If running with system index usage disabled,
 * the result ordering is unspecified and hence the planner might fail to
 * recognize optimization opportunities ... but that's hardly a scenario in
 * which performance is good anyway, so there's no point in expending code
 * or cycles here to guarantee the ordering in that case.
 */
export function get_mergejoin_opfamilies(opno: Oid): List {
  let result: List = null;
  let catlist: CatCList = null;
  let i: number = 0;
  // Search pg_amop to see if the target operator is registered as the "="
  // operator of any opfamily of an ordering index type.
  catlist = SearchSysCacheList(AMOPOPID, 1, ObjectIdGetDatum(opno), 0, 0);
  for (i = 0; i < catlist.n_members; i++) {
    const tuple: HeapTupleData = catlist.members[i].tuple;
    const aform: FormData_pg_amop = FormData_pg_amop.of(GETSTRUCT(tuple));
    // must be ordering index equality
    if (get_opmethod_canorder(aform.amopmethod) && IndexAmTranslateStrategy(aform.amopstrategy & 0xffff, aform.amopmethod, aform.amopfamily, true) === COMPARE_EQ) {
      result = lappend_oid(result, aform.amopfamily);
    }
  }
  ReleaseCatCacheList(catlist);
  return result;
}

/**
 * get_compatible_hash_operators
 *   Get the OID(s) of hash equality operator(s) compatible with the given
 *   operator, but operating on its LHS and/or RHS datatype.
 *
 * An operator for the LHS type is sought and returned into *lhs_opno if
 * lhs_opno isn't NULL.  Similarly, an operator for the RHS type is sought
 * and returned into *rhs_opno if rhs_opno isn't NULL.
 *
 * If the given operator is not cross-type, the results should be the same
 * operator, but in cross-type situations they will be different.
 *
 * Returns true if able to find the requested operator(s), false if not.
 * (This indicates that the operator should not have been marked oprcanhash.)
 *
 * Callers must beware that for container types (arrays, records, ranges)
 * this function will succeed for array_eq etc, but the hash function could
 * fail at runtime if the contained type(s) are not hashable.  If it is
 * possible that the operator is one of these, precheck with op_hashjoinable
 * or get_op_hash_functions_ext.
 */
export function get_compatible_hash_operators(opno: Oid, lhs_opno: Arr<Oid>, rhs_opno: Arr<Oid>): boolean {
  let result: boolean = false;
  let catlist: CatCList = null;
  let i: number = 0;
  // Ensure output args are initialized on failure
  if (lhs_opno) {
    lhs_opno[0] = InvalidOid;
  }
  if (rhs_opno) {
    rhs_opno[0] = InvalidOid;
  }
  // Search pg_amop to see if the target operator is registered as the "="
  // operator of any hash opfamily.  If the operator is registered in
  // multiple opfamilies, assume we can use any one.
  catlist = SearchSysCacheList(AMOPOPID, 1, ObjectIdGetDatum(opno), 0, 0);
  for (i = 0; i < catlist.n_members; i++) {
    const tuple: HeapTupleData = catlist.members[i].tuple;
    const aform: FormData_pg_amop = FormData_pg_amop.of(GETSTRUCT(tuple));
    if (aform.amopmethod === HASH_AM_OID && aform.amopstrategy === HTEqualStrategyNumber) {
      // No extra lookup needed if given operator is single-type
      if (aform.amoplefttype === aform.amoprighttype) {
        if (lhs_opno) {
          lhs_opno[0] = opno;
        }
        if (rhs_opno) {
          rhs_opno[0] = opno;
        }
        result = true;
        break;
      }
      // Get the matching single-type operator(s).  Failure probably
      // shouldn't happen --- it implies a bogus opfamily --- but
      // continue looking if so.
      if (lhs_opno) {
        lhs_opno[0] = get_opfamily_member(aform.amopfamily, aform.amoplefttype, aform.amoplefttype, HTEqualStrategyNumber);
        if (lhs_opno[0] === 0) {
          continue;
        }
        // Matching LHS found, done if caller doesn't want RHS
        if (rhs_opno === null) {
          result = true;
          break;
        }
      }
      if (rhs_opno) {
        rhs_opno[0] = get_opfamily_member(aform.amopfamily, aform.amoprighttype, aform.amoprighttype, HTEqualStrategyNumber);
        if (rhs_opno[0] === 0) {
          // Forget any LHS operator from this opfamily
          if (lhs_opno) {
            lhs_opno[0] = InvalidOid;
          }
          continue;
        }
        // Matching RHS found, so done
        result = true;
        break;
      }
    }
  }
  ReleaseCatCacheList(catlist);
  return result;
}

/**
 * get_op_hash_functions
 *   Get the OID(s) of the standard hash support function(s) compatible with
 *   the given operator, operating on its LHS and/or RHS datatype as required.
 *
 * A function for the LHS type is sought and returned into *lhs_procno if
 * lhs_procno isn't NULL.  Similarly, a function for the RHS type is sought
 * and returned into *rhs_procno if rhs_procno isn't NULL.
 *
 * If the given operator is not cross-type, the results should be the same
 * function, but in cross-type situations they will be different.
 *
 * Returns true if able to find the requested function(s), false if not.
 * (This indicates that the operator should not have been marked oprcanhash.)
 *
 * Callers must beware that for container types (arrays, records, ranges)
 * this function will succeed for array_eq etc, but the hash function could
 * fail at runtime if the contained type(s) are not hashable.  If it is
 * possible that the operator is one of these, use get_op_hash_functions_ext
 * or precheck with op_hashjoinable.
 */
export function get_op_hash_functions(opno: Oid, lhs_procno: Arr<RegProcedure>, rhs_procno: Arr<RegProcedure>): boolean {
  let result: boolean = false;
  let catlist: CatCList = null;
  let i: number = 0;
  // Ensure output args are initialized on failure
  if (lhs_procno) {
    lhs_procno[0] = InvalidOid;
  }
  if (rhs_procno) {
    rhs_procno[0] = InvalidOid;
  }
  // Search pg_amop to see if the target operator is registered as the "="
  // operator of any hash opfamily.  If the operator is registered in
  // multiple opfamilies, assume we can use any one.
  catlist = SearchSysCacheList(AMOPOPID, 1, ObjectIdGetDatum(opno), 0, 0);
  for (i = 0; i < catlist.n_members; i++) {
    const tuple: HeapTupleData = catlist.members[i].tuple;
    const aform: FormData_pg_amop = FormData_pg_amop.of(GETSTRUCT(tuple));
    if (aform.amopmethod === HASH_AM_OID && aform.amopstrategy === HTEqualStrategyNumber) {
      // Get the matching support function(s).  Failure probably
      // shouldn't happen --- it implies a bogus opfamily --- but
      // continue looking if so.
      if (lhs_procno) {
        lhs_procno[0] = get_opfamily_proc(aform.amopfamily, aform.amoplefttype, aform.amoplefttype, HASHSTANDARD_PROC);
        if (lhs_procno[0] === 0) {
          continue;
        }
        // Matching LHS found, done if caller doesn't want RHS
        if (rhs_procno === null) {
          result = true;
          break;
        }
        // Only one lookup needed if given operator is single-type
        if (aform.amoplefttype === aform.amoprighttype) {
          rhs_procno[0] = lhs_procno[0];
          result = true;
          break;
        }
      }
      if (rhs_procno) {
        rhs_procno[0] = get_opfamily_proc(aform.amopfamily, aform.amoprighttype, aform.amoprighttype, HASHSTANDARD_PROC);
        if (rhs_procno[0] === 0) {
          // Forget any LHS function from this opfamily
          if (lhs_procno) {
            lhs_procno[0] = InvalidOid;
          }
          continue;
        }
        // Matching RHS found, so done
        result = true;
        break;
      }
    }
  }
  ReleaseCatCacheList(catlist);
  return result;
}

/**
 * get_op_hash_functions_ext
 *   As above, but verify hashability in container-type cases.
 *
 * As with op_hashjoinable, assume the left input type is sufficient
 * to disambiguate container-type cases.
 */
export function get_op_hash_functions_ext(opno: Oid, inputtype: Oid, lhs_procno: Arr<RegProcedure>, rhs_procno: Arr<RegProcedure>): boolean {
  let typentry: TypeCacheEntry = null;
  // Ensure output args are initialized on failure
  if (lhs_procno) {
    lhs_procno[0] = InvalidOid;
  }
  if (rhs_procno) {
    rhs_procno[0] = InvalidOid;
  }
  // As in op_hashjoinable, let the typcache handle the hard cases
  if (opno === ARRAY_EQ_OP) {
    typentry = lookup_type_cache(inputtype, TYPECACHE_HASH_PROC);
    if (typentry.hash_proc !== F_HASH_ARRAY) {
      return false;
    }
  } else if (opno === RECORD_EQ_OP) {
    typentry = lookup_type_cache(inputtype, TYPECACHE_HASH_PROC);
    if (typentry.hash_proc !== F_HASH_RECORD) {
      return false;
    }
  } else if (opno === RANGE_EQ_OP) {
    typentry = lookup_type_cache(inputtype, TYPECACHE_HASH_PROC);
    if (typentry.hash_proc !== F_HASH_RANGE) {
      return false;
    }
  } else if (opno === MULTIRANGE_EQ_OP) {
    typentry = lookup_type_cache(inputtype, TYPECACHE_HASH_PROC);
    if (typentry.hash_proc !== F_HASH_MULTIRANGE) {
      return false;
    }
  }
  // OK, do the normal lookup
  return get_op_hash_functions(opno, lhs_procno, rhs_procno);
}

/**
 * get_op_index_interpretation
 *   Given an operator's OID, find out which amcanorder opfamilies it belongs to,
 *   and what properties it has within each one.  The results are returned
 *   as a palloc'd list of OpIndexInterpretation structs.
 *
 * In addition to the normal btree operators, we consider a <> operator to be
 * a "member" of an opfamily if its negator is an equality operator of the
 * opfamily.  COMPARE_NE is returned as the strategy number for this case.
 */
export function get_op_index_interpretation(opno: Oid): List {
  let result: List = null;
  let thisresult: OpIndexInterpretation = null;
  let catlist: CatCList = null;
  let i: number = 0;
  // Find all the pg_amop entries containing the operator.
  catlist = SearchSysCacheList(AMOPOPID, 1, ObjectIdGetDatum(opno), 0, 0);
  for (i = 0; i < catlist.n_members; i++) {
    const op_tuple: HeapTupleData = catlist.members[i].tuple;
    const op_form: FormData_pg_amop = FormData_pg_amop.of(GETSTRUCT(op_tuple));
    let cmptype: CompareType = 0;
    // must be ordering index
    if (!get_opmethod_canorder(op_form.amopmethod)) {
      continue;
    }
    // Get the operator's comparison type
    cmptype = IndexAmTranslateStrategy(op_form.amopstrategy & 0xffff, op_form.amopmethod, op_form.amopfamily, true);
    // should not happen
    if (cmptype === COMPARE_INVALID) {
      continue;
    }
    thisresult = new OpIndexInterpretation();
    thisresult.opfamily_id = op_form.amopfamily;
    thisresult.cmptype = cmptype;
    thisresult.oplefttype = op_form.amoplefttype;
    thisresult.oprighttype = op_form.amoprighttype;
    result = lappend(result, thisresult);
  }
  ReleaseCatCacheList(catlist);
  // If we didn't find any btree opfamily containing the operator, perhaps
  // it is a <> operator.  See if it has a negator that is in an opfamily.
  if (result === null) {
    const op_negator: Oid = get_negator(opno);
    if (op_negator !== 0) {
      catlist = SearchSysCacheList(AMOPOPID, 1, ObjectIdGetDatum(op_negator), 0, 0);
      for (i = 0; i < catlist.n_members; i++) {
        const op_tuple: HeapTupleData = catlist.members[i].tuple;
        const op_form: FormData_pg_amop = FormData_pg_amop.of(GETSTRUCT(op_tuple));
        const amroutine: IndexAmRoutine = GetIndexAmRoutineByAmId(op_form.amopmethod, false);
        let cmptype: CompareType = 0;
        // must be ordering index
        if (!amroutine.amcanorder) {
          continue;
        }
        // Get the operator's comparison type
        cmptype = IndexAmTranslateStrategy(op_form.amopstrategy & 0xffff, op_form.amopmethod, op_form.amopfamily, true);
        // Only consider negators that are =
        if (cmptype !== COMPARE_EQ) {
          continue;
        }
        // OK, report it as COMPARE_NE
        thisresult = new OpIndexInterpretation();
        thisresult.opfamily_id = op_form.amopfamily;
        thisresult.cmptype = COMPARE_NE;
        thisresult.oplefttype = op_form.amoplefttype;
        thisresult.oprighttype = op_form.amoprighttype;
        result = lappend(result, thisresult);
      }
      ReleaseCatCacheList(catlist);
    }
  }
  return result;
}

/**
 * equality_ops_are_compatible
 *   Return true if the two given operators have compatible equality
 *   semantics.
 *
 * This is trivially true if they are the same operator.  Otherwise,
 * we look to see if they both belong to an opfamily that guarantees
 * compatible semantics for equality.  Either finding allows us to assume
 * that they have compatible notions of equality.
 *
 * The typical use is to compare two equality operators (for instance the
 * cross-type operators int24eq vs int4eq), but the test is meaningful for
 * any pair of operators in a btree/hash opfamily.  Btree marks its
 * opfamilies as amconsistentequality, which guarantees that every member
 * of the family (=, <, <=, >, >=) agrees on the equivalence relation
 * defined by the family's "=".  So a non-equality operator and an
 * equality operator from the same opfamily are also "compatible" in this
 * sense.
 */
export function equality_ops_are_compatible(opno1: Oid, opno2: Oid): boolean {
  let result: boolean = false;
  let catlist: CatCList = null;
  let i: number = 0;
  // Easy if they're the same operator
  if (opno1 === opno2) {
    return true;
  }
  // We search through all the pg_amop entries for opno1.
  catlist = SearchSysCacheList(AMOPOPID, 1, ObjectIdGetDatum(opno1), 0, 0);
  result = false;
  for (i = 0; i < catlist.n_members; i++) {
    const op_tuple: HeapTupleData = catlist.members[i].tuple;
    const op_form: FormData_pg_amop = FormData_pg_amop.of(GETSTRUCT(op_tuple));
    // op_in_opfamily() is cheaper than GetIndexAmRoutineByAmId(), so
    // check it first
    if (op_in_opfamily(opno2, op_form.amopfamily) && GetIndexAmRoutineByAmId(op_form.amopmethod, false).amconsistentequality) {
      result = true;
      break;
    }
  }
  ReleaseCatCacheList(catlist);
  return result;
}

/**
 * comparison_ops_are_compatible
 *   Return true if the two given comparison operators have compatible
 *   semantics.
 *
 * This is trivially true if they are the same operator.  Otherwise, we look
 * to see if they both belong to an opfamily that guarantees compatible
 * semantics for ordering.  (For example, for btree, '<' and '>=' ops match if
 * they belong to the same family.)
 *
 * (This is identical to equality_ops_are_compatible(), except that we check
 * amconsistentordering instead of amconsistentequality.)
 */
export function comparison_ops_are_compatible(opno1: Oid, opno2: Oid): boolean {
  let result: boolean = false;
  let catlist: CatCList = null;
  let i: number = 0;
  // Easy if they're the same operator
  if (opno1 === opno2) {
    return true;
  }
  // We search through all the pg_amop entries for opno1.
  catlist = SearchSysCacheList(AMOPOPID, 1, ObjectIdGetDatum(opno1), 0, 0);
  result = false;
  for (i = 0; i < catlist.n_members; i++) {
    const op_tuple: HeapTupleData = catlist.members[i].tuple;
    const op_form: FormData_pg_amop = FormData_pg_amop.of(GETSTRUCT(op_tuple));
    // op_in_opfamily() is cheaper than GetIndexAmRoutineByAmId(), so
    // check it first
    if (op_in_opfamily(opno2, op_form.amopfamily) && GetIndexAmRoutineByAmId(op_form.amopmethod, false).amconsistentordering) {
      result = true;
      break;
    }
  }
  ReleaseCatCacheList(catlist);
  return result;
}

/**
 * collations_agree_on_equality
 *   Return true if the two collations have equivalent notions of equality,
 *   so that a uniqueness or equality proof established under one side
 *   carries over to a comparison performed under the other side.
 *
 * Note: this is equality compatibility only.  Do NOT use this to reason
 * about ordering.
 *
 * An InvalidOid on either side denotes the absence of a collation -- that
 * side's operation is not collation-sensitive (e.g. a non-collatable column
 * type).  Absence of a collation cannot conflict with the other side's
 * collation, so we treat such pairs as agreeing on equality.  This generalizes
 * the asymmetric treatment in IndexCollMatchesExprColl().
 *
 * Otherwise the collations have equivalent equality if they match, or if both
 * are deterministic: by definition a deterministic collation treats two
 * strings as equal iff they are byte-wise equal (see CREATE COLLATION), so any
 * two deterministic collations share the same equality relation.  A mismatch
 * involving a nondeterministic collation, however, may mean the two equality
 * relations disagree, and the proof is unsound.
 */
export function collations_agree_on_equality(coll1: Oid, coll2: Oid): boolean {
  if (coll1 === 0 || coll2 === 0) {
    return true;
  }
  if (coll1 === coll2) {
    return true;
  }
  if (!get_collation_isdeterministic(coll1) || !get_collation_isdeterministic(coll2)) {
    return false;
  }
  return true;
}

/**
 * op_is_safe_index_member
 *   Check if the operator is a member of a B-tree or Hash operator family.
 *
 * Membership in such an opfamily has several useful implications: the operator
 * returns non-null for non-null inputs (i.e. "null-safety", required so that
 * the operator doesn't break index integrity), and it agrees with other
 * members of the same opfamily on equality semantics.  Callers use this check
 * as a proxy for any of those properties.
 */
export function op_is_safe_index_member(opno: Oid): boolean {
  let result: boolean = false;
  let catlist: CatCList = null;
  let i: number = 0;
  // Search pg_amop to see if the target operator is registered for any
  // btree or hash opfamily.
  catlist = SearchSysCacheList(AMOPOPID, 1, ObjectIdGetDatum(opno), 0, 0);
  for (i = 0; i < catlist.n_members; i++) {
    const tuple: HeapTupleData = catlist.members[i].tuple;
    const aform: FormData_pg_amop = FormData_pg_amop.of(GETSTRUCT(tuple));
    // Check if the AM is B-tree or Hash
    if (aform.amopmethod === BTREE_AM_OID || aform.amopmethod === HASH_AM_OID) {
      result = true;
      break;
    }
  }
  ReleaseCatCacheList(catlist);
  return result;
}

// ---------- AMPROC CACHES ----------

/**
 * get_opfamily_proc
 *   Get the OID of the specified support function
 *   for the specified opfamily and datatypes.
 *
 * Returns InvalidOid if there is no pg_amproc entry for the given keys.
 */
export function get_opfamily_proc(opfamily: Oid, lefttype: Oid, righttype: Oid, procnum: number): Oid {
  let tp: HeapTupleData = null;
  let amproc_tup: FormData_pg_amproc = null;
  let result: RegProcedure = 0;
  tp = SearchSysCache4(AMPROCNUM, ObjectIdGetDatum(opfamily), ObjectIdGetDatum(lefttype), ObjectIdGetDatum(righttype), Int16GetDatum(procnum));
  if (tp === null) {
    return InvalidOid;
  }
  amproc_tup = FormData_pg_amproc.of(GETSTRUCT(tp));
  result = amproc_tup.amproc;
  ReleaseSysCache(tp);
  return result;
}

// ---------- ATTRIBUTE CACHES ----------

/**
 * get_attname
 *   Given the relation id and the attribute number, return the "attname"
 *   field from the attribute relation as a palloc'ed string.
 *
 * If no such attribute exists and missing_ok is true, NULL is returned;
 * otherwise a not-intended-for-user-consumption error is thrown.
 */
export function get_attname(relid: Oid, attnum: AttrNumber, missing_ok: boolean): Ptr {
  let tp: HeapTupleData = null;
  tp = SearchSysCache2(ATTNUM, ObjectIdGetDatum(relid), Int16GetDatum(attnum));
  if (tp !== null) {
    const att_tup: FormData_pg_attribute = FormData_pg_attribute.of(GETSTRUCT(tp));
    let result: Ptr = null;
    result = pstrdup(att_tup.attname.data);
    ReleaseSysCache(tp);
    return result;
  }
  if (!missing_ok) {
    throw elog(21, $c, 1068, 'get_attname')("cache lookup failed for attribute %d of relation %u", attnum, relid);
  }
  return null;
}

/**
 * get_attnum
 *
 *   Given the relation id and the attribute name,
 *   return the "attnum" field from the attribute relation.
 *
 *   Returns InvalidAttrNumber if the attr doesn't exist (or is dropped).
 */
export function get_attnum(relid: Oid, attname: Ptr): AttrNumber {
  let tp: HeapTupleData = null;
  tp = SearchSysCacheAttName(relid, attname);
  if (tp !== null) {
    const att_tup: FormData_pg_attribute = FormData_pg_attribute.of(GETSTRUCT(tp));
    let result: AttrNumber = 0;
    result = att_tup.attnum;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidAttrNumber;
  }
}

/**
 * get_attgenerated
 *
 *   Given the relation id and the attribute number,
 *   return the "attgenerated" field from the attribute relation.
 *
 *   Errors if not found.
 *
 *   Since not generated is represented by '\0', this can also be used as a
 *   Boolean test.
 */
export function get_attgenerated(relid: Oid, attnum: AttrNumber): number {
  let tp: HeapTupleData = null;
  let att_tup: FormData_pg_attribute = null;
  let result: number = 0;
  tp = SearchSysCache2(ATTNUM, ObjectIdGetDatum(relid), Int16GetDatum(attnum));
  if (tp === null) {
    throw elog(21, $c, 1122, 'get_attgenerated')("cache lookup failed for attribute %d of relation %u", attnum, relid);
  }
  att_tup = FormData_pg_attribute.of(GETSTRUCT(tp));
  result = att_tup.attgenerated;
  ReleaseSysCache(tp);
  return result;
}

/**
 * get_atttype
 *
 *   Given the relation OID and the attribute number with the relation,
 *   return the attribute type OID.
 */
export function get_atttype(relid: Oid, attnum: AttrNumber): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache2(ATTNUM, ObjectIdGetDatum(relid), Int16GetDatum(attnum));
  if (tp !== null) {
    const att_tup: FormData_pg_attribute = FormData_pg_attribute.of(GETSTRUCT(tp));
    let result: Oid = 0;
    result = att_tup.atttypid;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * get_atttypetypmodcoll
 *
 *   A three-fer: given the relation id and the attribute number,
 *   fetch atttypid, atttypmod, and attcollation in a single cache lookup.
 *
 * Unlike the otherwise-similar get_atttype, this routine
 * raises an error if it can't obtain the information.
 */
export function get_atttypetypmodcoll(relid: Oid, attnum: AttrNumber, typid: Arr<Oid>, typmod: Arr<number>, collid: Arr<Oid>): void {
  let tp: HeapTupleData = null;
  let att_tup: FormData_pg_attribute = null;
  tp = SearchSysCache2(ATTNUM, ObjectIdGetDatum(relid), Int16GetDatum(attnum));
  if (tp === null) {
    throw elog(21, $c, 1177, 'get_atttypetypmodcoll')("cache lookup failed for attribute %d of relation %u", attnum, relid);
  }
  att_tup = FormData_pg_attribute.of(GETSTRUCT(tp));
  typid[0] = att_tup.atttypid;
  typmod[0] = att_tup.atttypmod;
  collid[0] = att_tup.attcollation;
  ReleaseSysCache(tp);
}

/**
 * get_attoptions
 *
 *   Given the relation id and the attribute number,
 *   return the attribute options text[] datum, if any.
 */
export function get_attoptions(relid: Oid, attnum: number): Datum {
  let tuple: HeapTupleData = null;
  let attopts: Datum = 0;
  let result: Datum = 0;
  const isnull = [false];
  tuple = SearchSysCache2(ATTNUM, ObjectIdGetDatum(relid), Int16GetDatum(attnum));
  if (tuple === null) {
    throw elog(21, $c, 1206, 'get_attoptions')("cache lookup failed for attribute %d of relation %u", attnum, relid);
  }
  attopts = SysCacheGetAttr(ATTNAME, tuple, Anum_pg_attribute_attoptions, isnull);
  if (isnull[0]) {
    result = 0;
  } else {
    result = datumCopy(attopts, false, -1); // text[]
  }
  ReleaseSysCache(tuple);
  return result;
}

// ---------- PG_CAST CACHE ----------

/**
 * get_cast_oid - given two type OIDs, look up a cast OID
 *
 * If missing_ok is false, throw an error if the cast is not found.  If
 * true, just return InvalidOid.
 */
export function get_cast_oid(sourcetypeid: Oid, targettypeid: Oid, missing_ok: boolean): Oid {
  let oid: Oid = 0;
  oid = GetSysCacheOid(CASTSOURCETARGET, 1, ObjectIdGetDatum(sourcetypeid), ObjectIdGetDatum(targettypeid), 0, 0);
  if (oid === 0 && !missing_ok) {
    throw ereport(21, $c, 1239, 'get_cast_oid')(errcode(67137668), errmsg("cast from type %s to type %s does not exist", format_type_be(sourcetypeid), format_type_be(targettypeid)));
  }
  return oid;
}

// ---------- COLLATION CACHE ----------

/**
 * get_collation_name
 *   Returns the name of a given pg_collation entry.
 *
 * Returns a palloc'd copy of the string, or NULL if no such collation.
 *
 * NOTE: since collation name is not unique, be wary of code that uses this
 * for anything except preparing error messages.
 */
export function get_collation_name(colloid: Oid): Ptr {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(COLLOID, ObjectIdGetDatum(colloid));
  if (tp !== null) {
    const colltup: FormData_pg_collation = FormData_pg_collation.of(GETSTRUCT(tp));
    let result: Ptr = null;
    result = pstrdup(colltup.collname.data);
    ReleaseSysCache(tp);
    return result;
  } else {
    return null;
  }
}

export function get_collation_isdeterministic(colloid: Oid): boolean {
  let tp: HeapTupleData = null;
  let colltup: FormData_pg_collation = null;
  let result: boolean = false;
  tp = SearchSysCache1(COLLOID, ObjectIdGetDatum(colloid));
  if (tp === null) {
    throw elog(21, $c, 1286, 'get_collation_isdeterministic')("cache lookup failed for collation %u", colloid);
  }
  colltup = FormData_pg_collation.of(GETSTRUCT(tp));
  result = colltup.collisdeterministic;
  ReleaseSysCache(tp);
  return result;
}

// ---------- CONSTRAINT CACHE ----------

/**
 * get_constraint_name
 *   Returns the name of a given pg_constraint entry.
 *
 * Returns a palloc'd copy of the string, or NULL if no such constraint.
 *
 * NOTE: since constraint name is not unique, be wary of code that uses this
 * for anything except preparing error messages.
 */
export function get_constraint_name(conoid: Oid): Ptr {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(CONSTROID, ObjectIdGetDatum(conoid));
  if (tp !== null) {
    const contup: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tp));
    let result: Ptr = null;
    result = pstrdup(contup.conname.data);
    ReleaseSysCache(tp);
    return result;
  } else {
    return null;
  }
}

/**
 * get_constraint_index
 *   Given the OID of a unique, primary-key, or exclusion constraint,
 *   return the OID of the underlying index.
 *
 * Returns InvalidOid if the constraint could not be found or is of
 * the wrong type.
 *
 * The intent of this function is to return the index "owned" by the
 * specified constraint.  Therefore we must check contype, since some
 * pg_constraint entries (e.g. for foreign-key constraints) store the
 * OID of an index that is referenced but not owned by the constraint.
 */
export function get_constraint_index(conoid: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(CONSTROID, ObjectIdGetDatum(conoid));
  if (tp !== null) {
    const contup: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tp));
    let result: Oid = 0;
    if (contup.contype === CONSTRAINT_UNIQUE || contup.contype === CONSTRAINT_PRIMARY || contup.contype === CONSTRAINT_EXCLUSION) {
      result = contup.conindid;
    } else {
      result = InvalidOid;
    }
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * get_constraint_type
 *   Return the pg_constraint.contype value for the given constraint.
 *
 * No frills.
 */
export function get_constraint_type(conoid: Oid): number {
  let tp: HeapTupleData = null;
  let contype: number = 0;
  tp = SearchSysCache1(CONSTROID, ObjectIdGetDatum(conoid));
  if (tp === null) {
    throw elog(21, $c, 1374, 'get_constraint_type')("cache lookup failed for constraint %u", conoid);
  }
  contype = FormData_pg_constraint.of(GETSTRUCT(tp)).contype;
  ReleaseSysCache(tp);
  return contype;
}

// ---------- DATABASE CACHE ----------

/**
 * get_database_name - given a database OID, look up the name
 *
 * Returns a palloc'd string, or NULL if no such database.
 */
export function get_database_name(dbid: Oid): Ptr {
  let dbtuple: HeapTupleData = null;
  let result: Ptr = null;
  dbtuple = SearchSysCache1(DATABASEOID, ObjectIdGetDatum(dbid));
  if (dbtuple !== null) {
    result = pstrdup(FormData_pg_database.of(GETSTRUCT(dbtuple)).datname.data);
    ReleaseSysCache(dbtuple);
  } else {
    result = null;
  }
  return result;
}

/** ---------- LANGUAGE CACHE ---------- */
export function get_language_name(langoid: Oid, missing_ok: boolean): Ptr {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(LANGOID, ObjectIdGetDatum(langoid));
  if (tp !== null) {
    const lantup: FormData_pg_language = FormData_pg_language.of(GETSTRUCT(tp));
    let result: Ptr = null;
    result = pstrdup(lantup.lanname.data);
    ReleaseSysCache(tp);
    return result;
  }
  if (!missing_ok) {
    throw elog(21, $c, 1427, 'get_language_name')("cache lookup failed for language %u", langoid);
  }
  return null;
}

// ---------- OPCLASS CACHE ----------

/**
 * get_opclass_family
 *
 *   Returns the OID of the operator family the opclass belongs to.
 */
export function get_opclass_family(opclass: Oid): Oid {
  let tp: HeapTupleData = null;
  let cla_tup: FormData_pg_opclass = null;
  let result: Oid = 0;
  tp = SearchSysCache1(CLAOID, ObjectIdGetDatum(opclass));
  if (tp === null) {
    throw elog(21, $c, 1448, 'get_opclass_family')("cache lookup failed for opclass %u", opclass);
  }
  cla_tup = FormData_pg_opclass.of(GETSTRUCT(tp));
  result = cla_tup.opcfamily;
  ReleaseSysCache(tp);
  return result;
}

/**
 * get_opclass_input_type
 *
 *   Returns the OID of the datatype the opclass indexes.
 */
export function get_opclass_input_type(opclass: Oid): Oid {
  let tp: HeapTupleData = null;
  let cla_tup: FormData_pg_opclass = null;
  let result: Oid = 0;
  tp = SearchSysCache1(CLAOID, ObjectIdGetDatum(opclass));
  if (tp === null) {
    throw elog(21, $c, 1470, 'get_opclass_input_type')("cache lookup failed for opclass %u", opclass);
  }
  cla_tup = FormData_pg_opclass.of(GETSTRUCT(tp));
  result = cla_tup.opcintype;
  ReleaseSysCache(tp);
  return result;
}

/**
 * get_opclass_opfamily_and_input_type
 *
 *   Returns the OID of the operator family the opclass belongs to,
 *       the OID of the datatype the opclass indexes
 */
export function get_opclass_opfamily_and_input_type(opclass: Oid, opfamily: Arr<Oid>, opcintype: Arr<Oid>): boolean {
  let tp: HeapTupleData = null;
  let cla_tup: FormData_pg_opclass = null;
  tp = SearchSysCache1(CLAOID, ObjectIdGetDatum(opclass));
  if (tp === null) {
    return false;
  }
  cla_tup = FormData_pg_opclass.of(GETSTRUCT(tp));
  opfamily[0] = cla_tup.opcfamily;
  opcintype[0] = cla_tup.opcintype;
  ReleaseSysCache(tp);
  return true;
}

/**
 * get_opclass_method
 *
 *   Returns the OID of the index access method the opclass belongs to.
 */
export function get_opclass_method(opclass: Oid): Oid {
  let tp: HeapTupleData = null;
  let cla_tup: FormData_pg_opclass = null;
  let result: Oid = 0;
  tp = SearchSysCache1(CLAOID, ObjectIdGetDatum(opclass));
  if (tp === null) {
    throw elog(21, $c, 1518, 'get_opclass_method')("cache lookup failed for opclass %u", opclass);
  }
  cla_tup = FormData_pg_opclass.of(GETSTRUCT(tp));
  result = cla_tup.opcmethod;
  ReleaseSysCache(tp);
  return result;
}

// ---------- OPFAMILY CACHE ----------

/**
 * get_opfamily_method
 *
 *   Returns the OID of the index access method the opfamily is for.
 */
export function get_opfamily_method(opfid: Oid): Oid {
  let tp: HeapTupleData = null;
  let opfform: FormData_pg_opfamily = null;
  let result: Oid = 0;
  tp = SearchSysCache1(OPFAMILYOID, ObjectIdGetDatum(opfid));
  if (tp === null) {
    throw elog(21, $c, 1542, 'get_opfamily_method')("cache lookup failed for operator family %u", opfid);
  }
  opfform = FormData_pg_opfamily.of(GETSTRUCT(tp));
  result = opfform.opfmethod;
  ReleaseSysCache(tp);
  return result;
}

export function get_opfamily_name(opfid: Oid, missing_ok: boolean): Ptr {
  let tup: HeapTupleData = null;
  let opfname: Ptr = null;
  let opfform: FormData_pg_opfamily = null;
  tup = SearchSysCache1(OPFAMILYOID, ObjectIdGetDatum(opfid));
  if (tup === null) {
    if (!missing_ok) {
      throw elog(21, $c, 1562, 'get_opfamily_name')("cache lookup failed for operator family %u", opfid);
    }
    return null;
  }
  opfform = FormData_pg_opfamily.of(GETSTRUCT(tup));
  opfname = pstrdup(opfform.opfname.data);
  ReleaseSysCache(tup);
  return opfname;
}

// ---------- OPERATOR CACHE ----------

/**
 * get_opcode
 *
 *   Returns the regproc id of the routine used to implement an
 *   operator given the operator oid.
 */
export function get_opcode(opno: Oid): RegProcedure {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(OPEROID, ObjectIdGetDatum(opno));
  if (tp !== null) {
    const optup: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(tp));
    let result: RegProcedure = 0;
    result = optup.oprcode;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * get_opname
 *   returns the name of the operator with the given opno
 *
 * Note: returns a palloc'd copy of the string, or NULL if no such operator.
 */
export function get_opname(opno: Oid): Ptr {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(OPEROID, ObjectIdGetDatum(opno));
  if (tp !== null) {
    const optup: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(tp));
    let result: Ptr = null;
    result = pstrdup(optup.oprname.data);
    ReleaseSysCache(tp);
    return result;
  } else {
    return null;
  }
}

/**
 * get_op_rettype
 *   Given operator oid, return the operator's result type.
 */
export function get_op_rettype(opno: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(OPEROID, ObjectIdGetDatum(opno));
  if (tp !== null) {
    const optup: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(tp));
    let result: Oid = 0;
    result = optup.oprresult;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * op_input_types
 *
 *   Returns the left and right input datatypes for an operator
 *   (InvalidOid if not relevant).
 */
export function op_input_types(opno: Oid, lefttype: Arr<Oid>, righttype: Arr<Oid>): void {
  let tp: HeapTupleData = null;
  let optup: FormData_pg_operator = null;
  tp = SearchSysCache1(OPEROID, ObjectIdGetDatum(opno));
  if (tp === null) { // shouldn't happen
    throw elog(21, $c, 1663, 'op_input_types')("cache lookup failed for operator %u", opno);
  }
  optup = FormData_pg_operator.of(GETSTRUCT(tp));
  lefttype[0] = optup.oprleft;
  righttype[0] = optup.oprright;
  ReleaseSysCache(tp);
}

/**
 * op_mergejoinable
 *
 * Returns true if the operator is potentially mergejoinable.  (The planner
 * will fail to find any mergejoin plans unless there are suitable btree
 * opfamily entries for this operator and associated sortops.  The pg_operator
 * flag is just a hint to tell the planner whether to bother looking.)
 *
 * In some cases (currently only array_eq and record_eq), mergejoinability
 * depends on the specific input data type the operator is invoked for, so
 * that must be passed as well. We currently assume that only one input's type
 * is needed to check this --- by convention, pass the left input's data type.
 */
export function op_mergejoinable(opno: Oid, inputtype: Oid): boolean {
  let result: boolean = false;
  let tp: HeapTupleData = null;
  let typentry: TypeCacheEntry = null;
  // For array_eq or record_eq, we can sort if the element or field types
  // are all sortable.  We could implement all the checks for that here, but
  // the typcache already does that and caches the results too, so let's
  // rely on the typcache.  We do not need similar special cases for ranges
  // or multiranges, because their subtypes are required to be sortable.
  if (opno === ARRAY_EQ_OP) {
    typentry = lookup_type_cache(inputtype, TYPECACHE_CMP_PROC);
    if (typentry.cmp_proc === F_BTARRAYCMP) {
      result = true;
    }
  } else if (opno === RECORD_EQ_OP) {
    typentry = lookup_type_cache(inputtype, TYPECACHE_CMP_PROC);
    if (typentry.cmp_proc === F_BTRECORDCMP) {
      result = true;
    }
  } else {
    // For all other operators, rely on pg_operator.oprcanmerge
    tp = SearchSysCache1(OPEROID, ObjectIdGetDatum(opno));
    if (tp !== null) {
      const optup: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(tp));
      result = optup.oprcanmerge;
      ReleaseSysCache(tp);
    }
  }
  return result;
}

/**
 * op_hashjoinable
 *
 * Returns true if the operator is hashjoinable.  (There must be a suitable
 * hash opfamily entry for this operator if it is so marked.)
 *
 * In some cases (currently array_eq, record_eq, range_eq, multirange_eq),
 * hashjoinability depends on the specific input data type the operator is
 * invoked for, so that must be passed as well.  We currently assume that only
 * one input's type is needed to check this --- by convention, pass the left
 * input's data type.
 */
export function op_hashjoinable(opno: Oid, inputtype: Oid): boolean {
  let result: boolean = false;
  let tp: HeapTupleData = null;
  let typentry: TypeCacheEntry = null;
  // As in op_mergejoinable, let the typcache handle the hard cases
  if (opno === ARRAY_EQ_OP) {
    typentry = lookup_type_cache(inputtype, TYPECACHE_HASH_PROC);
    if (typentry.hash_proc === F_HASH_ARRAY) {
      result = true;
    }
  } else if (opno === RECORD_EQ_OP) {
    typentry = lookup_type_cache(inputtype, TYPECACHE_HASH_PROC);
    if (typentry.hash_proc === F_HASH_RECORD) {
      result = true;
    }
  } else if (opno === RANGE_EQ_OP) {
    typentry = lookup_type_cache(inputtype, TYPECACHE_HASH_PROC);
    if (typentry.hash_proc === F_HASH_RANGE) {
      result = true;
    }
  } else if (opno === MULTIRANGE_EQ_OP) {
    typentry = lookup_type_cache(inputtype, TYPECACHE_HASH_PROC);
    if (typentry.hash_proc === F_HASH_MULTIRANGE) {
      result = true;
    }
  } else {
    // For all other operators, rely on pg_operator.oprcanhash
    tp = SearchSysCache1(OPEROID, ObjectIdGetDatum(opno));
    if (tp !== null) {
      const optup: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(tp));
      result = optup.oprcanhash;
      ReleaseSysCache(tp);
    }
  }
  return result;
}

/**
 * op_strict
 *
 * Get the proisstrict flag for the operator's underlying function.
 */
export function op_strict(opno: Oid): boolean {
  const funcid: RegProcedure = get_opcode(opno);
  if (funcid === InvalidOid) {
    throw elog(21, $c, 1794, 'op_strict')("operator %u does not exist", opno);
  }
  return func_strict(funcid);
}

/**
 * op_volatile
 *
 * Get the provolatile flag for the operator's underlying function.
 */
export function op_volatile(opno: Oid): number {
  const funcid: RegProcedure = get_opcode(opno);
  if (funcid === InvalidOid) {
    throw elog(21, $c, 1810, 'op_volatile')("operator %u does not exist", opno);
  }
  return func_volatile(funcid);
}

/**
 * get_commutator
 *
 *   Returns the corresponding commutator of an operator.
 */
export function get_commutator(opno: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(OPEROID, ObjectIdGetDatum(opno));
  if (tp !== null) {
    const optup: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(tp));
    let result: Oid = 0;
    result = optup.oprcom;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * get_negator
 *
 *   Returns the corresponding negator of an operator.
 */
export function get_negator(opno: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(OPEROID, ObjectIdGetDatum(opno));
  if (tp !== null) {
    const optup: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(tp));
    let result: Oid = 0;
    result = optup.oprnegate;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * get_oprrest
 *
 *   Returns procedure id for computing selectivity of an operator.
 */
export function get_oprrest(opno: Oid): RegProcedure {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(OPEROID, ObjectIdGetDatum(opno));
  if (tp !== null) {
    const optup: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(tp));
    let result: RegProcedure = 0;
    result = optup.oprrest;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * get_oprjoin
 *
 *   Returns procedure id for computing selectivity of a join.
 */
export function get_oprjoin(opno: Oid): RegProcedure {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(OPEROID, ObjectIdGetDatum(opno));
  if (tp !== null) {
    const optup: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(tp));
    let result: RegProcedure = 0;
    result = optup.oprjoin;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

// ---------- FUNCTION CACHE ----------

/**
 * get_func_name
 *   returns the name of the function with the given funcid
 *
 * Note: returns a palloc'd copy of the string, or NULL if no such function.
 */
export function get_func_name(funcid: Oid): Ptr {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (tp !== null) {
    const functup: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(tp));
    let result: Ptr = null;
    result = pstrdup(functup.proname.data);
    ReleaseSysCache(tp);
    return result;
  } else {
    return null;
  }
}

/**
 * get_func_namespace
 *
 *   Returns the pg_namespace OID associated with a given function.
 */
export function get_func_namespace(funcid: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (tp !== null) {
    const functup: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(tp));
    let result: Oid = 0;
    result = functup.pronamespace;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * get_func_rettype
 *   Given procedure id, return the function's result type.
 */
export function get_func_rettype(funcid: Oid): Oid {
  let tp: HeapTupleData = null;
  let result: Oid = 0;
  tp = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (tp === null) {
    throw elog(21, $c, 1974, 'get_func_rettype')("cache lookup failed for function %u", funcid);
  }
  result = FormData_pg_proc.of(GETSTRUCT(tp)).prorettype;
  ReleaseSysCache(tp);
  return result;
}

/**
 * get_func_nargs
 *   Given procedure id, return the number of arguments.
 */
export function get_func_nargs(funcid: Oid): number {
  let tp: HeapTupleData = null;
  let result: number = 0;
  tp = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (tp === null) {
    throw elog(21, $c, 1993, 'get_func_nargs')("cache lookup failed for function %u", funcid);
  }
  result = FormData_pg_proc.of(GETSTRUCT(tp)).pronargs;
  ReleaseSysCache(tp);
  return result;
}

/**
 * get_func_signature
 *   Given procedure id, return the function's argument and result types.
 *   (The return value is the result type.)
 *
 * The arguments are returned as a palloc'd array.
 */
export function get_func_signature(funcid: Oid, argtypes: Arr<Arr<Oid>>, nargs: Arr<number>): Oid {
  let tp: HeapTupleData = null;
  let procstruct: FormData_pg_proc = null;
  let result: Oid = 0;
  tp = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (tp === null) {
    throw elog(21, $c, 2016, 'get_func_signature')("cache lookup failed for function %u", funcid);
  }
  procstruct = FormData_pg_proc.of(GETSTRUCT(tp));
  result = procstruct.prorettype;
  nargs[0] = procstruct.pronargs;
  argtypes[0] = numbers(Uint32Array, nargs[0]);
  copyNumbers(argtypes[0], 0, procstruct.proargtypes.values, 0, "u32", nargs[0] * 4);
  ReleaseSysCache(tp);
  return result;
}

/**
 * get_func_variadictype
 *   Given procedure id, return the function's provariadic field.
 */
export function get_func_variadictype(funcid: Oid): Oid {
  let tp: HeapTupleData = null;
  let result: Oid = 0;
  tp = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (tp === null) {
    throw elog(21, $c, 2042, 'get_func_variadictype')("cache lookup failed for function %u", funcid);
  }
  result = FormData_pg_proc.of(GETSTRUCT(tp)).provariadic;
  ReleaseSysCache(tp);
  return result;
}

/**
 * get_func_retset
 *   Given procedure id, return the function's proretset flag.
 */
export function get_func_retset(funcid: Oid): boolean {
  let tp: HeapTupleData = null;
  let result: boolean = false;
  tp = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (tp === null) {
    throw elog(21, $c, 2061, 'get_func_retset')("cache lookup failed for function %u", funcid);
  }
  result = FormData_pg_proc.of(GETSTRUCT(tp)).proretset;
  ReleaseSysCache(tp);
  return result;
}

/**
 * func_strict
 *   Given procedure id, return the function's proisstrict flag.
 */
export function func_strict(funcid: Oid): boolean {
  let tp: HeapTupleData = null;
  let result: boolean = false;
  tp = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (tp === null) {
    throw elog(21, $c, 2080, 'func_strict')("cache lookup failed for function %u", funcid);
  }
  result = FormData_pg_proc.of(GETSTRUCT(tp)).proisstrict;
  ReleaseSysCache(tp);
  return result;
}

/**
 * func_volatile
 *   Given procedure id, return the function's provolatile flag.
 */
export function func_volatile(funcid: Oid): number {
  let tp: HeapTupleData = null;
  let result: number = 0;
  tp = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (tp === null) {
    throw elog(21, $c, 2099, 'func_volatile')("cache lookup failed for function %u", funcid);
  }
  result = FormData_pg_proc.of(GETSTRUCT(tp)).provolatile;
  ReleaseSysCache(tp);
  return result;
}

/**
 * func_parallel
 *   Given procedure id, return the function's proparallel flag.
 */
export function func_parallel(funcid: Oid): number {
  let tp: HeapTupleData = null;
  let result: number = 0;
  tp = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (tp === null) {
    throw elog(21, $c, 2118, 'func_parallel')("cache lookup failed for function %u", funcid);
  }
  result = FormData_pg_proc.of(GETSTRUCT(tp)).proparallel;
  ReleaseSysCache(tp);
  return result;
}

/**
 * get_func_prokind
 *    Given procedure id, return the routine kind.
 */
export function get_func_prokind(funcid: Oid): number {
  let tp: HeapTupleData = null;
  let result: number = 0;
  tp = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (tp === null) {
    throw elog(21, $c, 2137, 'get_func_prokind')("cache lookup failed for function %u", funcid);
  }
  result = FormData_pg_proc.of(GETSTRUCT(tp)).prokind;
  ReleaseSysCache(tp);
  return result;
}

/**
 * get_func_leakproof
 *    Given procedure id, return the function's leakproof field.
 */
export function get_func_leakproof(funcid: Oid): boolean {
  let tp: HeapTupleData = null;
  let result: boolean = false;
  tp = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (tp === null) {
    throw elog(21, $c, 2156, 'get_func_leakproof')("cache lookup failed for function %u", funcid);
  }
  result = FormData_pg_proc.of(GETSTRUCT(tp)).proleakproof;
  ReleaseSysCache(tp);
  return result;
}

/**
 * get_func_support
 *
 *   Returns the support function OID associated with a given function,
 *   or InvalidOid if there is none.
 */
export function get_func_support(funcid: Oid): RegProcedure {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (tp !== null) {
    const functup: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(tp));
    let result: RegProcedure = 0;
    result = functup.prosupport;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

// ---------- RELATION CACHE ----------

/**
 * get_relname_relid
 *   Given name and namespace of a relation, look up the OID.
 *
 * Returns InvalidOid if there is no such relation.
 */
export function get_relname_relid(relname: Ptr, relnamespace: Oid): Oid {
  return GetSysCacheOid(RELNAMENSP, 1, relname ?? 0, ObjectIdGetDatum(relnamespace), 0, 0);
}

/**
 * get_rel_name
 *   Returns the name of a given relation.
 *
 * Returns a palloc'd copy of the string, or NULL if no such relation.
 *
 * NOTE: since relation name is not unique, be wary of code that uses this
 * for anything except preparing error messages.
 */
export function get_rel_name(relid: Oid): Ptr {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tp !== null) {
    const reltup: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(tp));
    let result: Ptr = null;
    result = pstrdup(reltup.relname.data);
    ReleaseSysCache(tp);
    return result;
  } else {
    return null;
  }
}

/**
 * get_rel_namespace
 *
 *   Returns the pg_namespace OID associated with a given relation.
 */
export function get_rel_namespace(relid: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tp !== null) {
    const reltup: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(tp));
    let result: Oid = 0;
    result = reltup.relnamespace;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * get_rel_type_id
 *
 *   Returns the pg_type OID associated with a given relation.
 *
 * Note: not all pg_class entries have associated pg_type OIDs; so be
 * careful to check for InvalidOid result.
 */
export function get_rel_type_id(relid: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tp !== null) {
    const reltup: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(tp));
    let result: Oid = 0;
    result = reltup.reltype;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * get_rel_relkind
 *
 *   Returns the relkind associated with a given relation.
 */
export function get_rel_relkind(relid: Oid): number {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tp !== null) {
    const reltup: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(tp));
    let result: number = 0;
    result = reltup.relkind;
    ReleaseSysCache(tp);
    return result;
  } else {
    return 0 /* \x0 */;
  }
}

/**
 * get_rel_relispartition
 *
 *   Returns the relispartition flag associated with a given relation.
 */
export function get_rel_relispartition(relid: Oid): boolean {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tp !== null) {
    const reltup: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(tp));
    let result: boolean = false;
    result = reltup.relispartition;
    ReleaseSysCache(tp);
    return result;
  } else {
    return false;
  }
}

/**
 * get_rel_tablespace
 *
 *   Returns the pg_tablespace OID associated with a given relation.
 *
 * Note: InvalidOid might mean either that we couldn't find the relation,
 * or that it is in the database's default tablespace.
 */
export function get_rel_tablespace(relid: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tp !== null) {
    const reltup: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(tp));
    let result: Oid = 0;
    result = reltup.reltablespace;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * get_rel_persistence
 *
 *   Returns the relpersistence associated with a given relation.
 */
export function get_rel_persistence(relid: Oid): number {
  let tp: HeapTupleData = null;
  let reltup: FormData_pg_class = null;
  let result: number = 0;
  tp = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tp === null) {
    throw elog(21, $c, 2398, 'get_rel_persistence')("cache lookup failed for relation %u", relid);
  }
  reltup = FormData_pg_class.of(GETSTRUCT(tp));
  result = reltup.relpersistence;
  ReleaseSysCache(tp);
  return result;
}

/**
 * get_rel_relam
 *
 *   Returns the relam associated with a given relation.
 */
export function get_rel_relam(relid: Oid): Oid {
  let tp: HeapTupleData = null;
  let reltup: FormData_pg_class = null;
  let result: Oid = 0;
  tp = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tp === null) {
    throw elog(21, $c, 2420, 'get_rel_relam')("cache lookup failed for relation %u", relid);
  }
  reltup = FormData_pg_class.of(GETSTRUCT(tp));
  result = reltup.relam;
  ReleaseSysCache(tp);
  return result;
}

/** ---------- TRANSFORM CACHE ---------- */
export function get_transform_fromsql(typid: Oid, langid: Oid, trftypes: List): Oid {
  let tup: HeapTupleData = null;
  if (!list_member_oid(trftypes, typid)) {
    return InvalidOid;
  }
  tup = SearchSysCache2(TRFTYPELANG, ObjectIdGetDatum(typid), ObjectIdGetDatum(langid));
  if (tup !== null) {
    let funcid: Oid = 0;
    funcid = FormData_pg_transform.of(GETSTRUCT(tup)).trffromsql;
    ReleaseSysCache(tup);
    return funcid;
  } else {
    return InvalidOid;
  }
}

export function get_transform_tosql(typid: Oid, langid: Oid, trftypes: List): Oid {
  let tup: HeapTupleData = null;
  if (!list_member_oid(trftypes, typid)) {
    return InvalidOid;
  }
  tup = SearchSysCache2(TRFTYPELANG, ObjectIdGetDatum(typid), ObjectIdGetDatum(langid));
  if (tup !== null) {
    let funcid: Oid = 0;
    funcid = FormData_pg_transform.of(GETSTRUCT(tup)).trftosql;
    ReleaseSysCache(tup);
    return funcid;
  } else {
    return InvalidOid;
  }
}

// ---------- TYPE CACHE ----------

/**
 * get_typisdefined
 *
 *   Given the type OID, determine whether the type is defined
 *   (if not, it's only a shell).
 */
export function get_typisdefined(typid: Oid): boolean {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (tp !== null) {
    const typtup: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(tp));
    let result: boolean = false;
    result = typtup.typisdefined;
    ReleaseSysCache(tp);
    return result;
  } else {
    return false;
  }
}

/**
 * get_typlen
 *
 *   Given the type OID, return the length of the type.
 */
export function get_typlen(typid: Oid): number {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (tp !== null) {
    const typtup: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(tp));
    let result: number = 0;
    result = typtup.typlen;
    ReleaseSysCache(tp);
    return result;
  } else {
    return 0;
  }
}

/**
 * get_typbyval
 *
 *   Given the type OID, determine whether the type is returned by value or
 *   not.  Returns true if by value, false if by reference.
 */
export function get_typbyval(typid: Oid): boolean {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (tp !== null) {
    const typtup: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(tp));
    let result: boolean = false;
    result = typtup.typbyval;
    ReleaseSysCache(tp);
    return result;
  } else {
    return false;
  }
}

/**
 * get_typlenbyval
 *
 *   A two-fer: given the type OID, return both typlen and typbyval.
 *
 *   Since both pieces of info are needed to know how to copy a Datum,
 *   many places need both.  Might as well get them with one cache lookup
 *   instead of two.  Also, this routine raises an error instead of
 *   returning a bogus value when given a bad type OID.
 */
export function get_typlenbyval(typid: Oid, typlen: Arr<number>, typbyval: Arr<boolean>): void {
  let tp: HeapTupleData = null;
  let typtup: FormData_pg_type = null;
  tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (tp === null) {
    throw elog(21, $c, 2570, 'get_typlenbyval')("cache lookup failed for type %u", typid);
  }
  typtup = FormData_pg_type.of(GETSTRUCT(tp));
  typlen[0] = typtup.typlen;
  typbyval[0] = typtup.typbyval;
  ReleaseSysCache(tp);
}

/**
 * get_typlenbyvalalign
 *
 *   A three-fer: given the type OID, return typlen, typbyval, typalign.
 */
export function get_typlenbyvalalign(typid: Oid, typlen: Arr<number>, typbyval: Arr<boolean>, typalign: Ptr): void {
  let tp: HeapTupleData = null;
  let typtup: FormData_pg_type = null;
  tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (tp === null) {
    throw elog(21, $c, 2591, 'get_typlenbyvalalign')("cache lookup failed for type %u", typid);
  }
  typtup = FormData_pg_type.of(GETSTRUCT(tp));
  typlen[0] = typtup.typlen;
  typbyval[0] = typtup.typbyval;
  typalign.$m.i8[typalign.$o] = typtup.typalign;
  ReleaseSysCache(tp);
}

/**
 * getTypeIOParam
 *   Given a pg_type row, select the type OID to pass to I/O functions
 *
 * Formerly, all I/O functions were passed pg_type.typelem as their second
 * parameter, but we now have a more complex rule about what to pass.
 * This knowledge is intended to be centralized here --- direct references
 * to typelem elsewhere in the code are wrong, if they are associated with
 * I/O calls and not with actual subscripting operations!  (But see
 * bootstrap.c's boot_get_type_io_data() if you need to change this.)
 *
 * As of PostgreSQL 8.1, output functions receive only the value itself
 * and not any auxiliary parameters, so the name of this routine is now
 * a bit of a misnomer ... it should be getTypeInputParam.
 */
export function getTypeIOParam(typeTuple: HeapTupleData): Oid {
  const typeStruct: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(typeTuple));
  // Array types get their typelem as parameter; everybody else gets their
  // own type OID as parameter.
  if (typeStruct.typelem !== 0) {
    return typeStruct.typelem;
  } else {
    return typeStruct.oid;
  }
}

/**
 * get_type_io_data
 *
 *   A six-fer:  given the type OID, return typlen, typbyval, typalign,
 *         typdelim, typioparam, and IO function OID. The IO function
 *         returned is controlled by IOFuncSelector
 */
export function get_type_io_data(typid: Oid, which_func: IOFuncSelector, typlen: Arr<number>, typbyval: Arr<boolean>, typalign: Ptr, typdelim: Ptr, typioparam: Arr<Oid>, func: Arr<Oid>): void {
  let typeTuple: HeapTupleData = null;
  let typeStruct: FormData_pg_type = null;
  // In bootstrap mode, pass it off to bootstrap.c.  This hack allows us to
  // use array_in and array_out during bootstrap.
  if (Mode === BootstrapProcessing) {
    const typinput = [0];
    const typoutput = [0];
    const typcollation = [0];
    boot_get_type_io_data(typid, typlen, typbyval, typalign, typdelim, typioparam, typinput, typoutput, typcollation);
    switch (which_func) {
      case IOFunc_input:
        func[0] = typinput[0];
        break;
      case IOFunc_output:
        func[0] = typoutput[0];
        break;
      default:
        throw elog(21, $c, 2677, 'get_type_io_data')("binary I/O not supported during bootstrap");
        break;
    }
    return;
  }
  typeTuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (typeTuple === null) {
    throw elog(21, $c, 2685, 'get_type_io_data')("cache lookup failed for type %u", typid);
  }
  typeStruct = FormData_pg_type.of(GETSTRUCT(typeTuple));
  typlen[0] = typeStruct.typlen;
  typbyval[0] = typeStruct.typbyval;
  typalign.$m.i8[typalign.$o] = typeStruct.typalign;
  typdelim.$m.i8[typdelim.$o] = typeStruct.typdelim;
  typioparam[0] = getTypeIOParam(typeTuple);
  switch (which_func) {
    case IOFunc_input:
      func[0] = typeStruct.typinput;
      break;
    case IOFunc_output:
      func[0] = typeStruct.typoutput;
      break;
    case IOFunc_receive:
      func[0] = typeStruct.typreceive;
      break;
    case IOFunc_send:
      func[0] = typeStruct.typsend;
      break;
  }
  ReleaseSysCache(typeTuple);
}

export function get_typstorage(typid: Oid): number {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (tp !== null) {
    const typtup: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(tp));
    let result: number = 0;
    result = typtup.typstorage;
    ReleaseSysCache(tp);
    return result;
  } else {
    return TYPSTORAGE_PLAIN;
  }
}

/**
 * get_typdefault
 *   Given a type OID, return the type's default value, if any.
 *
 *   The result is a palloc'd expression node tree, or NULL if there
 *   is no defined default for the datatype.
 *
 * NB: caller should be prepared to coerce result to correct datatype;
 * the returned expression tree might produce something of the wrong type.
 */
export function get_typdefault(typid: Oid): Node {
  let typeTuple: HeapTupleData = null;
  let type: FormData_pg_type = null;
  let datum: Datum = 0;
  const isNull = [false];
  let expr: Node = null;
  typeTuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (typeTuple === null) {
    throw elog(21, $c, 2772, 'get_typdefault')("cache lookup failed for type %u", typid);
  }
  type = FormData_pg_type.of(GETSTRUCT(typeTuple));
  // typdefault and typdefaultbin are potentially null, so don't try to
  // access 'em as struct fields. Must do it the hard way with
  // SysCacheGetAttr.
  datum = SysCacheGetAttr(TYPEOID, typeTuple, Anum_pg_type_typdefaultbin, isNull);
  if (!isNull[0]) {
    // We have an expression default
    expr = stringToNode(text_to_cstring(DatumGetPointer(datum)));
  } else {
    // Perhaps we have a plain literal default
    datum = SysCacheGetAttr(TYPEOID, typeTuple, Anum_pg_type_typdefault, isNull);
    if (!isNull[0]) {
      let strDefaultVal: Ptr = null;
      // Convert text datum to C string
      strDefaultVal = text_to_cstring(DatumGetPointer(datum));
      // Convert C string to a value of the given type
      datum = OidInputFunctionCall(type.typinput, strDefaultVal, getTypeIOParam(typeTuple), -1);
      // Build a Const node containing the value
      expr = makeConst(typid, -1, type.typcollation, type.typlen, datum, false, type.typbyval) as any as Node;
      pfree(strDefaultVal);
    } else {
      // No default
      expr = null;
    }
  }
  ReleaseSysCache(typeTuple);
  return expr;
}

/**
 * getBaseType
 *   If the given type is a domain, return its base type;
 *   otherwise return the type's own OID.
 */
export function getBaseType(typid: Oid): Oid {
  const typmod = [-1];
  return getBaseTypeAndTypmod(typid, typmod);
}

/**
 * getBaseTypeAndTypmod
 *   If the given type is a domain, return its base type and typmod;
 *   otherwise return the type's own OID, and leave *typmod unchanged.
 *
 * Note that the "applied typmod" should be -1 for every domain level
 * above the bottommost; therefore, if the passed-in typid is indeed
 * a domain, *typmod should be -1.
 */
export function getBaseTypeAndTypmod(typid: Oid, typmod: Arr<number>): Oid {
  // none of the types that initdb starts with is a domain
  if (typid < FirstGenbkiObjectId) {
    return typid;
  }
  // We loop to find the bottom base type in a stack of domains.
  for (;;) {
    let tup: HeapTupleData = null;
    let typTup: FormData_pg_type = null;
    tup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
    if (tup === null) {
      throw elog(21, $c, 2864, 'getBaseTypeAndTypmod')("cache lookup failed for type %u", typid);
    }
    typTup = FormData_pg_type.of(GETSTRUCT(tup));
    if (typTup.typtype !== TYPTYPE_DOMAIN) {
      // Not a domain, so done
      ReleaseSysCache(tup);
      break;
    }
    typid = typTup.typbasetype;
    typmod[0] = typTup.typtypmod;
    ReleaseSysCache(tup);
  }
  return typid;
}

/**
 * get_typavgwidth
 *
 *   Given a type OID and a typmod value (pass -1 if typmod is unknown),
 *   estimate the average width of values of the type.  This is used by
 *   the planner, which doesn't require absolutely correct results;
 *   it's OK (and expected) to guess if we don't know for sure.
 */
export function get_typavgwidth(typid: Oid, typmod: number): number {
  const typlen: number = get_typlen(typid);
  let maxwidth: number = 0;
  // Easy if it's a fixed-width type
  if (typlen > 0) {
    return typlen;
  }
  // type_maximum_size knows the encoding of typmod for some datatypes;
  // don't duplicate that knowledge here.
  maxwidth = type_maximum_size(typid, typmod);
  if (maxwidth > 0) {
    // For BPCHAR, the max width is also the only width.  Otherwise we
    // need to guess about the typical data width given the max. A sliding
    // scale for percentage of max width seems reasonable.
    if (typid === BPCHAROID) {
      return maxwidth;
    }
    if (maxwidth <= 32) {
      return maxwidth; // assume full width
    }
    if (maxwidth < 1000) {
      return 32 + Math.trunc((maxwidth - 32) / 2); // assume 50%
    }
    // Beyond 1000, assume we're looking at something like
    // "varchar(10000)" where the limit isn't actually reached often, and
    // use a fixed estimate.
    return 516;
  }
  // Oops, we have no idea ... wild guess time.
  return 32;
}

/**
 * get_typtype
 *
 *   Given the type OID, find if it is a basic type, a complex type, etc.
 *   It returns the null char if the cache lookup fails...
 */
export function get_typtype(typid: Oid): number {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (tp !== null) {
    const typtup: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(tp));
    let result: number = 0;
    result = typtup.typtype;
    ReleaseSysCache(tp);
    return result;
  } else {
    return 0 /* \x0 */;
  }
}

/**
 * type_is_rowtype
 *
 *   Convenience function to determine whether a type OID represents
 *   a "rowtype" type --- either RECORD or a named composite type
 *   (including a domain over a named composite type).
 */
export function type_is_rowtype(typid: Oid): boolean {
  if (typid === RECORDOID) {
    return true; // easy case
  }
  switch (get_typtype(typid)) {
    case TYPTYPE_COMPOSITE:
      return true;
    case TYPTYPE_DOMAIN:
      if (get_typtype(getBaseType(typid)) === TYPTYPE_COMPOSITE) {
        return true;
      }
      break;
    default:
      break;
  }
  return false;
}

/**
 * type_is_enum
 *   Returns true if the given type is an enum type.
 */
export function type_is_enum(typid: Oid): boolean {
  return get_typtype(typid) === TYPTYPE_ENUM;
}

/**
 * type_is_range
 *   Returns true if the given type is a range type.
 */
export function type_is_range(typid: Oid): boolean {
  return get_typtype(typid) === TYPTYPE_RANGE;
}

/**
 * type_is_multirange
 *   Returns true if the given type is a multirange type.
 */
export function type_is_multirange(typid: Oid): boolean {
  return get_typtype(typid) === TYPTYPE_MULTIRANGE;
}

/**
 * get_type_category_preferred
 *
 *   Given the type OID, fetch its category and preferred-type status.
 *   Throws error on failure.
 */
export function get_type_category_preferred(typid: Oid, typcategory: Ptr, typispreferred: Arr<boolean>): void {
  let tp: HeapTupleData = null;
  let typtup: FormData_pg_type = null;
  tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (tp === null) {
    throw elog(21, $c, 3031, 'get_type_category_preferred')("cache lookup failed for type %u", typid);
  }
  typtup = FormData_pg_type.of(GETSTRUCT(tp));
  typcategory.$m.i8[typcategory.$o] = typtup.typcategory;
  typispreferred[0] = typtup.typispreferred;
  ReleaseSysCache(tp);
}

/**
 * get_typ_typrelid
 *
 *   Given the type OID, get the typrelid (InvalidOid if not a complex
 *   type).
 */
export function get_typ_typrelid(typid: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (tp !== null) {
    const typtup: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(tp));
    let result: Oid = 0;
    result = typtup.typrelid;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * get_element_type
 *
 *   Given the type OID, get the typelem (InvalidOid if not an array type).
 *
 * NB: this only succeeds for "true" arrays having array_subscript_handler
 * as typsubscript.  For other types, InvalidOid is returned independently
 * of whether they have typelem or typsubscript set.
 */
export function get_element_type(typid: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (tp !== null) {
    const typtup: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(tp));
    let result: Oid = 0;
    if (typtup.typelem !== 0 && typtup.typsubscript === 6179) {
      result = typtup.typelem;
    } else {
      result = InvalidOid;
    }
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * get_array_type
 *
 *   Given the type OID, get the corresponding "true" array type.
 *   Returns InvalidOid if no array type can be found.
 */
export function get_array_type(typid: Oid): Oid {
  let tp: HeapTupleData = null;
  let result: Oid = InvalidOid;
  tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (tp !== null) {
    result = FormData_pg_type.of(GETSTRUCT(tp)).typarray;
    ReleaseSysCache(tp);
  }
  return result;
}

/**
 * get_promoted_array_type
 *
 *   The "promoted" type is what you'd get from an ARRAY(SELECT ...)
 *   construct, that is, either the corresponding "true" array type
 *   if the input is a scalar type that has such an array type,
 *   or the same type if the input is already a "true" array type.
 *   Returns InvalidOid if neither rule is satisfied.
 */
export function get_promoted_array_type(typid: Oid): Oid {
  const array_type: Oid = get_array_type(typid);
  if (array_type !== 0) {
    return array_type;
  }
  if (get_element_type(typid) !== 0) {
    return typid;
  }
  return InvalidOid;
}

/**
 * get_base_element_type
 *   Given the type OID, get the typelem, looking "through" any domain
 *   to its underlying array type.
 *
 * This is equivalent to get_element_type(getBaseType(typid)), but avoids
 * an extra cache lookup.  Note that it fails to provide any information
 * about the typmod of the array.
 */
export function get_base_element_type(typid: Oid): Oid {
  // We loop to find the bottom base type in a stack of domains.
  for (;;) {
    let tup: HeapTupleData = null;
    let typTup: FormData_pg_type = null;
    tup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
    if (tup === null) {
      break;
    }
    typTup = FormData_pg_type.of(GETSTRUCT(tup));
    if (typTup.typtype !== TYPTYPE_DOMAIN) {
      // Not a domain, so stop descending
      let result: Oid = 0;
      // This test must match get_element_type
      if (typTup.typelem !== 0 && typTup.typsubscript === 6179) {
        result = typTup.typelem;
      } else {
        result = InvalidOid;
      }
      ReleaseSysCache(tup);
      return result;
    }
    typid = typTup.typbasetype;
    ReleaseSysCache(tup);
  }
  // Like get_element_type, silently return InvalidOid for bogus input
  return InvalidOid;
}

/**
 * getTypeInputInfo
 *
 *   Get info needed for converting values of a type to internal form
 */
export function getTypeInputInfo(type: Oid, typInput: Arr<Oid>, typIOParam: Arr<Oid>): void {
  let typeTuple: HeapTupleData = null;
  let pt: FormData_pg_type = null;
  typeTuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(type));
  if (typeTuple === null) {
    throw elog(21, $c, 3195, 'getTypeInputInfo')("cache lookup failed for type %u", type);
  }
  pt = FormData_pg_type.of(GETSTRUCT(typeTuple));
  if (!pt.typisdefined) {
    throw ereport(21, $c, 3199, 'getTypeInputInfo')(errcode(67137668), errmsg("type %s is only a shell", format_type_be(type)));
  }
  if (pt.typinput === 0) {
    throw ereport(21, $c, 3204, 'getTypeInputInfo')(errcode(52461700), errmsg("no input function available for type %s", format_type_be(type)));
  }
  typInput[0] = pt.typinput;
  typIOParam[0] = getTypeIOParam(typeTuple);
  ReleaseSysCache(typeTuple);
}

/**
 * getTypeOutputInfo
 *
 *   Get info needed for printing values of a type
 */
export function getTypeOutputInfo(type: Oid, typOutput: Arr<Oid>, typIsVarlena: Arr<boolean>): void {
  let typeTuple: HeapTupleData = null;
  let pt: FormData_pg_type = null;
  typeTuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(type));
  if (typeTuple === null) {
    throw elog(21, $c, 3228, 'getTypeOutputInfo')("cache lookup failed for type %u", type);
  }
  pt = FormData_pg_type.of(GETSTRUCT(typeTuple));
  if (!pt.typisdefined) {
    throw ereport(21, $c, 3232, 'getTypeOutputInfo')(errcode(67137668), errmsg("type %s is only a shell", format_type_be(type)));
  }
  if (pt.typoutput === 0) {
    throw ereport(21, $c, 3237, 'getTypeOutputInfo')(errcode(52461700), errmsg("no output function available for type %s", format_type_be(type)));
  }
  typOutput[0] = pt.typoutput;
  typIsVarlena[0] = !pt.typbyval && pt.typlen === -1;
  ReleaseSysCache(typeTuple);
}

/**
 * getTypeBinaryInputInfo
 *
 *   Get info needed for binary input of values of a type
 */
export function getTypeBinaryInputInfo(type: Oid, typReceive: Arr<Oid>, typIOParam: Arr<Oid>): void {
  let typeTuple: HeapTupleData = null;
  let pt: FormData_pg_type = null;
  typeTuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(type));
  if (typeTuple === null) {
    throw elog(21, $c, 3261, 'getTypeBinaryInputInfo')("cache lookup failed for type %u", type);
  }
  pt = FormData_pg_type.of(GETSTRUCT(typeTuple));
  if (!pt.typisdefined) {
    throw ereport(21, $c, 3265, 'getTypeBinaryInputInfo')(errcode(67137668), errmsg("type %s is only a shell", format_type_be(type)));
  }
  if (pt.typreceive === 0) {
    throw ereport(21, $c, 3270, 'getTypeBinaryInputInfo')(errcode(52461700), errmsg("no binary input function available for type %s", format_type_be(type)));
  }
  typReceive[0] = pt.typreceive;
  typIOParam[0] = getTypeIOParam(typeTuple);
  ReleaseSysCache(typeTuple);
}

/**
 * getTypeBinaryOutputInfo
 *
 *   Get info needed for binary output of values of a type
 */
export function getTypeBinaryOutputInfo(type: Oid, typSend: Arr<Oid>, typIsVarlena: Arr<boolean>): void {
  let typeTuple: HeapTupleData = null;
  let pt: FormData_pg_type = null;
  typeTuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(type));
  if (typeTuple === null) {
    throw elog(21, $c, 3294, 'getTypeBinaryOutputInfo')("cache lookup failed for type %u", type);
  }
  pt = FormData_pg_type.of(GETSTRUCT(typeTuple));
  if (!pt.typisdefined) {
    throw ereport(21, $c, 3298, 'getTypeBinaryOutputInfo')(errcode(67137668), errmsg("type %s is only a shell", format_type_be(type)));
  }
  if (pt.typsend === 0) {
    throw ereport(21, $c, 3303, 'getTypeBinaryOutputInfo')(errcode(52461700), errmsg("no binary output function available for type %s", format_type_be(type)));
  }
  typSend[0] = pt.typsend;
  typIsVarlena[0] = !pt.typbyval && pt.typlen === -1;
  ReleaseSysCache(typeTuple);
}

/**
 * get_typmodin
 *
 *   Given the type OID, return the type's typmodin procedure, if any.
 */
export function get_typmodin(typid: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (tp !== null) {
    const typtup: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(tp));
    let result: Oid = 0;
    result = typtup.typmodin;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

// NOT_USED

/**
 * get_typcollation
 *
 *   Given the type OID, return the type's typcollation attribute.
 */
export function get_typcollation(typid: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (tp !== null) {
    const typtup: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(tp));
    let result: Oid = 0;
    result = typtup.typcollation;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * type_is_collatable
 *
 *   Return whether the type cares about collations
 */
export function type_is_collatable(typid: Oid): boolean {
  return get_typcollation(typid) !== 0;
}

/**
 * get_typsubscript
 *
 *   Given the type OID, return the type's subscripting handler's OID,
 *   if it has one.
 *
 * If typelemp isn't NULL, we also store the type's typelem value there.
 * This saves some callers an extra catalog lookup.
 */
export function get_typsubscript(typid: Oid, typelemp: Arr<Oid>): RegProcedure {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (tp !== null) {
    const typform: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(tp));
    const handler: RegProcedure = typform.typsubscript;
    if (typelemp) {
      typelemp[0] = typform.typelem;
    }
    ReleaseSysCache(tp);
    return handler;
  } else {
    if (typelemp) {
      typelemp[0] = InvalidOid;
    }
    return InvalidOid;
  }
}

/**
 * getSubscriptingRoutines
 *
 *   Given the type OID, fetch the type's subscripting methods struct.
 *   Return NULL if type is not subscriptable.
 *
 * If typelemp isn't NULL, we also store the type's typelem value there.
 * This saves some callers an extra catalog lookup.
 */
export function getSubscriptingRoutines(typid: Oid, typelemp: Arr<Oid>): SubscriptRoutines {
  const typsubscript: RegProcedure = get_typsubscript(typid, typelemp);
  if (typsubscript === 0) {
    return null;
  }
  return DatumGetPointer(OidFunctionCall0Coll(typsubscript, 0));
}

// ---------- STATISTICS CACHE ----------

/**
 * get_attavgwidth
 *
 *   Given the table and attribute number of a column, get the average
 *   width of entries in the column.  Return zero if no data available.
 *
 * Currently this is only consulted for individual tables, not for inheritance
 * trees, so we don't need an "inh" parameter.
 *
 * Calling a hook at this point looks somewhat strange, but is required
 * because the optimizer calls this function without any other way for
 * plug-ins to control the result.
 */
export function get_attavgwidth(relid: Oid, attnum: AttrNumber): number {
  let tp: HeapTupleData = null;
  let stawidth: number = 0;
  if (get_attavgwidth_hook) {
    stawidth = get_attavgwidth_hook(relid, attnum);
    if (stawidth > 0) {
      return stawidth;
    }
  }
  tp = SearchSysCache3(STATRELATTINH, ObjectIdGetDatum(relid), Int16GetDatum(attnum), BoolGetDatum(false));
  if (tp !== null) {
    stawidth = FormData_pg_statistic.of(GETSTRUCT(tp)).stawidth;
    ReleaseSysCache(tp);
    if (stawidth > 0) {
      return stawidth;
    }
  }
  return 0;
}

/**
 * get_attstatsslot
 *
 *   Extract the contents of a "slot" of a pg_statistic tuple.
 *   Returns true if requested slot type was found, else false.
 *
 * Unlike other routines in this file, this takes a pointer to an
 * already-looked-up tuple in the pg_statistic cache.  We do this since
 * most callers will want to extract more than one value from the cache
 * entry, and we don't want to repeat the cache lookup unnecessarily.
 * Also, this API allows this routine to be used with statistics tuples
 * that have been provided by a stats hook and didn't really come from
 * pg_statistic.
 *
 * sslot: pointer to output area (typically, a local variable in the caller).
 * statstuple: pg_statistic tuple to be examined.
 * reqkind: STAKIND code for desired statistics slot kind.
 * reqop: STAOP value wanted, or InvalidOid if don't care.
 * flags: bitmask of ATTSTATSSLOT_VALUES and/or ATTSTATSSLOT_NUMBERS.
 *
 * If a matching slot is found, true is returned, and *sslot is filled thus:
 * staop: receives the actual STAOP value.
 * stacoll: receives the actual STACOLL value.
 * valuetype: receives actual datatype of the elements of stavalues.
 * values: receives pointer to an array of the slot's stavalues.
 * nvalues: receives number of stavalues.
 * numbers: receives pointer to an array of the slot's stanumbers (as float4).
 * nnumbers: receives number of stanumbers.
 *
 * valuetype/values/nvalues are InvalidOid/NULL/0 if ATTSTATSSLOT_VALUES
 * wasn't specified.  Likewise, numbers/nnumbers are NULL/0 if
 * ATTSTATSSLOT_NUMBERS wasn't specified.
 *
 * If no matching slot is found, false is returned, and *sslot is zeroed.
 *
 * Note that the current API doesn't allow for searching for a slot with
 * a particular collation.  If we ever actually support recording more than
 * one collation, we'll have to extend the API, but for now simple is good.
 *
 * The data referred to by the fields of sslot is locally palloc'd and
 * is independent of the original pg_statistic tuple.  When the caller
 * is done with it, call free_attstatsslot to release the palloc'd data.
 *
 * If it's desirable to call free_attstatsslot when get_attstatsslot might
 * not have been called, memset'ing sslot to zeroes will allow that.
 *
 * Passing flags=0 can be useful to quickly check if the requested slot type
 * exists.  In this case no arrays are extracted, so free_attstatsslot need
 * not be called.
 */
export function get_attstatsslot(sslot: AttStatsSlot, statstuple: HeapTupleData, reqkind: number, reqop: Oid, flags: number): boolean {
  const stats: FormData_pg_statistic = FormData_pg_statistic.of(GETSTRUCT(statstuple));
  let i: number = 0;
  let val: Datum = 0;
  let statarray: ArrayType = null;
  let arrayelemtype: Oid = 0;
  let narrayelem: number = 0;
  let typeTuple: HeapTupleData = null;
  let typeForm: FormData_pg_type = null;
  // initialize *sslot properly
  sslot.$zero();
  for (i = 0; i < STATISTIC_NUM_SLOTS; i++) {
    if (arrAt(stats.$add(20), "i16")[i] === reqkind && (reqop === InvalidOid || arrAt(stats.$add(32), "u32")[i] === reqop)) {
      break;
    }
  }
  if (i >= STATISTIC_NUM_SLOTS) {
    return false; // not there
  }
  sslot.staop = arrAt(stats.$add(32), "u32")[i];
  sslot.stacoll = arrAt(stats.$add(52), "u32")[i];
  if (flags & ATTSTATSSLOT_VALUES) {
    val = SysCacheGetAttrNotNull(STATRELATTINH, statstuple, toInt16(Anum_pg_statistic_stavalues1 + i));
    // Detoast the array if needed, and in any case make a copy that's
    // under control of this AttStatsSlot.
    statarray = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(val)));
    // Extract the actual array element type, and pass it back in case the
    // caller needs it.
    sslot.valuetype = arrayelemtype = statarray.elemtype;
    // Need info about element type
    typeTuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(arrayelemtype));
    if (typeTuple === null) {
      throw elog(21, $c, 3595, 'get_attstatsslot')("cache lookup failed for type %u", arrayelemtype);
    }
    typeForm = FormData_pg_type.of(GETSTRUCT(typeTuple));
    // Deconstruct array into Datum elements; NULLs not expected
    deconstruct_array(statarray, arrayelemtype, typeForm.typlen, typeForm.typbyval, typeForm.typalign, sslot.values$, null, sslot.nvalues$);
    // If the element type is pass-by-reference, we now have a bunch of
    // Datums that are pointers into the statarray, so we need to keep
    // that until free_attstatsslot.  Otherwise, all the useful info is in
    // sslot->values[], so we can free the array object immediately.
    if (!typeForm.typbyval) {
      sslot.values_arr = statarray;
    } else {
      pfree(statarray);
    }
    ReleaseSysCache(typeTuple);
  }
  if (flags & ATTSTATSSLOT_NUMBERS) {
    val = SysCacheGetAttrNotNull(STATRELATTINH, statstuple, toInt16(Anum_pg_statistic_stanumbers1 + i));
    // Detoast the array if needed, and in any case make a copy that's
    // under control of this AttStatsSlot.
    statarray = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(val)));
    // We expect the array to be a 1-D float4 array; verify that. We don't
    // need to use deconstruct_array() since the array data is just going
    // to look like a C array of float4 values.
    narrayelem = readI32(statarray.$add(ArrayType.$size));
    if (statarray.ndim !== 1 || narrayelem <= 0 || statarray.dataoffset !== 0 || statarray.elemtype !== FLOAT4OID) {
      throw elog(21, $c, 3640, 'get_attstatsslot')("stanumbers is not a 1-D float4 array");
    }
    // Give caller a pointer directly into the statarray
    sslot.numbers = arrAt(statarray.$add(statarray.dataoffset !== 0 ? statarray.dataoffset : alignDown(ArrayType.$size + 8 * statarray.ndim + 7, 8)), "f32");
    sslot.nnumbers = narrayelem;
    // We'll free the statarray in free_attstatsslot
    sslot.numbers_arr = statarray;
  }
  return true;
}

/**
 * free_attstatsslot
 *   Free data allocated by get_attstatsslot
 */
export function free_attstatsslot(sslot: AttStatsSlot): void {
  // The values[] array was separately palloc'd by deconstruct_array
  if (sslot.values) {
    pfree(sslot.values);
  }
  // The numbers[] array points into numbers_arr, do not pfree it
  // Free the detoasted array objects, if any
  if (sslot.values_arr) {
    pfree(sslot.values_arr);
  }
  if (sslot.numbers_arr) {
    pfree(sslot.numbers_arr);
  }
}

// ---------- PG_NAMESPACE CACHE ----------

/**
 * get_namespace_name
 *   Returns the name of a given namespace
 *
 * Returns a palloc'd copy of the string, or NULL if no such namespace.
 */
export function get_namespace_name(nspid: Oid): Ptr {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(NAMESPACEOID, ObjectIdGetDatum(nspid));
  if (tp !== null) {
    const nsptup: FormData_pg_namespace = FormData_pg_namespace.of(GETSTRUCT(tp));
    let result: Ptr = null;
    result = pstrdup(nsptup.nspname.data);
    ReleaseSysCache(tp);
    return result;
  } else {
    return null;
  }
}

/**
 * get_namespace_name_or_temp
 *   As above, but if it is this backend's temporary namespace, return
 *   "pg_temp" instead.
 */
export function get_namespace_name_or_temp(nspid: Oid): Ptr {
  if (isTempNamespace(nspid)) {
    return pstrdup($("pg_temp"));
  } else {
    return get_namespace_name(nspid);
  }
}

/**
 * get_qualified_objname
 *   Returns a palloc'd string containing the schema-qualified name of the
 *   object for the given namespace ID and object name.
 */
export function get_qualified_objname(nspid: Oid, objname: Ptr): Ptr {
  let nspname: Ptr = null;
  let result: Ptr = null;
  nspname = get_namespace_name_or_temp(nspid);
  if (nspname === null) {
    throw elog(21, $c, 3725, 'get_qualified_objname')("cache lookup failed for namespace %u", nspid);
  }
  result = quote_qualified_identifier(nspname, objname);
  return result;
}

// ---------- PG_RANGE CACHES ----------

/**
 * get_range_subtype
 *   Returns the subtype of a given range type
 *
 * Returns InvalidOid if the type is not a range type.
 */
export function get_range_subtype(rangeOid: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(RANGETYPE, ObjectIdGetDatum(rangeOid));
  if (tp !== null) {
    const rngtup: FormData_pg_range = FormData_pg_range.of(GETSTRUCT(tp));
    let result: Oid = 0;
    result = rngtup.rngsubtype;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * get_range_collation
 *   Returns the collation of a given range type
 *
 * Returns InvalidOid if the type is not a range type,
 * or if its subtype is not collatable.
 */
export function get_range_collation(rangeOid: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(RANGETYPE, ObjectIdGetDatum(rangeOid));
  if (tp !== null) {
    const rngtup: FormData_pg_range = FormData_pg_range.of(GETSTRUCT(tp));
    let result: Oid = 0;
    result = rngtup.rngcollation;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * get_range_multirange
 *   Returns the multirange type of a given range type
 *
 * Returns InvalidOid if the type is not a range type.
 */
export function get_range_multirange(rangeOid: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(RANGETYPE, ObjectIdGetDatum(rangeOid));
  if (tp !== null) {
    const rngtup: FormData_pg_range = FormData_pg_range.of(GETSTRUCT(tp));
    let result: Oid = 0;
    result = rngtup.rngmultitypid;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

/**
 * get_multirange_range
 *   Returns the range type of a given multirange
 *
 * Returns InvalidOid if the type is not a multirange.
 */
export function get_multirange_range(multirangeOid: Oid): Oid {
  let tp: HeapTupleData = null;
  tp = SearchSysCache1(RANGEMULTIRANGE, ObjectIdGetDatum(multirangeOid));
  if (tp !== null) {
    const rngtup: FormData_pg_range = FormData_pg_range.of(GETSTRUCT(tp));
    let result: Oid = 0;
    result = rngtup.rngtypid;
    ReleaseSysCache(tp);
    return result;
  } else {
    return InvalidOid;
  }
}

// ---------- PG_INDEX CACHE ----------

/**
 * get_index_column_opclass
 *
 *   Given the index OID and column number,
 *   return opclass of the index column
 *     or InvalidOid if the index was not found
 *       or column is non-key one.
 */
export function get_index_column_opclass(index_oid: Oid, attno: number): Oid {
  let tuple: HeapTupleData = null;
  let rd_index: FormData_pg_index = null;
  let datum: Datum = 0;
  let indclass: oidvector = null;
  let opclass: Oid = 0;
  // First we need to know the column's opclass.
  tuple = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(index_oid));
  if (tuple === null) {
    return InvalidOid;
  }
  rd_index = FormData_pg_index.of(GETSTRUCT(tuple));
  // caller is supposed to guarantee this
  // Non-key attributes don't have an opclass
  if (attno > rd_index.indnkeyatts) {
    ReleaseSysCache(tuple);
    return InvalidOid;
  }
  datum = SysCacheGetAttrNotNull(INDEXRELID, tuple, Anum_pg_index_indclass);
  indclass = oidvector.of(DatumGetPointer(datum));
  opclass = indclass.values$at(attno - 1);
  ReleaseSysCache(tuple);
  return opclass;
}

/**
 * get_index_isreplident
 *
 *   Given the index OID, return pg_index.indisreplident.
 */
export function get_index_isreplident(index_oid: Oid): boolean {
  let tuple: HeapTupleData = null;
  let rd_index: FormData_pg_index = null;
  let result: boolean = false;
  tuple = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(index_oid));
  if (tuple === null) {
    return false;
  }
  rd_index = FormData_pg_index.of(GETSTRUCT(tuple));
  result = rd_index.indisreplident;
  ReleaseSysCache(tuple);
  return result;
}

/**
 * get_index_isvalid
 *
 *   Given the index OID, return pg_index.indisvalid.
 */
export function get_index_isvalid(index_oid: Oid): boolean {
  let isvalid: boolean = false;
  let tuple: HeapTupleData = null;
  let rd_index: FormData_pg_index = null;
  tuple = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(index_oid));
  if (tuple === null) {
    throw elog(21, $c, 3920, 'get_index_isvalid')("cache lookup failed for index %u", index_oid);
  }
  rd_index = FormData_pg_index.of(GETSTRUCT(tuple));
  isvalid = rd_index.indisvalid;
  ReleaseSysCache(tuple);
  return isvalid;
}

/**
 * get_index_isclustered
 *
 *   Given the index OID, return pg_index.indisclustered.
 */
export function get_index_isclustered(index_oid: Oid): boolean {
  let isclustered: boolean = false;
  let tuple: HeapTupleData = null;
  let rd_index: FormData_pg_index = null;
  tuple = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(index_oid));
  if (tuple === null) {
    throw elog(21, $c, 3943, 'get_index_isclustered')("cache lookup failed for index %u", index_oid);
  }
  rd_index = FormData_pg_index.of(GETSTRUCT(tuple));
  isclustered = rd_index.indisclustered;
  ReleaseSysCache(tuple);
  return isclustered;
}

/**
 * get_publication_oid - given a publication name, look up the OID
 *
 * If missing_ok is false, throw an error if name not found.  If true, just
 * return InvalidOid.
 */
export function get_publication_oid(pubname: Ptr, missing_ok: boolean): Oid {
  let oid: Oid = 0;
  oid = GetSysCacheOid(PUBLICATIONNAME, 1, CStringGetDatum(pubname), 0, 0, 0);
  if (oid === 0 && !missing_ok) {
    throw ereport(21, $c, 3966, 'get_publication_oid')(errcode(67137668), errmsg("publication \"%s\" does not exist", pubname));
  }
  return oid;
}

/**
 * get_publication_name - given a publication Oid, look up the name
 *
 * If missing_ok is false, throw an error if name not found.  If true, just
 * return NULL.
 */
export function get_publication_name(pubid: Oid, missing_ok: boolean): Ptr {
  let tup: HeapTupleData = null;
  let pubname: Ptr = null;
  let pubform: FormData_pg_publication = null;
  tup = SearchSysCache1(PUBLICATIONOID, ObjectIdGetDatum(pubid));
  if (tup === null) {
    if (!missing_ok) {
      throw elog(21, $c, 3990, 'get_publication_name')("cache lookup failed for publication %u", pubid);
    }
    return null;
  }
  pubform = FormData_pg_publication.of(GETSTRUCT(tup));
  pubname = pstrdup(pubform.pubname.data);
  ReleaseSysCache(tup);
  return pubname;
}

/**
 * get_subscription_oid - given a subscription name, look up the OID
 *
 * If missing_ok is false, throw an error if name not found.  If true, just
 * return InvalidOid.
 */
export function get_subscription_oid(subname: Ptr, missing_ok: boolean): Oid {
  let oid: Oid = 0;
  oid = GetSysCacheOid(SUBSCRIPTIONNAME, 1, ObjectIdGetDatum(MyDatabaseId), CStringGetDatum(subname), 0, 0);
  if (oid === 0 && !missing_ok) {
    throw ereport(21, $c, 4016, 'get_subscription_oid')(errcode(67137668), errmsg("subscription \"%s\" does not exist", subname));
  }
  return oid;
}

/**
 * get_subscription_name - given a subscription OID, look up the name
 *
 * If missing_ok is false, throw an error if name not found.  If true, just
 * return NULL.
 */
export function get_subscription_name(subid: Oid, missing_ok: boolean): Ptr {
  let tup: HeapTupleData = null;
  let subname: Ptr = null;
  let subform: FormData_pg_subscription = null;
  tup = SearchSysCache1(SUBSCRIPTIONOID, ObjectIdGetDatum(subid));
  if (tup === null) {
    if (!missing_ok) {
      throw elog(21, $c, 4040, 'get_subscription_name')("cache lookup failed for subscription %u", subid);
    }
    return null;
  }
  subform = FormData_pg_subscription.of(GETSTRUCT(tup));
  subname = pstrdup(subform.subname.data);
  ReleaseSysCache(tup);
  return subname;
}
