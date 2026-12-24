// verify_common.c
//   Utility functions common to all access methods.
//
// Copyright (c) 2016-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   contrib/amcheck/verify_common.c
import { index_close, index_open } from '../../backend/access/index/indexam.ts';
import { table_close, table_open } from '../../backend/access/table/table.ts';
import { RecoveryInProgress } from '../../backend/access/transam/xlog.ts';
import { IndexGetRelation } from '../../backend/catalog/index.ts';
import { errdetail_relkind_not_supported } from '../../backend/catalog/pg_class.ts';
import { get_am_name } from '../../backend/commands/amcmds.ts';
import { errcode, errdetail, errmsg } from '../../backend/utils/error/elog.ts';
import { GetUserIdAndSecContext, SetUserIdAndSecContext } from '../../backend/utils/init/miscinit.ts';
import { AtEOXact_GUC, NewGUCNestLevel, RestrictSearchPath } from '../../backend/utils/misc/guc.ts';
import { RELKIND_INDEX, RELPERSISTENCE_UNLOGGED } from '../../include/catalog/pg_class_d.ts';
import { SECURITY_RESTRICTED_OPERATION } from '../../include/miscadmin.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ShareLock } from '../../include/storage/lockdefs.ts';
import { ereport } from '../../runtime/error.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { IndexDoCheckCallback } from '../../include/test/contrib/verify_common.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'verify_common.c';

/**
 * Check if index relation should have a file for its main relation fork.
 * Verification uses this to skip unlogged indexes when in hot standby mode,
 * where there is simply nothing to verify.
 *
 * NB: Caller should call index_checkable() before calling here.
 */
export function amcheck_index_mainfork_expected(rel: RelationData): boolean {
  if (rel.rd_rel.relpersistence !== RELPERSISTENCE_UNLOGGED || !RecoveryInProgress()) {
    return true;
  }
  ereport(18, $c, 44, 'amcheck_index_mainfork_expected')?.(errcode(100663618), errmsg("cannot verify unlogged index \"%s\" during recovery, skipping", rel.rd_rel.relname.data));
  return false;
}

/**
 * Amcheck main workhorse.
 * Given index relation OID, lock relation.
 * Next, take a number of standard actions:
 * 1) Make sure the index can be checked
 * 2) change the context of the user,
 * 3) keep track of GUCs modified via index functions
 * 4) execute callback function to verify integrity.
 */
export function amcheck_lock_relation_and_check(indrelid: Oid, am_id: Oid, check: IndexDoCheckCallback, lockmode: LOCKMODE, state_: any): void {
  let heapid: Oid = 0;
  let indrel: RelationData = null;
  let heaprel: RelationData = null;
  const save_userid = [0];
  const save_sec_context = [0];
  let save_nestlevel: number = 0;
  // We must lock table before index to avoid deadlocks.  However, if the
  // passed indrelid isn't an index then IndexGetRelation() will fail.
  // Rather than emitting a not-very-helpful error message, postpone
  // complaining, expecting that the is-it-an-index test below will fail.
  //
  // In hot standby mode this will raise an error when parentcheck is true.
  heapid = IndexGetRelation(indrelid, true);
  if (heapid !== 0) {
    heaprel = table_open(heapid, lockmode);
    // Switch to the table owner's userid, so that any index functions are
    // run as that user.  Also lock down security-restricted operations
    // and arrange to make GUC variable changes local to this command.
    GetUserIdAndSecContext(save_userid, save_sec_context);
    SetUserIdAndSecContext(heaprel.rd_rel.relowner, save_sec_context[0] | SECURITY_RESTRICTED_OPERATION);
    save_nestlevel = NewGUCNestLevel();
    RestrictSearchPath();
  } else {
    heaprel = null;
    // Set these just to suppress "uninitialized variable" warnings
    save_userid[0] = InvalidOid;
    save_sec_context[0] = -1;
    save_nestlevel = -1;
  }
  // Open the target index relations separately (like relation_openrv(), but
  // with heap relation locked first to prevent deadlocking).  In hot
  // standby mode this will raise an error when parentcheck is true.
  //
  // There is no need for the usual indcheckxmin usability horizon test
  // here, even in the heapallindexed case, because index undergoing
  // verification only needs to have entries for a new transaction snapshot.
  // (If this is a parentcheck verification, there is no question about
  // committed or recently dead heap tuples lacking index entries due to
  // concurrent activity.)
  indrel = index_open(indrelid, lockmode);
  // Since we did the IndexGetRelation call above without any lock, it's
  // barely possible that a race against an index drop/recreation could have
  // netted us the wrong table.
  if (heaprel === null || heapid !== IndexGetRelation(indrelid, false)) {
    throw ereport(21, $c, 128, 'amcheck_lock_relation_and_check')(errcode(16908420), errmsg("could not open parent table of index \"%s\"", indrel.rd_rel.relname.data));
  }
  // Check that relation suitable for checking
  if (index_checkable(indrel, am_id)) {
    check(indrel, heaprel, state_, lockmode === ShareLock);
  }
  // Roll back any GUC changes executed by index functions
  AtEOXact_GUC(false, save_nestlevel);
  // Restore userid and security context
  SetUserIdAndSecContext(save_userid[0], save_sec_context[0]);
  // Release locks early. That's ok here because nothing in the called
  // routines will trigger shared cache invalidations to be sent, so we can
  // relax the usual pattern of only releasing locks after commit.
  index_close(indrel, lockmode);
  if (heaprel) {
    table_close(heaprel, lockmode);
  }
}

/**
 * Basic checks about the suitability of a relation for checking as an index.
 *
 *
 * NB: Intentionally not checking permissions, the function is normally not
 * callable by non-superusers. If granted, it's useful to be able to check a
 * whole cluster.
 */
export function index_checkable(rel: RelationData, am_id: Oid): boolean {
  if (rel.rd_rel.relkind !== RELKIND_INDEX) {
    throw ereport(21, $c, 165, 'index_checkable')(errcode(151027844), errmsg("expected index as targets for verification"), errdetail_relkind_not_supported(rel.rd_rel.relkind));
  }
  if (rel.rd_rel.relam !== am_id) {
    throw ereport(21, $c, 171, 'index_checkable')(errcode(1088), errmsg("expected \"%s\" index as targets for verification", get_am_name(am_id)), errdetail("Relation \"%s\" is a %s index.", rel.rd_rel.relname.data, get_am_name(rel.rd_rel.relam)));
  }
  if (rel.rd_rel.relpersistence === 116 /* 't' */ && !rel.rd_islocaltemp) {
    throw ereport(21, $c, 178, 'index_checkable')(errcode(1088), errmsg("cannot access temporary tables of other sessions"), errdetail("Index \"%s\" is associated with temporary relation.", rel.rd_rel.relname.data));
  }
  if (!rel.rd_index.indisvalid) {
    throw ereport(21, $c, 185, 'index_checkable')(errcode(325), errmsg("cannot check index \"%s\"", rel.rd_rel.relname.data), errdetail("Index is not valid."));
  }
  return amcheck_index_mainfork_expected(rel);
}
