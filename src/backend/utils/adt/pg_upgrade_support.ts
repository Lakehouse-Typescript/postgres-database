// pg_upgrade_support.c
//
// server-side functions to set backend global variables
// to control oid and relfilenumber assignment, and do other special
// hacks needed for pg_upgrade.
//
// Copyright (c) 2010-2026, PostgreSQL Global Development Group
// src/backend/utils/adt/pg_upgrade_support.c
import { relation_close, relation_open } from '../../access/common/relation.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { GetFlushRecPtr } from '../../access/transam/xlog.ts';
import { set_binary_upgrade_record_init_privs } from '../../catalog/aclchk.ts';
import { SetAttrMissing, binary_upgrade_next_attribute_versions, set_binary_upgrade_next_attribute_versions, set_binary_upgrade_next_heap_pg_class_oid, set_binary_upgrade_next_heap_pg_class_relfilenumber, set_binary_upgrade_next_toast_pg_class_oid, set_binary_upgrade_next_toast_pg_class_relfilenumber } from '../../catalog/heap.ts';
import { set_binary_upgrade_next_index_pg_class_oid, set_binary_upgrade_next_index_pg_class_relfilenumber } from '../../catalog/index.ts';
import { get_namespace_oid } from '../../catalog/namespace.ts';
import { set_binary_upgrade_next_pg_enum_oid } from '../../catalog/pg_enum.ts';
import { AddSubscriptionRelState } from '../../catalog/pg_subscription.ts';
import { set_binary_upgrade_next_pg_type_oid } from '../../catalog/pg_type.ts';
import { InsertExtensionTuple, get_extension_oid } from '../../commands/extension.ts';
import { set_binary_upgrade_next_pg_tablespace_oid } from '../../commands/tablespace.ts';
import { set_binary_upgrade_next_array_pg_type_oid, set_binary_upgrade_next_mrng_array_pg_type_oid, set_binary_upgrade_next_mrng_pg_type_oid } from '../../commands/typecmds.ts';
import { set_binary_upgrade_next_pg_authid_oid } from '../../commands/user.ts';
import { lappend_oid } from '../../nodes/list.ts';
import { CreateConflictDetectionSlot } from '../../replication/logical/launcher.ts';
import { LogicalReplicationSlotCheckPendingWal } from '../../replication/logical/logical.ts';
import { replorigin_advance, replorigin_by_name } from '../../replication/logical/origin.ts';
import { ReplicationOriginNameForLogicalRep } from '../../replication/logical/worker.ts';
import { ReplicationSlotAcquire, ReplicationSlotRelease } from '../../replication/slot.ts';
import { LockRelationOid, UnlockRelationOid } from '../../storage/lmgr/lmgr.ts';
import { array_contains_nulls, deconstruct_array, deconstruct_array_builtin } from './arrayfuncs.ts';
import { text_to_cstring } from './varlena.ts';
import { get_subscription_oid, get_typlenbyvalalign } from '../cache/lsyscache.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { IsBinaryUpgrade } from '../init/globals.ts';
import { GetUserId } from '../init/miscinit.ts';
import { TopMemoryContext } from '../mmgr/mcxt.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { BinaryUpgradeAttributeVersions } from '../../../include/catalog/binary_upgrade.ts';
import { ReplicationOriginRelationId } from '../../../include/catalog/pg_replication_origin_d.ts';
import { SubscriptionRelationId } from '../../../include/catalog/pg_subscription_d.ts';
import { LSNOID, TEXTOID } from '../../../include/catalog/pg_type_d.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AccessShareLock, RowExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { DatumGetLSN, LSNGetDatum } from '../../../include/utils/pg_lsn.inline.ts';
import { Arr, Datum, Ptr, allocOf, byteBox, newBytes } from '../../../runtime/c.ts';
import { DatumGetBool, DatumGetChar, DatumGetName, DatumGetObjectId, DatumGetPointer } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { ReplOriginId, XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { NameData } from '../../../include/c.ts';
import type { RelFileNumber } from '../../../include/common/relpath.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'pg_upgrade_support.c';

export function binary_upgrade_set_next_pg_tablespace_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const tbspoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 48, 'binary_upgrade_set_next_pg_tablespace_oid')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  set_binary_upgrade_next_pg_tablespace_oid(tbspoid);
  return 0;
}

export function binary_upgrade_set_next_pg_type_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const typoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 59, 'binary_upgrade_set_next_pg_type_oid')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  set_binary_upgrade_next_pg_type_oid(typoid);
  return 0;
}

export function binary_upgrade_set_next_array_pg_type_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const typoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 70, 'binary_upgrade_set_next_array_pg_type_oid')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  set_binary_upgrade_next_array_pg_type_oid(typoid);
  return 0;
}

export function binary_upgrade_set_next_multirange_pg_type_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const typoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 81, 'binary_upgrade_set_next_multirange_pg_type_oid')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  set_binary_upgrade_next_mrng_pg_type_oid(typoid);
  return 0;
}

export function binary_upgrade_set_next_multirange_array_pg_type_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const typoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 92, 'binary_upgrade_set_next_multirange_array_pg_type_oid')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  set_binary_upgrade_next_mrng_array_pg_type_oid(typoid);
  return 0;
}

export function binary_upgrade_set_next_heap_pg_class_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const reloid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 103, 'binary_upgrade_set_next_heap_pg_class_oid')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  set_binary_upgrade_next_heap_pg_class_oid(reloid);
  return 0;
}

export function binary_upgrade_set_next_heap_relfilenode(fcinfo: FunctionCallInfoBaseData): Datum {
  const relfilenumber: RelFileNumber = DatumGetObjectId(fcinfo.args[0].value);
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 114, 'binary_upgrade_set_next_heap_relfilenode')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  set_binary_upgrade_next_heap_pg_class_relfilenumber(relfilenumber);
  return 0;
}

export function binary_upgrade_set_next_index_pg_class_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const reloid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 125, 'binary_upgrade_set_next_index_pg_class_oid')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  set_binary_upgrade_next_index_pg_class_oid(reloid);
  return 0;
}

export function binary_upgrade_set_next_index_relfilenode(fcinfo: FunctionCallInfoBaseData): Datum {
  const relfilenumber: RelFileNumber = DatumGetObjectId(fcinfo.args[0].value);
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 136, 'binary_upgrade_set_next_index_relfilenode')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  set_binary_upgrade_next_index_pg_class_relfilenumber(relfilenumber);
  return 0;
}

export function binary_upgrade_set_next_toast_pg_class_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const reloid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 147, 'binary_upgrade_set_next_toast_pg_class_oid')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  set_binary_upgrade_next_toast_pg_class_oid(reloid);
  return 0;
}

export function binary_upgrade_set_next_toast_relfilenode(fcinfo: FunctionCallInfoBaseData): Datum {
  const relfilenumber: RelFileNumber = DatumGetObjectId(fcinfo.args[0].value);
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 158, 'binary_upgrade_set_next_toast_relfilenode')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  set_binary_upgrade_next_toast_pg_class_relfilenumber(relfilenumber);
  return 0;
}

/**
 * Supply the attribute versions, for the next relation to be created, from
 * the old cluster. See SetBinaryUpgradeAttributeVersions().
 */
export function binary_upgrade_set_next_attribute_versions(fcinfo: FunctionCallInfoBaseData): Datum {
  const array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const elmlen = [0];
  const elmbyval = [false];
  const elmalign = byteBox(0);
  const elems = [null] as Arr<Arr<Datum>>;
  const nelems = [0];
  let versions: BinaryUpgradeAttributeVersions = null;
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 179, 'binary_upgrade_set_next_attribute_versions')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  if (array_contains_nulls(array)) {
    throw elog(21, $c, 182, 'binary_upgrade_set_next_attribute_versions')("null attribute version value is not allowed");
  }
  get_typlenbyvalalign(LSNOID, elmlen, elmbyval, elmalign);
  deconstruct_array(array, LSNOID, elmlen[0], elmbyval[0], elmalign.$m.i8[elmalign.$o], elems, null, nelems);
  // The array has to outlive this statement, as it is consumed by the next
  // one.  Should that statement fail, the versions stay pending and would
  // be applied to the next relation created instead.  That cannot happen in
  // practice: pg_upgrade restores with pg_restore --exit-on-error, so a
  // failed CREATE ends the restore.
  versions = allocOf(BinaryUpgradeAttributeVersions, 8 /* versions */ + nelems[0] * 8);
  versions.natts = nelems[0];
  for (let i: number = 0; i < nelems[0]; i++) {
    versions.versions[i] = DatumGetLSN(elems[0][i]);
  }
  if (binary_upgrade_next_attribute_versions !== null) {
    pfree(binary_upgrade_next_attribute_versions);
  }
  set_binary_upgrade_next_attribute_versions(versions);
  return 0;
}

export function binary_upgrade_set_next_pg_enum_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const enumoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 214, 'binary_upgrade_set_next_pg_enum_oid')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  set_binary_upgrade_next_pg_enum_oid(enumoid);
  return 0;
}

export function binary_upgrade_set_next_pg_authid_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const authoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 225, 'binary_upgrade_set_next_pg_authid_oid')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  set_binary_upgrade_next_pg_authid_oid(authoid);
  return 0;
}

export function binary_upgrade_create_empty_extension(fcinfo: FunctionCallInfoBaseData): Datum {
  let extName: Ptr = null;
  let schemaName: Ptr = null;
  let relocatable: boolean = false;
  let extVersion: Ptr = null;
  let extConfig: Datum = 0;
  let extCondition: Datum = 0;
  let requiredExtensions: List = null;
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 241, 'binary_upgrade_create_empty_extension')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  // We must check these things before dereferencing the arguments
  if (fcinfo.args[0].isnull || fcinfo.args[1].isnull || fcinfo.args[2].isnull || fcinfo.args[3].isnull) {
    throw elog(21, $c, 248, 'binary_upgrade_create_empty_extension')("null argument to binary_upgrade_create_empty_extension is not allowed");
  }
  extName = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  schemaName = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  relocatable = DatumGetBool(fcinfo.args[2].value);
  extVersion = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value));
  if (fcinfo.args[4].isnull) {
    extConfig = 0;
  } else {
    extConfig = fcinfo.args[4].value;
  }
  if (fcinfo.args[5].isnull) {
    extCondition = 0;
  } else {
    extCondition = fcinfo.args[5].value;
  }
  requiredExtensions = null;
  if (!fcinfo.args[6].isnull) {
    const textArray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[6].value)));
    const textDatums = [null] as Arr<Arr<Datum>>;
    const ndatums = [0];
    let i: number = 0;
    deconstruct_array_builtin(textArray, TEXTOID, textDatums, null, ndatums);
    for (i = 0; i < ndatums[0]; i++) {
      const extName: Ptr = text_to_cstring(DatumGetPointer(textDatums[0][i]));
      const extOid: Oid = get_extension_oid(extName, false);
      requiredExtensions = lappend_oid(requiredExtensions, extOid);
    }
  }
  InsertExtensionTuple(text_to_cstring(extName), GetUserId(), get_namespace_oid(text_to_cstring(schemaName), false), relocatable, text_to_cstring(extVersion), extConfig, extCondition, requiredExtensions);
  return 0;
}

export function binary_upgrade_set_record_init_privs(fcinfo: FunctionCallInfoBaseData): Datum {
  const record_init_privs: boolean = DatumGetBool(fcinfo.args[0].value);
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 300, 'binary_upgrade_set_record_init_privs')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  set_binary_upgrade_record_init_privs(record_init_privs);
  return 0;
}

export function binary_upgrade_set_missing_value(fcinfo: FunctionCallInfoBaseData): Datum {
  const table_id: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const attname: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value));
  const value: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[2].value));
  const cattname: Ptr = text_to_cstring(attname);
  const cvalue: Ptr = text_to_cstring(value);
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 315, 'binary_upgrade_set_missing_value')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  SetAttrMissing(table_id, cattname, cvalue);
  return 0;
}

/**
 * Verify the given slot has already consumed all the WAL changes.
 *
 * Returns true if there are no decodable WAL records after the
 * confirmed_flush_lsn. Otherwise false.
 *
 * This is a special purpose function to ensure that the given slot can be
 * upgraded without data loss.
 */
export function binary_upgrade_check_logical_slot_pending_wal(fcinfo: FunctionCallInfoBaseData): Datum {
  let slot_name: NameData = null;
  let end_of_wal: XLogRecPtr = 0;
  let scan_cutoff_lsn: XLogRecPtr = 0;
  let last_pending_wal: XLogRecPtr = 0;
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 338, 'binary_upgrade_check_logical_slot_pending_wal')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  // Binary upgrades only allowed super-user connections so we must have
  // permission to use replication slots.
  slot_name = DatumGetName(fcinfo.args[0].value);
  scan_cutoff_lsn = DatumGetLSN(fcinfo.args[1].value);
  // Acquire the given slot
  ReplicationSlotAcquire(slot_name.data, true, true);
  // Slots must be valid as otherwise we won't be able to scan the WAL
  end_of_wal = GetFlushRecPtr(null);
  last_pending_wal = LogicalReplicationSlotCheckPendingWal(end_of_wal, scan_cutoff_lsn);
  // Clean up
  ReplicationSlotRelease();
  if (last_pending_wal !== 0) {
    return LSNGetDatum(last_pending_wal);
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * binary_upgrade_add_sub_rel_state
 *
 * Add the relation with the specified relation state to pg_subscription_rel
 * catalog.
 */
export function binary_upgrade_add_sub_rel_state(fcinfo: FunctionCallInfoBaseData): Datum {
  let subrel: RelationData = null;
  let rel: RelationData = null;
  let subid: Oid = 0;
  let subname: Ptr = null;
  let relid: Oid = 0;
  let relstate: number = 0;
  let sublsn: XLogRecPtr = 0;
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 387, 'binary_upgrade_add_sub_rel_state')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  // We must check these things before dereferencing the arguments
  if (fcinfo.args[0].isnull || fcinfo.args[1].isnull || fcinfo.args[2].isnull) {
    throw elog(21, $c, 391, 'binary_upgrade_add_sub_rel_state')("null argument to binary_upgrade_add_sub_rel_state is not allowed");
  }
  subname = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  relid = DatumGetObjectId(fcinfo.args[1].value);
  relstate = DatumGetChar(fcinfo.args[2].value);
  sublsn = fcinfo.args[3].isnull ? InvalidXLogRecPtr : DatumGetLSN(fcinfo.args[3].value);
  subrel = table_open(SubscriptionRelationId, RowExclusiveLock);
  subid = get_subscription_oid(subname, false);
  rel = relation_open(relid, AccessShareLock);
  // Since there are no concurrent ALTER/DROP SUBSCRIPTION commands during
  // the upgrade process, and the apply worker (which builds cache based on
  // the subscription catalog) is not running, the locks can be released
  // immediately.
  AddSubscriptionRelState(subid, relid, relstate, sublsn, false);
  relation_close(rel, AccessShareLock);
  table_close(subrel, RowExclusiveLock);
  return 0;
}

/**
 * binary_upgrade_replorigin_advance
 *
 * Update the remote_lsn for the subscriber's replication origin.
 */
export function binary_upgrade_replorigin_advance(fcinfo: FunctionCallInfoBaseData): Datum {
  let rel: RelationData = null;
  let subid: Oid = 0;
  let subname: Ptr = null;
  let node: ReplOriginId = 0;
  let remote_commit: XLogRecPtr = 0;
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 430, 'binary_upgrade_replorigin_advance')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  // We must ensure a non-NULL subscription name before dereferencing the
  // arguments.
  if (fcinfo.args[0].isnull) {
    throw elog(21, $c, 437, 'binary_upgrade_replorigin_advance')("null argument to binary_upgrade_replorigin_advance is not allowed");
  }
  subname = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  remote_commit = fcinfo.args[1].isnull ? InvalidXLogRecPtr : DatumGetLSN(fcinfo.args[1].value);
  rel = table_open(SubscriptionRelationId, RowExclusiveLock);
  subid = get_subscription_oid(subname, false);
  const originname = newBytes(64);
  ReplicationOriginNameForLogicalRep(subid, InvalidOid, originname, 64);
  // Lock to prevent the replication origin from vanishing
  LockRelationOid(ReplicationOriginRelationId, RowExclusiveLock);
  node = replorigin_by_name(originname, false);
  // The server will be stopped after setting up the objects in the new
  // cluster and the origins will be flushed during the shutdown checkpoint.
  // This will ensure that the latest LSN values for origin will be
  // available after the upgrade.
  replorigin_advance(node, remote_commit, InvalidXLogRecPtr, false, false);
  // backward
  // WAL log
  UnlockRelationOid(ReplicationOriginRelationId, RowExclusiveLock);
  table_close(rel, RowExclusiveLock);
  return 0;
}

/**
 * binary_upgrade_create_conflict_detection_slot
 *
 * Create a replication slot to retain information necessary for conflict
 * detection such as dead tuples, commit timestamps, and origins.
 */
export function binary_upgrade_create_conflict_detection_slot(fcinfo: FunctionCallInfoBaseData): Datum {
  if (!IsBinaryUpgrade) {
    throw ereport(21, $c, 476, 'binary_upgrade_create_conflict_detection_slot')(errcode(33685829), errmsg("function can only be called when server is in binary upgrade mode"));
  }
  CreateConflictDetectionSlot();
  ReplicationSlotRelease();
  return 0;
}
