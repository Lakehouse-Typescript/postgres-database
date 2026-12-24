// basebackup_incremental.c
//   code for incremental backup support
//
// This code isn't actually in charge of taking an incremental backup;
// the actual construction of the incremental backup happens in
// basebackup.c. Here, we're concerned with providing the necessary
// supports for that operation. In particular, we need to parse the
// backup manifest supplied by the user taking the incremental backup
// and extract the required information from it.
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/backup/basebackup_incremental.c
import { readTimeLineHistory } from '../access/transam/timeline.ts';
import { GetSystemIdentifier } from '../access/transam/xlog.ts';
import { FilterWalSummaries, GetWalSummaries, OpenWalSummaryFile, ReadWalSummary, ReportWalSummaryError, WalSummariesAreComplete } from './walsummary.ts';
import { lappend, list_concat, list_sort } from '../nodes/list.ts';
import { WaitForWalSummarization } from '../postmaster/walsummarizer.ts';
import { FileClose, FilePathName } from '../storage/file/fd.ts';
import { errcode, errdetail, errhint, errmsg, errmsg_internal } from '../utils/error/elog.ts';
import { MemoryContextStrdup } from '../utils/mmgr/mcxt.ts';
import { BlockRefTableEntryGetBlocks, BlockRefTableGetEntry, BlockRefTableMarkBlockModified, BlockRefTableReaderGetBlocks, BlockRefTableReaderNextRelation, BlockRefTableSetLimitBlock, CreateBlockRefTableReader, CreateEmptyBlockRefTable, DestroyBlockRefTableReader } from '../../common/blkreftable.ts';
import { json_parse_manifest_incremental_chunk, json_parse_manifest_incremental_init, json_parse_manifest_incremental_shutdown } from '../../common/parse_manifest.ts';
import { psprintf } from '../../common/psprintf.ts';
import { GetRelationPath } from '../../common/relpath.ts';
import { appendBinaryStringInfo, appendStringInfoVA, enlargeStringInfo, initStringInfo } from '../../common/stringinfo.ts';
import { InvalidXLogRecPtr } from '../../include/access/xlogdefs.ts';
import { BACK_UP_FILE_FULLY, BACK_UP_FILE_INCREMENTALLY } from '../../include/backup/basebackup_incremental.ts';
import { WalSummaryIO } from '../../include/backup/walsummary.ts';
import { pg_cmp_u32, pg_cmp_u64 } from '../../include/common/int.inline.ts';
import { JsonManifestParseContext } from '../../include/common/parse_manifest.ts';
import { FSM_FORKNUM, MAIN_FORKNUM, RelPathStr } from '../../include/common/relpath.ts';
import { backup_file_hash } from '../../include/lib/generated_types.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth } from '../../include/nodes/pg_list.inline.ts';
import { BLCKSZ, RELSEG_SIZE } from '../../include/pg_config.ts';
import { pg_nextpower2_64 } from '../../include/port/pg_bitutils.inline.ts';
import { BlockNumberIsValid } from '../../include/storage/block.inline.ts';
import { RelFileLocator } from '../../include/storage/relfilelocator.ts';
import { MCXT_ALLOC_HUGE, MCXT_ALLOC_ZERO } from '../../include/utils/palloc.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { Arr, Layout, Ptr, Struct, VaList, allocObjs, asArr, elemAt, memmove, newArray, numbers, setPlain, shr64, typed } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp, strlen, strrchr } from '../../runtime/libc.ts';
import { MemoryContextAllocExtended, pfree } from '../../runtime/memory.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import { hash_bytes } from '../../runtime/sums.ts';
import type { BlockRefTable, BlockRefTableEntry, BlockRefTableReader } from '../../common/blkreftable.ts';
import type { JsonManifestParseIncrementalState } from '../../common/parse_manifest.ts';
import type { TimeLineHistoryEntry } from '../../include/access/timeline.ts';
import type { BackupState } from '../../include/access/xlogbackup.ts';
import type { TimeLineID, XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { FileBackupMethod } from '../../include/backup/basebackup_incremental.ts';
import type { WalSummaryFile } from '../../include/backup/walsummary.ts';
import type { pg_checksum_type } from '../../include/common/checksum_helper.ts';
import type { ForkNumber, RelFileNumber } from '../../include/common/relpath.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BlockNumber } from '../../include/storage/block.ts';

export const MIN_CHUNK = 1024;
export const MAX_CHUNK = 131072;
export const BLOCKS_PER_READ = 512;
export const SH_MAX_SIZE = 4294967296;
export const SH_MAX_FILLFACTOR = 0.98;
export const SH_FILLFACTOR = 0.9;
export const SH_STATUS_EMPTY = 0;
export const SH_STATUS_IN_USE = 1;
export const SH_GROW_MIN_FILLFACTOR = 0.1;

/** Details extracted from the WAL ranges present in the supplied backup manifest. */
export class backup_wal_range extends Struct {
  tli: TimeLineID = 0;
  start_lsn: XLogRecPtr = 0;
  end_lsn: XLogRecPtr = 0;
  $copy(s: any): void { this.tli = s.tli; this.start_lsn = s.start_lsn; this.end_lsn = s.end_lsn; }
  $clear(): void { this.tli = 0; this.start_lsn = 0; this.end_lsn = 0; }
  static at(p: backup_wal_range, i: number): backup_wal_range { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["tli", 0, "u32", 0], ["start_lsn", 8, "un64", 0], ["end_lsn", 16, "un64", 0]];
}

/** Details extracted from the file list present in the supplied backup manifest. */
export class backup_file_entry extends Struct {
  status: number = 0;
  path: Ptr = null;
  size: bigint = 0n;
  $copy(s: any): void { this.status = s.status; this.path = s.path; this.size = s.size; }
  $clear(): void { this.status = 0; this.path = null; this.size = 0n; }
  static at(p: backup_file_entry, i: number): backup_file_entry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["status", 0, "u32", 0], ["path", 8, "ptr", 0], ["size", 16, "u64", 0]];
}

export class IncrementalBackupInfo extends Struct {
  mcxt: MemoryContextData = null;
  buf: StringInfoData = new StringInfoData();
  manifest_wal_ranges: List = null;
  manifest_files: backup_file_hash = null;
  brtab: BlockRefTable = null;
  inc_state: JsonManifestParseIncrementalState = null;
  $copy(s: any): void { this.mcxt = s.mcxt; this.buf.$set(s.buf); this.manifest_wal_ranges = s.manifest_wal_ranges; this.manifest_files = s.manifest_files; this.brtab = s.brtab; this.inc_state = s.inc_state; }
  $clear(): void { this.mcxt = null; this.buf.$zero(); this.manifest_wal_ranges = null; this.manifest_files = null; this.brtab = null; this.inc_state = null; }
  static at(p: IncrementalBackupInfo, i: number): IncrementalBackupInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["mcxt", 0, "ptr", 0], ["buf", 8, "obj", 0, () => StringInfoData], ["manifest_wal_ranges", 32, "ptr", 0], ["manifest_files", 40, "ptr", 0], ["brtab", 48, "ptr", 0], ["inc_state", 56, "ptr", 0]];
}

/** For error reports. */
const $c = 'basebackup_incremental.c';

export function backup_file_compute_size(newsize: bigint): bigint {
  let size: bigint = 0n;
  size = newsize > 2n ? newsize : 2n;
  size = pg_nextpower2_64(size);
  if (BigInt.asUintN(64, 24n * size) >= 9223372036854775807n) {
    throw elog(21, 'simplehash.h', 332, 'backup_file_compute_size')("hash table too large");
  }
  return size;
}

export function backup_file_update_parameters(tb: backup_file_hash, newsize: bigint): void {
  const size: bigint = backup_file_compute_size(newsize);
  tb.size = size;
  tb.sizemask = Number(BigInt.asUintN(32, BigInt.asUintN(64, size - 1n)));
  if (tb.size === 4294967296n) {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_MAX_FILLFACTOR) >>> 0;
  } else {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_FILLFACTOR) >>> 0;
  }
}

export function backup_file_initial_bucket(tb: backup_file_hash, hash: number): number {
  return (hash & tb.sizemask) >>> 0;
}

export function backup_file_next(tb: backup_file_hash, curelem: number, startelem: number): number {
  curelem = ((curelem + 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function backup_file_prev(tb: backup_file_hash, curelem: number, startelem: number): number {
  curelem = ((curelem - 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function backup_file_distance(tb: backup_file_hash, optimal: number, bucket: number): number {
  if (optimal <= bucket) {
    return (bucket - optimal) >>> 0;
  } else {
    return Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, tb.size + BigInt(bucket)) - BigInt(optimal))));
  }
}

export function backup_file_entry_hash(tb: backup_file_hash, entry: backup_file_entry): number {
  return hash_string_pointer(entry.path);
}

export function backup_file_allocate(type: backup_file_hash, size: number): any {
  return MemoryContextAllocExtended(type.ctx, size, MCXT_ALLOC_HUGE | MCXT_ALLOC_ZERO);
}

export function backup_file_free(type: backup_file_hash, pointer: any): void {
  pfree(pointer);
}

export function backup_file_create(ctx: MemoryContextData, nelements: number, private_data: any): backup_file_hash {
  let tb: backup_file_hash = null;
  let size: bigint = 0n;
  tb = new backup_file_hash();
  tb.ctx = ctx;
  tb.private_data = private_data;
  size = BigInt(Math.trunc(4294967296 < nelements / 0.9 ? 4294967296 : nelements / 0.9));
  size = backup_file_compute_size(size);
  tb.data = allocObjs(backup_file_entry, Number(size));
  backup_file_update_parameters(tb, size);
  return tb;
}

export function backup_file_grow(tb: backup_file_hash, newsize: bigint): void {
  const oldsize: bigint = tb.size;
  const olddata: backup_file_entry = tb.data;
  let newdata: backup_file_entry = null;
  let i: number = 0;
  let startelem: number = 0;
  let copyelem: number = 0;
  newsize = backup_file_compute_size(newsize);
  tb.data = allocObjs(backup_file_entry, Number(newsize));
  backup_file_update_parameters(tb, newsize);
  newdata = tb.data;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: backup_file_entry = backup_file_entry.at(olddata, i);
    let hash: number = 0;
    let optimal: number = 0;
    if (oldentry.status !== SH_STATUS_IN_USE) {
      startelem = i;
      break;
    }
    hash = backup_file_entry_hash(tb, oldentry);
    optimal = backup_file_initial_bucket(tb, hash);
    if (optimal === i) {
      startelem = i;
      break;
    }
  }
  copyelem = startelem;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: backup_file_entry = backup_file_entry.at(olddata, copyelem);
    if (oldentry.status === SH_STATUS_IN_USE) {
      let hash: number = 0;
      let startelem2: number = 0;
      let curelem: number = 0;
      let newentry: backup_file_entry = null;
      hash = backup_file_entry_hash(tb, oldentry);
      startelem2 = backup_file_initial_bucket(tb, hash);
      curelem = startelem2;
      while (true) {
        newentry = backup_file_entry.at(newdata, curelem);
        if (newentry.status === SH_STATUS_EMPTY) {
          break;
        }
        curelem = backup_file_next(tb, curelem, startelem2);
      }
      newentry.$set(oldentry);
    }
    copyelem = (copyelem + 1) >>> 0;
    if (BigInt(copyelem) >= oldsize) {
      copyelem = 0;
    }
  }
  backup_file_free(tb, olddata);
}

export function backup_file_insert_hash_internal(tb: backup_file_hash, key: Ptr, hash: number, found: Arr<boolean>): backup_file_entry {
  let startelem: number = 0;
  let curelem: number = 0;
  let data: backup_file_entry = null;
  let insertdist: number = 0;
  restart$again: for (;;) {
    insertdist = 0;
    if (tb.members >= tb.grow_threshold) {
      if (tb.size === 4294967296n) {
        throw elog(21, 'simplehash.h', 635, 'backup_file_insert_hash_internal')("hash table size exceeded");
      }
      backup_file_grow(tb, BigInt.asUintN(64, tb.size * 2n));
    }
    data = tb.data;
    startelem = backup_file_initial_bucket(tb, hash);
    curelem = startelem;
    while (true) {
      let curdist: number = 0;
      let curhash: number = 0;
      let curoptimal: number = 0;
      const entry: backup_file_entry = backup_file_entry.at(data, curelem);
      if (entry.status === SH_STATUS_EMPTY) {
        tb.members = (tb.members + 1) >>> 0;
        entry.path = key;
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      if (strcmp(entry.path, key) === 0) {
        found[0] = true;
        return entry;
      }
      curhash = backup_file_entry_hash(tb, entry);
      curoptimal = backup_file_initial_bucket(tb, curhash);
      curdist = backup_file_distance(tb, curoptimal, curelem);
      if (insertdist > curdist) {
        let lastentry: backup_file_entry = entry;
        let emptyelem: number = curelem;
        let moveelem: number = 0;
        let emptydist: number = 0;
        while (true) {
          let emptyentry: backup_file_entry = null;
          emptyelem = backup_file_next(tb, emptyelem, startelem);
          emptyentry = backup_file_entry.at(data, emptyelem);
          if (emptyentry.status === SH_STATUS_EMPTY) {
            lastentry = emptyentry;
            break;
          }
          if (++emptydist > 150 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
            tb.grow_threshold = 0;
            continue restart$again;
          }
        }
        moveelem = emptyelem;
        while (moveelem !== curelem) {
          let moveentry: backup_file_entry = null;
          moveelem = backup_file_prev(tb, moveelem, startelem);
          moveentry = backup_file_entry.at(data, moveelem);
          lastentry.$set(moveentry);
          lastentry = moveentry;
        }
        tb.members = (tb.members + 1) >>> 0;
        entry.path = key;
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      curelem = backup_file_next(tb, curelem, startelem);
      insertdist = (insertdist + 1) >>> 0;
      if (insertdist > 25 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
        tb.grow_threshold = 0;
        continue restart$again;
      }
    }
    break;
  }
}

export function backup_file_insert(tb: backup_file_hash, key: Ptr, found: Arr<boolean>): backup_file_entry {
  const hash: number = hash_string_pointer(key);
  return backup_file_insert_hash_internal(tb, key, hash, found);
}

export function backup_file_lookup_hash_internal(tb: backup_file_hash, key: Ptr, hash: number): backup_file_entry {
  const startelem: number = backup_file_initial_bucket(tb, hash);
  let curelem: number = startelem;
  while (true) {
    const entry: backup_file_entry = backup_file_entry.at(tb.data, curelem);
    if (entry.status === SH_STATUS_EMPTY) {
      return null;
    }
    if (strcmp(entry.path, key) === 0) {
      return entry;
    }
    curelem = backup_file_next(tb, curelem, startelem);
  }
}

export function backup_file_lookup(tb: backup_file_hash, key: Ptr): backup_file_entry {
  const hash: number = hash_string_pointer(key);
  return backup_file_lookup_hash_internal(tb, key, hash);
}

// We expect to find the last lines of the manifest, including the checksum,
// in the last MIN_CHUNK bytes of the manifest. We trigger an incremental
// parse step if we are about to overflow MAX_CHUNK bytes.

// Details extracted from the WAL ranges present in the supplied backup manifest.

// Details extracted from the file list present in the supplied backup manifest.

// Memory context for this object and its subsidiary objects.

// Temporary buffer for storing the manifest while parsing it.

// WAL ranges extracted from the backup manifest.

// Files extracted from the backup manifest.
//
// We don't really need this information, because we use WAL summaries to
// figure out what's changed. It would be unsafe to just rely on the list
// of files that existed before, because it's possible for a file to be
// removed and a new one created with the same name and different
// contents. In such cases, the whole file must still be sent. We can tell
// from the WAL summaries whether that happened, but not from the file
// list.
//
// Nonetheless, this data is useful for sanity checking. If a file that we
// think we shouldn't need to send is not present in the manifest for the
// prior backup, something has gone terribly wrong. We retain the file
// names and sizes, but not the checksums or last modified times, for
// which we have no use.
//
// One significant downside of storing this data is that it consumes
// memory. If that turns out to be a problem, we might have to decide not
// to retain this information, or to make it optional.

// Block-reference table for the incremental backup.
//
// It's possible that storing the entire block-reference table in memory
// will be a problem for some users. The in-memory format that we're using
// here is pretty efficient, converging to little more than 1 bit per
// block for relation forks with large numbers of modified blocks. It's
// possible, however, that if you try to perform an incremental backup of
// a database with a sufficiently large number of relations on a
// sufficiently small machine, you could run out of memory here. If that
// turns out to be a problem in practice, we'll need to be more clever.

// State object for incremental JSON parsing

/**
 * Create a new object for storing information extracted from the manifest
 * supplied when creating an incremental backup.
 */
export function CreateIncrementalBackupInfo(mcxt: MemoryContextData): IncrementalBackupInfo {
  let ib: IncrementalBackupInfo = null;
  let oldcontext: MemoryContextData = null;
  let context: JsonManifestParseContext = null;
  oldcontext = MemoryContextSwitchTo(mcxt);
  ib = new IncrementalBackupInfo();
  ib.mcxt = mcxt;
  initStringInfo(ib.buf);
  // It's hard to guess how many files a "typical" installation will have in
  // the data directory, but a fresh initdb creates almost 1000 files as of
  // this writing, so it seems to make sense for our estimate to
  // substantially higher.
  ib.manifest_files = backup_file_create(mcxt, 10000, null);
  context = new JsonManifestParseContext();
  // Parse the manifest.
  context.private_data = ib;
  context.version_cb = manifest_process_version;
  context.system_identifier_cb = manifest_process_system_identifier;
  context.per_file_cb = manifest_process_file;
  context.per_wal_range_cb = manifest_process_wal_range;
  context.error_cb = manifest_report_error;
  ib.inc_state = json_parse_manifest_incremental_init(context);
  MemoryContextSwitchTo(oldcontext);
  return ib;
}

/**
 * Before taking an incremental backup, the caller must supply the backup
 * manifest from a prior backup. Each chunk of manifest data received
 * from the client should be passed to this function.
 */
export function AppendIncrementalManifestData(ib: IncrementalBackupInfo, data: Ptr, len: number): void {
  let oldcontext: MemoryContextData = null;
  // Switch to our memory context.
  oldcontext = MemoryContextSwitchTo(ib.mcxt);
  if (ib.buf.len > MIN_CHUNK && ib.buf.len + len > MAX_CHUNK) {
    // time for an incremental parse. We'll do all but the last MIN_CHUNK
    // so that we have enough left for the final piece.
    json_parse_manifest_incremental_chunk(ib.inc_state, ib.buf.data, ib.buf.len - MIN_CHUNK, false);
    // now remove what we just parsed
    memmove(ib.buf.data, ib.buf.data.$add(ib.buf.len - MIN_CHUNK), MIN_CHUNK + 1);
    ib.buf.len = MIN_CHUNK;
  }
  appendBinaryStringInfo(ib.buf, data, len);
  // Switch back to previous memory context.
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Finalize an IncrementalBackupInfo object after all manifest data has
 * been supplied via calls to AppendIncrementalManifestData.
 */
export function FinalizeIncrementalManifest(ib: IncrementalBackupInfo): void {
  let oldcontext: MemoryContextData = null;
  // Switch to our memory context.
  oldcontext = MemoryContextSwitchTo(ib.mcxt);
  // Parse the last chunk of the manifest
  json_parse_manifest_incremental_chunk(ib.inc_state, ib.buf.data, ib.buf.len, true);
  // Done with the buffer, so release memory.
  pfree(ib.buf.data);
  ib.buf.data = null;
  // Done with inc_state, so release that memory too
  json_parse_manifest_incremental_shutdown(ib.inc_state);
  // Switch back to previous memory context.
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Prepare to take an incremental backup.
 *
 * Before this function is called, AppendIncrementalManifestData and
 * FinalizeIncrementalManifest should have already been called to pass all
 * the manifest data to this object.
 *
 * This function performs sanity checks on the data extracted from the
 * manifest and figures out for which WAL ranges we need summaries, and
 * whether those summaries are available. Then, it reads and combines the
 * data from those summary files. It also updates the backup_state with the
 * reference TLI and LSN for the prior backup.
 */
export function PrepareForIncrementalBackup(ib: IncrementalBackupInfo, backup_state: BackupState): void {
  let oldcontext: MemoryContextData = null;
  let expectedTLEs: List = null;
  let all_wslist: List = null;
  let required_wslist: List = null;
  let lc: ListCell = null;
  let tlep: Arr<TimeLineHistoryEntry> = null;
  let num_wal_ranges: number = 0;
  let found_backup_start_tli: boolean = false;
  let earliest_wal_range_tli: TimeLineID = 0;
  let earliest_wal_range_start_lsn: XLogRecPtr = InvalidXLogRecPtr;
  let latest_wal_range_tli: TimeLineID = 0;
  // Switch to our memory context.
  oldcontext = MemoryContextSwitchTo(ib.mcxt);
  // A valid backup manifest must always contain at least one WAL range
  // (usually exactly one, unless the backup spanned a timeline switch).
  num_wal_ranges = list_length(ib.manifest_wal_ranges);
  if (num_wal_ranges === 0) {
    throw ereport(21, $c, 290, 'PrepareForIncrementalBackup')(errcode(325), errmsg("manifest contains no required WAL ranges"));
  }
  // Match up the TLIs that appear in the WAL ranges of the backup manifest
  // with those that appear in this server's timeline history. We expect
  // every backup_wal_range to match to a TimeLineHistoryEntry; if it does
  // not, that's an error.
  //
  // This loop also decides which of the WAL ranges is the manifest is most
  // ancient and which one is the newest, according to the timeline history
  // of this server, and stores TLIs of those WAL ranges into
  // earliest_wal_range_tli and latest_wal_range_tli. It also updates
  // earliest_wal_range_start_lsn to the start LSN of the WAL range for
  // earliest_wal_range_tli.
  //
  // Note that the return value of readTimeLineHistory puts the latest
  // timeline at the beginning of the list, not the end. Hence, the earliest
  // TLI is the one that occurs nearest the end of the list returned by
  // readTimeLineHistory, and the latest TLI is the one that occurs closest
  // to the beginning.
  expectedTLEs = readTimeLineHistory(backup_state.starttli);
  tlep = newArray(num_wal_ranges, null);
  for (let i: number = 0; i < num_wal_ranges; ++i) {
    const range: backup_wal_range = list_nth(ib.manifest_wal_ranges, i);
    let saw_earliest_wal_range_tli: boolean = false;
    let saw_latest_wal_range_tli: boolean = false;
    // Search this server's history for this WAL range's TLI.
    for (let lc__state = { l: expectedTLEs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const tle: TimeLineHistoryEntry = lc.ptr_value;
      if (tle.tli === range.tli) {
        tlep[i] = tle;
        break;
      }
      if (tle.tli === earliest_wal_range_tli) {
        saw_earliest_wal_range_tli = true;
      }
      if (tle.tli === latest_wal_range_tli) {
        saw_latest_wal_range_tli = true;
      }
    }
    // An incremental backup can only be taken relative to a backup that
    // represents a previous state of this server. If the backup requires
    // WAL from a timeline that's not in our history, that definitely
    // isn't the case.
    if (tlep[i] === null) {
      throw ereport(21, $c, 345, 'PrepareForIncrementalBackup')(errcode(325), errmsg("timeline %u found in manifest, but not in this server's history", range.tli));
    }
    // If we found this TLI in the server's history before encountering
    // the latest TLI seen so far in the server's history, then this TLI
    // is the latest one seen so far.
    //
    // If on the other hand we saw the earliest TLI seen so far before
    // finding this TLI, this TLI is earlier than the earliest one seen so
    // far. And if this is the first TLI for which we've searched, it's
    // also the earliest one seen so far.
    //
    // On the first loop iteration, both things should necessarily be
    // true.
    if (!saw_latest_wal_range_tli) {
      latest_wal_range_tli = range.tli;
    }
    if (earliest_wal_range_tli === 0 || saw_earliest_wal_range_tli) {
      earliest_wal_range_tli = range.tli;
      earliest_wal_range_start_lsn = range.start_lsn;
    }
  }
  // Propagate information about the prior backup into the backup_label that
  // will be generated for this backup.
  backup_state.istartpoint = earliest_wal_range_start_lsn;
  backup_state.istarttli = earliest_wal_range_tli;
  // Sanity check start and end LSNs for the WAL ranges in the manifest.
  //
  // Commonly, there won't be any timeline switches during the prior backup
  // at all, but if there are, they should happen at the same LSNs that this
  // server switched timelines.
  //
  // Whether there are any timeline switches during the prior backup or not,
  // the prior backup shouldn't require any WAL from a timeline prior to the
  // start of that timeline. It also shouldn't require any WAL from later
  // than the start of this backup.
  //
  // If any of these sanity checks fail, one possible explanation is that
  // the user has generated WAL on the same timeline with the same LSNs more
  // than once. For instance, if two standbys running on timeline 1 were
  // both promoted and (due to a broken archiving setup) both selected new
  // timeline ID 2, then it's possible that one of these checks might trip.
  //
  // Note that there are lots of ways for the user to do something very bad
  // without tripping any of these checks, and they are not intended to be
  // comprehensive. It's pretty hard to see how we could be certain of
  // anything here. However, if there's a problem staring us right in the
  // face, it's best to report it, so we do.
  for (let i: number = 0; i < num_wal_ranges; ++i) {
    const range: backup_wal_range = list_nth(ib.manifest_wal_ranges, i);
    if (range.tli === earliest_wal_range_tli) {
      if (range.start_lsn < tlep[i].begin) {
        throw ereport(21, $c, 410, 'PrepareForIncrementalBackup')(errcode(325), errmsg("manifest requires WAL from initial timeline %u starting at %X/%08X, but that timeline begins at %X/%08X", range.tli, shr64(range.start_lsn, 32) >>> 0, range.start_lsn >>> 0, shr64(tlep[i].begin, 32) >>> 0, tlep[i].begin >>> 0));
      }
    } else {
      if (range.start_lsn !== tlep[i].begin) {
        throw ereport(21, $c, 420, 'PrepareForIncrementalBackup')(errcode(325), errmsg("manifest requires WAL from continuation timeline %u starting at %X/%08X, but that timeline begins at %X/%08X", range.tli, shr64(range.start_lsn, 32) >>> 0, range.start_lsn >>> 0, shr64(tlep[i].begin, 32) >>> 0, tlep[i].begin >>> 0));
      }
    }
    if (range.tli === latest_wal_range_tli) {
      // If the prior backup's final timeline is now historic, its WAL
      // range must not extend past the switch point. Otherwise, the
      // backup may contain changes outside this server's history.
      if (tlep[i].end !== 0 && range.end_lsn > tlep[i].end) {
        throw ereport(21, $c, 436, 'PrepareForIncrementalBackup')(errcode(325), errmsg("manifest requires WAL from final timeline %u ending at %X/%08X, but this server switched timelines at %X/%08X", range.tli, shr64(range.end_lsn, 32) >>> 0, range.end_lsn >>> 0, shr64(tlep[i].end, 32) >>> 0, tlep[i].end >>> 0));
      }
      if (range.end_lsn > backup_state.startpoint) {
        throw ereport(21, $c, 444, 'PrepareForIncrementalBackup')(errcode(325), errmsg("manifest requires WAL from final timeline %u ending at %X/%08X, but this backup starts at %X/%08X", range.tli, shr64(range.end_lsn, 32) >>> 0, range.end_lsn >>> 0, shr64(backup_state.startpoint, 32) >>> 0, backup_state.startpoint >>> 0), errhint("This can happen for incremental backups on a standby if there was little activity since the previous backup."));
      }
    } else {
      if (range.end_lsn !== tlep[i].end) {
        throw ereport(21, $c, 455, 'PrepareForIncrementalBackup')(errcode(325), errmsg("manifest requires WAL from non-final timeline %u ending at %X/%08X, but this server switched timelines at %X/%08X", range.tli, shr64(range.end_lsn, 32) >>> 0, range.end_lsn >>> 0, shr64(tlep[i].end, 32) >>> 0, tlep[i].end >>> 0));
      }
    }
  }
  // Wait for WAL summarization to catch up to the backup start LSN. This
  // will throw an error if the WAL summarizer appears to be stuck. If WAL
  // summarization gets disabled while we're waiting, this will return
  // immediately, and we'll error out further down if the WAL summaries are
  // incomplete.
  WaitForWalSummarization(backup_state.startpoint);
  // Retrieve a list of all WAL summaries on any timeline that overlap with
  // the LSN range of interest. We could instead call GetWalSummaries() once
  // per timeline in the loop that follows, but that would involve reading
  // the directory multiple times. It should be mildly faster - and perhaps
  // a bit safer - to do it just once.
  all_wslist = GetWalSummaries(0, earliest_wal_range_start_lsn, backup_state.startpoint);
  // We need WAL summaries for everything that happened during the prior
  // backup and everything that happened afterward up until the point where
  // the current backup started.
  for (let lc__state = { l: expectedTLEs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TimeLineHistoryEntry = lc.ptr_value;
    let tli_start_lsn: XLogRecPtr = tle.begin;
    let tli_end_lsn: XLogRecPtr = tle.end;
    const tli_missing_lsn = [InvalidXLogRecPtr];
    let tli_wslist: List = null;
    // Working through the history of this server from the current
    // timeline backwards, we skip everything until we find the timeline
    // where this backup started. Most of the time, this means we won't
    // skip anything at all, as it's unlikely that the timeline has
    // changed since the beginning of the backup moments ago.
    if (tle.tli === backup_state.starttli) {
      found_backup_start_tli = true;
      tli_end_lsn = backup_state.startpoint;
    } else if (!found_backup_start_tli) {
      continue;
    }
    // Find the summaries that overlap the LSN range of interest for this
    // timeline. If this is the earliest timeline involved, the range of
    // interest begins with the start LSN of the prior backup; otherwise,
    // it begins at the LSN at which this timeline came into existence. If
    // this is the latest TLI involved, the range of interest ends at the
    // start LSN of the current backup; otherwise, it ends at the point
    // where we switched from this timeline to the next one.
    if (tle.tli === earliest_wal_range_tli) {
      tli_start_lsn = earliest_wal_range_start_lsn;
    }
    tli_wslist = FilterWalSummaries(all_wslist, tle.tli, tli_start_lsn, tli_end_lsn);
    // There is no guarantee that the WAL summaries we found cover the
    // entire range of LSNs for which summaries are required, or indeed
    // that we found any WAL summaries at all. Check whether we have a
    // problem of that sort.
    if (!WalSummariesAreComplete(tli_wslist, tli_start_lsn, tli_end_lsn, tli_missing_lsn)) {
      if (tli_missing_lsn[0] === 0) {
        throw ereport(21, $c, 536, 'PrepareForIncrementalBackup')(errcode(325), errmsg("WAL summaries are required on timeline %u from %X/%08X to %X/%08X, but no summaries for that timeline and LSN range exist", tle.tli, shr64(tli_start_lsn, 32) >>> 0, tli_start_lsn >>> 0, shr64(tli_end_lsn, 32) >>> 0, tli_end_lsn >>> 0));
      } else {
        throw ereport(21, $c, 543, 'PrepareForIncrementalBackup')(errcode(325), errmsg("WAL summaries are required on timeline %u from %X/%08X to %X/%08X, but the summaries for that timeline and LSN range are incomplete", tle.tli, shr64(tli_start_lsn, 32) >>> 0, tli_start_lsn >>> 0, shr64(tli_end_lsn, 32) >>> 0, tli_end_lsn >>> 0), errdetail("The first unsummarized LSN in this range is %X/%08X.", shr64(tli_missing_lsn[0], 32) >>> 0, tli_missing_lsn[0] >>> 0));
      }
    }
    // Remember that we need to read these summaries.
    //
    // Technically, it's possible that this could read more files than
    // required, since tli_wslist in theory could contain redundant
    // summaries. For instance, if we have a summary from 0/10000000 to
    // 0/20000000 and also one from 0/00000000 to 0/30000000, then the
    // latter subsumes the former and the former could be ignored.
    //
    // We ignore this possibility because the WAL summarizer only tries to
    // generate summaries that do not overlap. If somehow they exist,
    // we'll do a bit of extra work but the results should still be
    // correct.
    required_wslist = list_concat(required_wslist, tli_wslist);
    // Timelines earlier than the one in which the prior backup began are
    // not relevant.
    if (tle.tli === earliest_wal_range_tli) {
      break;
    }
  }
  // Merge summaries in ascending start LSN order so that applying a limit
  // block does not discard block references from later summaries.
  list_sort(required_wslist, compare_wal_summary_start_lsn);
  // Read all of the required block reference table files and merge all of
  // the data into a single in-memory block reference table.
  //
  // See the comments for struct IncrementalBackupInfo for some thoughts on
  // memory usage.
  ib.brtab = CreateEmptyBlockRefTable();
  for (let lc__state = { l: required_wslist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ws: WalSummaryFile = lc.ptr_value;
    let reader: BlockRefTableReader = null;
    const forknum = [0];
    const limit_block = [0];
    const wsio = new WalSummaryIO();
    wsio.file = OpenWalSummaryFile(ws, false);
    wsio.filepos = 0;
    ereport(14, $c, 603, 'PrepareForIncrementalBackup')?.(errmsg_internal("reading WAL summary file \"%s\"", FilePathName(wsio.file)));
    reader = CreateBlockRefTableReader(ReadWalSummary, wsio, FilePathName(wsio.file), ReportWalSummaryError, null);
    const blocks = numbers(Uint32Array, 512);
    const rlocator = RelFileLocator.alloc();
    while (BlockRefTableReaderNextRelation(reader, rlocator, forknum, limit_block)) {
      BlockRefTableSetLimitBlock(ib.brtab, rlocator, forknum[0], limit_block[0]);
      while (true) {
        let nblocks: number = 0;
        nblocks = BlockRefTableReaderGetBlocks(reader, blocks, BLOCKS_PER_READ);
        if (nblocks === 0) {
          break;
        }
        for (let i: number = 0; i < nblocks; ++i) {
          BlockRefTableMarkBlockModified(ib.brtab, rlocator, forknum[0], blocks[i]);
        }
      }
    }
    DestroyBlockRefTableReader(reader);
    FileClose(wsio.file);
  }
  // Switch back to previous memory context.
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Get the pathname that should be used when a file is sent incrementally.
 *
 * The result is a palloc'd string.
 */
export function GetIncrementalFilePath(dboid: Oid, spcoid: Oid, relfilenumber: RelFileNumber, forknum: ForkNumber, segno: number): Ptr {
  let lastslash: Ptr = null;
  let ipath: Ptr = null;
  let path = RelPathStr.alloc();
  setPlain(path, GetRelationPath(dboid, spcoid, relfilenumber, -1, forknum), 72);
  lastslash = strrchr(path.str, 47 /* \x2f */);
  lastslash.$m.i8[lastslash.$o] = 0 /* \x0 */;
  if (segno > 0) {
    ipath = psprintf("%s/INCREMENTAL.%s.%u", path.str, lastslash.$add(1), segno);
  } else {
    ipath = psprintf("%s/INCREMENTAL.%s", path.str, lastslash.$add(1));
  }
  return ipath;
}

/**
 * How should we back up a particular file as part of an incremental backup?
 *
 * If the return value is BACK_UP_FILE_FULLY, caller should back up the whole
 * file just as if this were not an incremental backup.  The contents of the
 * relative_block_numbers array are unspecified in this case.
 *
 * If the return value is BACK_UP_FILE_INCREMENTALLY, caller should include
 * an incremental file in the backup instead of the entire file. On return,
 * *num_blocks_required will be set to the number of blocks that need to be
 * sent, and the actual block numbers will have been stored in
 * relative_block_numbers, which should be an array of at least RELSEG_SIZE.
 * In addition, *truncation_block_length will be set to the value that should
 * be included in the incremental file.
 */
export function GetFileBackupMethod(ib: IncrementalBackupInfo, path: Ptr, dboid: Oid, spcoid: Oid, relfilenumber: RelFileNumber, forknum: ForkNumber, segno: number, size: number, num_blocks_required: Arr<number>, relative_block_numbers: Arr<BlockNumber>, truncation_block_length: Arr<number>): FileBackupMethod {
  const limit_block = [0];
  let start_blkno: BlockNumber = 0;
  let stop_blkno: BlockNumber = 0;
  let brtentry: BlockRefTableEntry = null;
  let i: number = 0;
  let nblocks: number = 0;
  // Should only be called after PrepareForIncrementalBackup.
  // dboid could be InvalidOid if shared rel, but spcoid and relfilenumber
  // should have legal values.
  // If the file size is too large or not a multiple of BLCKSZ, then
  // something weird is happening, so give up and send the whole file.
  if (size % BLCKSZ !== 0 || Math.trunc(size / BLCKSZ) > RELSEG_SIZE) {
    return BACK_UP_FILE_FULLY;
  }
  // The free-space map fork is not properly WAL-logged, so we need to
  // backup the entire file every time.
  if ((forknum | 0) === FSM_FORKNUM) {
    return BACK_UP_FILE_FULLY;
  }
  // If this file was not part of the prior backup, back it up fully.
  //
  // If this file was created after the prior backup and before the start of
  // the current backup, then the WAL summary information will tell us to
  // back up the whole file. However, if this file was created after the
  // start of the current backup, then the WAL summary won't know anything
  // about it. Without this logic, we would erroneously conclude that it was
  // OK to send it incrementally.
  //
  // Note that the file could have existed at the time of the prior backup,
  // gotten deleted, and then a new file with the same name could have been
  // created.  In that case, this logic won't prevent the file from being
  // backed up incrementally. But, if the deletion happened before the start
  // of the current backup, the limit block will be 0, inducing a full
  // backup. If the deletion happened after the start of the current backup,
  // reconstruction will erroneously combine blocks from the current
  // lifespan of the file with blocks from the previous lifespan -- but in
  // this type of case, WAL replay to reach backup consistency should remove
  // and recreate the file anyway, so the initial bogus contents should not
  // matter.
  if (backup_file_lookup(ib.manifest_files, path) === null) {
    let ipath: Ptr = null;
    ipath = GetIncrementalFilePath(dboid, spcoid, relfilenumber, forknum, segno);
    if (backup_file_lookup(ib.manifest_files, ipath) === null) {
      pfree(ipath);
      return BACK_UP_FILE_FULLY;
    }
    pfree(ipath);
  }
  const rlocator = RelFileLocator.alloc();
  // Look up the special block reference table entry for the database as a
  // whole.
  rlocator.spcOid = spcoid;
  rlocator.dbOid = dboid;
  rlocator.relNumber = 0;
  if (BlockRefTableGetEntry(ib.brtab, rlocator, MAIN_FORKNUM, limit_block) !== null) {
    // According to the WAL summary, this database OID/tablespace OID
    // pairing has been created since the previous backup. So, everything
    // in it must be backed up fully.
    return BACK_UP_FILE_FULLY;
  }
  // Look up the block reference table entry for this relfilenode.
  rlocator.relNumber = relfilenumber;
  brtentry = BlockRefTableGetEntry(ib.brtab, rlocator, forknum, limit_block);
  // If there is no entry, then there have been no WAL-logged changes to the
  // relation since the predecessor backup was taken, so we can back it up
  // incrementally and need not include any modified blocks.
  //
  // However, if the file is zero-length, we should do a full backup,
  // because an incremental file is always more than zero length, and it's
  // silly to take an incremental backup when a full backup would be
  // smaller.
  if (brtentry === null) {
    if (size === 0) {
      return BACK_UP_FILE_FULLY;
    }
    num_blocks_required[0] = 0;
    truncation_block_length[0] = Math.trunc(size / BLCKSZ) >>> 0;
    return BACK_UP_FILE_INCREMENTALLY;
  }
  // If the limit_block is less than or equal to the point where this
  // segment starts, send the whole file.
  if (limit_block[0] <= Math.imul(segno, RELSEG_SIZE) >>> 0) {
    return BACK_UP_FILE_FULLY;
  }
  // Get relevant entries from the block reference table entry.
  //
  // We shouldn't overflow computing the start or stop block numbers, but if
  // it manages to happen somehow, detect it and throw an error.
  start_blkno = Math.imul(segno, RELSEG_SIZE) >>> 0;
  stop_blkno = start_blkno + Math.trunc(size / BLCKSZ) >>> 0;
  if ((start_blkno / RELSEG_SIZE) >>> 0 !== segno || stop_blkno < start_blkno) {
    throw ereport(21, $c, 815, 'GetFileBackupMethod')(errcode(2600), errmsg_internal("overflow computing block number bounds for segment %u with size %zu", segno, size));
  }
  // This will write *absolute* block numbers into the output array, but
  // we'll transpose them below.
  nblocks = BlockRefTableEntryGetBlocks(brtentry, start_blkno, stop_blkno, relative_block_numbers, RELSEG_SIZE) >>> 0;
  // If we're going to have to send nearly all of the blocks, then just send
  // the whole file, because that won't require much extra storage or
  // transfer and will speed up and simplify backup restoration. It's not
  // clear what threshold is most appropriate here and perhaps it ought to
  // be configurable, but for now we're just going to say that if we'd need
  // to send 90% of the blocks anyway, give up and send the whole file.
  //
  // NB: If you change the threshold here, at least make sure to back up the
  // file fully when every single block must be sent, because there's
  // nothing good about sending an incremental file in that case.
  if (Math.imul(nblocks, BLCKSZ) >>> 0 > size * 0.9) {
    return BACK_UP_FILE_FULLY;
  }
  // Looks like we can send an incremental file, so sort the block numbers
  // and then transpose them from absolute block numbers to relative block
  // numbers if necessary.
  //
  // NB: If the block reference table was using the bitmap representation
  // for a given chunk, the block numbers in that chunk will already be
  // sorted, but when the array-of-offsets representation is used, we can
  // receive block numbers here out of order.
  pg_qsort(typed(relative_block_numbers, "u32"), nblocks, 4, compare_block_numbers);
  if (start_blkno !== 0) {
    for (i = 0; i < nblocks; ++i) {
      relative_block_numbers[i] = (relative_block_numbers[i] - start_blkno) >>> 0;
    }
  }
  num_blocks_required[0] = nblocks;
  // The truncation block length is the minimum length of the reconstructed
  // file. Any block numbers below this threshold that are not present in
  // the backup need to be fetched from the prior backup. At or above this
  // threshold, blocks should only be included in the result if they are
  // present in the backup. (This may require inserting zero blocks if the
  // blocks included in the backup are non-consecutive.)
  truncation_block_length[0] = Math.trunc(size / BLCKSZ) >>> 0;
  if (BlockNumberIsValid(limit_block[0])) {
    const relative_limit: number = (limit_block[0] - (Math.imul(segno, RELSEG_SIZE) >>> 0)) >>> 0;
    // We can't set a truncation_block_length in excess of the limit block
    // number (relativized to the current segment). To do so would be to
    // treat blocks from older backups as valid current contents even if
    // they were subsequently truncated away.
    if (truncation_block_length[0] < relative_limit) {
      truncation_block_length[0] = relative_limit;
    }
    // We also can't set a truncation_block_length in excess of the
    // segment size, since the reconstructed file can't be larger than
    // that.
    if (truncation_block_length[0] > RELSEG_SIZE) {
      truncation_block_length[0] = RELSEG_SIZE;
    }
  }
  // Send it incrementally.
  return BACK_UP_FILE_INCREMENTALLY;
}

/**
 * Compute the size for a header of an incremental file containing a given
 * number of blocks. The header is rounded to a multiple of BLCKSZ, but
 * only if the file will store some block data.
 */
export function GetIncrementalHeaderSize(num_blocks_required: number): number {
  let result: number = 0;
  // Make sure we're not going to overflow.
  // Three four byte quantities (magic number, truncation block length,
  // block count) followed by block numbers.
  result = 12 + 4 * num_blocks_required;
  // Round the header size to a multiple of BLCKSZ - when not a multiple of
  // BLCKSZ, add the missing fraction of a block. But do this only if the
  // file will store data for some blocks, otherwise keep it small.
  if (num_blocks_required > 0 && result % BLCKSZ !== 0) {
    result += BLCKSZ - result % BLCKSZ;
  }
  return result;
}

/** Compute the size for an incremental file containing a given number of blocks. */
export function GetIncrementalFileSize(num_blocks_required: number): number {
  let result: number = 0;
  // Make sure we're not going to overflow.
  // Header with three four byte quantities (magic number, truncation block
  // length, block count) followed by block numbers, rounded to a multiple
  // of BLCKSZ (for files with block data), followed by block contents.
  result = GetIncrementalHeaderSize(num_blocks_required);
  result += Math.imul(BLCKSZ, num_blocks_required) >>> 0;
  return result;
}

/** Helper function for filemap hash table. */
export function hash_string_pointer(s: Ptr): number {
  const ss: Ptr = s;
  return hash_bytes(ss, strlen(s) | 0);
}

/** This callback to validate the manifest version for incremental backup. */
export function manifest_process_version(context: JsonManifestParseContext, manifest_version: number): void {
  // Incremental backups don't work with manifest version 1
  if (manifest_version === 1) {
    context.error_cb(context, "backup manifest version 1 does not support incremental backup");
  }
}

/**
 * This callback to validate the manifest system identifier against the current
 * database server.
 */
export function manifest_process_system_identifier(context: JsonManifestParseContext, manifest_system_identifier: bigint): void {
  let system_identifier: bigint = 0n;
  // Get system identifier of current system
  system_identifier = GetSystemIdentifier();
  if (manifest_system_identifier !== system_identifier) {
    context.error_cb(context, "system identifier in backup manifest is %lu, but database system identifier is %lu", manifest_system_identifier, system_identifier);
  }
}

/**
 * This callback is invoked for each file mentioned in the backup manifest.
 *
 * We store the path to each file and the size of each file for sanity-checking
 * purposes. For further details, see comments for IncrementalBackupInfo.
 */
export function manifest_process_file(context: JsonManifestParseContext, pathname: Ptr, size: bigint, checksum_type: pg_checksum_type, checksum_length: number, checksum_payload: Ptr): void {
  const ib: IncrementalBackupInfo = context.private_data;
  let entry: backup_file_entry = null;
  const found = [false];
  entry = backup_file_insert(ib.manifest_files, pathname, found);
  if (!found[0]) {
    entry.path = MemoryContextStrdup(ib.manifest_files.ctx, pathname);
    entry.size = size;
  }
}

/**
 * This callback is invoked for each WAL range mentioned in the backup
 * manifest.
 *
 * We're just interested in learning the oldest LSN and the corresponding TLI
 * that appear in any WAL range.
 */
export function manifest_process_wal_range(context: JsonManifestParseContext, tli: TimeLineID, start_lsn: XLogRecPtr, end_lsn: XLogRecPtr): void {
  const ib: IncrementalBackupInfo = context.private_data;
  const range: backup_wal_range = new backup_wal_range();
  range.tli = tli;
  range.start_lsn = start_lsn;
  range.end_lsn = end_lsn;
  ib.manifest_wal_ranges = lappend(ib.manifest_wal_ranges, range);
}

/**
 * This callback is invoked if an error occurs while parsing the backup
 * manifest.
 */
export function manifest_report_error(context: JsonManifestParseContext, fmt: Ptr | string, ...$args: any[]): never {
  const errbuf = new StringInfoData();
  initStringInfo(errbuf);
  for (;;) {
    let ap: VaList = null;
    let needed: number = 0;
    ap = new VaList($args);
    needed = appendStringInfoVA(errbuf, fmt, ap);
    void 0;
    if (needed === 0) {
      break;
    }
    enlargeStringInfo(errbuf, needed);
  }
  throw ereport(21, $c, 1064, 'manifest_report_error')(errmsg_internal("%s", errbuf.data));
}

/** List comparator for WAL summary files, ordered by ascending start LSN. */
export function compare_wal_summary_start_lsn(a: ListCell, b: ListCell): number {
  const ws1: WalSummaryFile = a.ptr_value;
  const ws2: WalSummaryFile = b.ptr_value;
  return pg_cmp_u64(BigInt(ws1.start_lsn), BigInt(ws2.start_lsn));
}

/** Quicksort comparator for block numbers. */
export function compare_block_numbers(a: any, b: any): number {
  const aa: BlockNumber = asArr(a, "u32")[0];
  const bb: BlockNumber = asArr(b, "u32")[0];
  return pg_cmp_u32(aa, bb);
}
