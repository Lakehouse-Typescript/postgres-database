// relation.c
//   Generic relation related routines.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/common/relation.c
//
// NOTES
//   This file contains relation_ routines that implement access to relations
//   (tables, indexes, etc). Support that's specific to subtypes of relations
//   should go into their respective files, not here.
import { MyXactFlags, set_MyXactFlags } from '../transam/xact.ts';
import { RangeVarGetRelidExtended } from '../../catalog/namespace.ts';
import { LockRelationOid, UnlockRelationId, UnlockRelationOid } from '../../storage/lmgr/lmgr.ts';
import { pgstat_init_relation } from '../../utils/activity/pgstat_relation.ts';
import { AcceptInvalidationMessages } from '../../utils/cache/inval.ts';
import { RelationClose, RelationIdGetRelation } from '../../utils/cache/relcache.ts';
import { SearchSysCacheExists } from '../../utils/cache/syscache.ts';
import { XACT_FLAGS_ACCESSEDTEMPNAMESPACE } from '../../../include/access/xact.ts';
import { RVR_MISSING_OK } from '../../../include/catalog/namespace.ts';
import { RELOID } from '../../../include/catalog/syscache_ids.ts';
import { NoLock } from '../../../include/storage/lockdefs.ts';
import { LockRelId } from '../../../include/utils/rel.ts';
import { setPlain } from '../../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import type { RangeVar } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'relation.c';

/**
 *   relation_open - open any relation by relation OID
 *
 *   If lockmode is not "NoLock", the specified kind of lock is
 *   obtained on the relation.  (Generally, NoLock should only be
 *   used if the caller knows it has some appropriate lock on the
 *   relation already.)
 *
 *   An error is raised if the relation does not exist.
 *
 *   NB: a "relation" is anything with a pg_class entry.  The caller is
 *   expected to check whether the relkind is something it can handle.
 */
export function relation_open(relationId: Oid, lockmode: LOCKMODE): RelationData {
  let r: RelationData = null;
  // Get the lock before trying to open the relcache entry
  if (lockmode !== NoLock) {
    LockRelationOid(relationId, lockmode);
  }
  // The relcache does all the real work...
  r = RelationIdGetRelation(relationId);
  if (r === null) {
    throw elog(21, $c, 62, 'relation_open')("could not open relation with OID %u", relationId);
  }
  // If we didn't get the lock ourselves, assert that caller holds one,
  // except in bootstrap mode where no locks are used.
  // Make note that we've accessed a temporary relation
  if (r.rd_rel.relpersistence === 116 /* 't' */) {
    set_MyXactFlags((MyXactFlags >>> 0 | XACT_FLAGS_ACCESSEDTEMPNAMESPACE) >>> 0 | 0);
  }
  pgstat_init_relation(r);
  return r;
}

/**
 *   try_relation_open - open any relation by relation OID
 *
 *   Same as relation_open, except return NULL instead of failing
 *   if the relation does not exist.
 */
export function try_relation_open(relationId: Oid, lockmode: LOCKMODE): RelationData {
  let r: RelationData = null;
  // Get the lock first
  if (lockmode !== NoLock) {
    LockRelationOid(relationId, lockmode);
  }
  // Now that we have the lock, probe to see if the relation really exists
  // or not.
  if (!SearchSysCacheExists(RELOID, ObjectIdGetDatum(relationId), 0, 0, 0)) {
    // Release useless lock
    if (lockmode !== NoLock) {
      UnlockRelationOid(relationId, lockmode);
    }
    return null;
  }
  // Should be safe to do a relcache load
  r = RelationIdGetRelation(relationId);
  if (r === null) {
    throw elog(21, $c, 116, 'try_relation_open')("could not open relation with OID %u", relationId);
  }
  // If we didn't get the lock ourselves, assert that caller holds one
  // Make note that we've accessed a temporary relation
  if (r.rd_rel.relpersistence === 116 /* 't' */) {
    set_MyXactFlags((MyXactFlags >>> 0 | XACT_FLAGS_ACCESSEDTEMPNAMESPACE) >>> 0 | 0);
  }
  pgstat_init_relation(r);
  return r;
}

/**
 *   relation_openrv - open any relation specified by a RangeVar
 *
 *   Same as relation_open, but the relation is specified by a RangeVar.
 */
export function relation_openrv(relation: RangeVar, lockmode: LOCKMODE): RelationData {
  let relOid: Oid = 0;
  // Check for shared-cache-inval messages before trying to open the
  // relation.  This is needed even if we already hold a lock on the
  // relation, because GRANT/REVOKE are executed without taking any lock on
  // the target relation, and we want to be sure we see current ACL
  // information.  We can skip this if asked for NoLock, on the assumption
  // that such a call is not the first one in the current command, and so we
  // should be reasonably up-to-date already.  (XXX this all could stand to
  // be redesigned, but for the moment we'll keep doing this like it's been
  // done historically.)
  if (lockmode !== NoLock) {
    AcceptInvalidationMessages();
  }
  // Look up and lock the appropriate relation using namespace search
  relOid = RangeVarGetRelidExtended(relation, lockmode, 0, null, null);
  // Let relation_open do the rest
  return relation_open(relOid, NoLock);
}

/**
 *   relation_openrv_extended - open any relation specified by a RangeVar
 *
 *   Same as relation_openrv, but with an additional missing_ok argument
 *   allowing a NULL return rather than an error if the relation is not
 *   found.  (Note that some other causes, such as permissions problems,
 *   will still result in an ereport.)
 */
export function relation_openrv_extended(relation: RangeVar, lockmode: LOCKMODE, missing_ok: boolean): RelationData {
  let relOid: Oid = 0;
  // Check for shared-cache-inval messages before trying to open the
  // relation.  See comments in relation_openrv().
  if (lockmode !== NoLock) {
    AcceptInvalidationMessages();
  }
  // Look up and lock the appropriate relation using namespace search
  relOid = RangeVarGetRelidExtended(relation, lockmode, (missing_ok ? RVR_MISSING_OK : 0) >>> 0, null, null);
  // Return NULL on not-found
  if (relOid === 0) {
    return null;
  }
  // Let relation_open do the rest
  return relation_open(relOid, NoLock);
}

/**
 *   relation_close - close any relation
 *
 *   If lockmode is not "NoLock", we then release the specified lock.
 *
 *   Note that it is often sensible to hold a lock beyond relation_close;
 *   in that case, the lock is released automatically at xact end.
 */
export function relation_close(relation: RelationData, lockmode: LOCKMODE): void {
  const relid = setPlain(LockRelId.alloc(), relation.rd_lockInfo.lockRelId, 8);
  // The relcache does the real work...
  RelationClose(relation);
  if (lockmode !== NoLock) {
    UnlockRelationId(relid, lockmode);
  }
}
