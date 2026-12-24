// relmapper.c
//   Catalog-to-filenumber mapping
//
// For most tables, the physical file underlying the table is specified by
// pg_class.relfilenode.  However, that obviously won't work for pg_class
// itself, nor for the other "nailed" catalogs for which we have to be able
// to set up working Relation entries without access to pg_class.  It also
// does not work for shared catalogs, since there is no practical way to
// update other databases' pg_class entries when relocating a shared catalog.
// Therefore, for these special catalogs (henceforth referred to as "mapped
// catalogs") we rely on a separately maintained file that shows the mapping
// from catalog OIDs to filenumbers.  Each database has a map file for
// its local mapped catalogs, and there is a separate map file for shared
// catalogs.  Mapped catalogs have zero in their pg_class.relfilenode entries.
//
// Relocation of a normal table is committed (ie, the new physical file becomes
// authoritative) when the pg_class row update commits.  For mapped catalogs,
// the act of updating the map file is effectively commit of the relocation.
// We postpone the file update till just before commit of the transaction
// doing the rewrite, but there is necessarily a window between.  Therefore
// mapped catalogs can only be relocated by operations such as VACUUM FULL
// and CLUSTER, which make no transactionally-significant changes: it must be
// safe for the new file to replace the old, even if the transaction itself
// aborts.  An important factor here is that the indexes and toast table of
// a mapped catalog must also be mapped, so that the rewrites/relocations of
// all these files commit in a single map file update rather than being tied
// to transaction commit.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/cache/relmapper.c
import { GetCurrentTransactionNestLevel, IsInParallelMode } from '../../access/transam/xact.ts';
import { XLogFlush } from '../../access/transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterData } from '../../access/transam/xloginsert.ts';
import { RelationPreserveStorage } from '../../catalog/storage.ts';
import { CloseTransientFile, OpenTransientFile, durable_rename } from '../../storage/file/fd.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { CacheInvalidateRelmap } from './inval.ts';
import { errcode, errcode_for_file_access, errmsg } from '../error/elog.ts';
import { CritSectionCount, DatabasePath, MyDatabaseId, MyDatabaseTableSpace, allowSystemTableMods, set_CritSectionCount } from '../init/globals.ts';
import { Mode } from '../init/miscinit.ts';
import { GetDatabasePath } from '../../../common/relpath.ts';
import { RM_RELMAP_ID } from '../../../include/access/rmgr.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { PG_BINARY } from '../../../include/c.ts';
import { GLOBALTABLESPACE_OID } from '../../../include/catalog/pg_tablespace_d.ts';
import { InvalidRelFileNumber } from '../../../include/common/relpath.ts';
import { BootstrapProcessing } from '../../../include/miscadmin.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { LWLockPadded, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { ENOSPC, O_CREAT, O_RDONLY, O_TRUNC, O_WRONLY } from '../../../include/system.ts';
import { ERROR, FATAL } from '../../../include/utils/elog.ts';
import { MinSizeOfRelmapUpdate, XLOG_RELMAP_UPDATE, xl_relmap_update } from '../../../include/utils/relmapper.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_RELATION_MAP_READ, WAIT_EVENT_RELATION_MAP_REPLACE, WAIT_EVENT_RELATION_MAP_WRITE } from '../../../include/utils/wait_event_types.ts';
import { $, Mem, Ptr, View, allocator, asView, bare, memcpy, newBytes, reserve, reserved, setArr, setPlain, sizeof } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { read, write } from '../../../runtime/io.ts';
import { errno, set_errno } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { pg_comp_crc32c_sb8 } from '../../../runtime/sums.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { RelFileNumber } from '../../../include/common/relpath.ts';
import type { pg_crc32c } from '../../../include/port/pg_crc32c.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

export const MAX_MAPPINGS = 64;
export const RELMAPPER_FILEMAGIC = 5842711;

export class RelMapping extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** OID of a catalog */
  get mapoid(): Oid { return this.$m.getU32(this.$o); }
  set mapoid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** its rel file number */
  get mapfilenumber(): RelFileNumber { return this.$m.getU32(this.$o + 4); }
  set mapfilenumber(v: RelFileNumber) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): RelMapping { return p === null || p.constructor === RelMapping ? p : p.$m !== undefined ? new RelMapping(p.$m, p.$o) : asView(RelMapping, p); }
  static at(p: Ptr, i: number): RelMapping { return new RelMapping(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): RelMapping { return new RelMapping(p.$m, p.$o + n); }
  static alloc(n: number = 8): RelMapping { const o = reserve(n); return new RelMapping(reserved, o); }
  static palloc(n: number = 8): RelMapping { const o = allocator.take(allocator.current(), n); return new RelMapping(reserved, o); }
  static $size = 8;
}

export class RelMapFile extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** always RELMAPPER_FILEMAGIC */
  get magic(): number { return this.$m.getI32(this.$o); }
  set magic(v: number) { this.$m.setI32(this.$o, v); }
  /** number of valid RelMapping entries */
  get num_mappings(): number { return this.$m.getI32(this.$o + 4); }
  set num_mappings(v: number) { this.$m.setI32(this.$o + 4, v); }
  get mappings(): RelMapping { return new RelMapping(this.$m, this.$o + 8); }
  set mappings(v: RelMapping) { setArr(this.mappings, v, 64); }
  /** CRC of all above */
  get crc(): pg_crc32c { return this.$m.getU32(this.$o + 520); }
  set crc(v: pg_crc32c) { this.$m.setU32(this.$o + 520, v); }
  static of(p: any): RelMapFile { return p === null || p.constructor === RelMapFile ? p : p.$m !== undefined ? new RelMapFile(p.$m, p.$o) : asView(RelMapFile, p); }
  static at(p: Ptr, i: number): RelMapFile { return new RelMapFile(p.$m, p.$o + i * 524); }
  static from(p: Ptr, n: number): RelMapFile { return new RelMapFile(p.$m, p.$o + n); }
  static alloc(n: number = 524): RelMapFile { const o = reserve(n); return new RelMapFile(reserved, o); }
  static palloc(n: number = 524): RelMapFile { const o = allocator.take(allocator.current(), n); return new RelMapFile(reserved, o); }
  static $size = 524;
}

/**
 * State for serializing local and shared relmappings for parallel workers
 * (active states only).  See notes on active_* and pending_* updates state.
 */
export class SerializedActiveRelMaps extends bare(RelMapFile) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get active_local_updates(): RelMapFile { return new RelMapFile(this.$m, this.$o + 524); }
  set active_local_updates(v: RelMapFile) { this.active_local_updates.$set(v); }
  static of(p: any): SerializedActiveRelMaps { return p === null || p.constructor === SerializedActiveRelMaps ? p : p.$m !== undefined ? new SerializedActiveRelMaps(p.$m, p.$o) : asView(SerializedActiveRelMaps, p); }
  static at(p: Ptr, i: number): SerializedActiveRelMaps { return new SerializedActiveRelMaps(p.$m, p.$o + i * 1048); }
  static from(p: Ptr, n: number): SerializedActiveRelMaps { return new SerializedActiveRelMaps(p.$m, p.$o + n); }
  static alloc(n: number = 1048): SerializedActiveRelMaps { const o = reserve(n); return new SerializedActiveRelMaps(reserved, o); }
  static palloc(n: number = 1048): SerializedActiveRelMaps { const o = allocator.take(allocator.current(), n); return new SerializedActiveRelMaps(reserved, o); }
  static $size = 1048;
}

/** For error reports. */
const $c = 'relmapper.c';

// The map file is critical data: we have no automatic method for recovering
// from loss or corruption of it.  We use a CRC so that we can detect
// corruption.  Since the file might be more than one standard-size disk
// sector in size, we cannot rely on overwrite-in-place. Instead, we generate
// a new file and rename it into place, atomically replacing the original file.
//
// Entries in the mappings[] array are in no particular order.  We could
// speed searching by insisting on OID order, but it really shouldn't be
// worth the trouble given the intended size of the mapping sets.
// version ID value
// There's no need for this constant to have any particular value, and we
// can raise it as necessary if we end up with more mapped relations. For
// now, we just pick a round number that is modestly larger than the expected
// number of mappings.
// OID of a catalog
// its rel file number
// always RELMAPPER_FILEMAGIC
// number of valid RelMapping entries
// CRC of all above
// State for serializing local and shared relmappings for parallel workers
// (active states only).  See notes on active_* and pending_* updates state.
// The currently known contents of the shared map file and our database's
// local map file are stored here.  These can be reloaded from disk
// immediately whenever we receive an update sinval message.
export const shared_map: RelMapFile = RelMapFile.alloc();
export const local_map: RelMapFile = RelMapFile.alloc();

// We use the same RelMapFile data structure to track uncommitted local
// changes in the mappings (but note the magic and crc fields are not made
// valid in these variables).  Currently, map updates are not allowed within
// subtransactions, so one set of transaction-level changes is sufficient.
//
// The active_xxx variables contain updates that are valid in our transaction
// and should be honored by RelationMapOidToFilenumber.  The pending_xxx
// variables contain updates we have been told about that aren't active yet;
// they will become active at the next CommandCounterIncrement.  This setup
// lets map updates act similarly to updates of pg_class rows, ie, they
// become visible only at the next CommandCounterIncrement boundary.
//
// Active shared and active local updates are serialized by the parallel
// infrastructure, and deserialized within parallel workers.
export const active_shared_updates: RelMapFile = RelMapFile.alloc();
export const active_local_updates: RelMapFile = RelMapFile.alloc();
export const pending_shared_updates: RelMapFile = RelMapFile.alloc();
export const pending_local_updates: RelMapFile = RelMapFile.alloc();

// non-export function prototypes

/**
 * RelationMapOidToFilenumber
 *
 * The raison d' etre ... given a relation OID, look up its filenumber.
 *
 * Although shared and local relation OIDs should never overlap, the caller
 * always knows which we need --- so pass that information to avoid useless
 * searching.
 *
 * Returns InvalidRelFileNumber if the OID is not known (which should never
 * happen, but the caller is in a better position to report a meaningful
 * error).
 */
export function RelationMapOidToFilenumber(relationId: Oid, shared: boolean): RelFileNumber {
  let map: RelMapFile = null;
  let i: number = 0;
  // If there are active updates, believe those over the main maps
  if (shared) {
    map = active_shared_updates;
    for (i = 0; i < map.num_mappings; i++) {
      if (relationId === RelMapping.at(map.mappings, i).mapoid) {
        return RelMapping.at(map.mappings, i).mapfilenumber;
      }
    }
    map = shared_map;
    for (i = 0; i < map.num_mappings; i++) {
      if (relationId === RelMapping.at(map.mappings, i).mapoid) {
        return RelMapping.at(map.mappings, i).mapfilenumber;
      }
    }
  } else {
    map = active_local_updates;
    for (i = 0; i < map.num_mappings; i++) {
      if (relationId === RelMapping.at(map.mappings, i).mapoid) {
        return RelMapping.at(map.mappings, i).mapfilenumber;
      }
    }
    map = local_map;
    for (i = 0; i < map.num_mappings; i++) {
      if (relationId === RelMapping.at(map.mappings, i).mapoid) {
        return RelMapping.at(map.mappings, i).mapfilenumber;
      }
    }
  }
  return InvalidRelFileNumber;
}

/**
 * RelationMapFilenumberToOid
 *
 * Do the reverse of the normal direction of mapping done in
 * RelationMapOidToFilenumber.
 *
 * This is not supposed to be used during normal running but rather for
 * information purposes when looking at the filesystem or xlog.
 *
 * Returns InvalidOid if the OID is not known; this can easily happen if the
 * relfilenumber doesn't pertain to a mapped relation.
 */
export function RelationMapFilenumberToOid(filenumber: RelFileNumber, shared: boolean): Oid {
  let map: RelMapFile = null;
  let i: number = 0;
  // If there are active updates, believe those over the main maps
  if (shared) {
    map = active_shared_updates;
    for (i = 0; i < map.num_mappings; i++) {
      if (filenumber === RelMapping.at(map.mappings, i).mapfilenumber) {
        return RelMapping.at(map.mappings, i).mapoid;
      }
    }
    map = shared_map;
    for (i = 0; i < map.num_mappings; i++) {
      if (filenumber === RelMapping.at(map.mappings, i).mapfilenumber) {
        return RelMapping.at(map.mappings, i).mapoid;
      }
    }
  } else {
    map = active_local_updates;
    for (i = 0; i < map.num_mappings; i++) {
      if (filenumber === RelMapping.at(map.mappings, i).mapfilenumber) {
        return RelMapping.at(map.mappings, i).mapoid;
      }
    }
    map = local_map;
    for (i = 0; i < map.num_mappings; i++) {
      if (filenumber === RelMapping.at(map.mappings, i).mapfilenumber) {
        return RelMapping.at(map.mappings, i).mapoid;
      }
    }
  }
  return InvalidOid;
}

/**
 * RelationMapOidToFilenumberForDatabase
 *
 * Like RelationMapOidToFilenumber, but reads the mapping from the indicated
 * path instead of using the one for the current database.
 */
export function RelationMapOidToFilenumberForDatabase(dbpath: Ptr, relationId: Oid): RelFileNumber {
  let i: number = 0;
  const map = RelMapFile.alloc();
  // Read the relmap file from the source database.
  read_relmap_file(map, dbpath, false, ERROR);
  // Iterate over the relmap entries to find the input relation OID.
  for (i = 0; i < map.num_mappings; i++) {
    if (relationId === RelMapping.at(map.mappings, i).mapoid) {
      return RelMapping.at(map.mappings, i).mapfilenumber;
    }
  }
  return InvalidRelFileNumber;
}

/**
 * RelationMapCopy
 *
 * Copy relmapfile from source db path to the destination db path and WAL log
 * the operation. This is intended for use in creating a new relmap file
 * for a database that doesn't have one yet, not for replacing an existing
 * relmap file.
 */
export function RelationMapCopy(dbid: Oid, tsid: Oid, srcdbpath: Ptr, dstdbpath: Ptr): void {
  const map = RelMapFile.alloc();
  // Read the relmap file from the source database.
  read_relmap_file(map, srcdbpath, false, ERROR);
  // Write the same data into the destination database's relmap file.
  //
  // No sinval is needed because no one can be connected to the destination
  // database yet.
  //
  // There's no point in trying to preserve files here. The new database
  // isn't usable yet anyway, and won't ever be if we can't install a relmap
  // file.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 25).lock, LW_EXCLUSIVE);
  write_relmap_file(map, true, false, false, dbid, tsid, dstdbpath);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 25).lock);
}

/**
 * RelationMapUpdateMap
 *
 * Install a new relfilenumber mapping for the specified relation.
 *
 * If immediate is true (or we're bootstrapping), the mapping is activated
 * immediately.  Otherwise it is made pending until CommandCounterIncrement.
 */
export function RelationMapUpdateMap(relationId: Oid, fileNumber: RelFileNumber, shared: boolean, immediate: boolean): void {
  let map: RelMapFile = null;
  if (Mode === BootstrapProcessing) {
    // In bootstrap mode, the mapping gets installed in permanent map.
    if (shared) {
      map = shared_map;
    } else {
      map = local_map;
    }
  } else {
    // We don't currently support map changes within subtransactions, or
    // when in parallel mode.  This could be done with more bookkeeping
    // infrastructure, but it doesn't presently seem worth it.
    if (GetCurrentTransactionNestLevel() > 1) {
      throw elog(21, $c, 349, 'RelationMapUpdateMap')("cannot change relation mapping within subtransaction");
    }
    if (IsInParallelMode()) {
      throw elog(21, $c, 352, 'RelationMapUpdateMap')("cannot change relation mapping in parallel mode");
    }
    if (immediate) {
      // Make it active, but only locally
      if (shared) {
        map = active_shared_updates;
      } else {
        map = active_local_updates;
      }
    } else {
      // Make it pending
      if (shared) {
        map = pending_shared_updates;
      } else {
        map = pending_local_updates;
      }
    }
  }
  apply_map_update(map, relationId, fileNumber, true);
}

/**
 * apply_map_update
 *
 * Insert a new mapping into the given map variable, replacing any existing
 * mapping for the same relation.
 *
 * In some cases the caller knows there must be an existing mapping; pass
 * add_okay = false to draw an error if not.
 */
export function apply_map_update(map: RelMapFile, relationId: Oid, fileNumber: RelFileNumber, add_okay: boolean): void {
  let i: number = 0;
  // Replace any existing mapping
  for (i = 0; i < map.num_mappings; i++) {
    if (relationId === RelMapping.at(map.mappings, i).mapoid) {
      RelMapping.at(map.mappings, i).mapfilenumber = fileNumber;
      return;
    }
  }
  // Nope, need to add a new mapping
  if (!add_okay) {
    throw elog(21, $c, 401, 'apply_map_update')("attempt to apply a mapping to unmapped relation %u", relationId);
  }
  if (map.num_mappings >= MAX_MAPPINGS) {
    throw elog(21, $c, 404, 'apply_map_update')("ran out of space in relation map");
  }
  RelMapping.at(map.mappings, map.num_mappings).mapoid = relationId;
  RelMapping.at(map.mappings, map.num_mappings).mapfilenumber = fileNumber;
  map.num_mappings++;
}

/**
 * merge_map_updates
 *
 * Merge all the updates in the given pending-update map into the target map.
 * This is just a bulk form of apply_map_update.
 */
export function merge_map_updates(map: RelMapFile, updates: RelMapFile, add_okay: boolean): void {
  let i: number = 0;
  for (i = 0; i < updates.num_mappings; i++) {
    apply_map_update(map, RelMapping.at(updates.mappings, i).mapoid, RelMapping.at(updates.mappings, i).mapfilenumber, add_okay);
  }
}

/**
 * RelationMapRemoveMapping
 *
 * Remove a relation's entry in the map.  This is only allowed for "active"
 * (but not committed) local mappings.  We need it so we can back out the
 * entry for the transient target file when doing VACUUM FULL/CLUSTER on
 * a mapped relation.
 */
export function RelationMapRemoveMapping(relationId: Oid): void {
  const map: RelMapFile = active_local_updates;
  let i: number = 0;
  for (i = 0; i < map.num_mappings; i++) {
    if (relationId === RelMapping.at(map.mappings, i).mapoid) {
      // Found it, collapse it out
      setPlain(RelMapping.at(map.mappings, i), RelMapping.at(map.mappings, map.num_mappings - 1), 8);
      map.num_mappings--;
      return;
    }
  }
  throw elog(21, $c, 454, 'RelationMapRemoveMapping')("could not find temporary mapping for relation %u", relationId);
}

/**
 * RelationMapInvalidate
 *
 * This routine is invoked for SI cache flush messages.  We must re-read
 * the indicated map file.  However, we might receive a SI message in a
 * process that hasn't yet, and might never, load the mapping files;
 * for example the autovacuum launcher, which *must not* try to read
 * a local map since it is attached to no particular database.
 * So, re-read only if the map is valid now.
 */
export function RelationMapInvalidate(shared: boolean): void {
  if (shared) {
    if (shared_map.magic === RELMAPPER_FILEMAGIC) {
      load_relmap_file(true, false);
    }
  } else {
    if (local_map.magic === RELMAPPER_FILEMAGIC) {
      load_relmap_file(false, false);
    }
  }
}

/**
 * RelationMapInvalidateAll
 *
 * Reload all map files.  This is used to recover from SI message buffer
 * overflow: we can't be sure if we missed an inval message.
 * Again, reload only currently-valid maps.
 */
export function RelationMapInvalidateAll(): void {
  if (shared_map.magic === RELMAPPER_FILEMAGIC) {
    load_relmap_file(true, false);
  }
  if (local_map.magic === RELMAPPER_FILEMAGIC) {
    load_relmap_file(false, false);
  }
}

/**
 * AtCCI_RelationMap
 *
 * Activate any "pending" relation map updates at CommandCounterIncrement time.
 */
export function AtCCI_RelationMap(): void {
  if (pending_shared_updates.num_mappings !== 0) {
    merge_map_updates(active_shared_updates, pending_shared_updates, true);
    pending_shared_updates.num_mappings = 0;
  }
  if (pending_local_updates.num_mappings !== 0) {
    merge_map_updates(active_local_updates, pending_local_updates, true);
    pending_local_updates.num_mappings = 0;
  }
}

/**
 * AtEOXact_RelationMap
 *
 * Handle relation mapping at main-transaction commit or abort.
 *
 * During commit, this must be called as late as possible before the actual
 * transaction commit, so as to minimize the window where the transaction
 * could still roll back after committing map changes.  Although nothing
 * critically bad happens in such a case, we still would prefer that it
 * not happen, since we'd possibly be losing useful updates to the relations'
 * pg_class row(s).
 *
 * During abort, we just have to throw away any pending map changes.
 * Normal post-abort cleanup will take care of fixing relcache entries.
 * Parallel worker commit/abort is handled by resetting active mappings
 * that may have been received from the leader process.  (There should be
 * no pending updates in parallel workers.)
 */
export function AtEOXact_RelationMap(isCommit: boolean, isParallelWorker: boolean): void {
  if (isCommit && !isParallelWorker) {
    // We should not get here with any "pending" updates.  (We could
    // logically choose to treat such as committed, but in the current
    // code this should never happen.)
    // Write any active updates to the actual map files, then reset them.
    if (active_shared_updates.num_mappings !== 0) {
      perform_relmap_update(true, active_shared_updates);
      active_shared_updates.num_mappings = 0;
    }
    if (active_local_updates.num_mappings !== 0) {
      perform_relmap_update(false, active_local_updates);
      active_local_updates.num_mappings = 0;
    }
  } else {
    // Abort or parallel worker --- drop all local and pending updates
    active_shared_updates.num_mappings = 0;
    active_local_updates.num_mappings = 0;
    pending_shared_updates.num_mappings = 0;
    pending_local_updates.num_mappings = 0;
  }
}

/**
 * AtPrepare_RelationMap
 *
 * Handle relation mapping at PREPARE.
 *
 * Currently, we don't support preparing any transaction that changes the map.
 */
export function AtPrepare_RelationMap(): void {
  if (active_shared_updates.num_mappings !== 0 || active_local_updates.num_mappings !== 0 || pending_shared_updates.num_mappings !== 0 || pending_local_updates.num_mappings !== 0) {
    throw ereport(21, $c, 595, 'AtPrepare_RelationMap')(errcode(1088), errmsg("cannot PREPARE a transaction that modified relation mapping"));
  }
}

/**
 * CheckPointRelationMap
 *
 * This is called during a checkpoint.  It must ensure that any relation map
 * updates that were WAL-logged before the start of the checkpoint are
 * securely flushed to disk and will not need to be replayed later.  This
 * seems unlikely to be a performance-critical issue, so we use a simple
 * method: we just take and release the RelationMappingLock.  This ensures
 * that any already-logged map update is complete, because write_relmap_file
 * will fsync the map file before the lock is released.
 */
export function CheckPointRelationMap(): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 25).lock, LW_SHARED);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 25).lock);
}

/**
 * RelationMapFinishBootstrap
 *
 * Write out the initial relation mapping files at the completion of
 * bootstrap.  All the mapped files should have been made known to us
 * via RelationMapUpdateMap calls.
 */
export function RelationMapFinishBootstrap(): void {
  // Shouldn't be anything "pending" ...
  // Write the files; no WAL or sinval needed
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 25).lock, LW_EXCLUSIVE);
  write_relmap_file(shared_map, false, false, false, InvalidOid, GLOBALTABLESPACE_OID, $("global"));
  write_relmap_file(local_map, false, false, false, MyDatabaseId, MyDatabaseTableSpace, DatabasePath);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 25).lock);
}

/**
 * RelationMapInitialize
 *
 * This initializes the mapper module at process startup.  We can't access the
 * database yet, so just make sure the maps are empty.
 */
export function RelationMapInitialize(): void {
  // The static variables should initialize to zeroes, but let's be sure
  shared_map.magic = 0; // mark it not loaded
  local_map.magic = 0;
  shared_map.num_mappings = 0;
  local_map.num_mappings = 0;
  active_shared_updates.num_mappings = 0;
  active_local_updates.num_mappings = 0;
  pending_shared_updates.num_mappings = 0;
  pending_local_updates.num_mappings = 0;
}

/**
 * RelationMapInitializePhase2
 *
 * This is called to prepare for access to pg_database during startup.
 * We should be able to read the shared map file now.
 */
export function RelationMapInitializePhase2(): void {
  // In bootstrap mode, the map file isn't there yet, so do nothing.
  if (Mode === BootstrapProcessing) {
    return;
  }
  // Load the shared map file, die on error.
  load_relmap_file(true, false);
}

/**
 * RelationMapInitializePhase3
 *
 * This is called as soon as we have determined MyDatabaseId and set up
 * DatabasePath.  At this point we should be able to read the local map file.
 */
export function RelationMapInitializePhase3(): void {
  // In bootstrap mode, the map file isn't there yet, so do nothing.
  if (Mode === BootstrapProcessing) {
    return;
  }
  // Load the local map file, die on error.
  load_relmap_file(false, false);
}

/**
 * EstimateRelationMapSpace
 *
 * Estimate space needed to pass active shared and local relmaps to parallel
 * workers.
 */
export function EstimateRelationMapSpace(): number {
  return sizeof(SerializedActiveRelMaps);
}

/**
 * SerializeRelationMap
 *
 * Serialize active shared and local relmap state for parallel workers.
 */
export function SerializeRelationMap(maxSize: number, startAddress: Ptr): void {
  let relmaps: SerializedActiveRelMaps = null;
  relmaps = SerializedActiveRelMaps.of(startAddress);
  setPlain(relmaps, active_shared_updates, 524);
  setPlain(relmaps.active_local_updates, active_local_updates, 524);
}

/**
 * RestoreRelationMap
 *
 * Restore active shared and local relmap state within a parallel worker.
 */
export function RestoreRelationMap(startAddress: Ptr): void {
  let relmaps: SerializedActiveRelMaps = null;
  if (active_shared_updates.num_mappings !== 0 || active_local_updates.num_mappings !== 0 || pending_shared_updates.num_mappings !== 0 || pending_local_updates.num_mappings !== 0) {
    throw elog(21, $c, 750, 'RestoreRelationMap')("parallel worker has existing mappings");
  }
  relmaps = SerializedActiveRelMaps.of(startAddress);
  setPlain(active_shared_updates, relmaps, 524);
  setPlain(active_local_updates, relmaps.active_local_updates, 524);
}

/**
 * load_relmap_file -- load the shared or local map file
 *
 * Because these files are essential for access to core system catalogs,
 * failure to load either of them is a fatal error.
 *
 * Note that the local case requires DatabasePath to be set up.
 */
export function load_relmap_file(shared: boolean, lock_held: boolean): void {
  if (shared) {
    read_relmap_file(shared_map, $("global"), lock_held, FATAL);
  } else {
    read_relmap_file(local_map, DatabasePath, lock_held, FATAL);
  }
}

/**
 * read_relmap_file -- load data from any relation mapper file
 *
 * dbpath must be the relevant database path, or "global" for shared relations.
 *
 * RelationMappingLock will be acquired released unless lock_held = true.
 *
 * Errors will be reported at the indicated elevel, which should be at least
 * ERROR.
 */
export function read_relmap_file(map: RelMapFile, dbpath: Ptr, lock_held: boolean, elevel: number): void {
  let crc: pg_crc32c = 0;
  let fd: number = 0;
  let r: number = 0;
  // Grab the lock to prevent the file from being updated while we read it,
  // unless the caller is already holding the lock.  If the file is updated
  // shortly after we look, the sinval signaling mechanism will make us
  // re-read it before we are able to access any relation that's affected by
  // the change.
  if (!lock_held) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 25).lock, LW_SHARED);
  }
  const mapfilename = newBytes(1024);
  // Open the target file.
  //
  // Because Windows isn't happy about the idea of renaming over a file that
  // someone has open, we only open this file after acquiring the lock, and
  // for the same reason, we close it before releasing the lock. That way,
  // by the time write_relmap_file() acquires an exclusive lock, no one else
  // will have it open.
  pg_snprintf(mapfilename, 1024, "%s/%s", dbpath, "pg_filenode.map");
  fd = OpenTransientFile(mapfilename, O_RDONLY | PG_BINARY);
  if (fd < 0) {
    ereport(elevel, $c, 817, 'read_relmap_file')?.(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", mapfilename));
  }
  // Now read the data.
  pgstat_report_wait_start(WAIT_EVENT_RELATION_MAP_READ);
  r = read(fd, map, RelMapFile.$size) | 0;
  if (r !== RelMapFile.$size) {
    if (r < 0) {
      ereport(elevel, $c, 828, 'read_relmap_file')?.(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", mapfilename));
    } else {
      ereport(elevel, $c, 832, 'read_relmap_file')?.(errcode(16779816), errmsg("could not read file \"%s\": read %d of %zu", mapfilename, r, RelMapFile.$size));
    }
  }
  pgstat_report_wait_end();
  if (CloseTransientFile(fd) !== 0) {
    ereport(elevel, $c, 840, 'read_relmap_file')?.(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", mapfilename));
  }
  if (!lock_held) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 25).lock);
  }
  // check for correct magic number, etc
  if (map.magic !== RELMAPPER_FILEMAGIC || map.num_mappings < 0 || map.num_mappings > MAX_MAPPINGS) {
    ereport(elevel, $c, 852, 'read_relmap_file')?.(errmsg("relation mapping file \"%s\" contains invalid data", mapfilename));
  }
  // verify the CRC
  crc = 0xffffffff;
  crc = pg_comp_crc32c_sb8(crc, map, 520 /* crc */);
  crc = (crc ^ 0xffffffff) >>> 0;
  if (crc !== map.crc) {
    ereport(elevel, $c, 862, 'read_relmap_file')?.(errmsg("relation mapping file \"%s\" contains incorrect checksum", mapfilename));
  }
}

/**
 * Write out a new shared or local map file with the given contents.
 *
 * The magic number and CRC are automatically updated in *newmap.  On
 * success, we copy the data to the appropriate permanent static variable.
 *
 * If write_wal is true then an appropriate WAL message is emitted.
 * (It will be false for bootstrap and WAL replay cases.)
 *
 * If send_sinval is true then a SI invalidation message is sent.
 * (This should be true except in bootstrap case.)
 *
 * If preserve_files is true then the storage manager is warned not to
 * delete the files listed in the map.
 *
 * Because this may be called during WAL replay when MyDatabaseId,
 * DatabasePath, etc aren't valid, we require the caller to pass in suitable
 * values. Pass dbpath as "global" for the shared map.
 *
 * The caller is also responsible for being sure no concurrent map update
 * could be happening.
 */
export function write_relmap_file(newmap: RelMapFile, write_wal: boolean, send_sinval: boolean, preserve_files: boolean, dbid: Oid, tsid: Oid, dbpath: Ptr): void {
  let fd: number = 0;
  // Even without concurrent use of this map, CheckPointRelationMap() relies
  // on this locking.  Without it, a restore of a base backup taken after
  // this function's XLogInsert() and before its durable_rename() would not
  // have the changes.  wal_level=minimal doesn't need the lock, but this
  // isn't performance-critical enough for such a micro-optimization.
  // Fill in the overhead fields and update CRC.
  newmap.magic = RELMAPPER_FILEMAGIC;
  if (newmap.num_mappings < 0 || newmap.num_mappings > MAX_MAPPINGS) {
    throw elog(21, $c, 911, 'write_relmap_file')("attempt to write bogus relation mapping");
  }
  newmap.crc = 0xffffffff;
  newmap.crc = pg_comp_crc32c_sb8(newmap.crc, newmap, 520 /* crc */);
  newmap.crc = (newmap.crc ^ 0xffffffff) >>> 0;
  const mapfilename = newBytes(1024);
  // Construct filenames -- a temporary file that we'll create to write the
  // data initially, and then the permanent name to which we will rename it.
  pg_snprintf(mapfilename, 1024, "%s/%s", dbpath, "pg_filenode.map");
  const maptempfilename = newBytes(1024);
  pg_snprintf(maptempfilename, 1024, "%s/%s", dbpath, "pg_filenode.map.tmp");
  // Open a temporary file. If a file already exists with this name, it must
  // be left over from a previous crash, so we can overwrite it. Concurrent
  // calls to this function are not allowed.
  fd = OpenTransientFile(maptempfilename, O_WRONLY | O_CREAT | O_TRUNC | PG_BINARY);
  if (fd < 0) {
    throw ereport(21, $c, 934, 'write_relmap_file')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", maptempfilename));
  }
  // Write new data to the file.
  pgstat_report_wait_start(WAIT_EVENT_RELATION_MAP_WRITE);
  if (write(fd, newmap, RelMapFile.$size) !== RelMapFile.$size) {
    // if write didn't set errno, assume problem is no disk space
    if (errno === 0) {
      set_errno(ENOSPC);
    }
    throw ereport(21, $c, 946, 'write_relmap_file')(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", maptempfilename));
  }
  pgstat_report_wait_end();
  // And close the file.
  if (CloseTransientFile(fd) !== 0) {
    throw ereport(21, $c, 955, 'write_relmap_file')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", maptempfilename));
  }
  if (write_wal) {
    let lsn: XLogRecPtr = 0;
    // now errors are fatal ...
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    const xlrec = xl_relmap_update.alloc();
    xlrec.dbid = dbid;
    xlrec.tsid = tsid;
    xlrec.nbytes = RelMapFile.$size;
    XLogBeginInsert();
    XLogRegisterData(xlrec, MinSizeOfRelmapUpdate);
    XLogRegisterData(newmap, RelMapFile.$size);
    lsn = XLogInsert(RM_RELMAP_ID, XLOG_RELMAP_UPDATE);
    // As always, WAL must hit the disk before the data update does
    XLogFlush(lsn);
  }
  // durable_rename() does all the hard work of making sure that we rename
  // the temporary file into place in a crash-safe manner.
  //
  // NB: Although we instruct durable_rename() to use ERROR, we will often
  // be in a critical section at this point; if so, ERROR will become PANIC.
  pgstat_report_wait_start(WAIT_EVENT_RELATION_MAP_REPLACE);
  durable_rename(maptempfilename, mapfilename, ERROR);
  pgstat_report_wait_end();
  // Now that the file is safely on disk, send sinval message to let other
  // backends know to re-read it.  We must do this inside the critical
  // section: if for some reason we fail to send the message, we have to
  // force a database-wide PANIC.  Otherwise other backends might continue
  // execution with stale mapping information, which would be catastrophic
  // as soon as others began to use the now-committed data.
  if (send_sinval) {
    CacheInvalidateRelmap(dbid);
  }
  // Make sure that the files listed in the map are not deleted if the outer
  // transaction aborts.  This had better be within the critical section
  // too: it's not likely to fail, but if it did, we'd arrive at transaction
  // abort with the files still vulnerable.  PANICing will leave things in a
  // good state on-disk.
  //
  // Note: we're cheating a little bit here by assuming that mapped files
  // are either in pg_global or the database's default tablespace.
  if (preserve_files) {
    let i: number = 0;
    for (i = 0; i < newmap.num_mappings; i++) {
      const rlocator = RelFileLocator.alloc();
      rlocator.spcOid = tsid;
      rlocator.dbOid = dbid;
      rlocator.relNumber = RelMapping.at(newmap.mappings, i).mapfilenumber;
      RelationPreserveStorage(setPlain(RelFileLocator.alloc(), rlocator, 12), false);
    }
  }
  // Critical section done
  if (write_wal) {
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
  }
}

/**
 * Merge the specified updates into the appropriate "real" map,
 * and write out the changes.  This function must be used for committing
 * updates during normal multiuser operation.
 */
export function perform_relmap_update(shared: boolean, updates: RelMapFile): void {
  // Anyone updating a relation's mapping info should take exclusive lock on
  // that rel and hold it until commit.  This ensures that there will not be
  // concurrent updates on the same mapping value; but there could easily be
  // concurrent updates on different values in the same file. We cover that
  // by acquiring the RelationMappingLock, re-reading the target file to
  // ensure it's up to date, applying the updates, and writing the data
  // before releasing RelationMappingLock.
  //
  // There is only one RelationMappingLock.  In principle we could try to
  // have one per mapping file, but it seems unlikely to be worth the
  // trouble.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 25).lock, LW_EXCLUSIVE);
  // Be certain we see any other updates just made
  load_relmap_file(shared, true);
  const newmap = RelMapFile.alloc();
  // Prepare updated data in a local variable
  if (shared) {
    memcpy(newmap, shared_map, RelMapFile.$size);
  } else {
    memcpy(newmap, local_map, RelMapFile.$size);
  }
  // Apply the updates to newmap.  No new mappings should appear, unless
  // somebody is adding indexes to system catalogs.
  merge_map_updates(newmap, updates, allowSystemTableMods);
  // Write out the updated map and do other necessary tasks
  write_relmap_file(newmap, true, true, true, shared ? InvalidOid : MyDatabaseId, shared ? GLOBALTABLESPACE_OID : MyDatabaseTableSpace, shared ? $("global") : DatabasePath);
  // We successfully wrote the updated file, so it's now safe to rely on the
  // new values in this process, too.
  if (shared) {
    memcpy(shared_map, newmap, RelMapFile.$size);
  } else {
    memcpy(local_map, newmap, RelMapFile.$size);
  }
  // Now we can release the lock
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 25).lock);
}

/** RELMAP resource manager's routines */
export function relmap_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  // Backup blocks are not used in relmap records
  if (info === XLOG_RELMAP_UPDATE) {
    const xlrec: xl_relmap_update = xl_relmap_update.of(record.record.main_data);
    let dbpath: Ptr = null;
    if (xlrec.nbytes !== RelMapFile.$size) {
      throw elog(24, $c, 1111, 'relmap_redo')("relmap_redo: wrong size %u in relmap update record", xlrec.nbytes);
    }
    const newmap = RelMapFile.alloc();
    memcpy(newmap, xlrec.data, RelMapFile.$size);
    // We need to construct the pathname for this database
    dbpath = GetDatabasePath(xlrec.dbid, xlrec.tsid);
    // Write out the new map and send sinval, but of course don't write a
    // new WAL entry.  There's no surrounding transaction to tell to
    // preserve files, either.
    //
    // There shouldn't be anyone else updating relmaps during WAL replay,
    // but grab the lock to interlock against load_relmap_file().
    //
    // Note that we use the same WAL record for updating the relmap of an
    // existing database as we do for creating a new database. In the
    // latter case, taking the relmap log and sending sinval messages is
    // unnecessary, but harmless. If we wanted to avoid it, we could add a
    // flag to the WAL record to indicate which operation is being
    // performed.
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 25).lock, LW_EXCLUSIVE);
    write_relmap_file(newmap, false, true, false, xlrec.dbid, xlrec.tsid, dbpath);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 25).lock);
    pfree(dbpath);
  } else {
    throw elog(24, $c, 1141, 'relmap_redo')("relmap_redo: unknown op code %u", info);
  }
}
