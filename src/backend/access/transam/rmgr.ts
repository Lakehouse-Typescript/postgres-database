// rmgr.c
//
// Resource managers definition
//
// src/backend/access/transam/rmgr.c
import { brin_mask, brin_redo } from '../brin/brin_xlog.ts';
import { gin_mask, gin_redo, gin_xlog_cleanup, gin_xlog_startup } from '../gin/ginxlog.ts';
import { gist_mask, gist_redo, gist_xlog_cleanup, gist_xlog_startup } from '../gist/gistxlog.ts';
import { hash_mask, hash_redo } from '../hash/hash_xlog.ts';
import { heap2_redo, heap_mask, heap_redo } from '../heap/heapam_xlog.ts';
import { btree_mask, btree_redo, btree_xlog_cleanup, btree_xlog_startup } from '../nbtree/nbtxlog.ts';
import { brin_desc, brin_identify } from '../rmgrdesc/brindesc.ts';
import { clog_desc, clog_identify } from '../rmgrdesc/clogdesc.ts';
import { commit_ts_desc, commit_ts_identify } from '../rmgrdesc/committsdesc.ts';
import { dbase_desc, dbase_identify } from '../rmgrdesc/dbasedesc.ts';
import { generic_desc, generic_identify } from '../rmgrdesc/genericdesc.ts';
import { gin_desc, gin_identify } from '../rmgrdesc/gindesc.ts';
import { gist_desc, gist_identify } from '../rmgrdesc/gistdesc.ts';
import { hash_desc, hash_identify } from '../rmgrdesc/hashdesc.ts';
import { heap2_desc, heap2_identify, heap_desc, heap_identify } from '../rmgrdesc/heapdesc.ts';
import { logicalmsg_desc, logicalmsg_identify } from '../rmgrdesc/logicalmsgdesc.ts';
import { multixact_desc, multixact_identify } from '../rmgrdesc/mxactdesc.ts';
import { btree_desc, btree_identify } from '../rmgrdesc/nbtdesc.ts';
import { relmap_desc, relmap_identify } from '../rmgrdesc/relmapdesc.ts';
import { replorigin_desc, replorigin_identify } from '../rmgrdesc/replorigindesc.ts';
import { seq_desc, seq_identify } from '../rmgrdesc/seqdesc.ts';
import { smgr_desc, smgr_identify } from '../rmgrdesc/smgrdesc.ts';
import { spg_desc, spg_identify } from '../rmgrdesc/spgdesc.ts';
import { standby_desc, standby_identify } from '../rmgrdesc/standbydesc.ts';
import { tblspc_desc, tblspc_identify } from '../rmgrdesc/tblspcdesc.ts';
import { xact_desc, xact_identify } from '../rmgrdesc/xactdesc.ts';
import { xlog_desc, xlog_identify } from '../rmgrdesc/xlogdesc.ts';
import { spg_mask, spg_redo, spg_xlog_cleanup, spg_xlog_startup } from '../spgist/spgxlog.ts';
import { clog_redo } from './clog.ts';
import { commit_ts_redo } from './commit_ts.ts';
import { generic_mask, generic_redo } from './generic_xlog.ts';
import { multixact_redo } from './multixact.ts';
import { xact_redo } from './xact.ts';
import { xlog_redo } from './xlog.ts';
import { smgr_redo } from '../../catalog/storage.ts';
import { dbase_redo } from '../../commands/dbcommands.ts';
import { seq_mask, seq_redo } from '../../commands/sequence_xlog.ts';
import { tblspc_redo } from '../../commands/tablespace.ts';
import { heap2_decode, heap_decode, logicalmsg_decode, standby_decode, xact_decode, xlog_decode } from '../../replication/logical/decode.ts';
import { logicalmsg_redo } from '../../replication/logical/message.ts';
import { replorigin_redo } from '../../replication/logical/origin.ts';
import { standby_redo } from '../../storage/ipc/standby.ts';
import { cstring_to_text } from '../../utils/adt/varlena.ts';
import { relmap_redo } from '../../utils/cache/relmapper.ts';
import { errdetail, errhint, errmsg } from '../../utils/error/elog.ts';
import { InitMaterializedSRF } from '../../utils/fmgr/funcapi.ts';
import { process_shared_preload_libraries_in_progress } from '../../utils/init/miscinit.ts';
import { tuplestore_putvalues } from '../../utils/sort/tuplestore.ts';
import { RM_MAX_ID } from '../../../include/access/rmgr.ts';
import { RmgrIdIsBuiltin, RmgrIdIsCustom } from '../../../include/access/rmgr.inline.ts';
import { RmgrData } from '../../../include/access/xlog_internal.ts';
import { GetRmgr, RmgrIdExists } from '../../../include/access/xlog_internal.inline.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, newArray, padArray, structArray } from '../../../runtime/c.ts';
import { BoolGetDatum, Int32GetDatum } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import type { RmgrId } from '../../../include/access/rmgr.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';

/** For error reports. */
const $c = 'rmgr.c';

// includes needed for "access/rmgrlist.h"
// IWYU pragma: begin_keep
// IWYU pragma: end_keep
// must be kept in sync with RmgrData definition in xlog_internal.h
export const RmgrTable: RmgrData[] = structArray(RmgrData, 256, [{ rm_name: $("XLOG"), rm_redo: xlog_redo, rm_desc: xlog_desc, rm_identify: xlog_identify, rm_startup: null, rm_cleanup: null, rm_mask: null, rm_decode: xlog_decode }, { rm_name: $("Transaction"), rm_redo: xact_redo, rm_desc: xact_desc, rm_identify: xact_identify, rm_startup: null, rm_cleanup: null, rm_mask: null, rm_decode: xact_decode }, { rm_name: $("Storage"), rm_redo: smgr_redo, rm_desc: smgr_desc, rm_identify: smgr_identify, rm_startup: null, rm_cleanup: null, rm_mask: null, rm_decode: null }, { rm_name: $("CLOG"), rm_redo: clog_redo, rm_desc: clog_desc, rm_identify: clog_identify, rm_startup: null, rm_cleanup: null, rm_mask: null, rm_decode: null }, { rm_name: $("Database"), rm_redo: dbase_redo, rm_desc: dbase_desc, rm_identify: dbase_identify, rm_startup: null, rm_cleanup: null, rm_mask: null, rm_decode: null }, { rm_name: $("Tablespace"), rm_redo: tblspc_redo, rm_desc: tblspc_desc, rm_identify: tblspc_identify, rm_startup: null, rm_cleanup: null, rm_mask: null, rm_decode: null }, { rm_name: $("MultiXact"), rm_redo: multixact_redo, rm_desc: multixact_desc, rm_identify: multixact_identify, rm_startup: null, rm_cleanup: null, rm_mask: null, rm_decode: null }, { rm_name: $("RelMap"), rm_redo: relmap_redo, rm_desc: relmap_desc, rm_identify: relmap_identify, rm_startup: null, rm_cleanup: null, rm_mask: null, rm_decode: null }, { rm_name: $("Standby"), rm_redo: standby_redo, rm_desc: standby_desc, rm_identify: standby_identify, rm_startup: null, rm_cleanup: null, rm_mask: null, rm_decode: standby_decode }, { rm_name: $("Heap2"), rm_redo: heap2_redo, rm_desc: heap2_desc, rm_identify: heap2_identify, rm_startup: null, rm_cleanup: null, rm_mask: heap_mask, rm_decode: heap2_decode }, { rm_name: $("Heap"), rm_redo: heap_redo, rm_desc: heap_desc, rm_identify: heap_identify, rm_startup: null, rm_cleanup: null, rm_mask: heap_mask, rm_decode: heap_decode }, { rm_name: $("Btree"), rm_redo: btree_redo, rm_desc: btree_desc, rm_identify: btree_identify, rm_startup: btree_xlog_startup, rm_cleanup: btree_xlog_cleanup, rm_mask: btree_mask, rm_decode: null }, { rm_name: $("Hash"), rm_redo: hash_redo, rm_desc: hash_desc, rm_identify: hash_identify, rm_startup: null, rm_cleanup: null, rm_mask: hash_mask, rm_decode: null }, { rm_name: $("Gin"), rm_redo: gin_redo, rm_desc: gin_desc, rm_identify: gin_identify, rm_startup: gin_xlog_startup, rm_cleanup: gin_xlog_cleanup, rm_mask: gin_mask, rm_decode: null }, { rm_name: $("Gist"), rm_redo: gist_redo, rm_desc: gist_desc, rm_identify: gist_identify, rm_startup: gist_xlog_startup, rm_cleanup: gist_xlog_cleanup, rm_mask: gist_mask, rm_decode: null }, { rm_name: $("Sequence"), rm_redo: seq_redo, rm_desc: seq_desc, rm_identify: seq_identify, rm_startup: null, rm_cleanup: null, rm_mask: seq_mask, rm_decode: null }, { rm_name: $("SPGist"), rm_redo: spg_redo, rm_desc: spg_desc, rm_identify: spg_identify, rm_startup: spg_xlog_startup, rm_cleanup: spg_xlog_cleanup, rm_mask: spg_mask, rm_decode: null }, { rm_name: $("BRIN"), rm_redo: brin_redo, rm_desc: brin_desc, rm_identify: brin_identify, rm_startup: null, rm_cleanup: null, rm_mask: brin_mask, rm_decode: null }, { rm_name: $("CommitTs"), rm_redo: commit_ts_redo, rm_desc: commit_ts_desc, rm_identify: commit_ts_identify, rm_startup: null, rm_cleanup: null, rm_mask: null, rm_decode: null }, { rm_name: $("ReplicationOrigin"), rm_redo: replorigin_redo, rm_desc: replorigin_desc, rm_identify: replorigin_identify, rm_startup: null, rm_cleanup: null, rm_mask: null, rm_decode: null }, { rm_name: $("Generic"), rm_redo: generic_redo, rm_desc: generic_desc, rm_identify: generic_identify, rm_startup: null, rm_cleanup: null, rm_mask: generic_mask, rm_decode: null }, { rm_name: $("LogicalMessage"), rm_redo: logicalmsg_redo, rm_desc: logicalmsg_desc, rm_identify: logicalmsg_identify, rm_startup: null, rm_cleanup: null, rm_mask: null, rm_decode: logicalmsg_decode }]);

/** Start up all resource managers. */
export function RmgrStartup(): void {
  for (let rmid: number = 0; rmid <= RM_MAX_ID; rmid++) {
    if (!RmgrIdExists(rmid & 0xff)) {
      continue;
    }
    if (RmgrTable[rmid].rm_startup !== null) {
      RmgrTable[rmid].rm_startup();
    }
  }
}

/** Clean up all resource managers. */
export function RmgrCleanup(): void {
  for (let rmid: number = 0; rmid <= RM_MAX_ID; rmid++) {
    if (!RmgrIdExists(rmid & 0xff)) {
      continue;
    }
    if (RmgrTable[rmid].rm_cleanup !== null) {
      RmgrTable[rmid].rm_cleanup();
    }
  }
}

/**
 * Emit ERROR when we encounter a record with an RmgrId we don't
 * recognize.
 */
export function RmgrNotFound(rmid: RmgrId): void {
  throw ereport(21, $c, 93, 'RmgrNotFound')(errmsg("resource manager with ID %d not registered", rmid), errhint("Include the extension module that implements this resource manager in \"shared_preload_libraries\"."));
}

/**
 * Register a new custom WAL resource manager.
 *
 * Resource manager IDs must be globally unique across all extensions. Refer
 * to https://wiki.postgresql.org/wiki/CustomWALResourceManagers to reserve a
 * unique RmgrId for your extension, to avoid conflicts with other extension
 * developers. During development, use RM_EXPERIMENTAL_ID to avoid needlessly
 * reserving a new ID.
 */
export function RegisterCustomRmgr(rmid: RmgrId, rmgr: RmgrData): void {
  if (rmgr.rm_name === null || strlen(rmgr.rm_name) === 0) {
    throw ereport(21, $c, 110, 'RegisterCustomRmgr')(errmsg("custom resource manager name is invalid"), errhint("Provide a non-empty name for the custom resource manager."));
  }
  if (!RmgrIdIsCustom(rmid)) {
    throw ereport(21, $c, 114, 'RegisterCustomRmgr')(errmsg("custom resource manager ID %d is out of range", rmid), errhint("Provide a custom resource manager ID between %d and %d.", 128, 255));
  }
  if (!process_shared_preload_libraries_in_progress) {
    throw ereport(21, $c, 119, 'RegisterCustomRmgr')(errmsg("failed to register custom resource manager \"%s\" with ID %d", rmgr.rm_name, rmid), errdetail("Custom resource manager must be registered while initializing modules in \"shared_preload_libraries\"."));
  }
  if (RmgrTable[rmid].rm_name !== null) {
    throw ereport(21, $c, 124, 'RegisterCustomRmgr')(errmsg("failed to register custom resource manager \"%s\" with ID %d", rmgr.rm_name, rmid), errdetail("Custom resource manager \"%s\" already registered with the same ID.", RmgrTable[rmid].rm_name));
  }
  // check for existing rmgr with the same name
  for (let existing_rmid: number = 0; existing_rmid <= RM_MAX_ID; existing_rmid++) {
    if (!RmgrIdExists(existing_rmid & 0xff)) {
      continue;
    }
    if (pg_strcasecmp(RmgrTable[existing_rmid].rm_name, rmgr.rm_name) === 0) {
      throw ereport(21, $c, 136, 'RegisterCustomRmgr')(errmsg("failed to register custom resource manager \"%s\" with ID %d", rmgr.rm_name, rmid), errdetail("Existing resource manager with ID %d has the same name.", existing_rmid));
    }
  }
  // register it
  RmgrTable[rmid].$set(rmgr);
  ereport(15, $c, 143, 'RegisterCustomRmgr')?.(errmsg("registered custom resource manager \"%s\" with ID %d", rmgr.rm_name, rmid));
}

/** SQL SRF showing loaded resource managers */
export function pg_get_wal_resource_managers(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  InitMaterializedSRF(fcinfo, 0);
  const nulls = padArray(newArray(3, false), [false]);
  const values = newArray<Datum>(3, 0);
  for (let rmid: number = 0; rmid <= RM_MAX_ID; rmid++) {
    if (!RmgrIdExists(rmid & 0xff)) {
      continue;
    }
    values[0] = Int32GetDatum(rmid);
    values[1] = cstring_to_text(GetRmgr(rmid & 0xff).rm_name) ?? 0;
    values[2] = BoolGetDatum(RmgrIdIsBuiltin(rmid));
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  return 0;
}
