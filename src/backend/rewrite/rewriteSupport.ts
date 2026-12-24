// rewriteSupport.c
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/rewrite/rewriteSupport.c
import { heap_freetuple } from '../access/common/heaptuple.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CatalogTupleUpdate } from '../catalog/indexing.ts';
import { CacheInvalidateRelcacheByTuple } from '../utils/cache/inval.ts';
import { get_rel_name } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache2, SearchSysCacheCopy, SearchSysCacheExists } from '../utils/cache/syscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { FormData_pg_rewrite } from '../../include/catalog/pg_rewrite.ts';
import { RELOID, RULERELNAME } from '../../include/catalog/syscache_ids.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { Ptr } from '../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'rewriteSupport.c';

/** Is there a rule by the given name? */
export function IsDefinedRewriteRule(owningRel: Oid, ruleName: Ptr): boolean {
  return SearchSysCacheExists(RULERELNAME, ObjectIdGetDatum(owningRel), ruleName ?? 0, 0, 0);
}

/**
 * SetRelationRuleStatus
 *   Set the value of the relation's relhasrules field in pg_class.
 *
 * NOTE: caller must be holding an appropriate lock on the relation.
 *
 * NOTE: an important side-effect of this operation is that an SI invalidation
 * message is sent out to all backends --- including me --- causing relcache
 * entries to be flushed or updated with the new set of rules for the table.
 * This must happen even if we find that no change is needed in the pg_class
 * row.
 */
export function SetRelationRuleStatus(relationId: Oid, relHasRules: boolean): void {
  let relationRelation: RelationData = null;
  let tuple: HeapTupleData = null;
  let classForm: FormData_pg_class = null;
  // Find the tuple to update in pg_class, using syscache for the lookup.
  relationRelation = table_open(RelationRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(relationId), 0, 0, 0);
  if (tuple === null) {
    throw elog(21, $c, 65, 'SetRelationRuleStatus')("cache lookup failed for relation %u", relationId);
  }
  classForm = FormData_pg_class.of(GETSTRUCT(tuple));
  if (classForm.relhasrules !== relHasRules) {
    // Do the update
    classForm.relhasrules = relHasRules;
    CatalogTupleUpdate(relationRelation, tuple.t_self, tuple);
  } else {
    // no need to change tuple, but force relcache rebuild anyway
    CacheInvalidateRelcacheByTuple(tuple);
  }
  heap_freetuple(tuple);
  table_close(relationRelation, RowExclusiveLock);
}

/**
 * Find rule oid.
 *
 * If missing_ok is false, throw an error if rule name not found.  If
 * true, just return InvalidOid.
 */
export function get_rewrite_oid(relid: Oid, rulename: Ptr, missing_ok: boolean): Oid {
  let tuple: HeapTupleData = null;
  let ruleform: FormData_pg_rewrite = null;
  let ruleoid: Oid = 0;
  // Find the rule's pg_rewrite tuple, get its OID
  tuple = SearchSysCache2(RULERELNAME, ObjectIdGetDatum(relid), rulename ?? 0);
  if (tuple === null) {
    if (missing_ok) {
      return InvalidOid;
    }
    throw ereport(21, $c, 106, 'get_rewrite_oid')(errcode(67137668), errmsg("rule \"%s\" for relation \"%s\" does not exist", rulename, get_rel_name(relid)));
  }
  ruleform = FormData_pg_rewrite.of(GETSTRUCT(tuple));
  ruleoid = ruleform.oid;
  ReleaseSysCache(tuple);
  return ruleoid;
}
