// ipci.c
//   POSTGRES inter-process communication initialization code.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/ipc/ipci.c
import { SyncScanShmemCallbacks } from '../../access/common/syncscan.ts';
import { BTreeShmemCallbacks } from '../../access/nbtree/nbtutils.ts';
import { CLOGShmemCallbacks } from '../../access/transam/clog.ts';
import { CommitTsShmemCallbacks } from '../../access/transam/commit_ts.ts';
import { MultiXactShmemCallbacks } from '../../access/transam/multixact.ts';
import { SUBTRANSShmemCallbacks } from '../../access/transam/subtrans.ts';
import { TwoPhaseShmemCallbacks } from '../../access/transam/twophase.ts';
import { VarsupShmemCallbacks } from '../../access/transam/varsup.ts';
import { XLOGShmemCallbacks } from '../../access/transam/xlog.ts';
import { XLogPrefetchShmemCallbacks } from '../../access/transam/xlogprefetcher.ts';
import { XLogRecoveryShmemCallbacks } from '../../access/transam/xlogrecovery.ts';
import { WaitLSNShmemCallbacks } from '../../access/transam/xlogwait.ts';
import { AsyncShmemCallbacks } from '../../commands/async.ts';
import { AutoVacuumShmemCallbacks } from '../../postmaster/autovacuum.ts';
import { BackgroundWorkerShmemCallbacks } from '../../postmaster/bgworker.ts';
import { CheckpointerShmemCallbacks } from '../../postmaster/checkpointer.ts';
import { PgArchShmemCallbacks } from '../../postmaster/pgarch.ts';
import { WalSummarizerShmemCallbacks } from '../../postmaster/walsummarizer.ts';
import { ApplyLauncherShmemCallbacks } from '../../replication/logical/launcher.ts';
import { LogicalDecodingCtlShmemCallbacks } from '../../replication/logical/logicalctl.ts';
import { ReplicationOriginShmemCallbacks } from '../../replication/logical/origin.ts';
import { SlotSyncShmemCallbacks } from '../../replication/logical/slotsync.ts';
import { ReplicationSlotsShmemCallbacks } from '../../replication/slot.ts';
import { WalRcvShmemCallbacks } from '../../replication/walreceiverfuncs.ts';
import { WalSndShmemCallbacks } from '../../replication/walsender.ts';
import { AioShmemCallbacks } from '../aio/aio_init.ts';
import { BufferManagerShmemCallbacks } from '../buffer/buf_init.ts';
import { BufTableShmemCallbacks } from '../buffer/buf_table.ts';
import { StrategyCtlShmemCallbacks } from '../buffer/freelist.ts';
import { dsm_postmaster_startup, dsm_shmem_callbacks } from './dsm.ts';
import { DSMRegistryShmemCallbacks } from './dsm_registry.ts';
import { PMSignalShmemCallbacks } from './pmsignal.ts';
import { ProcArrayShmemCallbacks } from './procarray.ts';
import { ProcSignalShmemCallbacks } from './procsignal.ts';
import { InitShmemAllocator, RegisterShmemCallbacks, ShmemAttachRequested, ShmemGetRequestedSize, ShmemInitRequested } from './shmem.ts';
import { SharedInvalShmemCallbacks } from './sinvaladt.ts';
import { LockManagerShmemCallbacks } from '../lmgr/lock.ts';
import { LWLockCallbacks } from '../lmgr/lwlock.ts';
import { PredicateLockShmemCallbacks } from '../lmgr/predicate.ts';
import { ProcGlobalSemas, ProcGlobalShmemCallbacks } from '../lmgr/proc.ts';
import { BackendStatusShmemCallbacks } from '../../utils/activity/backend_status.ts';
import { StatsShmemCallbacks } from '../../utils/activity/pgstat_shmem.ts';
import { WaitEventCustomShmemCallbacks } from '../../utils/activity/wait_event.ts';
import { process_shmem_requests_in_progress } from '../../utils/init/miscinit.ts';
import { InitializeFastPathLocks } from '../../utils/init/postinit.ts';
import { SetConfigOption } from '../../utils/misc/guc.ts';
import { InjectionPointShmemCallbacks } from '../../utils/misc/injection_point.ts';
import { add_size } from '../../utils/mmgr/mcxt.ts';
import { DEFAULT_SHARED_MEMORY_TYPE } from '../../../include/storage/pg_shmem.ts';
import { PGC_INTERNAL, PGC_S_DYNAMIC_DEFAULT } from '../../../include/utils/guc.ts';
import { $, Arr, Ptr, newBytes } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { pg_sprintf } from '../../../runtime/printf.ts';
import { GetHugePageSize, PGSharedMemoryCreate } from '../../../runtime/shmem.ts';
import type { shmem_startup_hook_type } from '../../../include/storage/ipc.ts';
import type { PGShmemHeader } from '../../../include/storage/pg_shmem.ts';

/** For error reports. */
const $c = 'ipci.c';

// GUCs
export let shared_memory_type: number = DEFAULT_SHARED_MEMORY_TYPE;
export function set_shared_memory_type(v: number): number { return (shared_memory_type = v); }

export let shmem_startup_hook: shmem_startup_hook_type = null;
export function set_shmem_startup_hook(v: shmem_startup_hook_type): shmem_startup_hook_type { return (shmem_startup_hook = v); }

export let total_addin_request: number = 0;
export function set_total_addin_request(v: number): number { return (total_addin_request = v); }

/**
 * RequestAddinShmemSpace
 *   Request that extra shmem space be allocated for use by
 *   a loadable module.
 *
 * This may only be called via the shmem_request_hook of a library that is
 * loaded into the postmaster via shared_preload_libraries.  Calls from
 * elsewhere will fail.
 */
export function RequestAddinShmemSpace(size: number): void {
  if (!process_shmem_requests_in_progress) {
    throw elog(22, $c, 48, 'RequestAddinShmemSpace')("cannot request additional shared memory outside shmem_request_hook");
  }
  total_addin_request = add_size(total_addin_request, size);
}

/**
 * CalculateShmemSize
 *   Calculates the amount of shared memory needed.
 */
export function CalculateShmemSize(): number {
  let size: number = 0;
  // Size of the Postgres shared-memory block is estimated via moderately-
  // accurate estimates for the big hogs, plus 100K for the stuff that's too
  // small to bother with estimating.
  //
  // We take some care to ensure that the total size request doesn't
  // overflow size_t.  If this gets through, we don't need to be so careful
  // during the actual allocation phase.
  size = 100000;
  size = add_size(size, ShmemGetRequestedSize());
  // include additional requested shmem from preload libraries
  size = add_size(size, total_addin_request);
  // might as well round it off to a multiple of a typical page size
  size = add_size(size, 8192 - size % 8192);
  return size;
}

/**
 * AttachSharedMemoryStructs
 *   Initialize a postmaster child process's access to shared memory
 *      structures.
 *
 * In !EXEC_BACKEND mode, we inherit everything through the fork, and this
 * isn't needed.
 */
export function AttachSharedMemoryStructs(): void {
  // InitProcess must've been called already
  // In EXEC_BACKEND mode, backends don't inherit the number of fast-path
  // groups we calculated before setting the shmem up, so recalculate it.
  InitializeFastPathLocks();
  // Establish pointers to all shared memory areas in this backend
  ShmemAttachRequested();
  // Now give loadable modules a chance to set up their shmem allocations
  if (shmem_startup_hook) {
    shmem_startup_hook();
  }
}

/**
 * CreateSharedMemoryAndSemaphores
 *   Creates and initializes shared memory and semaphores.
 */
export function CreateSharedMemoryAndSemaphores(): void {
  const shim = [null] as Arr<PGShmemHeader>;
  let seghdr: PGShmemHeader = null;
  let size: number = 0;
  // Compute the size of the shared-memory block
  size = CalculateShmemSize();
  elog(12, $c, 130, 'CreateSharedMemoryAndSemaphores')?.("invoking IpcMemoryCreate(size=%zu)", size);
  // Create the shmem segment
  seghdr = PGSharedMemoryCreate(size, shim);
  // Make sure that huge pages are never reported as "unknown" while the
  // server is running.
  // Set up shared memory allocation mechanism
  InitShmemAllocator(seghdr);
  // Initialize all shmem areas
  ShmemInitRequested();
  // Initialize dynamic shared memory facilities.
  dsm_postmaster_startup(shim[0]);
  // Now give loadable modules a chance to set up their shmem allocations
  if (shmem_startup_hook) {
    shmem_startup_hook();
  }
}

/**
 * Early initialization of various subsystems, giving them a chance to
 * register their shared memory needs before the shared memory segment is
 * allocated.
 */
export function RegisterBuiltinShmemCallbacks(): void {
  RegisterShmemCallbacks(LWLockCallbacks);
  RegisterShmemCallbacks(dsm_shmem_callbacks);
  RegisterShmemCallbacks(DSMRegistryShmemCallbacks);
  RegisterShmemCallbacks(VarsupShmemCallbacks);
  RegisterShmemCallbacks(XLOGShmemCallbacks);
  RegisterShmemCallbacks(XLogPrefetchShmemCallbacks);
  RegisterShmemCallbacks(XLogRecoveryShmemCallbacks);
  RegisterShmemCallbacks(CLOGShmemCallbacks);
  RegisterShmemCallbacks(CommitTsShmemCallbacks);
  RegisterShmemCallbacks(SUBTRANSShmemCallbacks);
  RegisterShmemCallbacks(MultiXactShmemCallbacks);
  RegisterShmemCallbacks(BufferManagerShmemCallbacks);
  RegisterShmemCallbacks(StrategyCtlShmemCallbacks);
  RegisterShmemCallbacks(BufTableShmemCallbacks);
  RegisterShmemCallbacks(LockManagerShmemCallbacks);
  RegisterShmemCallbacks(PredicateLockShmemCallbacks);
  RegisterShmemCallbacks(ProcGlobalShmemCallbacks);
  RegisterShmemCallbacks(ProcArrayShmemCallbacks);
  RegisterShmemCallbacks(BackendStatusShmemCallbacks);
  RegisterShmemCallbacks(TwoPhaseShmemCallbacks);
  RegisterShmemCallbacks(BackgroundWorkerShmemCallbacks);
  RegisterShmemCallbacks(SharedInvalShmemCallbacks);
  RegisterShmemCallbacks(PMSignalShmemCallbacks);
  RegisterShmemCallbacks(ProcSignalShmemCallbacks);
  RegisterShmemCallbacks(CheckpointerShmemCallbacks);
  RegisterShmemCallbacks(AutoVacuumShmemCallbacks);
  RegisterShmemCallbacks(ReplicationSlotsShmemCallbacks);
  RegisterShmemCallbacks(ReplicationOriginShmemCallbacks);
  RegisterShmemCallbacks(WalSndShmemCallbacks);
  RegisterShmemCallbacks(WalRcvShmemCallbacks);
  RegisterShmemCallbacks(WalSummarizerShmemCallbacks);
  RegisterShmemCallbacks(PgArchShmemCallbacks);
  RegisterShmemCallbacks(ApplyLauncherShmemCallbacks);
  RegisterShmemCallbacks(SlotSyncShmemCallbacks);
  RegisterShmemCallbacks(BTreeShmemCallbacks);
  RegisterShmemCallbacks(SyncScanShmemCallbacks);
  RegisterShmemCallbacks(AsyncShmemCallbacks);
  RegisterShmemCallbacks(StatsShmemCallbacks);
  RegisterShmemCallbacks(WaitEventCustomShmemCallbacks);
  RegisterShmemCallbacks(InjectionPointShmemCallbacks);
  RegisterShmemCallbacks(WaitLSNShmemCallbacks);
  RegisterShmemCallbacks(LogicalDecodingCtlShmemCallbacks);
  RegisterShmemCallbacks(AioShmemCallbacks);
  // Call RegisterShmemCallbacks(...) on each subsystem listed in
  // subsystemlist.h
}

/**
 * InitializeShmemGUCs
 *
 * This function initializes runtime-computed GUCs related to the amount of
 * shared memory required for the current configuration.
 */
export function InitializeShmemGUCs(): void {
  let size_b: number = 0;
  let size_mb: number = 0;
  const hp_size = [0];
  // Calculate the shared memory size and round up to the nearest megabyte.
  size_b = CalculateShmemSize();
  size_mb = Math.trunc(add_size(size_b, 1048575) / 1048576);
  const buf = newBytes(64);
  pg_sprintf(buf, "%zu", size_mb);
  SetConfigOption($("shared_memory_size"), buf, PGC_INTERNAL, PGC_S_DYNAMIC_DEFAULT);
  // Calculate the number of huge pages required.
  GetHugePageSize(hp_size, null);
  if (hp_size[0] !== 0) {
    let hp_required: number = 0;
    hp_required = Math.trunc(size_b / hp_size[0]);
    if (size_b % hp_size[0] !== 0) {
      hp_required = add_size(hp_required, 1);
    }
    pg_sprintf(buf, "%zu", hp_required);
    SetConfigOption($("shared_memory_size_in_huge_pages"), buf, PGC_INTERNAL, PGC_S_DYNAMIC_DEFAULT);
  }
  pg_sprintf(buf, "%d", ProcGlobalSemas());
  SetConfigOption($("num_os_semaphores"), buf, PGC_INTERNAL, PGC_S_DYNAMIC_DEFAULT);
}
