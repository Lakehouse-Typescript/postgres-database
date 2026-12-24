// enum.c
//   I/O functions, operators, aggregates etc for enum types
//
// Copyright (c) 2006-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/enum.c
import { ScanKeyInit } from '../../access/common/scankey.ts';
import { systable_beginscan_ordered, systable_endscan_ordered, systable_getnext_ordered } from '../../access/index/genam.ts';
import { index_close, index_open } from '../../access/index/indexam.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { TransactionIdDidCommit } from '../../access/transam/transam.ts';
import { EnumUncommitted } from '../../catalog/pg_enum.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgtext, pq_sendtext } from '../../libpq/pqformat.ts';
import { TransactionIdIsInProgress } from '../../storage/ipc/procarray.ts';
import { construct_array } from './arrayfuncs.ts';
import { format_type_be } from './format_type.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCache2 } from '../cache/syscache.ts';
import { compare_values_of_enum, lookup_type_cache } from '../cache/typcache.ts';
import { errcode, errhint, errmsg } from '../error/elog.ts';
import { get_fn_expr_argtype } from '../fmgr/fmgr.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { GETSTRUCT, HeapTupleHeaderGetXmin, HeapTupleHeaderXminCommitted } from '../../../include/access/htup_details.inline.ts';
import { BackwardScanDirection, ForwardScanDirection } from '../../../include/access/sdir.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../../include/access/stratnum.ts';
import { FormData_pg_enum } from '../../../include/catalog/pg_enum.ts';
import { Anum_pg_enum_enumtypid, EnumRelationId, EnumTypIdSortOrderIndexId } from '../../../include/catalog/pg_enum_d.ts';
import { TYPALIGN_INT } from '../../../include/catalog/pg_type_d.ts';
import { ENUMOID, ENUMTYPOIDNAME } from '../../../include/catalog/syscache_ids.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { F_OIDEQ } from '../../../include/utils/fmgroids.ts';
import { Arr, Datum, Ptr, newArray, reallocArr } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetCString, DatumGetObjectId, DatumGetPointer, Int32GetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { ereport, errsave } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysScanDescData } from '../../../include/access/relscan.ts';
import type { ScanDirection } from '../../../include/access/sdir.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ArrayType } from '../../../include/utils/array.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

/** For error reports. */
const $c = 'enum.c';

/**
 * Disallow use of an uncommitted pg_enum tuple.
 *
 * We need to make sure that uncommitted enum values don't get into indexes.
 * If they did, and if we then rolled back the pg_enum addition, we'd have
 * broken the index because value comparisons will not work reliably without
 * an underlying pg_enum entry.  (Note that removal of the heap entry
 * containing an enum value is not sufficient to ensure that it doesn't appear
 * in upper levels of indexes.)  To do this we prevent an uncommitted row from
 * being used for any SQL-level purpose.  This is stronger than necessary,
 * since the value might not be getting inserted into a table or there might
 * be no index on its column, but it's easy to enforce centrally.
 *
 * However, it's okay to allow use of uncommitted values belonging to enum
 * types that were themselves created in the same transaction, because then
 * any such index would also be new and would go away altogether on rollback.
 * We don't implement that fully right now, but we do allow free use of enum
 * values created during CREATE TYPE AS ENUM, which are surely of the same
 * lifespan as the enum type.  (This case is required by "pg_restore -1".)
 * Values added by ALTER TYPE ADD VALUE are also allowed if the enum type
 * is known to have been created earlier in the same transaction.  (Note that
 * we have to track that explicitly; comparing tuple xmins is insufficient,
 * because the type tuple might have been updated in the current transaction.
 * Subtransactions also create hazards to be accounted for; currently,
 * pg_enum.c only handles ADD VALUE at the outermost transaction level.)
 *
 * This function needs to be called (directly or indirectly) in any of the
 * functions below that could return an enum value to SQL operations.
 */
export function check_safe_enum_use(enumval_tup: HeapTupleData): void {
  let xmin: TransactionId = 0;
  const en: FormData_pg_enum = FormData_pg_enum.of(GETSTRUCT(enumval_tup));
  // If the row is hinted as committed, it's surely safe.  This provides a
  // fast path for all normal use-cases.
  if (HeapTupleHeaderXminCommitted(enumval_tup.t_data)) {
    return;
  }
  // Usually, a row would get hinted as committed when it's read or loaded
  // into syscache; but just in case not, let's check the xmin directly.
  xmin = HeapTupleHeaderGetXmin(enumval_tup.t_data);
  if (!TransactionIdIsInProgress(xmin) && TransactionIdDidCommit(xmin)) {
    return;
  }
  // Check if the enum value is listed as uncommitted.  If not, it's safe,
  // because it can't be shorter-lived than its owning type.  (This'd also
  // be false for values made by other transactions; but the previous tests
  // should have handled all of those.)
  if (!EnumUncommitted(en.oid)) {
    return;
  }
  // There might well be other tests we could do here to narrow down the
  // unsafe conditions, but for now just raise an exception.
  throw ereport(21, $c, 97, 'check_safe_enum_use')(errcode(67240261), errmsg("unsafe use of new value \"%s\" of enum type %s", en.enumlabel.data, format_type_be(en.enumtypid)), errhint("New enum values must be committed before they can be used."));
}

/** Basic I/O support */
export function enum_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const name: Ptr = DatumGetCString(fcinfo.args[0].value);
  const enumtypoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const escontext: Node = fcinfo.context;
  let enumoid: Oid = 0;
  let tup: HeapTupleData = null;
  // must check length to prevent Assert failure within SearchSysCache
  if (strlen(name) >= NAMEDATALEN) {
    errsave(escontext, $c, 119, 'enum_in')?.(errcode(33685634), errmsg("invalid input value for enum %s: \"%s\"", format_type_be(enumtypoid), name));
    return 0;
  }
  tup = SearchSysCache2(ENUMTYPOIDNAME, ObjectIdGetDatum(enumtypoid), CStringGetDatum(name));
  if (tup === null) {
    errsave(escontext, $c, 129, 'enum_in')?.(errcode(33685634), errmsg("invalid input value for enum %s: \"%s\"", format_type_be(enumtypoid), name));
    return 0;
  }
  // Check it's safe to use in SQL.  Perhaps we should take the trouble to
  // report "unsafe use" softly; but it's unclear that it's worth the
  // trouble, or indeed that that is a legitimate bad-input case at all
  // rather than an implementation shortcoming.
  check_safe_enum_use(tup);
  // This comes from pg_enum.oid and stores system oids in user tables. This
  // oid must be preserved by binary upgrades.
  enumoid = FormData_pg_enum.of(GETSTRUCT(tup)).oid;
  ReleaseSysCache(tup);
  return ObjectIdGetDatum(enumoid);
}

export function enum_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const enumval: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: Ptr = null;
  let tup: HeapTupleData = null;
  let en: FormData_pg_enum = null;
  tup = SearchSysCache1(ENUMOID, ObjectIdGetDatum(enumval));
  if (tup === null) {
    throw ereport(21, $c, 164, 'enum_out')(errcode(50462850), errmsg("invalid internal value for enum: %u", enumval));
  }
  en = FormData_pg_enum.of(GETSTRUCT(tup));
  result = pstrdup(en.enumlabel.data);
  ReleaseSysCache(tup);
  return CStringGetDatum(result);
}

/** Binary I/O support */
export function enum_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const enumtypoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  let enumoid: Oid = 0;
  let tup: HeapTupleData = null;
  let name: Ptr = null;
  const nbytes = [0];
  name = pq_getmsgtext(buf, buf.len - buf.cursor, nbytes);
  // must check length to prevent Assert failure within SearchSysCache
  if (strlen(name) >= NAMEDATALEN) {
    throw ereport(21, $c, 192, 'enum_recv')(errcode(33685634), errmsg("invalid input value for enum %s: \"%s\"", format_type_be(enumtypoid), name));
  }
  tup = SearchSysCache2(ENUMTYPOIDNAME, ObjectIdGetDatum(enumtypoid), CStringGetDatum(name));
  if (tup === null) {
    throw ereport(21, $c, 202, 'enum_recv')(errcode(33685634), errmsg("invalid input value for enum %s: \"%s\"", format_type_be(enumtypoid), name));
  }
  // check it's safe to use in SQL
  check_safe_enum_use(tup);
  enumoid = FormData_pg_enum.of(GETSTRUCT(tup)).oid;
  ReleaseSysCache(tup);
  pfree(name);
  return ObjectIdGetDatum(enumoid);
}

export function enum_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const enumval: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let tup: HeapTupleData = null;
  let en: FormData_pg_enum = null;
  tup = SearchSysCache1(ENUMOID, ObjectIdGetDatum(enumval));
  if (tup === null) {
    throw ereport(21, $c, 230, 'enum_send')(errcode(50462850), errmsg("invalid internal value for enum: %u", enumval));
  }
  en = FormData_pg_enum.of(GETSTRUCT(tup));
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendtext(buf, en.enumlabel.data, strlen(en.enumlabel.data) | 0);
  ReleaseSysCache(tup);
  return pq_endtypsend(buf) ?? 0;
}

// Comparison functions and related

/**
 * enum_cmp_internal is the common engine for all the visible comparison
 * functions, except for enum_eq and enum_ne which can just check for OID
 * equality directly.
 */
export function enum_cmp_internal(arg1: Oid, arg2: Oid, fcinfo: FunctionCallInfoBaseData): number {
  let tcache: TypeCacheEntry = null;
  // We don't need the typcache except in the hopefully-uncommon case that
  // one or both Oids are odd.  This means that cursory testing of code that
  // fails to pass flinfo to an enum comparison function might not disclose
  // the oversight.  To make such errors more obvious, Assert that we have a
  // place to cache even when we take a fast-path exit.
  // Equal OIDs are equal no matter what
  if (arg1 === arg2) {
    return 0;
  }
  // Fast path: even-numbered Oids are known to compare correctly
  if ((arg1 & 1) === 0 && (arg2 & 1) === 0) {
    if (arg1 < arg2) {
      return -1;
    } else {
      return 1;
    }
  }
  // Locate the typcache entry for the enum type
  tcache = fcinfo.flinfo.fn_extra;
  if (tcache === null) {
    let enum_tup: HeapTupleData = null;
    let en: FormData_pg_enum = null;
    let typeoid: Oid = 0;
    // Get the OID of the enum type containing arg1
    enum_tup = SearchSysCache1(ENUMOID, ObjectIdGetDatum(arg1));
    if (enum_tup === null) {
      throw ereport(21, $c, 289, 'enum_cmp_internal')(errcode(50462850), errmsg("invalid internal value for enum: %u", arg1));
    }
    en = FormData_pg_enum.of(GETSTRUCT(enum_tup));
    typeoid = en.enumtypid;
    ReleaseSysCache(enum_tup);
    // Now locate and remember the typcache entry
    tcache = lookup_type_cache(typeoid, 0);
    fcinfo.flinfo.fn_extra = tcache;
  }
  // The remaining comparison logic is in typcache.c
  return compare_values_of_enum(tcache, arg1, arg2);
}

export function enum_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const b: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return BoolGetDatum(enum_cmp_internal(a, b, fcinfo) < 0);
}

export function enum_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const b: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return BoolGetDatum(enum_cmp_internal(a, b, fcinfo) <= 0);
}

export function enum_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const b: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return BoolGetDatum(a === b);
}

export function enum_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const b: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return BoolGetDatum(a !== b);
}

export function enum_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const b: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return BoolGetDatum(enum_cmp_internal(a, b, fcinfo) >= 0);
}

export function enum_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const b: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return BoolGetDatum(enum_cmp_internal(a, b, fcinfo) > 0);
}

export function enum_smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const b: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return ObjectIdGetDatum(enum_cmp_internal(a, b, fcinfo) < 0 ? a : b);
}

export function enum_larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const b: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return ObjectIdGetDatum(enum_cmp_internal(a, b, fcinfo) > 0 ? a : b);
}

export function enum_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const b: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return Int32GetDatum(enum_cmp_internal(a, b, fcinfo));
}

// Enum programming support functions

/** enum_endpoint: common code for enum_first/enum_last */
export function enum_endpoint(enumtypoid: Oid, direction: ScanDirection): Oid {
  let enum_rel: RelationData = null;
  let enum_idx: RelationData = null;
  let enum_scan: SysScanDescData = null;
  let enum_tuple: HeapTupleData = null;
  let minmax: Oid = 0;
  const skey = new ScanKeyData();
  // Find the first/last enum member using pg_enum_typid_sortorder_index.
  // Note we must not use the syscache.  See comments for RenumberEnumType
  // in catalog/pg_enum.c for more info.
  ScanKeyInit(skey, Anum_pg_enum_enumtypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(enumtypoid));
  enum_rel = table_open(EnumRelationId, AccessShareLock);
  enum_idx = index_open(EnumTypIdSortOrderIndexId, AccessShareLock);
  enum_scan = systable_beginscan_ordered(enum_rel, enum_idx, null, 1, skey);
  enum_tuple = systable_getnext_ordered(enum_scan, direction);
  if (enum_tuple !== null) {
    // check it's safe to use in SQL
    check_safe_enum_use(enum_tuple);
    minmax = FormData_pg_enum.of(GETSTRUCT(enum_tuple)).oid;
  } else {
    // should only happen with an empty enum
    minmax = InvalidOid;
  }
  systable_endscan_ordered(enum_scan);
  index_close(enum_idx, AccessShareLock);
  table_close(enum_rel, AccessShareLock);
  return minmax;
}

export function enum_first(fcinfo: FunctionCallInfoBaseData): Datum {
  let enumtypoid: Oid = 0;
  let min: Oid = 0;
  // We rely on being able to get the specific enum type from the calling
  // expression tree.  Notice that the actual value of the argument isn't
  // examined at all; in particular it might be NULL.
  enumtypoid = get_fn_expr_argtype(fcinfo.flinfo, 0);
  if (enumtypoid === InvalidOid) {
    throw ereport(21, $c, 449, 'enum_first')(errcode(1088), errmsg("could not determine actual enum type"));
  }
  // Get the OID using the index
  min = enum_endpoint(enumtypoid, ForwardScanDirection);
  if (min === 0) {
    throw ereport(21, $c, 457, 'enum_first')(errcode(325), errmsg("enum %s contains no values", format_type_be(enumtypoid)));
  }
  return ObjectIdGetDatum(min);
}

export function enum_last(fcinfo: FunctionCallInfoBaseData): Datum {
  let enumtypoid: Oid = 0;
  let max: Oid = 0;
  // We rely on being able to get the specific enum type from the calling
  // expression tree.  Notice that the actual value of the argument isn't
  // examined at all; in particular it might be NULL.
  enumtypoid = get_fn_expr_argtype(fcinfo.flinfo, 0);
  if (enumtypoid === InvalidOid) {
    throw ereport(21, $c, 478, 'enum_last')(errcode(1088), errmsg("could not determine actual enum type"));
  }
  // Get the OID using the index
  max = enum_endpoint(enumtypoid, 4294967295);
  if (max === 0) {
    throw ereport(21, $c, 486, 'enum_last')(errcode(325), errmsg("enum %s contains no values", format_type_be(enumtypoid)));
  }
  return ObjectIdGetDatum(max);
}

/** 2-argument variant of enum_range */
export function enum_range_bounds(fcinfo: FunctionCallInfoBaseData): Datum {
  let lower: Oid = 0;
  let upper: Oid = 0;
  let enumtypoid: Oid = 0;
  if (fcinfo.args[0].isnull) {
    lower = InvalidOid;
  } else {
    lower = DatumGetObjectId(fcinfo.args[0].value);
  }
  if (fcinfo.args[1].isnull) {
    upper = InvalidOid;
  } else {
    upper = DatumGetObjectId(fcinfo.args[1].value);
  }
  // We rely on being able to get the specific enum type from the calling
  // expression tree.  The generic type mechanism should have ensured that
  // both are of the same type.
  enumtypoid = get_fn_expr_argtype(fcinfo.flinfo, 0);
  if (enumtypoid === InvalidOid) {
    throw ereport(21, $c, 518, 'enum_range_bounds')(errcode(1088), errmsg("could not determine actual enum type"));
  }
  return enum_range_internal(enumtypoid, lower, upper) ?? 0;
}

/** 1-argument variant of enum_range */
export function enum_range_all(fcinfo: FunctionCallInfoBaseData): Datum {
  let enumtypoid: Oid = 0;
  // We rely on being able to get the specific enum type from the calling
  // expression tree.  Notice that the actual value of the argument isn't
  // examined at all; in particular it might be NULL.
  enumtypoid = get_fn_expr_argtype(fcinfo.flinfo, 0);
  if (enumtypoid === InvalidOid) {
    throw ereport(21, $c, 538, 'enum_range_all')(errcode(1088), errmsg("could not determine actual enum type"));
  }
  return enum_range_internal(enumtypoid, 0, 0) ?? 0;
}

export function enum_range_internal(enumtypoid: Oid, lower: Oid, upper: Oid): ArrayType {
  let result: ArrayType = null;
  let enum_rel: RelationData = null;
  let enum_idx: RelationData = null;
  let enum_scan: SysScanDescData = null;
  let enum_tuple: HeapTupleData = null;
  let elems: Arr<Datum> = null;
  let max: number = 0;
  let cnt: number = 0;
  let left_found: boolean = false;
  const skey = new ScanKeyData();
  // Scan the enum members in order using pg_enum_typid_sortorder_index.
  // Note we must not use the syscache.  See comments for RenumberEnumType
  // in catalog/pg_enum.c for more info.
  ScanKeyInit(skey, Anum_pg_enum_enumtypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(enumtypoid));
  enum_rel = table_open(EnumRelationId, AccessShareLock);
  enum_idx = index_open(EnumTypIdSortOrderIndexId, AccessShareLock);
  enum_scan = systable_beginscan_ordered(enum_rel, enum_idx, null, 1, skey);
  max = 64;
  elems = newArray<Datum>(max, 0);
  cnt = 0;
  left_found = lower === 0;
  while ((enum_tuple = systable_getnext_ordered(enum_scan, ForwardScanDirection)) !== null) {
    const enum_oid: Oid = FormData_pg_enum.of(GETSTRUCT(enum_tuple)).oid;
    if (!left_found && lower === enum_oid) {
      left_found = true;
    }
    if (left_found) {
      // check it's safe to use in SQL
      check_safe_enum_use(enum_tuple);
      if (cnt >= max) {
        max = max * 2;
        elems = reallocArr(elems, "datum", max * 8);
      }
      elems[cnt++] = ObjectIdGetDatum(enum_oid);
    }
    if (upper !== 0 && upper === enum_oid) {
      break;
    }
  }
  systable_endscan_ordered(enum_scan);
  index_close(enum_idx, AccessShareLock);
  table_close(enum_rel, AccessShareLock);
  // and build the result array
  // note this hardwires some details about the representation of Oid
  result = construct_array(elems, cnt, enumtypoid, 4, true, TYPALIGN_INT);
  pfree(elems);
  return result;
}
