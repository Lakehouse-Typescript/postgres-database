// autoprewarm.c
//   Periodically dump information about the blocks present in
//   shared_buffers, and reload them on server restart.
//
//   Due to locking considerations, we can't actually begin prewarming
//   until the server reaches a consistent state.  We need the catalogs
//   to be consistent so that we can figure out which relation to lock,
//   and we need to lock the relations so that we don't try to prewarm
//   pages from a relation that is in the process of being dropped.
//
//   While prewarming, autoprewarm will use two workers.  There's a
//   leader worker that reads and sorts the list of blocks to be
//   prewarmed and then launches a per-database worker for each
//   relevant database in turn.  The former keeps running after the
//   initial prewarm is complete to update the dump file periodically.
//
// Copyright (c) 2016-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   contrib/pg_prewarm/autoprewarm.c
import { relation_close, try_relation_open } from '../../backend/access/common/relation.ts';
import { CommitTransactionCommand, StartTransactionCommand } from '../../backend/access/transam/xact.ts';
import { BackgroundWorkerInitializeConnectionByOid, BackgroundWorkerUnblockSignals, RegisterBackgroundWorker, RegisterDynamicBackgroundWorker, WaitForBackgroundWorkerShutdown, WaitForBackgroundWorkerStartup } from '../../backend/postmaster/bgworker.ts';
import { ConfigReloadPending, ShutdownRequestPending, SignalHandlerForConfigReload, SignalHandlerForShutdownRequest, set_ConfigReloadPending } from '../../backend/postmaster/interrupt.ts';
import { read_stream_begin_relation, read_stream_end, read_stream_next_buffer } from '../../backend/storage/aio/read_stream.ts';
import { LockBufHdr, RelationGetNumberOfBlocksInFork, ReleaseBuffer } from '../../backend/storage/buffer/bufmgr.ts';
import { AllocateFile, FreeFile, durable_rename } from '../../backend/storage/file/fd.ts';
import { dsm_attach, dsm_create, dsm_detach, dsm_segment_address, dsm_segment_handle } from '../../backend/storage/ipc/dsm.ts';
import { GetNamedDSMSegment } from '../../backend/storage/ipc/dsm_registry.ts';
import { before_shmem_exit, cancel_before_shmem_exit } from '../../backend/storage/ipc/ipc.ts';
import { ResetLatch, WaitLatch } from '../../backend/storage/ipc/latch.ts';
import { procsignal_sigusr1_handler } from '../../backend/storage/ipc/procsignal.ts';
import { LWLockAcquire, LWLockInitialize, LWLockNewTrancheId, LWLockRelease } from '../../backend/storage/lmgr/lwlock.ts';
import { smgrexists } from '../../backend/storage/smgr/smgr.ts';
import { die } from '../../backend/tcop/postgres.ts';
import { GetCurrentTimestamp, TimestampDifferenceMilliseconds } from '../../backend/utils/adt/timestamp.ts';
import { RelidByRelfilenumber } from '../../backend/utils/cache/relfilenumbermap.ts';
import { errcode, errcode_for_file_access, errhint, errmsg, errmsg_internal } from '../../backend/utils/error/elog.ts';
import { MyLatch, MyProcPid, NBuffers } from '../../backend/utils/init/globals.ts';
import { process_shared_preload_libraries_in_progress } from '../../backend/utils/init/miscinit.ts';
import { DefineCustomBoolVariable, DefineCustomIntVariable, MarkGUCPrefixReserved } from '../../backend/utils/misc/guc.ts';
import { ProcessConfigFile } from '../../backend/utils/misc/guc-file.ts';
import { InvalidForkNumber, MAX_FORKNUM } from '../../include/common/relpath.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { InvalidPid } from '../../include/miscadmin.ts';
import { MAXPGPATH } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { BGWH_STARTED, BGWORKER_BACKEND_DATABASE_CONNECTION, BGWORKER_SHMEM_ACCESS, BGW_NEVER_RESTART, BackgroundWorker, BgWorkerStart_ConsistentState } from '../../include/postmaster/bgworker.ts';
import { InvalidBlockNumber } from '../../include/storage/block.ts';
import { InvalidBuffer } from '../../include/storage/buf.ts';
import { BM_PERMANENT, BM_TAG_VALID } from '../../include/storage/buf_internals.ts';
import { BufTagGetForkNum, BufTagGetRelNumber, GetBufferDescriptor, UnlockBufHdr } from '../../include/storage/buf_internals.inline.ts';
import { DSM_HANDLE_INVALID } from '../../include/storage/dsm_impl.ts';
import { AccessShareLock } from '../../include/storage/lockdefs.ts';
import { LWLock, LW_EXCLUSIVE } from '../../include/storage/lwlock.ts';
import { READ_STREAM_DEFAULT, READ_STREAM_MAINTENANCE, READ_STREAM_USE_BATCHING } from '../../include/storage/read_stream.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_TIMEOUT } from '../../include/storage/waiteventset.ts';
import { ENOENT, INT_MAX, SIGHUP, SIGTERM, SIGUSR1 } from '../../include/system.ts';
import { ERROR } from '../../include/utils/elog.ts';
import { GUC_UNIT_S, PGC_POSTMASTER, PGC_SIGHUP } from '../../include/utils/guc.ts';
import { RelationGetSmgr } from '../../include/utils/rel.inline.ts';
import { PG_WAIT_EXTENSION } from '../../include/utils/wait_classes.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, allocator, asView, bare, byteArray, elemAt, globalRef, newBytes, refAt, reserve, reserved, setPlain, sizeof, struct } from '../../runtime/c.ts';
import { Int64GetDatum } from '../../runtime/datum.ts';
import { catchError, ereport, rethrow, tryEnd, tryStart } from '../../runtime/error.ts';
import { unlink } from '../../runtime/io.ts';
import { errno, set_errno, strcpy } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, pqsignal_be } from '../../runtime/process.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import { fscanf, pg_fprintf } from '../../runtime/stdio.ts';
import type { BackgroundWorkerHandle } from '../../backend/postmaster/bgworker.ts';
import type { ReadStream } from '../../backend/storage/aio/read_stream.ts';
import type { dsm_segment } from '../../backend/storage/ipc/dsm.ts';
import type { ForkNumber, RelFileNumber } from '../../include/common/relpath.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BgwHandleStatus } from '../../include/postmaster/bgworker.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { Buffer } from '../../include/storage/buf.ts';
import type { BufferDesc } from '../../include/storage/buf_internals.ts';
import type { dsm_handle } from '../../include/storage/dsm_impl.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { FILE } from '../../runtime/stdio.ts';

/** Metadata for each block we dump. */
export class BlockInfoRecord extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get database(): Oid { return this.$m.getU32(this.$o); }
  set database(v: Oid) { this.$m.setU32(this.$o, v); }
  get tablespace(): Oid { return this.$m.getU32(this.$o + 4); }
  set tablespace(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get filenumber(): RelFileNumber { return this.$m.getU32(this.$o + 8); }
  set filenumber(v: RelFileNumber) { this.$m.setU32(this.$o + 8, v); }
  get forknum(): ForkNumber { return this.$m.getI32(this.$o + 12); }
  set forknum(v: ForkNumber) { this.$m.setI32(this.$o + 12, v); }
  get blocknum(): BlockNumber { return this.$m.getU32(this.$o + 16); }
  set blocknum(v: BlockNumber) { this.$m.setU32(this.$o + 16, v); }
  static of(p: any): BlockInfoRecord { return p === null || p.constructor === BlockInfoRecord ? p : p.$m !== undefined ? new BlockInfoRecord(p.$m, p.$o) : asView(BlockInfoRecord, p); }
  static at(p: Ptr, i: number): BlockInfoRecord { return new BlockInfoRecord(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): BlockInfoRecord { return new BlockInfoRecord(p.$m, p.$o + n); }
  static alloc(n: number = 20): BlockInfoRecord { const o = reserve(n); return new BlockInfoRecord(reserved, o); }
  static palloc(n: number = 20): BlockInfoRecord { const o = allocator.take(allocator.current(), n); return new BlockInfoRecord(reserved, o); }
  static $size = 20;
}

/** Shared state information for autoprewarm bgworker. */
export class AutoPrewarmSharedState extends bare(LWLock) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** for main bgworker */
  get bgworker_pid(): number { return this.$m.getI32(this.$o + 16); }
  set bgworker_pid(v: number) { this.$m.setI32(this.$o + 16, v); }
  /** for autoprewarm or block dump */
  get pid_using_dumpfile(): number { return this.$m.getI32(this.$o + 20); }
  set pid_using_dumpfile(v: number) { this.$m.setI32(this.$o + 20, v); }
  get block_info_handle(): dsm_handle { return this.$m.getU32(this.$o + 24); }
  set block_info_handle(v: dsm_handle) { this.$m.setU32(this.$o + 24, v); }
  get database(): Oid { return this.$m.getU32(this.$o + 28); }
  set database(v: Oid) { this.$m.setU32(this.$o + 28, v); }
  get prewarm_start_idx(): number { return this.$m.getI32(this.$o + 32); }
  set prewarm_start_idx(v: number) { this.$m.setI32(this.$o + 32, v); }
  get prewarm_stop_idx(): number { return this.$m.getI32(this.$o + 36); }
  set prewarm_stop_idx(v: number) { this.$m.setI32(this.$o + 36, v); }
  get prewarmed_blocks(): number { return this.$m.getI32(this.$o + 40); }
  set prewarmed_blocks(v: number) { this.$m.setI32(this.$o + 40, v); }
  static of(p: any): AutoPrewarmSharedState { return p === null || p.constructor === AutoPrewarmSharedState ? p : p.$m !== undefined ? new AutoPrewarmSharedState(p.$m, p.$o) : asView(AutoPrewarmSharedState, p); }
  static at(p: Ptr, i: number): AutoPrewarmSharedState { return new AutoPrewarmSharedState(p.$m, p.$o + i * 44); }
  static from(p: Ptr, n: number): AutoPrewarmSharedState { return new AutoPrewarmSharedState(p.$m, p.$o + n); }
  static alloc(n: number = 44): AutoPrewarmSharedState { const o = reserve(n); return new AutoPrewarmSharedState(reserved, o); }
  static palloc(n: number = 44): AutoPrewarmSharedState { const o = allocator.take(allocator.current(), n); return new AutoPrewarmSharedState(reserved, o); }
  static $size = 44;
}

/**
 * Private data passed through the read stream API for our use in the
 * callback.
 */
export class AutoPrewarmReadStreamData extends Struct {
  block_info: BlockInfoRecord = null;
  pos: number = 0;
  tablespace: Oid = 0;
  filenumber: RelFileNumber = 0;
  forknum: ForkNumber = 0;
  nblocks: BlockNumber = 0;
  $copy(s: any): void { this.block_info = s.block_info; this.pos = s.pos; this.tablespace = s.tablespace; this.filenumber = s.filenumber; this.forknum = s.forknum; this.nblocks = s.nblocks; }
  $clear(): void { this.block_info = null; this.pos = 0; this.tablespace = 0; this.filenumber = 0; this.forknum = 0; this.nblocks = 0; }
  static at(p: AutoPrewarmReadStreamData, i: number): AutoPrewarmReadStreamData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["block_info", 0, "ptr", 0], ["pos", 8, "i32", 0], ["tablespace", 12, "u32", 0], ["filenumber", 16, "u32", 0], ["forknum", 20, "e32", 0], ["nblocks", 24, "u32", 0]];
}

/** For error reports. */
const $c = 'autoprewarm.c';

// Metadata for each block we dump.

// Shared state information for autoprewarm bgworker.

// mutual exclusion

// for main bgworker

// for autoprewarm or block dump

// Following items are for communication with per-database worker

// Private data passed through the read stream API for our use in the
// callback.

// The array of records containing the blocks we should prewarm.

/**
 * pos is the read stream callback's index into block_info. Because the
 * read stream may read ahead, pos is likely to be ahead of the index in
 * the main loop in autoprewarm_database_main().
 */
let pg_finfo_autoprewarm_start_worker$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_autoprewarm_start_worker(): Pg_finfo_record {
  return pg_finfo_autoprewarm_start_worker$my_finfo;
}

let pg_finfo_autoprewarm_dump_now$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_autoprewarm_dump_now(): Pg_finfo_record {
  return pg_finfo_autoprewarm_dump_now$my_finfo;
}

// Pointer to shared-memory state.
export let apw_state: AutoPrewarmSharedState = null;
export function set_apw_state(v: AutoPrewarmSharedState): AutoPrewarmSharedState { return (apw_state = v); }

// GUC variables.
export let autoprewarm: boolean = true; // start worker?
export function set_autoprewarm(v: boolean): boolean { return (autoprewarm = v); }

export let autoprewarm_interval: number = 300; // dump interval
export function set_autoprewarm_interval(v: number): number { return (autoprewarm_interval = v); }

/** Module load callback. */
export function _PG_init(): void {
  DefineCustomIntVariable($("pg_prewarm.autoprewarm_interval"), $("Sets the interval between dumps of shared buffers"), $("If set to zero, time-based dumping is disabled."), globalRef(() => autoprewarm_interval, (v) => { autoprewarm_interval = v; }, "i32"), 300, 0, Math.trunc(INT_MAX / 1000), PGC_SIGHUP, GUC_UNIT_S, null, null, null);
  if (!process_shared_preload_libraries_in_progress) {
    return;
  }
  // can't define PGC_POSTMASTER variable after startup
  DefineCustomBoolVariable($("pg_prewarm.autoprewarm"), $("Starts the autoprewarm worker."), null, globalRef(() => autoprewarm, (v) => { autoprewarm = v; }, "bool"), true, PGC_POSTMASTER, 0, null, null, null);
  MarkGUCPrefixReserved($("pg_prewarm"));
  // Register autoprewarm worker, if enabled.
  if (autoprewarm) {
    apw_start_leader_worker();
  }
}

/**
 * Main entry point for the leader autoprewarm process.  Per-database workers
 * have a separate entry point.
 */
export function autoprewarm_main(main_arg: Datum): void {
  let first_time: boolean = true;
  let final_dump_allowed: boolean = true;
  let last_dump_time: TimestampTz = 0n;
  // Establish signal handlers; once that's done, unblock signals.
  pqsignal_be(SIGTERM, SignalHandlerForShutdownRequest);
  pqsignal_be(SIGHUP, SignalHandlerForConfigReload);
  pqsignal_be(SIGUSR1, procsignal_sigusr1_handler);
  BackgroundWorkerUnblockSignals();
  // Create (if necessary) and attach to our shared memory area.
  if (apw_init_shmem()) {
    first_time = false;
  }
  // Set on-detach hook so that our PID will be cleared on exit.
  //
  // NB: Autoprewarm's state is stored in a DSM segment, and DSM segments
  // are detached before calling the on_shmem_exit callbacks, so we must put
  // apw_detach_shmem in the before_shmem_exit callback list.
  before_shmem_exit(apw_detach_shmem, 0);
  // Store our PID in the shared memory area --- unless there's already
  // another worker running, in which case just exit.
  LWLockAcquire(apw_state, LW_EXCLUSIVE);
  if (apw_state.bgworker_pid !== InvalidPid) {
    LWLockRelease(apw_state);
    ereport(15, $c, 201, 'autoprewarm_main')?.(errmsg("autoprewarm worker is already running under PID %d", apw_state.bgworker_pid));
    return;
  }
  apw_state.bgworker_pid = MyProcPid;
  LWLockRelease(apw_state);
  // Preload buffers from the dump file only if we just created the shared
  // memory region.  Otherwise, it's either already been done or shouldn't
  // be done - e.g. because the old dump file has been overwritten since the
  // server was started.
  //
  // There's not much point in performing a dump immediately after we finish
  // preloading; so, if we do end up preloading, consider the last dump time
  // to be equal to the current time.
  //
  // If apw_load_buffers() is terminated early by a shutdown request,
  // prevent dumping out our state below the loop, because we'd effectively
  // just truncate the saved state to however much we'd managed to preload.
  if (first_time) {
    apw_load_buffers();
    final_dump_allowed = ShutdownRequestPending === 0;
    last_dump_time = GetCurrentTimestamp();
  }
  // Periodically dump buffers until terminated.
  while (ShutdownRequestPending === 0) {
    // In case of a SIGHUP, just reload the configuration.
    if (ConfigReloadPending) {
      set_ConfigReloadPending(0);
      ProcessConfigFile(PGC_SIGHUP);
    }
    if (autoprewarm_interval <= 0) {
      // We're only dumping at shutdown, so just wait forever.
      WaitLatch(MyLatch, WL_LATCH_SET | WL_EXIT_ON_PM_DEATH, -1, PG_WAIT_EXTENSION);
    } else {
      let next_dump_time: TimestampTz = 0n;
      let delay_in_ms: number = 0;
      // Compute the next dump time.
      next_dump_time = BigInt.asIntN(64, last_dump_time + BigInt.asIntN(64, BigInt(autoprewarm_interval * 1000) * 1000n));
      delay_in_ms = TimestampDifferenceMilliseconds(GetCurrentTimestamp(), next_dump_time);
      // Perform a dump if it's time.
      if (delay_in_ms <= 0) {
        last_dump_time = GetCurrentTimestamp();
        apw_dump_now(true, false);
        continue;
      }
      // Sleep until the next dump time.
      WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, delay_in_ms, PG_WAIT_EXTENSION);
    }
    // Reset the latch, loop.
    ResetLatch(MyLatch);
  }
  // Dump one last time.  We assume this is probably the result of a system
  // shutdown, although it's possible that we've merely been terminated.
  if (final_dump_allowed) {
    apw_dump_now(true, true);
  }
}

/**
 * Read the dump file and launch per-database workers one at a time to
 * prewarm the buffers found there.
 */
export function apw_load_buffers(): void {
  let file: FILE = null;
  const num_elements = [0];
  let i: number = 0;
  let blkinfo: BlockInfoRecord = null;
  let seg: dsm_segment = null;
  // Skip the prewarm if the dump file is in use; otherwise, prevent any
  // other process from writing it while we're using it.
  LWLockAcquire(apw_state, LW_EXCLUSIVE);
  if (apw_state.pid_using_dumpfile === InvalidPid) {
    apw_state.pid_using_dumpfile = MyProcPid;
  } else {
    LWLockRelease(apw_state);
    ereport(15, $c, 311, 'apw_load_buffers')?.(errmsg("skipping prewarm because block dump file is being written by PID %d", apw_state.pid_using_dumpfile));
    return;
  }
  LWLockRelease(apw_state);
  // Open the block dump file.  Exit quietly if it doesn't exist, but report
  // any other error.
  file = AllocateFile($("autoprewarm.blocks"), $("r"));
  if (file === null) {
    if (errno === ENOENT) {
      LWLockAcquire(apw_state, LW_EXCLUSIVE);
      apw_state.pid_using_dumpfile = InvalidPid;
      LWLockRelease(apw_state);
      return; // No file to load.
    }
    throw ereport(21, $c, 332, 'apw_load_buffers')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", "autoprewarm.blocks"));
  }
  // First line of the file is a record count.
  if (fscanf(file, "<<%d>>\n", num_elements) !== 1) {
    throw ereport(21, $c, 340, 'apw_load_buffers')(errcode_for_file_access(), errmsg("could not read from file \"%s\": %m", "autoprewarm.blocks"));
  }
  // Allocate a dynamic shared memory segment to store the record data.
  seg = dsm_create(BlockInfoRecord.$size * num_elements[0], 0);
  blkinfo = BlockInfoRecord.of(dsm_segment_address(seg));
  // Read records, one per line.
  for (i = 0; i < num_elements[0]; i++) {
    const forknum = [0];
    if (fscanf(file, "%u,%u,%u,%u,%u\n", refAt(BlockInfoRecord.at(blkinfo, i), 0, "u32"), refAt(BlockInfoRecord.at(blkinfo, i), 4, "u32"), refAt(BlockInfoRecord.at(blkinfo, i), 8, "u32"), forknum, refAt(BlockInfoRecord.at(blkinfo, i), 16, "u32")) !== 5) {
      throw ereport(21, $c, 357, 'apw_load_buffers')(errmsg("autoprewarm block dump file is corrupted at line %d", i + 1));
    }
    BlockInfoRecord.at(blkinfo, i).forknum = forknum[0];
  }
  FreeFile(file);
  // Sort the blocks to be loaded.
  pg_qsort(blkinfo, num_elements[0], BlockInfoRecord.$size, apw_compare_blockinfo);
  // Populate shared memory state.
  apw_state.block_info_handle = dsm_segment_handle(seg);
  apw_state.prewarm_start_idx = apw_state.prewarm_stop_idx = 0;
  apw_state.prewarmed_blocks = 0;
  // Don't prewarm more than we can fit.
  if (num_elements[0] > NBuffers) {
    num_elements[0] = NBuffers;
    ereport(15, $c, 378, 'apw_load_buffers')?.(errmsg("autoprewarm capping prewarmed blocks to %d (shared_buffers size)", NBuffers));
  }
  // Get the info position of the first block of the next database.
  while (apw_state.prewarm_start_idx < num_elements[0]) {
    let j: number = apw_state.prewarm_start_idx;
    let current_db: Oid = BlockInfoRecord.at(blkinfo, j).database;
    // Advance the prewarm_stop_idx to the first BlockInfoRecord that does
    // not belong to this database.
    j++;
    while (j < num_elements[0]) {
      if (current_db !== BlockInfoRecord.at(blkinfo, j).database) {
        // Combine BlockInfoRecords for global objects with those of
        // the database.
        if (current_db !== InvalidOid) {
          break;
        }
        current_db = BlockInfoRecord.at(blkinfo, j).database;
      }
      j++;
    }
    // If we reach this point with current_db == InvalidOid, then only
    // BlockInfoRecords belonging to global objects exist.  We can't
    // prewarm without a database connection, so just bail out.
    if (current_db === InvalidOid) {
      break;
    }
    // Configure stop point and database for next per-database worker.
    apw_state.prewarm_stop_idx = j;
    apw_state.database = current_db;
    // Likewise, don't launch if we've already been told to shut down.
    // (The launch would fail anyway, but we might as well skip it.)
    if (ShutdownRequestPending) {
      break;
    }
    // Start a per-database worker to load blocks for this database; this
    // function will return once the per-database worker exits.
    apw_start_database_worker();
    // Prepare for next database.
    apw_state.prewarm_start_idx = apw_state.prewarm_stop_idx;
  }
  // Clean up.
  dsm_detach(seg);
  LWLockAcquire(apw_state, LW_EXCLUSIVE);
  apw_state.block_info_handle = DSM_HANDLE_INVALID;
  apw_state.pid_using_dumpfile = InvalidPid;
  LWLockRelease(apw_state);
  // Report our success, if we were able to finish.
  if (ShutdownRequestPending === 0) {
    ereport(15, $c, 449, 'apw_load_buffers')?.(errmsg("autoprewarm successfully prewarmed %d of %d previously-loaded blocks", apw_state.prewarmed_blocks, num_elements[0]));
  }
}

/**
 * Return the next block number of a specific relation and fork to read
 * according to the array of BlockInfoRecord.
 */
export function apw_read_stream_next_block(stream: ReadStream, callback_private_data: any, per_buffer_data: any): BlockNumber {
  const p: AutoPrewarmReadStreamData = callback_private_data;
  CHECK_FOR_INTERRUPTS();
  while (p.pos < apw_state.prewarm_stop_idx) {
    const blk = setPlain(BlockInfoRecord.alloc(), BlockInfoRecord.at(p.block_info, p.pos), 20);
    if (blk.tablespace !== p.tablespace) {
      return InvalidBlockNumber;
    }
    if (blk.filenumber !== p.filenumber) {
      return InvalidBlockNumber;
    }
    if ((blk.forknum | 0) !== (p.forknum | 0)) {
      return InvalidBlockNumber;
    }
    p.pos++;
    // Check whether blocknum is valid and within fork file size.
    // Fast-forward through any invalid blocks. We want p->pos to reflect
    // the location of the next relation or fork before ending the stream.
    if (blk.blocknum >= p.nblocks) {
      continue;
    }
    return blk.blocknum;
  }
  return InvalidBlockNumber;
}

/**
 * Prewarm all blocks for one database (and possibly also global objects, if
 * those got grouped with this database).
 */
export function autoprewarm_database_main(main_arg: Datum): void {
  let block_info: BlockInfoRecord = null;
  let i: number = 0;
  let seg: dsm_segment = null;
  // Establish signal handlers; once that's done, unblock signals.
  pqsignal_be(SIGTERM, die);
  BackgroundWorkerUnblockSignals();
  // Connect to correct database and get block information.
  apw_init_shmem();
  seg = dsm_attach(apw_state.block_info_handle);
  if (seg === null) {
    throw ereport(21, $c, 516, 'autoprewarm_database_main')(errcode(325), errmsg("could not map dynamic shared memory segment"));
  }
  BackgroundWorkerInitializeConnectionByOid(apw_state.database, InvalidOid, 0);
  block_info = BlockInfoRecord.of(dsm_segment_address(seg));
  i = apw_state.prewarm_start_idx;
  let blk = BlockInfoRecord.alloc();
  setPlain(blk, BlockInfoRecord.at(block_info, i), 20);
  // Loop until we run out of blocks to prewarm or until we run out of
  // buffers.
  while (i < apw_state.prewarm_stop_idx) {
    const tablespace: Oid = blk.tablespace;
    const filenumber: RelFileNumber = blk.filenumber;
    let reloid: Oid = 0;
    let rel: RelationData = null;
    // All blocks between prewarm_start_idx and prewarm_stop_idx should
    // belong either to global objects or the same database.
    StartTransactionCommand();
    reloid = RelidByRelfilenumber(blk.tablespace, blk.filenumber);
    if (reloid === 0 || (rel = try_relation_open(reloid, AccessShareLock)) === null) {
      // We failed to open the relation, so there is nothing to close.
      CommitTransactionCommand();
      // Fast-forward to the next relation. We want to skip all of the
      // other records referencing this relation since we know we can't
      // open it. That way, we avoid repeatedly trying and failing to
      // open the same relation.
      for (; i < apw_state.prewarm_stop_idx; i++) {
        setPlain(blk, BlockInfoRecord.at(block_info, i), 20);
        if (blk.tablespace !== tablespace || blk.filenumber !== filenumber) {
          break;
        }
      }
      // Time to try and open our newfound relation
      continue;
    }
    // We have a relation; now let's loop until we find a valid fork of
    // the relation or we run out of buffers. Once we've read from all
    // valid forks or run out of options, we'll close the relation and
    // move on.
    while (i < apw_state.prewarm_stop_idx) {
      let forknum: ForkNumber = 0;
      let nblocks: BlockNumber = 0;
      let stream: ReadStream = null;
      let buf: Buffer = 0;
      setPlain(blk, BlockInfoRecord.at(block_info, i), 20);
      // Stop when we reach a different relation.
      if (blk.tablespace !== tablespace || blk.filenumber !== filenumber) {
        break;
      }
      forknum = blk.forknum;
      // smgrexists is not safe for illegal forknum, hence check whether
      // the passed forknum is valid before using it in smgrexists.
      if ((blk.forknum | 0) <= InvalidForkNumber || (blk.forknum | 0) > MAX_FORKNUM || !smgrexists(RelationGetSmgr(rel), blk.forknum)) {
        // Fast-forward to the next fork. We want to skip all of the
        // other records referencing this fork since we already know
        // it's not valid.
        for (; i < apw_state.prewarm_stop_idx; i++) {
          setPlain(blk, BlockInfoRecord.at(block_info, i), 20);
          if (blk.tablespace !== tablespace || blk.filenumber !== filenumber || (blk.forknum | 0) !== (forknum | 0)) {
            break;
          }
        }
        // Time to check if this newfound fork is valid
        continue;
      }
      nblocks = RelationGetNumberOfBlocksInFork(rel, blk.forknum);
      let p = new AutoPrewarmReadStreamData();
      p.$set(struct(AutoPrewarmReadStreamData, { block_info: block_info, pos: i, tablespace: tablespace, filenumber: filenumber, forknum: forknum, nblocks: nblocks }));
      stream = read_stream_begin_relation(READ_STREAM_MAINTENANCE | READ_STREAM_DEFAULT | READ_STREAM_USE_BATCHING, null, rel, p.forknum, apw_read_stream_next_block, p, 0);
      // Loop until we've prewarmed all the blocks from this fork. The
      // read stream callback will check that we still have free buffers
      // before requesting each block from the read stream API.
      while ((buf = read_stream_next_buffer(stream, null)) !== InvalidBuffer) {
        apw_state.prewarmed_blocks++;
        ReleaseBuffer(buf);
      }
      read_stream_end(stream);
      // Advance i past all the blocks just prewarmed. Note that the
      // callback might have advanced the index beyond the last valid
      // block, so don't access block_info[i] yet.
      i = p.pos;
    }
    relation_close(rel, AccessShareLock);
    CommitTransactionCommand();
  }
  dsm_detach(seg);
}

/**
 * Dump information on blocks in shared buffers.  We use a text format here
 * so that it's easy to understand and even change the file contents if
 * necessary.
 * Returns the number of blocks dumped.
 */
export function apw_dump_now(is_bgworker: boolean, dump_unlogged: boolean): number {
  let num_blocks: number = 0;
  let i: number = 0;
  let ret: number = 0;
  let block_info_array: BlockInfoRecord = null;
  let bufHdr: BufferDesc = null;
  let file: FILE = null;
  let pid: number = 0;
  LWLockAcquire(apw_state, LW_EXCLUSIVE);
  pid = apw_state.pid_using_dumpfile;
  if (apw_state.pid_using_dumpfile === InvalidPid) {
    apw_state.pid_using_dumpfile = MyProcPid;
  }
  LWLockRelease(apw_state);
  if (pid !== InvalidPid) {
    if (!is_bgworker) {
      throw ereport(21, $c, 695, 'apw_dump_now')(errmsg("could not perform block dump because dump file is being used by PID %d", apw_state.pid_using_dumpfile));
    }
    ereport(15, $c, 699, 'apw_dump_now')?.(errmsg("skipping block dump because it is already being performed by PID %d", apw_state.pid_using_dumpfile));
    return 0;
  }
  // With sufficiently large shared_buffers, allocation will exceed 1GB, so
  // allow for a huge allocation to prevent outright failure.
  //
  // (In the future, it might be a good idea to redesign this to use a more
  // memory-efficient data structure.)
  block_info_array = BlockInfoRecord.palloc(BlockInfoRecord.$size * NBuffers);
  for (num_blocks = 0, i = 0; i < NBuffers; i++) {
    let buf_state: bigint = 0n;
    CHECK_FOR_INTERRUPTS();
    bufHdr = GetBufferDescriptor(i >>> 0);
    // Lock each buffer header before inspecting.
    buf_state = LockBufHdr(bufHdr);
    // Unlogged tables will be automatically truncated after a crash or
    // unclean shutdown. In such cases we need not prewarm them. Dump them
    // only if requested by caller.
    if ((buf_state & 33554432n) !== 0n && ((buf_state & 2147483648n) !== 0n || dump_unlogged)) {
      BlockInfoRecord.at(block_info_array, num_blocks).database = bufHdr.$m.getU32(bufHdr.$o + 4 /* tag.dbOid */);
      BlockInfoRecord.at(block_info_array, num_blocks).tablespace = bufHdr.$m.getU32(bufHdr.$o /* tag.spcOid */);
      BlockInfoRecord.at(block_info_array, num_blocks).filenumber = BufTagGetRelNumber(bufHdr);
      BlockInfoRecord.at(block_info_array, num_blocks).forknum = BufTagGetForkNum(bufHdr);
      BlockInfoRecord.at(block_info_array, num_blocks).blocknum = bufHdr.$m.getU32(bufHdr.$o + 16 /* tag.blockNum */);
      ++num_blocks;
    }
    UnlockBufHdr(bufHdr);
  }
  const transient_dump_file_path = newBytes(1024);
  pg_snprintf(transient_dump_file_path, MAXPGPATH, "%s.tmp", "autoprewarm.blocks");
  file = AllocateFile(transient_dump_file_path, $("w"));
  if (file === null) {
    throw ereport(21, $c, 750, 'apw_dump_now')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", transient_dump_file_path));
  }
  ret = pg_fprintf(file, "<<%d>>\n", num_blocks);
  if (ret < 0) {
    const save_errno: number = errno;
    FreeFile(file);
    unlink(transient_dump_file_path);
    set_errno(save_errno);
    throw ereport(21, $c, 763, 'apw_dump_now')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", transient_dump_file_path));
  }
  for (i = 0; i < num_blocks; i++) {
    CHECK_FOR_INTERRUPTS();
    ret = pg_fprintf(file, "%u,%u,%u,%u,%u\n", BlockInfoRecord.at(block_info_array, i).database, BlockInfoRecord.at(block_info_array, i).tablespace, BlockInfoRecord.at(block_info_array, i).filenumber, BlockInfoRecord.at(block_info_array, i).forknum, BlockInfoRecord.at(block_info_array, i).blocknum);
    if (ret < 0) {
      const save_errno: number = errno;
      FreeFile(file);
      unlink(transient_dump_file_path);
      set_errno(save_errno);
      throw ereport(21, $c, 786, 'apw_dump_now')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", transient_dump_file_path));
    }
  }
  pfree(block_info_array);
  // Rename transient_dump_file_path to AUTOPREWARM_FILE to make things
  // permanent.
  ret = FreeFile(file);
  if (ret !== 0) {
    const save_errno: number = errno;
    unlink(transient_dump_file_path);
    set_errno(save_errno);
    throw ereport(21, $c, 806, 'apw_dump_now')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", transient_dump_file_path));
  }
  durable_rename(transient_dump_file_path, $("autoprewarm.blocks"), ERROR);
  apw_state.pid_using_dumpfile = InvalidPid;
  ereport(14, $c, 815, 'apw_dump_now')?.(errmsg_internal("wrote block details for %d blocks", num_blocks));
  return num_blocks;
}

/** SQL-callable function to launch autoprewarm. */
export function autoprewarm_start_worker(fcinfo: FunctionCallInfoBaseData): Datum {
  let pid: number = 0;
  if (!autoprewarm) {
    throw ereport(21, $c, 829, 'autoprewarm_start_worker')(errcode(325), errmsg("autoprewarm is disabled"));
  }
  apw_init_shmem();
  LWLockAcquire(apw_state, LW_EXCLUSIVE);
  pid = apw_state.bgworker_pid;
  LWLockRelease(apw_state);
  if (pid !== InvalidPid) {
    throw ereport(21, $c, 839, 'autoprewarm_start_worker')(errcode(325), errmsg("autoprewarm worker is already running under PID %d", pid));
  }
  apw_start_leader_worker();
  return 0;
}

/**
 * SQL-callable function to perform an immediate block dump.
 *
 * Note: this is declared to return int8, as insurance against some
 * very distant day when we might make NBuffers wider than int.
 */
export function autoprewarm_dump_now(fcinfo: FunctionCallInfoBaseData): Datum {
  let num_blocks: number = 0;
  apw_init_shmem();
  before_shmem_exit(apw_detach_shmem, 0);
  const $ctx1 = tryStart();
  try {
    {
      num_blocks = apw_dump_now(false, true);
    }
    cancel_before_shmem_exit(apw_detach_shmem, 0);
  } catch ($e) {
    catchError($e, $ctx1);
    {
      cancel_before_shmem_exit(apw_detach_shmem, 0);
      apw_detach_shmem(0, 0);
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  return Int64GetDatum(BigInt(num_blocks));
}

export function apw_init_state(ptr: any, arg: any): void {
  const state_: AutoPrewarmSharedState = AutoPrewarmSharedState.of(ptr);
  LWLockInitialize(state_, LWLockNewTrancheId($("autoprewarm")));
  state_.bgworker_pid = InvalidPid;
  state_.pid_using_dumpfile = InvalidPid;
}

/**
 * Allocate and initialize autoprewarm related shared memory, if not already
 * done, and set up backend-local pointer to that state.  Returns true if an
 * existing shared memory segment was found.
 */
export function apw_init_shmem(): boolean {
  const found = [false];
  apw_state = AutoPrewarmSharedState.of(GetNamedDSMSegment($("autoprewarm"), sizeof(AutoPrewarmSharedState), apw_init_state, found, null));
  return found[0];
}

/** Clear our PID from autoprewarm shared state. */
export function apw_detach_shmem(code: number, arg: Datum): void {
  LWLockAcquire(apw_state, LW_EXCLUSIVE);
  if (apw_state.pid_using_dumpfile === MyProcPid) {
    apw_state.pid_using_dumpfile = InvalidPid;
  }
  if (apw_state.bgworker_pid === MyProcPid) {
    apw_state.bgworker_pid = InvalidPid;
  }
  LWLockRelease(apw_state);
}

/** Start autoprewarm leader worker process. */
export function apw_start_leader_worker(): void {
  const handle = [null] as Arr<BackgroundWorkerHandle>;
  let status: BgwHandleStatus = 0;
  const pid = [0];
  const worker = struct(BackgroundWorker, { bgw_name: byteArray([0], 96) });
  worker.bgw_flags = BGWORKER_SHMEM_ACCESS;
  worker.bgw_start_time = BgWorkerStart_ConsistentState;
  strcpy(worker.bgw_library_name, $("pg_prewarm"));
  strcpy(worker.bgw_function_name, $("autoprewarm_main"));
  strcpy(worker.bgw_name, $("autoprewarm leader"));
  strcpy(worker.bgw_type, $("autoprewarm leader"));
  if (process_shared_preload_libraries_in_progress) {
    RegisterBackgroundWorker(worker);
    return;
  }
  // must set notify PID to wait for startup
  worker.bgw_notify_pid = MyProcPid;
  if (!RegisterDynamicBackgroundWorker(worker, handle)) {
    throw ereport(21, $c, 941, 'apw_start_leader_worker')(errcode(197), errmsg("could not register background process"), errhint("You may need to increase \"max_worker_processes\"."));
  }
  status = WaitForBackgroundWorkerStartup(handle[0], pid);
  if (status !== BGWH_STARTED) {
    throw ereport(21, $c, 948, 'apw_start_leader_worker')(errcode(197), errmsg("could not start background process"), errhint("More details may be available in the server log."));
  }
}

/** Start autoprewarm per-database worker process. */
export function apw_start_database_worker(): void {
  const handle = [null] as Arr<BackgroundWorkerHandle>;
  const worker = struct(BackgroundWorker, { bgw_name: byteArray([0], 96) });
  worker.bgw_flags = BGWORKER_SHMEM_ACCESS | BGWORKER_BACKEND_DATABASE_CONNECTION;
  worker.bgw_start_time = BgWorkerStart_ConsistentState;
  worker.bgw_restart_time = BGW_NEVER_RESTART;
  strcpy(worker.bgw_library_name, $("pg_prewarm"));
  strcpy(worker.bgw_function_name, $("autoprewarm_database_main"));
  strcpy(worker.bgw_name, $("autoprewarm worker"));
  strcpy(worker.bgw_type, $("autoprewarm worker"));
  // must set notify PID to wait for shutdown
  worker.bgw_notify_pid = MyProcPid;
  if (!RegisterDynamicBackgroundWorker(worker, handle)) {
    throw ereport(21, $c, 976, 'apw_start_database_worker')(errcode(197), errmsg("registering dynamic bgworker autoprewarm failed"), errhint("Consider increasing the configuration parameter \"%s\".", "max_worker_processes"));
  }
  // Ignore return value; if it fails, postmaster has died, but we have
  // checks for that elsewhere.
  WaitForBackgroundWorkerShutdown(handle[0]);
}

// Compare member elements to check whether they are not equal.

/**
 * apw_compare_blockinfo
 *
 * We depend on all records for a particular database being consecutive
 * in the dump file; each per-database worker will preload blocks until
 * it sees a block for some other database.  Sorting by tablespace,
 * filenumber, forknum, and blocknum isn't critical for correctness, but
 * helps us get a sequential I/O pattern.
 */
export function apw_compare_blockinfo(p: any, q: any): number {
  const a: BlockInfoRecord = BlockInfoRecord.of(p);
  const b: BlockInfoRecord = BlockInfoRecord.of(q);
  if (a.database < b.database) {
    return -1;
  } else if (a.database > b.database) {
    return 1;
  }
  if (a.tablespace < b.tablespace) {
    return -1;
  } else if (a.tablespace > b.tablespace) {
    return 1;
  }
  if (a.filenumber < b.filenumber) {
    return -1;
  } else if (a.filenumber > b.filenumber) {
    return 1;
  }
  if ((a.forknum | 0) < (b.forknum | 0)) {
    return -1;
  } else if ((a.forknum | 0) > (b.forknum | 0)) {
    return 1;
  }
  if (a.blocknum < b.blocknum) {
    return -1;
  } else if (a.blocknum > b.blocknum) {
    return 1;
  }
  return 0;
}
