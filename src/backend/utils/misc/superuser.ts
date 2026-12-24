// superuser.c
//   The superuser() function.  Determines if user has superuser privilege.
//
// All code should use either of these two functions to find out
// whether a given user is a superuser, rather than examining
// pg_authid.rolsuper directly, so that the escape hatch built in for
// the single-user case works.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/misc/superuser.c
import { CacheRegisterSyscacheCallback } from '../cache/inval.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../cache/syscache.ts';
import { IsUnderPostmaster } from '../init/globals.ts';
import { GetUserId } from '../init/miscinit.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { FormData_pg_authid } from '../../../include/catalog/pg_authid.ts';
import { BOOTSTRAP_SUPERUSERID } from '../../../include/catalog/pg_authid_d.ts';
import { AUTHOID } from '../../../include/catalog/syscache_ids.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { Datum } from '../../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../../runtime/datum.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysCacheIdentifier } from '../../../include/catalog/syscache_ids.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

// In common cases the same roleid (ie, the session or current ID) will
// be queried repeatedly.  So we maintain a simple one-entry cache for
// the status of the last requested roleid.  The cache can be flushed
// at need by watching for cache update events on pg_authid.
export let last_roleid: Oid = InvalidOid; // InvalidOid == cache not valid
export function set_last_roleid(v: Oid): Oid { return (last_roleid = v); }

export let last_roleid_is_super: boolean = false;
export function set_last_roleid_is_super(v: boolean): boolean { return (last_roleid_is_super = v); }

export let roleid_callback_registered: boolean = false;
export function set_roleid_callback_registered(v: boolean): boolean { return (roleid_callback_registered = v); }

/** The Postgres user running this command has Postgres superuser privileges */
export function superuser(): boolean {
  return superuser_arg(GetUserId());
}

/** The specified role has Postgres superuser privileges */
export function superuser_arg(roleid: Oid): boolean {
  let result: boolean = false;
  let rtup: HeapTupleData = null;
  // Quick out for cache hit
  if (last_roleid !== 0 && last_roleid === roleid) {
    return last_roleid_is_super;
  }
  // Special escape path in case you deleted all your users.
  if (!IsUnderPostmaster && roleid === BOOTSTRAP_SUPERUSERID) {
    return true;
  }
  // OK, look up the information in pg_authid
  rtup = SearchSysCache1(AUTHOID, ObjectIdGetDatum(roleid));
  if (rtup !== null) {
    result = FormData_pg_authid.of(GETSTRUCT(rtup)).rolsuper;
    ReleaseSysCache(rtup);
  } else {
    // Report "not superuser" for invalid roleids
    result = false;
  }
  // If first time through, set up callback for cache flushes
  if (!roleid_callback_registered) {
    CacheRegisterSyscacheCallback(AUTHOID, RoleidCallback, 0);
    roleid_callback_registered = true;
  }
  // Cache the result for next time
  last_roleid = roleid;
  last_roleid_is_super = result;
  return result;
}

/**
 * RoleidCallback
 *   Syscache inval callback function
 */
export function RoleidCallback(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  // Invalidate our local cache in case role's superuserness changed
  last_roleid = InvalidOid;
}
