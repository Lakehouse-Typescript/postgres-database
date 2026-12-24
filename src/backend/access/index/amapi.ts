// amapi.c
//   Support routines for API for Postgres index access methods.
//
// Copyright (c) 2015-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/access/index/amapi.c
import { ReleaseSysCache, SearchSysCache1 } from '../../utils/cache/syscache.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { OidFunctionCall0Coll } from '../../utils/fmgr/fmgr.ts';
import { COMPARE_GT, COMPARE_INVALID } from '../../../include/access/cmptype.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { BTMaxStrategyNumber, InvalidStrategy } from '../../../include/access/stratnum.ts';
import { FormData_pg_am } from '../../../include/catalog/pg_am.ts';
import { AMTYPE_INDEX, BTREE_AM_OID } from '../../../include/catalog/pg_am_d.ts';
import { FormData_pg_opclass } from '../../../include/catalog/pg_opclass.ts';
import { AMOID, CLAOID } from '../../../include/catalog/syscache_ids.ts';
import { T_IndexAmRoutine } from '../../../include/nodes/nodes.ts';
import { Datum } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetObjectId, DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import type { IndexAmRoutine } from '../../../include/access/amapi.ts';
import type { CompareType } from '../../../include/access/cmptype.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { regproc } from '../../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'amapi.c';

/**
 * GetIndexAmRoutine - call the specified access method handler routine to get
 * its IndexAmRoutine struct, which we expect to be statically allocated.
 *
 * Note that if the amhandler function is built-in, this will not involve
 * any catalog access.  It's therefore safe to use this while bootstrapping
 * indexes for the system catalogs.  relcache.c relies on that.
 */
export function GetIndexAmRoutine(amhandler: Oid): IndexAmRoutine {
  let datum: Datum = 0;
  let routine: IndexAmRoutine = null;
  datum = OidFunctionCall0Coll(amhandler, 0);
  routine = DatumGetPointer(datum);
  if (routine === null || (routine as any as Node).type !== T_IndexAmRoutine) {
    throw elog(21, $c, 42, 'GetIndexAmRoutine')("index access method handler function %u did not return an IndexAmRoutine struct", amhandler);
  }
  // Assert that all required callbacks are present.
  return routine;
}

/**
 * GetIndexAmRoutineByAmId - look up the handler of the index access method
 * with the given OID, and get its IndexAmRoutine struct.
 *
 * If the given OID isn't a valid index access method, returns NULL if
 * noerror is true, else throws error.
 */
export function GetIndexAmRoutineByAmId(amoid: Oid, noerror: boolean): IndexAmRoutine {
  let tuple: HeapTupleData = null;
  let amform: FormData_pg_am = null;
  let amhandler: regproc = 0;
  // Get handler function OID for the access method
  tuple = SearchSysCache1(AMOID, ObjectIdGetDatum(amoid));
  if (tuple === null) {
    if (noerror) {
      return null;
    }
    throw elog(21, $c, 81, 'GetIndexAmRoutineByAmId')("cache lookup failed for access method %u", amoid);
  }
  amform = FormData_pg_am.of(GETSTRUCT(tuple));
  // Check if it's an index access method as opposed to some other AM
  if (amform.amtype !== AMTYPE_INDEX) {
    if (noerror) {
      ReleaseSysCache(tuple);
      return null;
    }
    throw ereport(21, $c, 94, 'GetIndexAmRoutineByAmId')(errcode(325), errmsg("access method \"%s\" is not of type %s", amform.amname.data, "INDEX"));
  }
  amhandler = amform.amhandler;
  // Complain if handler OID is invalid
  if (amhandler === 0) {
    if (noerror) {
      ReleaseSysCache(tuple);
      return null;
    }
    throw ereport(21, $c, 110, 'GetIndexAmRoutineByAmId')(errcode(325), errmsg("index access method \"%s\" does not have a handler", amform.amname.data));
  }
  ReleaseSysCache(tuple);
  // And finally, call the handler function to get the API struct.
  return GetIndexAmRoutine(amhandler);
}

/**
 * IndexAmTranslateStrategy - given an access method and strategy, get the
 * corresponding compare type.
 *
 * If missing_ok is false, throw an error if no compare type is found.  If
 * true, just return COMPARE_INVALID.
 */
export function IndexAmTranslateStrategy(strategy: StrategyNumber, amoid: Oid, opfamily: Oid, missing_ok: boolean): CompareType {
  let result: CompareType = 0;
  let amroutine: IndexAmRoutine = null;
  // shortcut for common case
  if (amoid === BTREE_AM_OID && (strategy > InvalidStrategy && strategy <= BTMaxStrategyNumber)) {
    return strategy;
  }
  amroutine = GetIndexAmRoutineByAmId(amoid, false);
  if (amroutine.amtranslatestrategy) {
    result = amroutine.amtranslatestrategy(strategy, opfamily);
  } else {
    result = COMPARE_INVALID;
  }
  if (!missing_ok && result === COMPARE_INVALID) {
    throw elog(21, $c, 148, 'IndexAmTranslateStrategy')("could not translate strategy number %d for index AM %u", strategy, amoid);
  }
  return result;
}

/**
 * IndexAmTranslateCompareType - given an access method and compare type, get
 * the corresponding strategy number.
 *
 * If missing_ok is false, throw an error if no strategy is found correlating
 * to the given cmptype.  If true, just return InvalidStrategy.
 */
export function IndexAmTranslateCompareType(cmptype: CompareType, amoid: Oid, opfamily: Oid, missing_ok: boolean): StrategyNumber {
  let result: StrategyNumber = 0;
  let amroutine: IndexAmRoutine = null;
  // shortcut for common case
  if (amoid === BTREE_AM_OID && (cmptype > COMPARE_INVALID && cmptype <= COMPARE_GT)) {
    return cmptype & 0xffff;
  }
  amroutine = GetIndexAmRoutineByAmId(amoid, false);
  if (amroutine.amtranslatecmptype) {
    result = amroutine.amtranslatecmptype(cmptype, opfamily);
  } else {
    result = InvalidStrategy;
  }
  if (!missing_ok && result === InvalidStrategy) {
    throw elog(21, $c, 178, 'IndexAmTranslateCompareType')("could not translate compare type %u for index AM %u", cmptype, amoid);
  }
  return result;
}

/** Ask appropriate access method to validate the specified opclass. */
export function amvalidate(fcinfo: FunctionCallInfoBaseData): Datum {
  const opclassoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: boolean = false;
  let classtup: HeapTupleData = null;
  let classform: FormData_pg_opclass = null;
  let amoid: Oid = 0;
  let amroutine: IndexAmRoutine = null;
  classtup = SearchSysCache1(CLAOID, ObjectIdGetDatum(opclassoid));
  if (classtup === null) {
    throw elog(21, $c, 198, 'amvalidate')("cache lookup failed for operator class %u", opclassoid);
  }
  classform = FormData_pg_opclass.of(GETSTRUCT(classtup));
  amoid = classform.opcmethod;
  ReleaseSysCache(classtup);
  amroutine = GetIndexAmRoutineByAmId(amoid, false);
  if (amroutine.amvalidate === null) {
    throw elog(21, $c, 208, 'amvalidate')("function amvalidate is not defined for index access method %u", amoid);
  }
  result = amroutine.amvalidate(opclassoid);
  return BoolGetDatum(result);
}
