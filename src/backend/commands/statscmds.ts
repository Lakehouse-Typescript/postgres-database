// statscmds.c
//   Commands for creating and altering extended statistics objects
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/statscmds.c
import { heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { relation_close, relation_open } from '../access/common/relation.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { aclcheck_error, object_aclcheck, object_ownercheck } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex, IsSystemRelation } from '../catalog/catalog.ts';
import { CheckUsageOnTypesInSingleRelExpr, recordDependencyOnSingleRelExpr } from '../catalog/dependency.ts';
import { CheckAttributeType } from '../catalog/heap.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { DeconstructQualifiedName, NameListToString, QualifiedNameGetCreationNamespace, get_statistics_object_oid } from '../catalog/namespace.ts';
import { RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { InvalidObjectAddress, get_relkind_objtype } from '../catalog/objectaddress.ts';
import { errdetail_relkind_not_supported } from '../catalog/pg_class.ts';
import { recordDependencyOn } from '../catalog/pg_depend.ts';
import { recordDependencyOnOwner } from '../catalog/pg_shdepend.ts';
import { CreateComments } from './comment.ts';
import { makeObjectName } from './indexcmds.ts';
import { bms_next_member } from '../nodes/bitmapset.ts';
import { equal } from '../nodes/equalfuncs.ts';
import { lappend } from '../nodes/list.ts';
import { makeVar } from '../nodes/makefuncs.ts';
import { exprCollation, exprType } from '../nodes/nodeFuncs.ts';
import { nodeToString } from '../nodes/outfuncs.ts';
import { pull_varattnos } from '../optimizer/util/var.ts';
import { construct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { buildint2vector } from '../utils/adt/int.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { CacheInvalidateRelcache, CacheInvalidateRelcacheByRelid } from '../utils/cache/inval.ts';
import { get_attgenerated, get_attname, get_namespace_name } from '../utils/cache/lsyscache.ts';
import { GetSysCacheOid, ReleaseSysCache, SearchSysCache1, SearchSysCache2, SearchSysCacheAttName, SearchSysCacheExists } from '../utils/cache/syscache.ts';
import { lookup_type_cache } from '../utils/cache/typcache.ts';
import { errcode, errdetail, errmsg } from '../utils/error/elog.ts';
import { allowSystemTableMods } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../include/access/sysattr.ts';
import { NameData } from '../../include/c.ts';
import { DEPENDENCY_AUTO, DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import { ATTRIBUTE_GENERATED_VIRTUAL } from '../../include/catalog/pg_attribute_d.ts';
import { RELKIND_FOREIGN_TABLE, RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { FormData_pg_statistic_ext } from '../../include/catalog/pg_statistic_ext.ts';
import { Anum_pg_statistic_ext_oid, Anum_pg_statistic_ext_stxexprs, Anum_pg_statistic_ext_stxkeys, Anum_pg_statistic_ext_stxkind, Anum_pg_statistic_ext_stxname, Anum_pg_statistic_ext_stxnamespace, Anum_pg_statistic_ext_stxowner, Anum_pg_statistic_ext_stxrelid, Anum_pg_statistic_ext_stxstattarget, STATS_EXT_DEPENDENCIES, STATS_EXT_EXPRESSIONS, STATS_EXT_MCV, STATS_EXT_NDISTINCT, StatisticExtOidIndexId, StatisticExtRelationId } from '../../include/catalog/pg_statistic_ext_d.ts';
import { StatisticExtDataRelationId } from '../../include/catalog/pg_statistic_ext_data_d.ts';
import { CHAROID } from '../../include/catalog/pg_type_d.ts';
import { STATEXTDATASTXOID, STATEXTNAMENSP, STATEXTOID } from '../../include/catalog/syscache_ids.ts';
import { MAX_STATISTICS_TARGET } from '../../include/commands/vacuum.ts';
import { T_StatsElem, T_Var } from '../../include/nodes/nodes.ts';
import { ACL_CREATE, OBJECT_SCHEMA, OBJECT_STATISTIC_EXT } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { STATS_MAX_DIMENSIONS } from '../../include/statistics/statistics.ts';
import { NoLock, RowExclusiveLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_OK } from '../../include/utils/acl.ts';
import { TYPECACHE_LT_OPR } from '../../include/utils/typcache.ts';
import { $, Arr, Datum, Ptr, asArr, cloneAs, fillAs, newArray, newBytes, toInt16, typed } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, CharGetDatum, Int16GetDatum, NameGetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp, strlcpy, strlen } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { int2vector } from '../../include/c.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { AlterStatsStmt, CreateStatsStmt, StatsElem } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Var } from '../../include/nodes/primnodes.ts';
import type { Integer } from '../../include/nodes/value.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { ArrayType } from '../../include/utils/array.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { TypeCacheEntry } from '../../include/utils/typcache.ts';

/** For error reports. */
const $c = 'statscmds.c';

/** qsort comparator for the attnums in CreateStatistics */
export function compare_int16(a: any, b: any): number {
  const av: number = asArr(a, "i16")[0];
  const bv: number = asArr(b, "i16")[0];
  // this can't overflow if int is wider than int16
  return av - bv;
}

/**
 *   CREATE STATISTICS
 *
 * relids is a list of OIDs of relations specified in the FROM clause, on which
 * the statistics object is defined. We identify the target by the passed-in
 * OID rather than re-resolving stmt->relations by name, so that we operate
 * on exactly the relation the caller looked up. Only a single relation is
 * supported for now.
 */
export function CreateStatistics(relids: List, stmt: CreateStatsStmt, check_rights: boolean): ObjectAddress {
  let nattnums: number = 0;
  let numcols: number = 0;
  const namestr = [null] as Arr<Ptr>;
  let statoid: Oid = 0;
  let namespaceId: Oid = 0;
  const stxowner: Oid = stmt.owner !== 0 ? stmt.owner : GetUserId();
  let htup: HeapTupleData = null;
  let stxkeys: int2vector = null;
  let stxexprs: List = null;
  let exprsDatum: Datum = 0;
  let statrel: RelationData = null;
  let rel: RelationData = null;
  let relid: Oid = InvalidOid;
  // one for each possible type of statistic
  let ntypes: number = 0;
  let stxkind: ArrayType = null;
  let build_ndistinct: boolean = false;
  let build_dependencies: boolean = false;
  let build_mcv: boolean = false;
  let build_expressions: boolean = false;
  let requested_type: boolean = false;
  let i: number = 0;
  let cell: ListCell = null;
  let cell2: ListCell = null;
  // Currently, we only allow the FROM clause to be a single simple table,
  // but later we'll probably allow multiple tables and JOIN syntax.  The
  // grammar and the loop below are already prepared for that, but examining
  // the FROM clause is the caller's job, so all we do here is assert that
  // the caller rejected what we can't support.
  for (let cell__state = { l: relids, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    relid = cell.oid_value;
    // CREATE STATISTICS will influence future execution plans but does
    // not interfere with currently executing plans.  So it should be
    // enough to take only ShareUpdateExclusiveLock on relation,
    // conflicting with ANALYZE and other DDL that sets statistical
    // information, but not with normal queries.
    rel = relation_open(relid, ShareUpdateExclusiveLock);
    // Restrict to allowed relation types
    if (rel.rd_rel.relkind !== RELKIND_RELATION && rel.rd_rel.relkind !== RELKIND_MATVIEW && rel.rd_rel.relkind !== RELKIND_FOREIGN_TABLE && rel.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
      throw ereport(21, $c, 133, 'CreateStatistics')(errcode(151027844), errmsg("cannot define statistics for relation \"%s\"", rel.rd_rel.relname.data), errdetail_relkind_not_supported(rel.rd_rel.relkind));
    }
    // You must own the relation to create stats on it. Skip check if
    // caller doesn't want it.
    if (check_rights && !object_ownercheck(RelationRelationId, rel.rd_id, stxowner)) {
      aclcheck_error(ACLCHECK_NOT_OWNER, get_relkind_objtype(rel.rd_rel.relkind), rel.rd_rel.relname.data);
    }
    // Creating statistics on system catalogs is not allowed
    if (!allowSystemTableMods && IsSystemRelation(rel)) {
      throw ereport(21, $c, 150, 'CreateStatistics')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", rel.rd_rel.relname.data));
    }
  }
  // If the node has a name, split it up and determine creation namespace.
  // If not, put the object in the same namespace as the relation, and cons
  // up a name for it.  (This can happen either via "CREATE STATISTICS ..."
  // or via "CREATE TABLE ... (LIKE)".)
  if (stmt.defnames) {
    namespaceId = QualifiedNameGetCreationNamespace(stmt.defnames, namestr);
  } else {
    namespaceId = rel.rd_rel.relnamespace;
    namestr[0] = ChooseExtendedStatisticName(rel.rd_rel.relname.data, ChooseExtendedStatisticNameAddition(stmt.exprs), $("stat"), namespaceId);
  }
  const stxname = NameData.alloc();
  namestrcpy(stxname, namestr[0]);
  // Check we have creation rights in target namespace.  Skip check if
  // caller doesn't want it.
  if (check_rights) {
    let aclresult: AclResult = 0;
    aclresult = object_aclcheck(NamespaceRelationId, namespaceId, GetUserId(), 512n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(namespaceId));
    }
  }
  // Deal with the possibility that the statistics object already exists.
  if (SearchSysCacheExists(STATEXTNAMENSP, CStringGetDatum(namestr[0]), ObjectIdGetDatum(namespaceId), 0, 0)) {
    if (stmt.if_not_exists) {
      // Since stats objects aren't members of extensions (see comments
      // below), no need for checkMembershipInCurrentExtension here.
      ereport(18, $c, 205, 'CreateStatistics')?.(errcode(290948), errmsg("statistics object \"%s\" already exists, skipping", namestr[0]));
      relation_close(rel, NoLock);
      return cloneAs(ObjectAddress, InvalidObjectAddress);
    }
    throw ereport(21, $c, 213, 'CreateStatistics')(errcode(290948), errmsg("statistics object \"%s\" already exists", namestr[0]));
  }
  // Make sure no more than STATS_MAX_DIMENSIONS columns are used. There
  // might be duplicates and so on, but we'll deal with those later.
  numcols = list_length(stmt.exprs);
  if (numcols > STATS_MAX_DIMENSIONS) {
    throw ereport(21, $c, 224, 'CreateStatistics')(errcode(17039621), errmsg("cannot have more than %d columns in statistics", 8));
  }
  const attnums = new Int16Array(8);
  // Convert the expression list to a simple array of attnums, but also keep
  // a list of more complex expressions.  While at it, enforce some
  // constraints - we don't allow extended statistics on system attributes,
  // and we require the data type to have a less-than operator, if we're
  // building multivariate statistics.
  //
  // There are many ways to "mask" a simple attribute reference as an
  // expression, for example "(a+0)" etc. We can't possibly detect all of
  // them, but we handle at least the simple case with the attribute in
  // parens. There'll always be a way around this, if the user is determined
  // (like the "(a+0)" example), but this makes it somewhat consistent with
  // how indexes treat attributes/expressions.
  for (let cell__state = { l: stmt.exprs, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const selem: StatsElem = cell.ptr_value;
    if (selem.name) { // column reference
      let attname: Ptr = null;
      let atttuple: HeapTupleData = null;
      let attForm: FormData_pg_attribute = null;
      let type: TypeCacheEntry = null;
      attname = selem.name;
      atttuple = SearchSysCacheAttName(relid, attname);
      if (atttuple === null) {
        throw ereport(21, $c, 258, 'CreateStatistics')(errcode(50360452), errmsg("column \"%s\" does not exist", attname));
      }
      attForm = FormData_pg_attribute.of(GETSTRUCT(atttuple));
      // Disallow use of system attributes in extended stats
      if (attForm.attnum <= 0) {
        throw ereport(21, $c, 266, 'CreateStatistics')(errcode(1088), errmsg("statistics creation on system columns is not supported"));
      }
      // Disallow data types without a less-than operator in
      // multivariate statistics.
      if (numcols > 1) {
        type = lookup_type_cache(attForm.atttypid, TYPECACHE_LT_OPR);
        if (type.lt_opr === InvalidOid) {
          throw ereport(21, $c, 278, 'CreateStatistics')(errcode(1088), errmsg("cannot create multivariate statistics on column \"%s\"", attname), errdetail("The type %s has no default btree operator class.", format_type_be(attForm.atttypid)));
        }
      }
      // Treat virtual generated columns as expressions
      if (attForm.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
        let expr: Node = null;
        expr = makeVar(1, attForm.attnum, attForm.atttypid, attForm.atttypmod, attForm.attcollation, 0) as any as Node;
        stxexprs = lappend(stxexprs, expr);
      } else {
        attnums[nattnums] = attForm.attnum;
        nattnums++;
      }
      ReleaseSysCache(atttuple);
    } else if (selem.expr.type === T_Var) {
      // column reference in parens
      const var_: Var = selem.expr as any as Var;
      let type: TypeCacheEntry = null;
      // Disallow use of system attributes in extended stats
      if (var_.varattno <= 0) {
        throw ereport(21, $c, 313, 'CreateStatistics')(errcode(1088), errmsg("statistics creation on system columns is not supported"));
      }
      // Disallow data types without a less-than operator in
      // multivariate statistics.
      if (numcols > 1) {
        type = lookup_type_cache(var_.vartype, TYPECACHE_LT_OPR);
        if (type.lt_opr === InvalidOid) {
          throw ereport(21, $c, 325, 'CreateStatistics')(errcode(1088), errmsg("cannot create multivariate statistics on column \"%s\"", get_attname(relid, var_.varattno, false)), errdetail("The type %s has no default btree operator class.", format_type_be(var_.vartype)));
        }
      }
      // Treat virtual generated columns as expressions
      if (get_attgenerated(relid, var_.varattno) === ATTRIBUTE_GENERATED_VIRTUAL) {
        stxexprs = lappend(stxexprs, var_ as any as Node);
      } else {
        attnums[nattnums] = var_.varattno;
        nattnums++;
      }
    } else {
      // expression
      const expr: Node = selem.expr;
      let atttype: Oid = 0;
      let type: TypeCacheEntry = null;
      const attnums = [null] as Arr<Bitmapset>;
      let k: number = 0;
      pull_varattnos(expr, 1, attnums);
      k = -1;
      while ((k = bms_next_member(attnums[0], k)) >= 0) {
        const attnum: AttrNumber = toInt16(k + FirstLowInvalidHeapAttributeNumber);
        // Disallow expressions referencing system attributes.
        if (attnum <= 0) {
          throw ereport(21, $c, 363, 'CreateStatistics')(errcode(1088), errmsg("statistics creation on system columns is not supported"));
        }
      }
      atttype = exprType(expr);
      // The expression must be of a type that's safe to store in the
      // statistics; e.g., not an anonymous record, whose typmod is only
      // valid in the session that built the statistics.
      CheckAttributeType(null, atttype, exprCollation(expr), null, 0);
      // Disallow data types without a less-than operator in
      // multivariate statistics.
      if (numcols > 1) {
        type = lookup_type_cache(atttype, TYPECACHE_LT_OPR);
        if (type.lt_opr === InvalidOid) {
          throw ereport(21, $c, 385, 'CreateStatistics')(errcode(1088), errmsg("cannot create multivariate statistics on this expression"), errdetail("The type %s has no default btree operator class.", format_type_be(atttype)));
        }
      }
      stxexprs = lappend(stxexprs, expr);
    }
  }
  // Check that at least two columns were specified in the statement, or
  // that we're building statistics on a single expression (or virtual
  // generated column).
  if (numcols < 2 && list_length(stxexprs) !== 1) {
    throw ereport(21, $c, 402, 'CreateStatistics')(errcode(117833860), errmsg("cannot create extended statistics on a single non-virtual column"), errdetail("Univariate statistics are already built for each individual non-virtual table column."));
  }
  // Parse the statistics kinds (not allowed when building univariate
  // statistics).
  if (numcols === 1 && stmt.stat_types !== null) {
    throw ereport(21, $c, 412, 'CreateStatistics')(errcode(1088), errmsg("cannot specify statistics kinds when building univariate statistics"));
  }
  build_ndistinct = false;
  build_dependencies = false;
  build_mcv = false;
  for (let cell__state = { l: stmt.stat_types, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const type: Ptr = cell.ptr_value.sval;
    if (strcmp(type, $("ndistinct")) === 0) {
      build_ndistinct = true;
      requested_type = true;
    } else if (strcmp(type, $("dependencies")) === 0) {
      build_dependencies = true;
      requested_type = true;
    } else if (strcmp(type, $("mcv")) === 0) {
      build_mcv = true;
      requested_type = true;
    } else {
      throw ereport(21, $c, 439, 'CreateStatistics')(errcode(16801924), errmsg("unrecognized statistics kind \"%s\"", type));
    }
  }
  // If no statistic type was specified, build them all (but only when the
  // statistics is defined on more than one column/expression).
  if (!requested_type && numcols >= 2) {
    build_ndistinct = true;
    build_dependencies = true;
    build_mcv = true;
  }
  // When there are non-trivial expressions, build the expression stats
  // automatically. This allows calculating good estimates for stats that
  // consider per-clause estimates (e.g. functional dependencies).
  build_expressions = stxexprs !== null;
  // Sort the attnums, which makes detecting duplicates somewhat easier, and
  // it does not hurt (it does not matter for the contents, unlike for
  // indexes, for example).
  pg_qsort(typed(attnums, "i16"), nattnums, 2, compare_int16);
  // Check for duplicates in the list of columns. The attnums are sorted so
  // just check consecutive elements.
  for (i = 1; i < nattnums; i++) {
    if (attnums[i] === attnums[i - 1]) {
      throw ereport(21, $c, 477, 'CreateStatistics')(errcode(16806020), errmsg("duplicate column name in statistics definition"));
    }
  }
  // Check for duplicate expressions. We do two loops, counting the
  // occurrences of each expression. This is O(N^2) but we only allow small
  // number of expressions and it's not executed often.
  //
  // XXX We don't cross-check attributes and expressions, because it does
  // not seem worth it. In principle we could check that expressions don't
  // contain trivial attribute references like "(a)", but the reasoning is
  // similar to why we don't bother with extracting columns from
  // expressions. It's either expensive or very easy to defeat for
  // determined user, and there's no risk if we allow such statistics (the
  // statistics is useless, but harmless).
  for (let cell__state = { l: stxexprs, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const expr1: Node = cell.ptr_value;
    let cnt: number = 0;
    for (let cell2__state = { l: stxexprs, i: 0 } as ForEachState; cell2__state.l !== null && cell2__state.i < cell2__state.l.length ? (cell2 = ListCell.at(cell2__state.l.elements, cell2__state.i), 1) : (cell2 = null, 0); cell2__state.i++) {
      const expr2: Node = cell2.ptr_value;
      if (equal(expr1, expr2)) {
        cnt += 1;
      }
    }
    // every expression should find at least itself
    if (cnt > 1) {
      throw ereport(21, $c, 512, 'CreateStatistics')(errcode(16806020), errmsg("duplicate expression in statistics definition"));
    }
  }
  // Form an int2vector representation of the sorted column list
  stxkeys = buildint2vector(attnums, nattnums);
  // construct the char array of enabled statistic types
  ntypes = 0;
  const types = newArray<Datum>(4, 0);
  if (build_ndistinct) {
    types[ntypes++] = CharGetDatum(STATS_EXT_NDISTINCT);
  }
  if (build_dependencies) {
    types[ntypes++] = CharGetDatum(STATS_EXT_DEPENDENCIES);
  }
  if (build_mcv) {
    types[ntypes++] = CharGetDatum(STATS_EXT_MCV);
  }
  if (build_expressions) {
    types[ntypes++] = CharGetDatum(STATS_EXT_EXPRESSIONS);
  }
  stxkind = construct_array_builtin(types, ntypes, CHAROID);
  // convert the expressions (if any) to a text datum
  if (stxexprs !== null) {
    let exprsString: Ptr = null;
    exprsString = nodeToString(stxexprs);
    exprsDatum = cstring_to_text(exprsString) ?? 0;
    pfree(exprsString);
  } else {
    exprsDatum = 0;
  }
  statrel = table_open(StatisticExtRelationId, RowExclusiveLock);
  const values = newArray<Datum>(9, 0);
  // Everything seems fine, so let's build the pg_statistic_ext tuple.
  fillAs(values, "datum", 0, 72);
  const nulls = newArray(9, false);
  fillAs(nulls, "bool", 0, 9);
  statoid = GetNewOidWithIndex(statrel, StatisticExtOidIndexId, Anum_pg_statistic_ext_oid);
  values[Anum_pg_statistic_ext_oid - 1] = ObjectIdGetDatum(statoid);
  values[Anum_pg_statistic_ext_stxrelid - 1] = ObjectIdGetDatum(relid);
  values[Anum_pg_statistic_ext_stxname - 1] = NameGetDatum(stxname);
  values[Anum_pg_statistic_ext_stxnamespace - 1] = ObjectIdGetDatum(namespaceId);
  values[Anum_pg_statistic_ext_stxowner - 1] = ObjectIdGetDatum(stxowner);
  values[Anum_pg_statistic_ext_stxkeys - 1] = stxkeys ?? 0;
  nulls[Anum_pg_statistic_ext_stxstattarget - 1] = true;
  values[Anum_pg_statistic_ext_stxkind - 1] = stxkind ?? 0;
  values[Anum_pg_statistic_ext_stxexprs - 1] = exprsDatum;
  if (exprsDatum === 0) {
    nulls[Anum_pg_statistic_ext_stxexprs - 1] = true;
  }
  // insert it into pg_statistic_ext
  htup = heap_form_tuple(statrel.rd_att, values, nulls);
  CatalogTupleInsert(statrel, htup);
  heap_freetuple(htup);
  relation_close(statrel, RowExclusiveLock);
  // We used to create the pg_statistic_ext_data tuple too, but it's not
  // clear what value should the stxdinherit flag have (it depends on
  // whether the rel is partitioned, contains data, etc.)
  if (object_access_hook) {
    RunObjectPostCreateHook(3381, statoid, 0, false);
  }
  // Invalidate relcache so that others see the new statistics object.
  CacheInvalidateRelcache(rel);
  relation_close(rel, NoLock);
  const myself = new ObjectAddress();
  // Add an AUTO dependency on each column used in the stats, so that the
  // stats object goes away if any or all of them get dropped.
  myself.classId = 3381;
  myself.objectId = statoid;
  myself.objectSubId = 0;
  const parentobject = new ObjectAddress();
  // add dependencies for plain column references
  for (i = 0; i < nattnums; i++) {
    parentobject.classId = 1259;
    parentobject.objectId = relid;
    parentobject.objectSubId = attnums[i];
    recordDependencyOn(myself, parentobject, DEPENDENCY_AUTO);
  }
  // If there are no dependencies on a column, give the statistics object an
  // auto dependency on the whole table.  In most cases, this will be
  // redundant, but it might not be if the statistics expressions contain no
  // Vars (which might seem strange but possible). This is consistent with
  // what we do for indexes in index_create.
  //
  // XXX We intentionally don't consider the expressions before adding this
  // dependency, because recordDependencyOnSingleRelExpr may not create any
  // dependencies for whole-row Vars.
  if (nattnums === 0) {
    parentobject.classId = 1259;
    parentobject.objectId = relid;
    parentobject.objectSubId = 0;
    recordDependencyOn(myself, parentobject, DEPENDENCY_AUTO);
  }
  // Store dependencies on anything mentioned in statistics expressions,
  // just like we do for index expressions.
  if (stxexprs) {
    if (check_rights) {
      CheckUsageOnTypesInSingleRelExpr(stxexprs as any as Node, relid, GetUserId());
    }
    recordDependencyOnSingleRelExpr(myself, stxexprs as any as Node, relid, DEPENDENCY_NORMAL, DEPENDENCY_AUTO, false);
  }
  // Also add dependencies on namespace and owner.  These are required
  // because the stats object might have a different namespace and/or owner
  // than the underlying table(s).
  parentobject.classId = 2615;
  parentobject.objectId = namespaceId;
  parentobject.objectSubId = 0;
  recordDependencyOn(myself, parentobject, DEPENDENCY_NORMAL);
  recordDependencyOnOwner(StatisticExtRelationId, statoid, stxowner);
  // XXX probably there should be a recordDependencyOnCurrentExtension call
  // here too, but we'd have to add support for ALTER EXTENSION ADD/DROP
  // STATISTICS, which is more work than it seems worth.
  // Add any requested comment
  if (stmt.stxcomment !== null) {
    CreateComments(statoid, StatisticExtRelationId, 0, stmt.stxcomment);
  }
  // Return stats object's address
  return myself;
}

/** ALTER STATISTICS */
export function AlterStatistics(stmt: AlterStatsStmt): ObjectAddress {
  let rel: RelationData = null;
  let stxoid: Oid = 0;
  let oldtup: HeapTupleData = null;
  let newtup: HeapTupleData = null;
  let newtarget: number = 0;
  let newtarget_default: boolean = false;
  // -1 was used in previous versions for the default setting
  if (stmt.stxstattarget !== null && (stmt.stxstattarget as any as Integer).ival !== -1) {
    newtarget = (stmt.stxstattarget as any as Integer).ival;
    newtarget_default = false;
  } else {
    newtarget_default = true;
  }
  if (!newtarget_default) {
    // Limit statistics target to a sane range
    if (newtarget < 0) {
      throw ereport(21, $c, 692, 'AlterStatistics')(errcode(50856066), errmsg("statistics target %d is too low", newtarget));
    } else if (newtarget > MAX_STATISTICS_TARGET) {
      newtarget = MAX_STATISTICS_TARGET;
      ereport(19, $c, 700, 'AlterStatistics')?.(errcode(50856066), errmsg("lowering statistics target to %d", newtarget));
    }
  }
  // lookup OID of the statistics object
  stxoid = get_statistics_object_oid(stmt.defnames, stmt.missing_ok);
  // If we got here and the OID is not valid, it means the statistics object
  // does not exist, but the command specified IF EXISTS. So report this as
  // a simple NOTICE and we're done.
  if (stxoid === 0) {
    const schemaname = [null] as Arr<Ptr>;
    const statname = [null] as Arr<Ptr>;
    DeconstructQualifiedName(stmt.defnames, schemaname, statname);
    if (schemaname[0]) {
      ereport(18, $c, 725, 'AlterStatistics')?.(errmsg("statistics object \"%s.%s\" does not exist, skipping", schemaname[0], statname[0]));
    } else {
      ereport(18, $c, 729, 'AlterStatistics')?.(errmsg("statistics object \"%s\" does not exist, skipping", statname[0]));
    }
    return cloneAs(ObjectAddress, InvalidObjectAddress);
  }
  // Search pg_statistic_ext
  rel = table_open(StatisticExtRelationId, RowExclusiveLock);
  oldtup = SearchSysCache1(STATEXTOID, ObjectIdGetDatum(stxoid));
  if (oldtup === null) {
    throw elog(21, $c, 741, 'AlterStatistics')("cache lookup failed for extended statistics object %u", stxoid);
  }
  // Must be owner of the existing statistics object
  if (!object_ownercheck(StatisticExtRelationId, stxoid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_STATISTIC_EXT, NameListToString(stmt.defnames));
  }
  const repl_val = newArray<Datum>(9, 0);
  // Build new tuple.
  fillAs(repl_val, "datum", 0, 72);
  const repl_null = newArray(9, false);
  fillAs(repl_null, "bool", 0, 9);
  const repl_repl = newArray(9, false);
  fillAs(repl_repl, "bool", 0, 9);
  // replace the stxstattarget column
  repl_repl[Anum_pg_statistic_ext_stxstattarget - 1] = true;
  if (!newtarget_default) {
    repl_val[Anum_pg_statistic_ext_stxstattarget - 1] = Int16GetDatum(toInt16(newtarget));
  } else {
    repl_null[Anum_pg_statistic_ext_stxstattarget - 1] = true;
  }
  newtup = heap_modify_tuple(oldtup, rel.rd_att, repl_val, repl_null, repl_repl);
  // Update system catalog.
  CatalogTupleUpdate(rel, newtup.t_self, newtup);
  if (object_access_hook) {
    RunObjectPostAlterHook(3381, stxoid, 0, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 3381;
  address.objectId = stxoid;
  address.objectSubId = 0;
  // NOTE: because we only support altering the statistics target, not the
  // other fields, there is no need to update dependencies.
  heap_freetuple(newtup);
  ReleaseSysCache(oldtup);
  table_close(rel, RowExclusiveLock);
  return address;
}

/**
 * Delete entry in pg_statistic_ext_data catalog. We don't know if the row
 * exists, so don't error out.
 */
export function RemoveStatisticsDataById(statsOid: Oid, inh: boolean): void {
  let relation: RelationData = null;
  let tup: HeapTupleData = null;
  relation = table_open(StatisticExtDataRelationId, RowExclusiveLock);
  tup = SearchSysCache2(STATEXTDATASTXOID, ObjectIdGetDatum(statsOid), BoolGetDatum(inh));
  // We don't know if the data row for inh value exists.
  if (tup !== null) {
    CatalogTupleDelete(relation, tup.t_self);
    ReleaseSysCache(tup);
  }
  table_close(relation, RowExclusiveLock);
}

/** Guts of statistics object deletion. */
export function RemoveStatisticsById(statsOid: Oid): void {
  let relation: RelationData = null;
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let statext: FormData_pg_statistic_ext = null;
  let relid: Oid = 0;
  // Delete the pg_statistic_ext tuple.  Also send out a cache inval on the
  // associated table, so that dependent plans will be rebuilt.
  relation = table_open(StatisticExtRelationId, RowExclusiveLock);
  tup = SearchSysCache1(STATEXTOID, ObjectIdGetDatum(statsOid));
  if (tup === null) { // should not happen
    throw elog(21, $c, 830, 'RemoveStatisticsById')("cache lookup failed for statistics object %u", statsOid);
  }
  statext = FormData_pg_statistic_ext.of(GETSTRUCT(tup));
  relid = statext.stxrelid;
  // Delete the pg_statistic_ext_data tuples holding the actual statistical
  // data. There might be data with/without inheritance, so attempt deleting
  // both. We lock the user table first, to prevent other processes (e.g.
  // DROP STATISTICS) from removing the row concurrently.
  rel = table_open(relid, ShareUpdateExclusiveLock);
  RemoveStatisticsDataById(statsOid, true);
  RemoveStatisticsDataById(statsOid, false);
  CacheInvalidateRelcacheByRelid(relid);
  CatalogTupleDelete(relation, tup.t_self);
  ReleaseSysCache(tup);
  // Keep lock until the end of the transaction.
  table_close(rel, NoLock);
  table_close(relation, RowExclusiveLock);
}

/**
 * Select a nonconflicting name for a new statistics object.
 *
 * name1, name2, and label are used the same way as for makeObjectName(),
 * except that the label can't be NULL; digits will be appended to the label
 * if needed to create a name that is unique within the specified namespace.
 *
 * Returns a palloc'd string.
 *
 * Note: it is theoretically possible to get a collision anyway, if someone
 * else chooses the same name concurrently.  This is fairly unlikely to be
 * a problem in practice, especially if one is holding a share update
 * exclusive lock on the relation identified by name1.  However, if choosing
 * multiple names within a single command, you'd better create the new object
 * and do CommandCounterIncrement before choosing the next one!
 */
export function ChooseExtendedStatisticName(name1: Ptr, name2: Ptr, label: Ptr, namespaceid: Oid): Ptr {
  let pass: number = 0;
  let stxname: Ptr = null;
  const modlabel = newBytes(64);
  // try the unmodified label first
  strlcpy(modlabel, label, 64);
  for (;;) {
    let existingstats: Oid = 0;
    stxname = makeObjectName(name1, name2, modlabel);
    existingstats = GetSysCacheOid(STATEXTNAMENSP, 1, stxname ?? 0, ObjectIdGetDatum(namespaceid), 0, 0);
    if (existingstats === 0) {
      break;
    }
    // found a conflict, so try a new name component
    pfree(stxname);
    pg_snprintf(modlabel, 64, "%s%d", label, ++pass);
  }
  return stxname;
}

/**
 * Generate "name2" for a new statistics object given the list of column
 * names for it.  This will be passed to ChooseExtendedStatisticName along
 * with the parent table name and a suitable label.
 *
 * We know that less than NAMEDATALEN characters will actually be used,
 * so we can truncate the result once we've generated that many.
 *
 * XXX see also ChooseForeignKeyConstraintNameAddition and
 * ChooseIndexNameAddition.
 */
export function ChooseExtendedStatisticNameAddition(exprs: List): Ptr {
  let buflen: number = 0;
  let lc: ListCell = null;
  const buf = newBytes(128);
  buf.$m.i8[buf.$o] = 0 /* \x0 */;
  for (let lc__state = { l: exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const selem: StatsElem = lc.ptr_value;
    let name: Ptr = null;
    // It should be one of these, but just skip if it happens not to be
    if ((selem as any as Node).type !== T_StatsElem) {
      continue;
    }
    name = selem.name;
    if (buflen > 0) {
      buf.$m.i8[buf.$o + buflen++] = 95 /* '_' */; // insert _ between names
    }
    // We use fixed 'expr' for expressions, which have empty column names.
    // For indexes this is handled in ChooseIndexColumnNames, but we have
    // no such function for stats and it does not seem worth adding. If a
    // better name is needed, the user can specify it explicitly.
    if (name === null) {
      name = $("expr");
    }
    // At this point we have buflen <= NAMEDATALEN.  name should be less
    // than NAMEDATALEN already, but use strlcpy for paranoia.
    strlcpy(buf.$add(buflen), name, NAMEDATALEN);
    buflen = buflen + strlen(buf.$add(buflen)) | 0;
    if (buflen >= NAMEDATALEN) {
      break;
    }
  }
  return pstrdup(buf);
}

/**
 * StatisticsGetRelation: given a statistics object's OID, get the OID of
 * the relation it is defined on.  Uses the system cache.
 */
export function StatisticsGetRelation(statId: Oid, missing_ok: boolean): Oid {
  let tuple: HeapTupleData = null;
  let stx: FormData_pg_statistic_ext = null;
  let result: Oid = 0;
  tuple = SearchSysCache1(STATEXTOID, ObjectIdGetDatum(statId));
  if (tuple === null) {
    if (missing_ok) {
      return InvalidOid;
    }
    throw elog(21, $c, 975, 'StatisticsGetRelation')("cache lookup failed for statistics object %u", statId);
  }
  stx = FormData_pg_statistic_ext.of(GETSTRUCT(tuple));
  result = stx.stxrelid;
  ReleaseSysCache(tuple);
  return result;
}
