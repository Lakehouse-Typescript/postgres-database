// rls.c
//     RLS-related utility functions.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//     src/backend/utils/misc/rls.c
import { has_bypassrls_privilege, object_ownercheck } from '../../catalog/aclchk.ts';
import { RangeVarGetRelidExtended, makeRangeVarFromNameList } from '../../catalog/namespace.ts';
import { textToQualifiedNameList } from '../adt/varlena.ts';
import { get_rel_name } from '../cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../cache/syscache.ts';
import { errcode, errhint, errmsg } from '../error/elog.ts';
import { pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { GetUserId, InNoForceRLSOperation } from '../init/miscinit.ts';
import { row_security } from './guc_tables.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { FirstNormalObjectId } from '../../../include/access/transam.ts';
import { RVR_MISSING_OK } from '../../../include/catalog/namespace.ts';
import { FormData_pg_class } from '../../../include/catalog/pg_class.ts';
import { RelationRelationId } from '../../../include/catalog/pg_class_d.ts';
import { RELOID } from '../../../include/catalog/syscache_ids.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { RLS_ENABLED, RLS_NONE, RLS_NONE_ENV } from '../../../include/utils/rls.ts';
import { Datum, Ptr } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetObjectId, DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { RangeVar } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'rls.c';

/**
 * check_enable_rls
 *
 * Determine, based on the relation, row_security setting, and current role,
 * if RLS is applicable to this query.  RLS_NONE_ENV indicates that, while
 * RLS is not to be added for this query, a change in the environment may change
 * that.  RLS_NONE means that RLS is not on the relation at all and therefore
 * we don't need to worry about it.  RLS_ENABLED means RLS should be implemented
 * for the table and the plan cache needs to be invalidated if the environment
 * changes.
 *
 * Handle checking as another role via checkAsUser (for views, etc).  Pass
 * InvalidOid to check the current user.
 *
 * If noError is set to 'true' then we just return RLS_ENABLED instead of doing
 * an ereport() if the user has attempted to bypass RLS and they are not
 * allowed to.  This allows users to check if RLS is enabled without having to
 * deal with the actual error case (eg: error cases which are trying to decide
 * if the user should get data from the relation back as part of the error).
 */
export function check_enable_rls(relid: Oid, checkAsUser: Oid, noError: boolean): number {
  const user_id: Oid = checkAsUser !== 0 ? checkAsUser : GetUserId();
  let tuple: HeapTupleData = null;
  let classform: FormData_pg_class = null;
  let relrowsecurity: boolean = false;
  let relforcerowsecurity: boolean = false;
  let amowner: boolean = false;
  // Nothing to do for built-in relations
  if (relid < FirstNormalObjectId) {
    return RLS_NONE;
  }
  // Fetch relation's relrowsecurity and relforcerowsecurity flags
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tuple === null) {
    return RLS_NONE;
  }
  classform = FormData_pg_class.of(GETSTRUCT(tuple));
  relrowsecurity = classform.relrowsecurity;
  relforcerowsecurity = classform.relforcerowsecurity;
  ReleaseSysCache(tuple);
  // Nothing to do if the relation does not have RLS
  if (!relrowsecurity) {
    return RLS_NONE;
  }
  // BYPASSRLS users always bypass RLS.  Note that superusers are always
  // considered to have BYPASSRLS.
  //
  // Return RLS_NONE_ENV to indicate that this decision depends on the
  // environment (in this case, the user_id).
  if (has_bypassrls_privilege(user_id)) {
    return RLS_NONE_ENV;
  }
  // Table owners generally bypass RLS, except if the table has been set (by
  // an owner) to FORCE ROW SECURITY, and this is not a referential
  // integrity check.
  //
  // Return RLS_NONE_ENV to indicate that this decision depends on the
  // environment (in this case, the user_id).
  amowner = object_ownercheck(RelationRelationId, relid, user_id);
  if (amowner) {
    // If FORCE ROW LEVEL SECURITY has been set on the relation then we
    // should return RLS_ENABLED to indicate that RLS should be applied.
    // If not, or if we are in an InNoForceRLSOperation context, we return
    // RLS_NONE_ENV.
    //
    // InNoForceRLSOperation indicates that we should not apply RLS even
    // if the table has FORCE RLS set - IF the current user is the owner.
    // This is specifically to ensure that referential integrity checks
    // are able to still run correctly.
    //
    // This is intentionally only done after we have checked that the user
    // is the table owner, which should always be the case for referential
    // integrity checks.
    if (!relforcerowsecurity || InNoForceRLSOperation()) {
      return RLS_NONE_ENV;
    }
  }
  // We should apply RLS.  However, the user may turn off the row_security
  // GUC to get a forced error instead.
  if (!row_security && !noError) {
    throw ereport(21, $c, 125, 'check_enable_rls')(errcode(16797828), errmsg("query would be affected by row-level security policy for table \"%s\"", get_rel_name(relid)), amowner ? errhint("To disable the policy for the table's owner, use ALTER TABLE NO FORCE ROW LEVEL SECURITY.") : 0);
  }
  // RLS should be fully enabled for this relation.
  return RLS_ENABLED;
}

/**
 * row_security_active
 *
 * check_enable_rls wrapped as a SQL callable function except
 * RLS_NONE_ENV and RLS_NONE are the same for this purpose.
 */
export function row_security_active(fcinfo: FunctionCallInfoBaseData): Datum {
  // By OID
  const tableoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let rls_status: number = 0;
  rls_status = check_enable_rls(tableoid, InvalidOid, true);
  return BoolGetDatum(rls_status === RLS_ENABLED);
}

export function row_security_active_name(fcinfo: FunctionCallInfoBaseData): Datum {
  // By qualified name
  const tablename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let tablerel: RangeVar = null;
  let tableoid: Oid = 0;
  let rls_status: number = 0;
  // Look up table name.  Can't lock it - we might not have privileges.
  tablerel = makeRangeVarFromNameList(textToQualifiedNameList(tablename));
  tableoid = RangeVarGetRelidExtended(tablerel, 0, 0, null, null);
  rls_status = check_enable_rls(tableoid, InvalidOid, true);
  return BoolGetDatum(rls_status === RLS_ENABLED);
}
