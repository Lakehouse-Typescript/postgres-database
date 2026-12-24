// pg_subscription.c
//   replication subscriptions
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/catalog/pg_subscription.c
import { heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { heap_getnext } from '../access/heap/heapam.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { table_beginscan_catalog } from '../access/table/tableam.ts';
import { object_aclcheck } from './aclchk.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from './indexing.ts';
import { ForeignServerConnectionString, GetForeignServer } from '../foreign/foreign.ts';
import { lappend } from '../nodes/list.ts';
import { makeString } from '../nodes/value.ts';
import { LockSharedObject, UnlockSharedObject } from '../storage/lmgr/lmgr.ts';
import { deconstruct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { quote_literal_cstr } from '../utils/adt/quote.ts';
import { text_to_cstring } from '../utils/adt/varlena.ts';
import { get_rel_name, get_rel_relkind, get_subscription_name } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCache2, SearchSysCacheCopy, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { GetUserNameFromId } from '../utils/init/miscinit.ts';
import { superuser_arg } from '../utils/misc/superuser.ts';
import { CurrentMemoryContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { appendStringInfo, appendStringInfoString } from '../../common/stringinfo.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { table_endscan } from '../../include/access/tableam.inline.ts';
import { InvalidXLogRecPtr } from '../../include/access/xlogdefs.ts';
import { RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_SEQUENCE } from '../../include/catalog/pg_class_d.ts';
import { ForeignServerRelationId } from '../../include/catalog/pg_foreign_server_d.ts';
import { FormData_pg_subscription, Subscription } from '../../include/catalog/pg_subscription.ts';
import { Anum_pg_subscription_subconninfo, Anum_pg_subscription_subdbid, Anum_pg_subscription_subenabled, Anum_pg_subscription_suborigin, Anum_pg_subscription_subpublications, Anum_pg_subscription_subretentionactive, Anum_pg_subscription_subslotname, Anum_pg_subscription_subsynccommit, Anum_pg_subscription_subwalrcvtimeout, SubscriptionRelationId } from '../../include/catalog/pg_subscription_d.ts';
import { FormData_pg_subscription_rel, SubscriptionRelState } from '../../include/catalog/pg_subscription_rel.ts';
import { Anum_pg_subscription_rel_srrelid, Anum_pg_subscription_rel_srsubid, Anum_pg_subscription_rel_srsublsn, Anum_pg_subscription_rel_srsubstate, SUBREL_STATE_READY, SUBREL_STATE_UNKNOWN, SubscriptionRelRelationId } from '../../include/catalog/pg_subscription_rel_d.ts';
import { TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { SUBSCRIPTIONOID, SUBSCRIPTIONRELMAP } from '../../include/catalog/syscache_ids.ts';
import { ACL_USAGE } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessShareLock, NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { F_CHARNE, F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { DatumGetLSN, LSNGetDatum } from '../../include/utils/pg_lsn.inline.ts';
import { $, Arr, Datum, Ptr, allocArray, fillAs, firstOf, newArray } from '../../runtime/c.ts';
import { BoolGetDatum, CharGetDatum, DatumGetName, DatumGetPointer, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { AllocSetContextCreateInternal } from '../../runtime/memory.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData, TableScanDescData } from '../../include/access/relscan.ts';
import type { XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { ForeignServer } from '../../include/foreign/foreign.ts';
import type { StringInfoData } from '../../include/lib/stringinfo.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'pg_subscription.c';

/**
 * Add a comma-separated list of publication names to the 'dest' string.
 *
 * If quote_literal is true, the returned list can be used to construct an SQL
 * command, thus no translation is applied.  Otherwise, the string can be used
 * to create a user-facing message, so translatable quote marks are added.
 */
export function GetPublicationsStr(publications: List, dest: StringInfoData, quote_literal: boolean): void {
  let lc: ListCell = null;
  let first: boolean = true;
  for (let lc__state = { l: publications, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const pubname: Ptr = lc.ptr_value.sval;
    if (quote_literal) {
      if (!first) {
        appendStringInfoString(dest, $(", "));
      }
      appendStringInfoString(dest, quote_literal_cstr(pubname));
    } else {
      if (first) {
        appendStringInfo(dest, "\"%s\"", pubname);
      } else {
        appendStringInfo(dest, ", \"%s\"", pubname);
      }
    }
    first = false;
  }
}

/**
 * Fetch the subscription from the syscache.
 *
 * Callers that need conninfo must call SubscriptionConninfo().
 */
export function GetSubscription(subid: Oid, missing_ok: boolean): Subscription {
  let tup: HeapTupleData = null;
  let sub: Subscription = null;
  let subform: FormData_pg_subscription = null;
  let datum: Datum = 0;
  const isnull = [false];
  let cxt: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  tup = SearchSysCache1(SUBSCRIPTIONOID, ObjectIdGetDatum(subid));
  if (tup === null) {
    if (missing_ok) {
      return null;
    }
    throw elog(21, $c, 102, 'GetSubscription')("cache lookup failed for subscription %u", subid);
  }
  cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("subscription"), 0, 1024, 8192);
  oldcxt = MemoryContextSwitchTo(cxt);
  subform = FormData_pg_subscription.of(GETSTRUCT(tup));
  // It's only safe to access subscriptions from another database from the
  // launcher process, which does not call GetSubscription().
  sub = new Subscription();
  sub.cxt = cxt;
  sub.oid = subid;
  sub.dbid = subform.subdbid;
  sub.skiplsn = subform.subskiplsn;
  sub.name = pstrdup(subform.subname.data);
  sub.owner = subform.subowner;
  sub.enabled = subform.subenabled;
  sub.binary = subform.subbinary;
  sub.stream = subform.substream;
  sub.twophasestate = subform.subtwophasestate;
  sub.disableonerr = subform.subdisableonerr;
  sub.passwordrequired = subform.subpasswordrequired;
  sub.runasowner = subform.subrunasowner;
  sub.failover = subform.subfailover;
  sub.retaindeadtuples = subform.subretaindeadtuples;
  sub.maxretention = subform.submaxretention;
  sub.retentionactive = subform.subretentionactive;
  // Get slotname
  datum = SysCacheGetAttr(SUBSCRIPTIONOID, tup, Anum_pg_subscription_subslotname, isnull);
  if (!isnull[0]) {
    sub.slotname = pstrdup(DatumGetName(datum).data);
  } else {
    sub.slotname = null;
  }
  // Get synccommit
  datum = SysCacheGetAttrNotNull(SUBSCRIPTIONOID, tup, Anum_pg_subscription_subsynccommit);
  sub.synccommit = text_to_cstring(DatumGetPointer(datum));
  // Get walrcvtimeout
  datum = SysCacheGetAttrNotNull(SUBSCRIPTIONOID, tup, Anum_pg_subscription_subwalrcvtimeout);
  sub.walrcvtimeout = text_to_cstring(DatumGetPointer(datum));
  // Get publications
  datum = SysCacheGetAttrNotNull(SUBSCRIPTIONOID, tup, Anum_pg_subscription_subpublications);
  sub.publications = textarray_to_stringlist(ArrayType.of(pg_detoast_datum(DatumGetPointer(datum))));
  // Get origin
  datum = SysCacheGetAttrNotNull(SUBSCRIPTIONOID, tup, Anum_pg_subscription_suborigin);
  sub.origin = text_to_cstring(DatumGetPointer(datum));
  // Is the subscription owner a superuser?
  sub.ownersuperuser = superuser_arg(sub.owner);
  ReleaseSysCache(tup);
  MemoryContextSwitchTo(oldcxt);
  return sub;
}

/**
 * Generate the connection string for a subscription.
 *
 * This is deliberately separate from GetSubscription() because resolving
 * conninfo for a server-based subscription has its own error paths (foreign
 * server USAGE, user mapping, ForeignServerConnectionString()).  Keeping it
 * separate lets a caller load the subscription and decide whether a
 * connection is actually needed, and check things such as whether the
 * subscription is enabled, before risking those errors.  Callers that never
 * connect thus never hit them, which matters during restore.
 */
export function SubscriptionConninfo(sub: Subscription): Ptr {
  let tup: HeapTupleData = null;
  let subform: FormData_pg_subscription = null;
  let datum: Datum = 0;
  let conninfo: Ptr = null;
  tup = SearchSysCache1(SUBSCRIPTIONOID, ObjectIdGetDatum(sub.oid));
  if (tup === null) {
    throw elog(21, $c, 201, 'SubscriptionConninfo')("cache lookup failed for subscription %u", sub.oid);
  }
  subform = FormData_pg_subscription.of(GETSTRUCT(tup));
  if (subform.subserver !== 0) {
    let server: ForeignServer = null;
    let aclresult: AclResult = 0;
    server = GetForeignServer(subform.subserver);
    aclresult = object_aclcheck(ForeignServerRelationId, subform.subserver, sub.owner, 256n);
    if (aclresult !== ACLCHECK_OK) {
      throw ereport(21, $c, 216, 'SubscriptionConninfo')(errcode(16797828), errmsg("subscription owner \"%s\" does not have permission on foreign server \"%s\"", GetUserNameFromId(sub.owner, false), server.servername));
    }
    conninfo = ForeignServerConnectionString(sub.owner, server);
  } else {
    datum = SysCacheGetAttrNotNull(SUBSCRIPTIONOID, tup, Anum_pg_subscription_subconninfo);
    conninfo = text_to_cstring(DatumGetPointer(datum));
  }
  ReleaseSysCache(tup);
  return conninfo;
}

/**
 * Return number of subscriptions defined in given database.
 * Used by dropdb() to check if database can indeed be dropped.
 */
export function CountDBSubscriptions(dbid: Oid): number {
  let nsubs: number = 0;
  let rel: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  rel = table_open(SubscriptionRelationId, RowExclusiveLock);
  const scankey = new ScanKeyData();
  ScanKeyInit(scankey, Anum_pg_subscription_subdbid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(dbid));
  scan = systable_beginscan(rel, InvalidOid, false, null, 1, scankey);
  while ((tup = systable_getnext(scan)) !== null) {
    nsubs++;
  }
  systable_endscan(scan);
  table_close(rel, NoLock);
  return nsubs;
}

/** Disable the given subscription. */
export function DisableSubscription(subid: Oid): void {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  // Look up the subscription in the catalog
  rel = table_open(SubscriptionRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(SUBSCRIPTIONOID, ObjectIdGetDatum(subid), 0, 0, 0);
  if (tup === null) {
    throw elog(21, $c, 286, 'DisableSubscription')("cache lookup failed for subscription %u", subid);
  }
  // Must only modify subscriptions belonging to the current database.
  LockSharedObject(SubscriptionRelationId, subid, 0, AccessShareLock);
  const values = newArray<Datum>(23, 0);
  // Form a new tuple.
  fillAs(values, "datum", 0, 184);
  const nulls = newArray(23, false);
  fillAs(nulls, "bool", 0, 23);
  const replaces = newArray(23, false);
  fillAs(replaces, "bool", 0, 23);
  // Set the subscription to disabled.
  values[Anum_pg_subscription_subenabled - 1] = BoolGetDatum(false);
  replaces[Anum_pg_subscription_subenabled - 1] = true;
  // Update the catalog
  tup = heap_modify_tuple(tup, rel.rd_att, values, nulls, replaces);
  CatalogTupleUpdate(rel, tup.t_self, tup);
  heap_freetuple(tup);
  table_close(rel, NoLock);
}

/**
 * Convert text array to list of strings.
 *
 * Note: the resulting list of strings is pallocated here.
 */
export function textarray_to_stringlist(textarray: ArrayType): List {
  const elems = [null] as Arr<Arr<Datum>>;
  const nelems = [0];
  let i: number = 0;
  let res: List = null;
  deconstruct_array_builtin(textarray, TEXTOID, elems, null, nelems);
  if (nelems[0] === 0) {
    return null;
  }
  for (i = 0; i < nelems[0]; i++) {
    res = lappend(res, makeString(text_to_cstring(DatumGetPointer(elems[0][i]))));
  }
  return res;
}

/**
 * Add new state record for a subscription table.
 *
 * If retain_lock is true, then don't release the locks taken in this function.
 * We normally release the locks at the end of transaction but in binary-upgrade
 * mode, we expect to release those immediately.
 */
export function AddSubscriptionRelState(subid: Oid, relid: Oid, state_: number, sublsn: XLogRecPtr, retain_lock: boolean): void {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  LockSharedObject(SubscriptionRelationId, subid, 0, AccessShareLock);
  rel = table_open(SubscriptionRelRelationId, RowExclusiveLock);
  // Try finding existing mapping.
  tup = SearchSysCacheCopy(SUBSCRIPTIONRELMAP, ObjectIdGetDatum(relid), ObjectIdGetDatum(subid), 0, 0);
  if (tup !== null) {
    throw elog(21, $c, 360, 'AddSubscriptionRelState')("subscription relation %u in subscription %u already exists", relid, subid);
  }
  const values = newArray<Datum>(4, 0);
  // Form the tuple.
  fillAs(values, "datum", 0, 32);
  const nulls = newArray(4, false);
  fillAs(nulls, "bool", 0, 4);
  values[Anum_pg_subscription_rel_srsubid - 1] = ObjectIdGetDatum(subid);
  values[Anum_pg_subscription_rel_srrelid - 1] = ObjectIdGetDatum(relid);
  values[Anum_pg_subscription_rel_srsubstate - 1] = CharGetDatum(state_);
  if (sublsn !== 0) {
    values[Anum_pg_subscription_rel_srsublsn - 1] = LSNGetDatum(sublsn);
  } else {
    nulls[Anum_pg_subscription_rel_srsublsn - 1] = true;
  }
  tup = heap_form_tuple(rel.rd_att, values, nulls);
  // Insert tuple into catalog.
  CatalogTupleInsert(rel, tup);
  heap_freetuple(tup);
  // Cleanup.
  if (retain_lock) {
    table_close(rel, NoLock);
  } else {
    table_close(rel, RowExclusiveLock);
    UnlockSharedObject(SubscriptionRelationId, subid, 0, AccessShareLock);
  }
}

/** Update the state of a subscription table. */
export function UpdateSubscriptionRelState(subid: Oid, relid: Oid, state_: number, sublsn: XLogRecPtr, already_locked: boolean): void {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  if (already_locked) {
    rel = table_open(SubscriptionRelRelationId, NoLock);
  } else {
    LockSharedObject(SubscriptionRelationId, subid, 0, AccessShareLock);
    rel = table_open(SubscriptionRelRelationId, RowExclusiveLock);
  }
  // Try finding existing mapping.
  tup = SearchSysCacheCopy(SUBSCRIPTIONRELMAP, ObjectIdGetDatum(relid), ObjectIdGetDatum(subid), 0, 0);
  if (tup === null) {
    throw elog(21, $c, 430, 'UpdateSubscriptionRelState')("subscription relation %u in subscription %u does not exist", relid, subid);
  }
  const values = newArray<Datum>(4, 0);
  // Update the tuple.
  fillAs(values, "datum", 0, 32);
  const nulls = newArray(4, false);
  fillAs(nulls, "bool", 0, 4);
  const replaces = newArray(4, false);
  fillAs(replaces, "bool", 0, 4);
  replaces[Anum_pg_subscription_rel_srsubstate - 1] = true;
  values[Anum_pg_subscription_rel_srsubstate - 1] = CharGetDatum(state_);
  replaces[Anum_pg_subscription_rel_srsublsn - 1] = true;
  if (sublsn !== 0) {
    values[Anum_pg_subscription_rel_srsublsn - 1] = LSNGetDatum(sublsn);
  } else {
    nulls[Anum_pg_subscription_rel_srsublsn - 1] = true;
  }
  tup = heap_modify_tuple(tup, rel.rd_att, values, nulls, replaces);
  // Update the catalog.
  CatalogTupleUpdate(rel, tup.t_self, tup);
  // Cleanup.
  table_close(rel, NoLock);
}

/**
 * Get state of subscription table.
 *
 * Returns SUBREL_STATE_UNKNOWN when the table is not in the subscription.
 */
export function GetSubscriptionRelState(subid: Oid, relid: Oid, sublsn: Arr<XLogRecPtr>): number {
  let tup: HeapTupleData = null;
  let substate: number = 0;
  const isnull = [false];
  let d: Datum = 0;
  let rel: RelationData = null;
  // This is to avoid the race condition with AlterSubscription which tries
  // to remove this relstate.
  rel = table_open(SubscriptionRelRelationId, AccessShareLock);
  // Try finding the mapping.
  tup = SearchSysCache2(SUBSCRIPTIONRELMAP, ObjectIdGetDatum(relid), ObjectIdGetDatum(subid));
  if (tup === null) {
    table_close(rel, AccessShareLock);
    sublsn[0] = InvalidXLogRecPtr;
    return SUBREL_STATE_UNKNOWN;
  }
  // Get the state.
  substate = FormData_pg_subscription_rel.of(GETSTRUCT(tup)).srsubstate;
  // Get the LSN
  d = SysCacheGetAttr(SUBSCRIPTIONRELMAP, tup, Anum_pg_subscription_rel_srsublsn, isnull);
  if (isnull[0]) {
    sublsn[0] = InvalidXLogRecPtr;
  } else {
    sublsn[0] = DatumGetLSN(d);
  }
  // Cleanup
  ReleaseSysCache(tup);
  table_close(rel, AccessShareLock);
  return substate;
}

/**
 * Drop subscription relation mapping. These can be for a particular
 * subscription, or for a particular relation, or both.
 */
export function RemoveSubscriptionRel(subid: Oid, relid: Oid): void {
  let rel: RelationData = null;
  let scan: TableScanDescData = null;
  let tup: HeapTupleData = null;
  let nkeys: number = 0;
  rel = table_open(SubscriptionRelRelationId, RowExclusiveLock);
  const skey = allocArray(ScanKeyData, 2);
  if (subid !== 0) {
    ScanKeyInit(skey[nkeys++], Anum_pg_subscription_rel_srsubid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(subid));
  }
  if (relid !== 0) {
    ScanKeyInit(skey[nkeys++], Anum_pg_subscription_rel_srrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  }
  // Do the search and delete what we found.
  scan = table_beginscan_catalog(rel, nkeys, firstOf(skey));
  while ((tup = heap_getnext(scan, ForwardScanDirection)) !== null) {
    let subrel: FormData_pg_subscription_rel = null;
    subrel = FormData_pg_subscription_rel.of(GETSTRUCT(tup));
    // We don't allow to drop the relation mapping when the table
    // synchronization is in progress unless the caller updates the
    // corresponding subscription as well. This is to ensure that we don't
    // leave tablesync slots or origins in the system when the
    // corresponding table is dropped. For sequences, however, it's ok to
    // drop them since no separate slots or origins are created during
    // synchronization.
    if (subid === 0 && subrel.srsubstate !== SUBREL_STATE_READY && get_rel_relkind(subrel.srrelid) !== RELKIND_SEQUENCE) {
      throw ereport(21, $c, 562, 'RemoveSubscriptionRel')(errcode(50856066), errmsg("could not drop relation mapping for subscription \"%s\"", get_subscription_name(subrel.srsubid, false)), errdetail("Table synchronization for relation \"%s\" is in progress and is in state \"%c\".", get_rel_name(relid), subrel.srsubstate), errhint("Use %s to enable subscription if not already enabled or use %s to drop the subscription.", "ALTER SUBSCRIPTION ... ENABLE", "DROP SUBSCRIPTION ..."));
      // translator: first %s is a SQL ALTER command and second %s is a
      // SQL DROP command
    }
    CatalogTupleDelete(rel, tup.t_self);
  }
  table_endscan(scan);
  table_close(rel, RowExclusiveLock);
}

/**
 * Does the subscription have any tables?
 *
 * Use this function only to know true/false, and when you have no need for the
 * List returned by GetSubscriptionRelations.
 */
export function HasSubscriptionTables(subid: Oid): boolean {
  let rel: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  let has_subtables: boolean = false;
  rel = table_open(SubscriptionRelRelationId, AccessShareLock);
  const skey = allocArray(ScanKeyData, 1);
  ScanKeyInit(skey[0], Anum_pg_subscription_rel_srsubid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(subid));
  scan = systable_beginscan(rel, InvalidOid, false, null, 1, firstOf(skey));
  while ((tup = systable_getnext(scan)) !== null) {
    let subrel: FormData_pg_subscription_rel = null;
    let relkind: number = 0;
    subrel = FormData_pg_subscription_rel.of(GETSTRUCT(tup));
    relkind = get_rel_relkind(subrel.srrelid);
    if (relkind === RELKIND_RELATION || relkind === RELKIND_PARTITIONED_TABLE) {
      has_subtables = true;
      break;
    }
  }
  // Cleanup
  systable_endscan(scan);
  table_close(rel, AccessShareLock);
  return has_subtables;
}

/**
 * Get the relations for the subscription.
 *
 * If not_ready is true, return only the relations that are not in a ready
 * state, otherwise return all the relations of the subscription.  The
 * returned list is palloc'ed in the current memory context.
 */
export function GetSubscriptionRelations(subid: Oid, tables: boolean, sequences: boolean, not_ready: boolean): List {
  let res: List = null;
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let nkeys: number = 0;
  let scan: SysScanDescData = null;
  // One or both of 'tables' and 'sequences' must be true.
  rel = table_open(SubscriptionRelRelationId, AccessShareLock);
  const skey = allocArray(ScanKeyData, 2);
  ScanKeyInit(skey[nkeys++], Anum_pg_subscription_rel_srsubid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(subid));
  if (not_ready) {
    ScanKeyInit(skey[nkeys++], Anum_pg_subscription_rel_srsubstate, BTEqualStrategyNumber, F_CHARNE, CharGetDatum(SUBREL_STATE_READY));
  }
  scan = systable_beginscan(rel, InvalidOid, false, null, nkeys, firstOf(skey));
  while ((tup = systable_getnext(scan)) !== null) {
    let subrel: FormData_pg_subscription_rel = null;
    let relstate: SubscriptionRelState = null;
    let d: Datum = 0;
    const isnull = [false];
    let relkind: number = 0;
    subrel = FormData_pg_subscription_rel.of(GETSTRUCT(tup));
    relkind = get_rel_relkind(subrel.srrelid);
    // The relation may have been dropped concurrently.
    if (relkind === 0 /* \x0 */) {
      continue;
    }
    // The relation must be either a sequence or a table. Anything else
    // indicates an unexpected relation kind for a subscription relation.
    if (relkind === RELKIND_SEQUENCE) {
      // Skip sequences if they were not requested
      if (!sequences) {
        continue;
      }
    } else if (relkind === RELKIND_RELATION || relkind === RELKIND_PARTITIONED_TABLE) {
      // Skip tables if they were not requested
      if (!tables) {
        continue;
      }
    } else {
      throw elog(21, $c, 704, 'GetSubscriptionRelations')("unexpected relkind \"%c\" for relation %u in subscription %u", relkind, subrel.srrelid, subid);
    }
    relstate = new SubscriptionRelState();
    relstate.relid = subrel.srrelid;
    relstate.state = subrel.srsubstate;
    d = SysCacheGetAttr(SUBSCRIPTIONRELMAP, tup, Anum_pg_subscription_rel_srsublsn, isnull);
    if (isnull[0]) {
      relstate.lsn = InvalidXLogRecPtr;
    } else {
      relstate.lsn = DatumGetLSN(d);
    }
    res = lappend(res, relstate);
  }
  // Cleanup
  systable_endscan(scan);
  table_close(rel, AccessShareLock);
  return res;
}

/** Update the dead tuple retention status for the given subscription. */
export function UpdateDeadTupleRetentionStatus(subid: Oid, active: boolean): void {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  // Look up the subscription in the catalog
  rel = table_open(SubscriptionRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(SUBSCRIPTIONOID, ObjectIdGetDatum(subid), 0, 0, 0);
  if (tup === null) {
    throw elog(21, $c, 744, 'UpdateDeadTupleRetentionStatus')("cache lookup failed for subscription %u", subid);
  }
  // Must only modify subscriptions belonging to the current database.
  LockSharedObject(SubscriptionRelationId, subid, 0, AccessShareLock);
  const values = newArray<Datum>(23, 0);
  // Form a new tuple.
  fillAs(values, "datum", 0, 184);
  const nulls = newArray(23, false);
  fillAs(nulls, "bool", 0, 23);
  const replaces = newArray(23, false);
  fillAs(replaces, "bool", 0, 23);
  // Set the subscription to disabled.
  values[Anum_pg_subscription_subretentionactive - 1] = BoolGetDatum(active);
  replaces[Anum_pg_subscription_subretentionactive - 1] = true;
  // Update the catalog
  tup = heap_modify_tuple(tup, rel.rd_att, values, nulls, replaces);
  CatalogTupleUpdate(rel, tup.t_self, tup);
  heap_freetuple(tup);
  table_close(rel, NoLock);
}
