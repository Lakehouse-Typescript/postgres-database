// rewriteRemove.c
//   routines for removing rewrite rules
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/rewrite/rewriteRemove.c
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { IsSystemRelation } from '../catalog/catalog.ts';
import { CatalogTupleDelete } from '../catalog/indexing.ts';
import { CacheInvalidateRelcache } from '../utils/cache/inval.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { allowSystemTableMods } from '../utils/init/globals.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { FormData_pg_rewrite } from '../../include/catalog/pg_rewrite.ts';
import { Anum_pg_rewrite_oid, RewriteOidIndexId, RewriteRelationId } from '../../include/catalog/pg_rewrite_d.ts';
import { AccessExclusiveLock, NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { allocArray, firstOf } from '../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'rewriteRemove.c';

/** Guts of rule deletion. */
export function RemoveRewriteRuleById(ruleOid: Oid): void {
  let RewriteRelation: RelationData = null;
  let rcscan: SysScanDescData = null;
  let event_relation: RelationData = null;
  let tuple: HeapTupleData = null;
  let eventRelationOid: Oid = 0;
  // Open the pg_rewrite relation.
  RewriteRelation = table_open(RewriteRelationId, RowExclusiveLock);
  const skey = allocArray(ScanKeyData, 1);
  // Find the tuple for the target rule.
  ScanKeyInit(skey[0], Anum_pg_rewrite_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(ruleOid));
  rcscan = systable_beginscan(RewriteRelation, RewriteOidIndexId, true, null, 1, firstOf(skey));
  tuple = systable_getnext(rcscan);
  if (tuple === null) {
    throw elog(21, $c, 61, 'RemoveRewriteRuleById')("could not find tuple for rule %u", ruleOid);
  }
  // We had better grab AccessExclusiveLock to ensure that no queries are
  // going on that might depend on this rule.  (Note: a weaker lock would
  // suffice if it's not an ON SELECT rule.)
  eventRelationOid = FormData_pg_rewrite.of(GETSTRUCT(tuple)).ev_class;
  event_relation = table_open(eventRelationOid, AccessExclusiveLock);
  if (!allowSystemTableMods && IsSystemRelation(event_relation)) {
    throw ereport(21, $c, 72, 'RemoveRewriteRuleById')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", event_relation.rd_rel.relname.data));
  }
  // Now delete the pg_rewrite tuple for the rule
  CatalogTupleDelete(RewriteRelation, tuple.t_self);
  systable_endscan(rcscan);
  table_close(RewriteRelation, RowExclusiveLock);
  // Issue shared-inval notice to force all backends (including me!) to
  // update relcache entries with the new rule set.
  CacheInvalidateRelcache(event_relation);
  // Close rel, but keep lock till commit...
  table_close(event_relation, NoLock);
}
