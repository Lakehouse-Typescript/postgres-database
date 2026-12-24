// stat_utils.c
//
//   PostgreSQL statistics manipulation utilities.
//
// Code supporting the direct manipulation of statistics.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//       src/backend/statistics/stat_utils.c
import { relation_close, relation_open } from '../access/common/relation.ts';
import { aclcheck_error, object_ownercheck, pg_class_aclcheck } from '../catalog/aclchk.ts';
import { IndexGetRelation } from '../catalog/index.ts';
import { get_relkind_objtype } from '../catalog/objectaddress.ts';
import { errdetail_relkind_not_supported } from '../catalog/pg_class.ts';
import { exprCollation, exprType, exprTypmod } from '../nodes/nodeFuncs.ts';
import { LockRelationOid, UnlockRelationOid } from '../storage/lmgr/lmgr.ts';
import { array_contains_nulls } from '../utils/adt/arrayfuncs.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { text_to_cstring } from '../utils/adt/varlena.ts';
import { get_element_type, get_multirange_range, get_rel_relkind } from '../utils/cache/lsyscache.ts';
import { RelationGetIndexExpressions } from '../utils/cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCache2 } from '../utils/cache/syscache.ts';
import { lookup_type_cache } from '../utils/cache/typcache.ts';
import { ThrowErrorData, errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { InputFunctionCallSafe, pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { extract_variadic_args } from '../utils/fmgr/funcapi.ts';
import { MyDatabaseId } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { RELKIND_FOREIGN_TABLE, RELKIND_INDEX, RELKIND_MATVIEW, RELKIND_PARTITIONED_INDEX, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION } from '../../include/catalog/pg_class_d.ts';
import { DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { DatabaseRelationId } from '../../include/catalog/pg_database_d.ts';
import { STATISTIC_NUM_SLOTS } from '../../include/catalog/pg_statistic.ts';
import { Anum_pg_statistic_staattnum, Anum_pg_statistic_stacoll1, Anum_pg_statistic_stadistinct, Anum_pg_statistic_stainherit, Anum_pg_statistic_stakind1, Anum_pg_statistic_stanullfrac, Anum_pg_statistic_stanumbers1, Anum_pg_statistic_staop1, Anum_pg_statistic_starelid, Anum_pg_statistic_stavalues1, Anum_pg_statistic_stawidth, Natts_pg_statistic } from '../../include/catalog/pg_statistic_d.ts';
import { TEXTOID, TSVECTOROID, TYPTYPE_MULTIRANGE, TYPTYPE_RANGE } from '../../include/catalog/pg_type_d.ts';
import { ATTNUM, RELOID } from '../../include/catalog/syscache_ids.ts';
import { ErrorSaveContext } from '../../include/nodes/miscnodes.ts';
import { T_ErrorSaveContext } from '../../include/nodes/nodes.ts';
import { ACL_MAINTAIN } from '../../include/nodes/parsenodes.ts';
import { list_head, lnext } from '../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { StatsArgInfo } from '../../include/statistics/stat_utils.ts';
import { AccessShareLock, NoLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { WARNING } from '../../include/utils/elog.ts';
import { TYPECACHE_DOMAIN_BASE_INFO, TYPECACHE_EQ_OPR, TYPECACHE_LT_OPR } from '../../include/utils/typcache.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Ptr, asArr, fillAs, toInt16 } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt16, DatumGetObjectId, DatumGetPointer, Float4GetDatum, Int16GetDatum, Int32GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { FmgrInfo, FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { List, ListCell } from '../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { TypeCacheEntry } from '../../include/utils/typcache.ts';

/** For error reports. */
const $c = 'stat_utils.c';

// Default values assigned to new pg_statistic tuples.

// stanullfrac

// stawidth, same as
// unknown

// stadistinct, same as
// unknown

/** Ensure that a given argument is not null. */
export function stats_check_required_arg(fcinfo: FunctionCallInfoBaseData, arginfo: StatsArgInfo, argnum: number): void {
  if (fcinfo.args[argnum].isnull) {
    throw ereport(21, $c, 58, 'stats_check_required_arg')(errcode(50856066), errmsg("argument \"%s\" must not be null", StatsArgInfo.at(arginfo, argnum).argname));
  }
}

/**
 * Check that argument is either NULL or a one dimensional array with no
 * NULLs.
 *
 * If a problem is found, emit a WARNING, and return false. Otherwise return
 * true.
 */
export function stats_check_arg_array(fcinfo: FunctionCallInfoBaseData, arginfo: StatsArgInfo, argnum: number): boolean {
  let arr: ArrayType = null;
  if (fcinfo.args[argnum].isnull) {
    return true;
  }
  arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[argnum].value)));
  if (arr.ndim !== 1) {
    ereport(19, $c, 85, 'stats_check_arg_array')?.(errcode(50856066), errmsg("argument \"%s\" must be a non-empty one-dimensional array", StatsArgInfo.at(arginfo, argnum).argname));
    return false;
  }
  if (array_contains_nulls(arr)) {
    ereport(19, $c, 94, 'stats_check_arg_array')?.(errcode(50856066), errmsg("argument \"%s\" array must not contain null values", StatsArgInfo.at(arginfo, argnum).argname));
    return false;
  }
  return true;
}

/**
 * Enforce parameter pairs that must be specified together (or not at all) for
 * a particular stakind, such as most_common_vals and most_common_freqs for
 * STATISTIC_KIND_MCV.
 *
 * If a problem is found, emit a WARNING, and return false. Otherwise return
 * true.
 */
export function stats_check_arg_pair(fcinfo: FunctionCallInfoBaseData, arginfo: StatsArgInfo, argnum1: number, argnum2: number): boolean {
  if (fcinfo.args[argnum1].isnull && fcinfo.args[argnum2].isnull) {
    return true;
  }
  if (fcinfo.args[argnum1].isnull || fcinfo.args[argnum2].isnull) {
    const nullarg: number = fcinfo.args[argnum1].isnull ? argnum1 : argnum2;
    const otherarg: number = fcinfo.args[argnum1].isnull ? argnum2 : argnum1;
    ereport(19, $c, 125, 'stats_check_arg_pair')?.(errcode(50856066), errmsg("argument \"%s\" must be specified when argument \"%s\" is specified", StatsArgInfo.at(arginfo, nullarg).argname, StatsArgInfo.at(arginfo, otherarg).argname));
    return false;
  }
  return true;
}

/**
 * A role has privileges to set statistics on the relation if any of the
 * following are true:
 *   - the role owns the current database and the relation is not shared
 *   - the role has the MAINTAIN privilege on the relation
 */
export function RangeVarCallbackForStats(relation: RangeVar, relId: Oid, oldRelId: Oid, arg: any): void {
  const locked_oid: Arr<Oid> = asArr(arg, "u32");
  let table_oid: Oid = relId;
  let tuple: HeapTupleData = null;
  let form: FormData_pg_class = null;
  let relkind: number = 0;
  // If we previously locked some other index's heap, and the name we're
  // looking up no longer refers to that relation, release the now-useless
  // lock.
  if (relId !== oldRelId && locked_oid[0] !== 0) {
    UnlockRelationOid(locked_oid[0], ShareUpdateExclusiveLock);
    locked_oid[0] = InvalidOid;
  }
  // If the relation does not exist, there's nothing more to do.
  if (relId === 0) {
    return;
  }
  // If the relation does exist, check whether it's an index.
  relkind = get_rel_relkind(relId);
  if (relkind === RELKIND_INDEX || relkind === RELKIND_PARTITIONED_INDEX) {
    table_oid = IndexGetRelation(relId, false);
  }
  // If retrying yields the same OID, there are a couple of extremely
  // unlikely scenarios we need to handle.
  if (relId === oldRelId) {
    // If a previous lookup found an index, but the current lookup did
    // not, the index was dropped and the OID was reused for something
    // else between lookups.  In theory, we could simply drop our lock on
    // the index's parent table and proceed, but in the interest of
    // avoiding complexity, we just error.
    if (table_oid === relId && locked_oid[0] !== 0) {
      throw ereport(21, $c, 188, 'RangeVarCallbackForStats')(errcode(67137668), errmsg("index \"%s\" was concurrently dropped", relation.relname));
    }
    // If the current lookup found an index but a previous lookup either
    // did not find an index or found one with a different parent
    // relation, the relation was dropped and the OID was reused for an
    // index between lookups.  RangeVarGetRelidExtended() will have
    // already locked the index at this point, so we can't just lock the
    // newly discovered parent table OID without risking deadlock.  As
    // above, we just error in this case.
    if (table_oid !== relId && table_oid !== locked_oid[0]) {
      throw ereport(21, $c, 203, 'RangeVarCallbackForStats')(errcode(67137668), errmsg("index \"%s\" was concurrently created", relation.relname));
    }
  }
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(table_oid));
  if (tuple === null) {
    throw elog(21, $c, 211, 'RangeVarCallbackForStats')("cache lookup failed for OID %u", table_oid);
  }
  form = FormData_pg_class.of(GETSTRUCT(tuple));
  // the relkinds that can be used with ANALYZE
  switch (form.relkind) {
    case RELKIND_RELATION:
    case RELKIND_MATVIEW:
    case RELKIND_FOREIGN_TABLE:
    case RELKIND_PARTITIONED_TABLE:
      break;
    default:
      throw ereport(21, $c, 223, 'RangeVarCallbackForStats')(errcode(151027844), errmsg("cannot modify statistics for relation \"%s\"", form.relname.data), errdetail_relkind_not_supported(form.relkind));
  }
  if (form.relisshared) {
    throw ereport(21, $c, 231, 'RangeVarCallbackForStats')(errcode(1088), errmsg("cannot modify statistics for shared relation"));
  }
  // Check permissions
  if (!object_ownercheck(DatabaseRelationId, MyDatabaseId, GetUserId())) {
    const aclresult: AclResult = pg_class_aclcheck(table_oid, GetUserId(), 16384n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, get_relkind_objtype(form.relkind), form.relname.data);
    }
  }
  ReleaseSysCache(tuple);
  // Lock heap before index to avoid deadlock.
  if (relId !== oldRelId && table_oid !== relId) {
    LockRelationOid(table_oid, ShareUpdateExclusiveLock);
    locked_oid[0] = table_oid;
  }
}

/**
 * Find the argument number for the given argument name, returning -1 if not
 * found.
 */
export function get_arg_by_name(argname: Ptr, arginfo: StatsArgInfo): number {
  let argnum: number = 0;
  for (argnum = 0; StatsArgInfo.at(arginfo, argnum).argname !== null; argnum++) {
    if (pg_strcasecmp(argname, StatsArgInfo.at(arginfo, argnum).argname) === 0) {
      return argnum;
    }
  }
  ereport(19, $c, 272, 'get_arg_by_name')?.(errmsg("unrecognized argument name: \"%s\"", argname));
  return -1;
}

/** Ensure that a given argument matched the expected type. */
export function stats_check_arg_type(argname: Ptr, argtype: Oid, expectedtype: Oid): boolean {
  if (argtype !== expectedtype) {
    ereport(19, $c, 286, 'stats_check_arg_type')?.(errmsg("argument \"%s\" has type %s, expected type %s", argname, format_type_be(argtype), format_type_be(expectedtype)));
    return false;
  }
  return true;
}

/**
 * Check if attribute of an index is an expression, then retrieve the
 * expression if is it the case.
 *
 * If the attnum specified is known to be an expression, then we must
 * walk the list attributes up to the specified attnum to get the right
 * expression.
 */
export function statatt_get_index_expr(rel: RelationData, attnum: number): Node {
  let index_exprs: List = null;
  let indexpr_item: ListCell = null;
  // relation is not an index
  if (rel.rd_rel.relkind !== RELKIND_INDEX && rel.rd_rel.relkind !== RELKIND_PARTITIONED_INDEX) {
    return null;
  }
  index_exprs = RelationGetIndexExpressions(rel);
  // index has no expressions to give
  if (index_exprs === null) {
    return null;
  }
  // The index's attnum points directly to a relation attnum, hence it is
  // not an expression attribute.
  if (rel.rd_index.indkey.values$at(attnum - 1) !== 0) {
    return null;
  }
  indexpr_item = list_head(rel.rd_indexprs);
  for (let i: number = 0; i < attnum - 1; i++) {
    if (rel.rd_index.indkey.values$at(i) === 0) {
      indexpr_item = lnext(rel.rd_indexprs, indexpr_item);
    }
  }
  if (indexpr_item === null) {
    // shouldn't happen
    throw elog(21, $c, 335, 'statatt_get_index_expr')("too few entries in indexprs list");
  }
  return indexpr_item.ptr_value;
}

/**
 * Translate variadic argument pairs from 'pairs_fcinfo' into a
 * 'positional_fcinfo' appropriate for calling relation_statistics_update() or
 * attribute_statistics_update() with positional arguments.
 *
 * Caller should have already initialized positional_fcinfo with a size
 * appropriate for calling the intended positional function, and arginfo
 * should also match the intended positional function.
 */
export function stats_fill_fcinfo_from_arg_pairs(pairs_fcinfo: FunctionCallInfoBaseData, positional_fcinfo: FunctionCallInfoBaseData, arginfo: StatsArgInfo): boolean {
  const args = [null] as Arr<Arr<Datum>>;
  const argnulls = [null] as Arr<Arr<boolean>>;
  const types = [null] as Arr<Arr<Oid>>;
  let nargs: number = 0;
  let result: boolean = true;
  // clear positional args
  for (let i: number = 0; StatsArgInfo.at(arginfo, i).argname !== null; i++) {
    positional_fcinfo.args[i].value = 0;
    positional_fcinfo.args[i].isnull = true;
  }
  nargs = extract_variadic_args(pairs_fcinfo, 0, true, args, types, argnulls);
  if (nargs % 2 !== 0) {
    throw ereport(21, $c, 371, 'stats_fill_fcinfo_from_arg_pairs')(errcode(50856066), errmsg("variadic arguments must be name/value pairs"), errhint("Provide an even number of variadic arguments that can be divided into pairs."));
  }
  // For each argument name/value pair, find corresponding positional
  // argument for the argument name, and assign the argument value to
  // positional_fcinfo.
  for (let i: number = 0; i < nargs; i += 2) {
    let argnum: number = 0;
    let argname: Ptr = null;
    if (argnulls[0][i]) {
      throw ereport(21, $c, 387, 'stats_fill_fcinfo_from_arg_pairs')(errcode(67108994), errmsg("name at variadic position %d is null", i + 1));
    }
    if (types[0][i] !== TEXTOID) {
      throw ereport(21, $c, 392, 'stats_fill_fcinfo_from_arg_pairs')(errcode(67141764), errmsg("name at variadic position %d has type %s, expected type %s", i + 1, format_type_be(types[0][i]), format_type_be(25)));
    }
    if (argnulls[0][i + 1]) {
      continue;
    }
    argname = text_to_cstring(DatumGetPointer(args[0][i]));
    // The 'version' argument is a special case, not handled by arginfo
    // because it's not a valid positional argument.
    //
    // For now, 'version' is accepted but ignored. In the future it can be
    // used to interpret older statistics properly.
    if (pg_strcasecmp(argname, $("version")) === 0) {
      continue;
    }
    argnum = get_arg_by_name(argname, arginfo);
    if (argnum < 0 || !stats_check_arg_type(argname, types[0][i + 1], StatsArgInfo.at(arginfo, argnum).argtype)) {
      result = false;
      continue;
    }
    positional_fcinfo.args[argnum].value = args[0][i + 1];
    positional_fcinfo.args[argnum].isnull = false;
  }
  return result;
}

/**
 * Derive type information from a relation attribute.
 *
 * This is needed for setting most slot statistics for all data types.
 *
 * This duplicates the logic in examine_attribute() but it will not skip the
 * attribute if the attstattarget is 0.
 *
 * *atttypid and *atttypmod describe the type as declared.  *basetypcache is
 * the cache entry of the base type behind any domain.
 *
 * This information, retrieved from pg_attribute and pg_type with some
 * specific handling for index expressions, is a prerequisite to calling
 * any of the other statatt_*() functions.
 */
export function statatt_get_type(reloid: Oid, attnum: AttrNumber, atttypid: Arr<Oid>, atttypmod: Arr<number>, basetypcache: Arr<TypeCacheEntry>, atttypcoll: Arr<Oid>, eq_opr: Arr<Oid>, lt_opr: Arr<Oid>): void {
  const rel: RelationData = relation_open(reloid, AccessShareLock);
  let attr: FormData_pg_attribute = null;
  let atup: HeapTupleData = null;
  let expr: Node = null;
  atup = SearchSysCache2(ATTNUM, ObjectIdGetDatum(reloid), Int16GetDatum(attnum));
  // Attribute not found
  if (atup === null) {
    throw ereport(21, $c, 460, 'statatt_get_type')(errcode(50360452), errmsg("column %d of relation \"%s\" does not exist", attnum, rel.rd_rel.relname.data));
  }
  attr = FormData_pg_attribute.of(GETSTRUCT(atup));
  if (attr.attisdropped) {
    throw ereport(21, $c, 468, 'statatt_get_type')(errcode(50360452), errmsg("column %d of relation \"%s\" does not exist", attnum, rel.rd_rel.relname.data));
  }
  expr = statatt_get_index_expr(rel, attr.attnum);
  // When analyzing an expression index, believe the expression tree's type
  // not the column datatype --- the latter might be the opckeytype storage
  // type of the opclass, which is not interesting for our purposes.  This
  // mimics the behavior of examine_attribute().
  if (expr === null) {
    atttypid[0] = attr.atttypid;
    atttypmod[0] = attr.atttypmod;
    atttypcoll[0] = attr.attcollation;
  } else {
    atttypid[0] = exprType(expr);
    atttypmod[0] = exprTypmod(expr);
    if (attr.attcollation !== 0) {
      atttypcoll[0] = attr.attcollation;
    } else {
      atttypcoll[0] = exprCollation(expr);
    }
  }
  ReleaseSysCache(atup);
  // finds the right operators even if atttypid is a domain
  basetypcache[0] = lookup_type_cache(atttypid[0], TYPECACHE_LT_OPR | TYPECACHE_EQ_OPR | TYPECACHE_DOMAIN_BASE_INFO);
  if (basetypcache[0].domainBaseType !== 0) {
    basetypcache[0] = lookup_type_cache(basetypcache[0].domainBaseType, TYPECACHE_LT_OPR | TYPECACHE_EQ_OPR);
  }
  eq_opr[0] = basetypcache[0].eq_opr;
  lt_opr[0] = basetypcache[0].lt_opr;
  // Special case: collation for tsvector is DEFAULT_COLLATION_OID. See
  // compute_tsvector_stats().
  if (basetypcache[0].type_id === TSVECTOROID) {
    atttypcoll[0] = DEFAULT_COLLATION_OID;
  }
  relation_close(rel, NoLock);
}

/**
 * Derive element type information from the base type of an attribute.  This
 * information is needed when the given type is one that contains elements of
 * other types.
 *
 * The type cache entry should be derived from a previous call to
 * statatt_get_type().
 */
export function statatt_get_elem_type(basetypcache: TypeCacheEntry, elemtypid: Arr<Oid>, elem_eq_opr: Arr<Oid>): boolean {
  let elemtypcache: TypeCacheEntry = null;
  if (basetypcache.type_id === TSVECTOROID) {
    // Special case: element type for tsvector is text. See
    // compute_tsvector_stats().
    elemtypid[0] = TEXTOID;
  } else {
    // find the underlying element type
    elemtypid[0] = get_element_type(basetypcache.type_id);
  }
  if (elemtypid[0] === 0) {
    return false;
  }
  // finds the right operator even if elemtypid is a domain
  elemtypcache = lookup_type_cache(elemtypid[0], TYPECACHE_EQ_OPR);
  if (elemtypcache.eq_opr === 0) {
    return false;
  }
  elem_eq_opr[0] = elemtypcache.eq_opr;
  return true;
}

/**
 * Derive the range type to use from the attribute type, returning false if
 * the attribute cannot have range statistics at all.
 *
 * For a multirange type, we step down to its range type, because
 * compute_range_stats() stores range bounds even when analyzing a multirange
 * column (see also range_typanalyze() and multirange_typanalyze()).
 *
 * The type cache entry should be derived from a previous call to
 * statatt_get_type(), so that any domain has already been looked through.
 */
export function statatt_get_range_type(basetypcache: TypeCacheEntry, rangetypid: Arr<Oid>): boolean {
  if (basetypcache.typtype === TYPTYPE_MULTIRANGE) {
    rangetypid[0] = get_multirange_range(basetypcache.type_id);
  } else if (basetypcache.typtype === TYPTYPE_RANGE) {
    rangetypid[0] = basetypcache.type_id;
  } else {
    rangetypid[0] = InvalidOid;
    return false;
  }
  return true;
}

/**
 * Build an array with element type typid from a text datum, used as
 * value of an attribute in a tuple to-be-inserted into pg_statistic.
 *
 * The typid and typmod should be derived from a previous call to
 * statatt_get_type().
 *
 * If an error is encountered, capture it and throw a WARNING, with "ok" set
 * to false.  If the resulting array contains NULLs, raise a WARNING and
 * set "ok" to false.  When the operation succeeds, set "ok" to true.
 *
 * The array must be one-dimensional.  If "allow_empty" is true, an empty
 * array is also accepted.
 */
export function statatt_build_stavalues(staname: Ptr, array_in: FmgrInfo, d: Datum, typid: Oid, typmod: number, allow_empty: boolean, ok: Arr<boolean>): Datum {
  let ndim: number = 0;
  let s: Ptr = null;
  const result: Datum[] = [0];
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  escontext.details_wanted = true;
  s = text_to_cstring(DatumGetPointer(d));
  if (!InputFunctionCallSafe(array_in, s, typid, typmod, escontext as any as Node, result)) {
    pfree(s);
    escontext.error_data.elevel = WARNING;
    ThrowErrorData(escontext.error_data);
    ok[0] = false;
    return 0;
  }
  pfree(s);
  ndim = ArrayType.of(pg_detoast_datum(DatumGetPointer(result[0]))).ndim;
  if (ndim !== 1 && !(allow_empty && ndim === 0)) {
    if (allow_empty) {
      ereport(19, $c, 633, 'statatt_build_stavalues')?.(errcode(50856066), errmsg("\"%s\" must be an empty or one-dimensional array", staname));
    } else {
      ereport(19, $c, 638, 'statatt_build_stavalues')?.(errcode(50856066), errmsg("\"%s\" must be a one-dimensional array", staname));
    }
    ok[0] = false;
    return 0;
  }
  if (array_contains_nulls(ArrayType.of(pg_detoast_datum(DatumGetPointer(result[0]))))) {
    ereport(19, $c, 647, 'statatt_build_stavalues')?.(errcode(50856066), errmsg("\"%s\" array must not contain null values", staname));
    ok[0] = false;
    return 0;
  }
  ok[0] = true;
  return result[0];
}

/**
 * Find and update the slot of a stakind, or use the first empty slot.
 *
 * Core statistics types expect the stakind value to be one of the
 * STATISTIC_KIND_* constants defined in pg_statistic.h, but types defined
 * by extensions are not restricted to those values.
 *
 * In the case of core statistics, the required staop is determined by the
 * stakind given and will either be a hardcoded oid, or the eq/lt operator
 * derived from statatt_get_type().  Likewise, types defined by extensions
 * have no such restriction.
 *
 * The stacoll value should be either the atttypcoll derived from
 * statatt_get_type(), or a hardcoded value required by that particular
 * stakind.
 *
 * The value/null pairs for stanumbers and stavalues should be calculated
 * based on the stakind, using statatt_build_stavalues() or constructed arrays.
 */
export function statatt_set_slot(values: Arr<Datum>, nulls: Arr<boolean>, replaces: Arr<boolean>, stakind: number, staop: Oid, stacoll: Oid, stanumbers: Datum, stanumbers_isnull: boolean, stavalues: Datum, stavalues_isnull: boolean): void {
  let slotidx: number = 0;
  let first_empty: number = -1;
  let stakind_attnum: AttrNumber = 0;
  let staop_attnum: AttrNumber = 0;
  let stacoll_attnum: AttrNumber = 0;
  // find existing slot with given stakind
  for (slotidx = 0; slotidx < STATISTIC_NUM_SLOTS; slotidx++) {
    stakind_attnum = toInt16(Anum_pg_statistic_stakind1 - 1 + slotidx);
    if (first_empty < 0 && DatumGetInt16(values[stakind_attnum]) === 0) {
      first_empty = slotidx;
    }
    if (DatumGetInt16(values[stakind_attnum]) === stakind) {
      break;
    }
  }
  if (slotidx >= STATISTIC_NUM_SLOTS && first_empty >= 0) {
    slotidx = first_empty;
  }
  if (slotidx >= STATISTIC_NUM_SLOTS) {
    throw ereport(21, $c, 706, 'statatt_set_slot')(errcode(261), errmsg("maximum number of statistics slots exceeded: %d", slotidx + 1));
  }
  stakind_attnum = toInt16(Anum_pg_statistic_stakind1 - 1 + slotidx);
  staop_attnum = toInt16(Anum_pg_statistic_staop1 - 1 + slotidx);
  stacoll_attnum = toInt16(Anum_pg_statistic_stacoll1 - 1 + slotidx);
  if (DatumGetInt16(values[stakind_attnum]) !== stakind) {
    values[stakind_attnum] = Int16GetDatum(stakind);
    replaces[stakind_attnum] = true;
  }
  if (DatumGetObjectId(values[staop_attnum]) !== staop) {
    values[staop_attnum] = ObjectIdGetDatum(staop);
    replaces[staop_attnum] = true;
  }
  if (DatumGetObjectId(values[stacoll_attnum]) !== stacoll) {
    values[stacoll_attnum] = ObjectIdGetDatum(stacoll);
    replaces[stacoll_attnum] = true;
  }
  if (!stanumbers_isnull) {
    values[Anum_pg_statistic_stanumbers1 - 1 + slotidx] = stanumbers;
    nulls[Anum_pg_statistic_stanumbers1 - 1 + slotidx] = false;
    replaces[Anum_pg_statistic_stanumbers1 - 1 + slotidx] = true;
  }
  if (!stavalues_isnull) {
    values[Anum_pg_statistic_stavalues1 - 1 + slotidx] = stavalues;
    nulls[Anum_pg_statistic_stavalues1 - 1 + slotidx] = false;
    replaces[Anum_pg_statistic_stavalues1 - 1 + slotidx] = true;
  }
}

/**
 * Initialize values and nulls for a new pg_statistic tuple.
 *
 * The caller is responsible for allocating the arrays where the results are
 * stored, which should be of size Natts_pg_statistic.
 *
 * When using this routine for a tuple inserted into pg_statistic, reloid,
 * attnum and inherited flags should all be set.
 *
 * When using this routine for a tuple that is an element of a stxdexpr
 * array inserted into pg_statistic_ext_data, reloid, attnum and inherited
 * should be respectively set to InvalidOid, InvalidAttrNumber and false.
 */
export function statatt_init_empty_tuple(reloid: Oid, attnum: number, inherited: boolean, values: Arr<Datum>, nulls: Arr<boolean>, replaces: Arr<boolean>): void {
  fillAs(nulls, "bool", 1, 1 * Natts_pg_statistic);
  fillAs(replaces, "bool", 1, 1 * Natts_pg_statistic);
  // This must initialize non-NULL attributes
  values[Anum_pg_statistic_starelid - 1] = ObjectIdGetDatum(reloid);
  nulls[Anum_pg_statistic_starelid - 1] = false;
  values[Anum_pg_statistic_staattnum - 1] = Int16GetDatum(attnum);
  nulls[Anum_pg_statistic_staattnum - 1] = false;
  values[Anum_pg_statistic_stainherit - 1] = BoolGetDatum(inherited);
  nulls[Anum_pg_statistic_stainherit - 1] = false;
  values[Anum_pg_statistic_stanullfrac - 1] = Float4GetDatum(Math.fround(0));
  nulls[Anum_pg_statistic_stanullfrac - 1] = false;
  values[Anum_pg_statistic_stawidth - 1] = Int32GetDatum(0);
  nulls[Anum_pg_statistic_stawidth - 1] = false;
  values[Anum_pg_statistic_stadistinct - 1] = Float4GetDatum(Math.fround(0));
  nulls[Anum_pg_statistic_stadistinct - 1] = false;
  // initialize stakind, staop, and stacoll slots
  for (let slotnum: number = 0; slotnum < STATISTIC_NUM_SLOTS; slotnum++) {
    values[Anum_pg_statistic_stakind1 + slotnum - 1] = 0;
    nulls[Anum_pg_statistic_stakind1 + slotnum - 1] = false;
    values[Anum_pg_statistic_staop1 + slotnum - 1] = ObjectIdGetDatum(InvalidOid);
    nulls[Anum_pg_statistic_staop1 + slotnum - 1] = false;
    values[Anum_pg_statistic_stacoll1 + slotnum - 1] = ObjectIdGetDatum(InvalidOid);
    nulls[Anum_pg_statistic_stacoll1 + slotnum - 1] = false;
  }
}
