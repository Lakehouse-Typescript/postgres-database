// amcmds.c
//   Routines for SQL commands that manipulate access methods.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/amcmds.c
import { heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { GetNewOidWithIndex } from '../catalog/catalog.ts';
import { CatalogTupleInsert } from '../catalog/indexing.ts';
import { RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { recordDependencyOn, recordDependencyOnCurrentExtension } from '../catalog/pg_depend.ts';
import { LookupFuncName } from '../parser/parse_func.ts';
import { format_type_extended } from '../utils/adt/format_type.ts';
import { namein } from '../utils/adt/name.ts';
import { get_func_name, get_func_rettype } from '../utils/cache/lsyscache.ts';
import { GetSysCacheOid, ReleaseSysCache, SearchSysCache1 } from '../utils/cache/syscache.ts';
import { errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { DirectFunctionCall1Coll } from '../utils/fmgr/fmgr.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_am } from '../../include/catalog/pg_am.ts';
import { AMTYPE_INDEX, AMTYPE_TABLE, AccessMethodRelationId, AmOidIndexId, Anum_pg_am_amhandler, Anum_pg_am_amname, Anum_pg_am_amtype, Anum_pg_am_oid } from '../../include/catalog/pg_am_d.ts';
import { ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { INDEX_AM_HANDLEROID, INTERNALOID, TABLE_AM_HANDLEROID } from '../../include/catalog/pg_type_d.ts';
import { AMNAME, AMOID } from '../../include/catalog/syscache_ids.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { $, Arr, Datum, Ptr, fillAs, newArray } from '../../runtime/c.ts';
import { CStringGetDatum, CharGetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { CreateAmStmt } from '../../include/nodes/parsenodes.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'amcmds.c';

/**
 * CreateAccessMethod
 *   Registers a new access method.
 */
export function CreateAccessMethod(stmt: CreateAmStmt): ObjectAddress {
  let rel: RelationData = null;
  let amoid: Oid = 0;
  let amhandler: Oid = 0;
  let tup: HeapTupleData = null;
  rel = table_open(AccessMethodRelationId, RowExclusiveLock);
  // Must be superuser
  if (!superuser()) {
    throw ereport(21, $c, 58, 'CreateAccessMethod')(errcode(16797828), errmsg("permission denied to create access method \"%s\"", stmt.amname), errhint("Must be superuser to create an access method."));
  }
  // Check if name is used
  amoid = GetSysCacheOid(AMNAME, 1, CStringGetDatum(stmt.amname), 0, 0, 0);
  if (amoid !== 0) {
    throw ereport(21, $c, 69, 'CreateAccessMethod')(errcode(290948), errmsg("access method \"%s\" already exists", stmt.amname));
  }
  // Get the handler function oid, verifying the AM type while at it.
  amhandler = lookup_am_handler_func(stmt.handler_name, stmt.amtype);
  const values = newArray<Datum>(4, 0);
  // Insert tuple into pg_am.
  fillAs(values, "datum", 0, 32);
  const nulls = newArray(4, false);
  fillAs(nulls, "bool", 0, 4);
  amoid = GetNewOidWithIndex(rel, AmOidIndexId, Anum_pg_am_oid);
  values[Anum_pg_am_oid - 1] = ObjectIdGetDatum(amoid);
  values[Anum_pg_am_amname - 1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(stmt.amname));
  values[Anum_pg_am_amhandler - 1] = ObjectIdGetDatum(amhandler);
  values[Anum_pg_am_amtype - 1] = CharGetDatum(stmt.amtype);
  tup = heap_form_tuple(rel.rd_att, values, nulls);
  CatalogTupleInsert(rel, tup);
  heap_freetuple(tup);
  const myself = new ObjectAddress();
  myself.classId = AccessMethodRelationId;
  myself.objectId = amoid;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  // Record dependency on handler function
  referenced.classId = ProcedureRelationId;
  referenced.objectId = amhandler;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  recordDependencyOnCurrentExtension(myself, false);
  if (object_access_hook) {
    RunObjectPostCreateHook(2601, amoid, 0, false);
  }
  table_close(rel, RowExclusiveLock);
  return myself;
}

/**
 * get_am_type_oid
 *   Worker for various get_am_*_oid variants
 *
 * If missing_ok is false, throw an error if access method not found.  If
 * true, just return InvalidOid.
 *
 * If amtype is not '\0', an error is raised if the AM found is not of the
 * given type.
 */
export function get_am_type_oid(amname: Ptr, amtype: number, missing_ok: boolean): Oid {
  let tup: HeapTupleData = null;
  let oid: Oid = InvalidOid;
  tup = SearchSysCache1(AMNAME, CStringGetDatum(amname));
  if (tup !== null) {
    const amform: FormData_pg_am = FormData_pg_am.of(GETSTRUCT(tup));
    if (amtype !== 0 /* \x0 */ && amform.amtype !== amtype) {
      throw ereport(21, $c, 141, 'get_am_type_oid')(errcode(325), errmsg("access method \"%s\" is not of type %s", amform.amname.data, get_am_type_string(amtype)));
    }
    oid = amform.oid;
    ReleaseSysCache(tup);
  }
  if (oid === 0 && !missing_ok) {
    throw ereport(21, $c, 152, 'get_am_type_oid')(errcode(67137668), errmsg("access method \"%s\" does not exist", amname));
  }
  return oid;
}

/**
 * get_index_am_oid - given an access method name, look up its OID
 *   and verify it corresponds to an index AM.
 */
export function get_index_am_oid(amname: Ptr, missing_ok: boolean): Oid {
  return get_am_type_oid(amname, AMTYPE_INDEX, missing_ok);
}

/**
 * get_table_am_oid - given an access method name, look up its OID
 *   and verify it corresponds to a table AM.
 */
export function get_table_am_oid(amname: Ptr, missing_ok: boolean): Oid {
  return get_am_type_oid(amname, AMTYPE_TABLE, missing_ok);
}

/**
 * get_am_oid - given an access method name, look up its OID.
 *   The type is not checked.
 */
export function get_am_oid(amname: Ptr, missing_ok: boolean): Oid {
  return get_am_type_oid(amname, 0 /* \x0 */, missing_ok);
}

/** get_am_name - given an access method OID, look up its name. */
export function get_am_name(amOid: Oid): Ptr {
  let tup: HeapTupleData = null;
  let result: Ptr = null;
  tup = SearchSysCache1(AMOID, ObjectIdGetDatum(amOid));
  if (tup !== null) {
    const amform: FormData_pg_am = FormData_pg_am.of(GETSTRUCT(tup));
    result = pstrdup(amform.amname.data);
    ReleaseSysCache(tup);
  }
  return result;
}

/** Convert single-character access method type into string for error reporting. */
export function get_am_type_string(amtype: number): Ptr {
  switch (amtype) {
    case AMTYPE_INDEX:
      return $("INDEX");
    case AMTYPE_TABLE:
      return $("TABLE");
    default:
      // shouldn't happen
      throw elog(21, $c, 222, 'get_am_type_string')("invalid access method type '%c'", amtype);
      return null; // keep compiler quiet
  }
}

/**
 * Convert a handler function name to an Oid.  If the return type of the
 * function doesn't match the given AM type, an error is raised.
 *
 * This function either return valid function Oid or throw an error.
 */
export function lookup_am_handler_func(handler_name: List, amtype: number): Oid {
  let handlerOid: Oid = 0;
  let expectedType: Oid = InvalidOid;
  if (handler_name === null) {
    throw ereport(21, $c, 241, 'lookup_am_handler_func')(errcode(52461700), errmsg("handler function is not specified"));
  }
  const funcargtypes = new Uint32Array([INTERNALOID]);
  // handlers have one argument of type internal
  handlerOid = LookupFuncName(handler_name, 1, funcargtypes, false);
  // check that handler has the correct return type
  switch (amtype) {
    case AMTYPE_INDEX:
      expectedType = INDEX_AM_HANDLEROID;
      break;
    case AMTYPE_TABLE:
      expectedType = TABLE_AM_HANDLEROID;
      break;
    default:
      throw elog(21, $c, 258, 'lookup_am_handler_func')("unrecognized access method type \"%c\"", amtype);
  }
  if (get_func_rettype(handlerOid) !== expectedType) {
    throw ereport(21, $c, 262, 'lookup_am_handler_func')(errcode(151027844), errmsg("function %s must return type %s", get_func_name(handlerOid), format_type_extended(expectedType, -1, 0)));
  }
  return handlerOid;
}
