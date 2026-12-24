// globals.c
//   global variable declarations
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/init/globals.c
//
// NOTES
//   Globals used all over the place should be declared here and not
//   in other modules.
import { PG_DIR_MODE_OWNER } from '../../../include/common/file_perm.ts';
import { DATEORDER_MDY, INTSTYLE_POSTGRES, USE_ISO_DATES } from '../../../include/miscadmin.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { Ptr, newBytes } from '../../../runtime/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { ClientSocket, Port } from '../../../include/libpq/libpq-be.ts';
import type { ProtocolVersion } from '../../../include/libpq/pqcomm.ts';
import type { pg_time_t } from '../../../include/pgtime.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { Latch } from '../../../include/storage/latch.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';

export let FrontendProtocol: ProtocolVersion = 0;
export function set_FrontendProtocol(v: ProtocolVersion): ProtocolVersion { return (FrontendProtocol = v); }

export let InterruptPending: number = 0;
export function set_InterruptPending(v: number): number { return (InterruptPending = v); }

export let QueryCancelPending: number = 0;
export function set_QueryCancelPending(v: number): number { return (QueryCancelPending = v); }

export let ProcDiePending: number = 0;
export function set_ProcDiePending(v: number): number { return (ProcDiePending = v); }

export let CheckClientConnectionPending: number = 0;
export function set_CheckClientConnectionPending(v: number): number { return (CheckClientConnectionPending = v); }

export let ClientConnectionLost: number = 0;
export function set_ClientConnectionLost(v: number): number { return (ClientConnectionLost = v); }

export let IdleInTransactionSessionTimeoutPending: number = 0;
export function set_IdleInTransactionSessionTimeoutPending(v: number): number { return (IdleInTransactionSessionTimeoutPending = v); }

export let TransactionTimeoutPending: number = 0;
export function set_TransactionTimeoutPending(v: number): number { return (TransactionTimeoutPending = v); }

export let IdleSessionTimeoutPending: number = 0;
export function set_IdleSessionTimeoutPending(v: number): number { return (IdleSessionTimeoutPending = v); }

export let ProcSignalBarrierPending: number = 0;
export function set_ProcSignalBarrierPending(v: number): number { return (ProcSignalBarrierPending = v); }

export let LogMemoryContextPending: number = 0;
export function set_LogMemoryContextPending(v: number): number { return (LogMemoryContextPending = v); }

export let IdleStatsUpdateTimeoutPending: number = 0;
export function set_IdleStatsUpdateTimeoutPending(v: number): number { return (IdleStatsUpdateTimeoutPending = v); }

export let InterruptHoldoffCount: number = 0;
export function set_InterruptHoldoffCount(v: number): number { return (InterruptHoldoffCount = v); }

export let QueryCancelHoldoffCount: number = 0;
export function set_QueryCancelHoldoffCount(v: number): number { return (QueryCancelHoldoffCount = v); }

export let CritSectionCount: number = 0;
export function set_CritSectionCount(v: number): number { return (CritSectionCount = v); }

export let ProcDieSenderPid: number = 0;
export function set_ProcDieSenderPid(v: number): number { return (ProcDieSenderPid = v); }

export let ProcDieSenderUid: number = 0;
export function set_ProcDieSenderUid(v: number): number { return (ProcDieSenderUid = v); }

export let MyProcPid: number = 0;
export function set_MyProcPid(v: number): number { return (MyProcPid = v); }

export let MyStartTime: pg_time_t = 0;
export function set_MyStartTime(v: pg_time_t): pg_time_t { return (MyStartTime = v); }

export let MyStartTimestamp: TimestampTz = 0n;
export function set_MyStartTimestamp(v: TimestampTz): TimestampTz { return (MyStartTimestamp = v); }

export let MyClientSocket: ClientSocket = null;
export function set_MyClientSocket(v: ClientSocket): ClientSocket { return (MyClientSocket = v); }

export let MyProcPort: Port = null;
export function set_MyProcPort(v: Port): Port { return (MyProcPort = v); }

export const MyCancelKey: Ptr = newBytes(32);

export let MyCancelKeyLength: number = 0;
export function set_MyCancelKeyLength(v: number): number { return (MyCancelKeyLength = v); }

export let MyPMChildSlot: number = 0;
export function set_MyPMChildSlot(v: number): number { return (MyPMChildSlot = v); }

// MyLatch points to the latch that should be used for signal handling by the
// current process. It will either point to a process local latch if the
// current process does not have a PGPROC entry in that moment, or to
// PGPROC->procLatch if it has. Thus it can always be used in signal handlers,
// without checking for its existence.
export let MyLatch: Latch = null;
export function set_MyLatch(v: Latch): Latch { return (MyLatch = v); }

// DataDir is the absolute path to the top level of the PGDATA directory tree.
// Except during early startup, this is also the server's working directory;
// most code therefore can simply use relative paths and not reference DataDir
// explicitly.
export let DataDir: Ptr = null;
export function set_DataDir(v: Ptr): Ptr { return (DataDir = v); }

// Mode of the data directory.  The default is 0700 but it may be changed in
// checkDataDir() to 0750 if the data directory actually has that mode.
export let data_directory_mode: number = PG_DIR_MODE_OWNER;
export function set_data_directory_mode(v: number): number { return (data_directory_mode = v); }

export const OutputFileName: Ptr = newBytes(1024); // debugging output file

export const my_exec_path: Ptr = newBytes(1024); // full path to my executable

export const pkglib_path: Ptr = newBytes(1024); // full path to lib directory

export const postgres_exec_path: Ptr = newBytes(1024); // full path to backend

// note: currently this is not valid in backend processes
export let MyProcNumber: ProcNumber = -1;
export function set_MyProcNumber(v: ProcNumber): ProcNumber { return (MyProcNumber = v); }

export let ParallelLeaderProcNumber: ProcNumber = -1;
export function set_ParallelLeaderProcNumber(v: ProcNumber): ProcNumber { return (ParallelLeaderProcNumber = v); }

export let MyDatabaseId: Oid = InvalidOid;
export function set_MyDatabaseId(v: Oid): Oid { return (MyDatabaseId = v); }

export let MyDatabaseTableSpace: Oid = InvalidOid;
export function set_MyDatabaseTableSpace(v: Oid): Oid { return (MyDatabaseTableSpace = v); }

export let MyDatabaseHasLoginEventTriggers: boolean = false;
export function set_MyDatabaseHasLoginEventTriggers(v: boolean): boolean { return (MyDatabaseHasLoginEventTriggers = v); }

// DatabasePath is the path (relative to DataDir) of my database's
// primary directory, ie, its directory in the default tablespace.
export let DatabasePath: Ptr = null;
export function set_DatabasePath(v: Ptr): Ptr { return (DatabasePath = v); }

export let PostmasterPid: number = 0;
export function set_PostmasterPid(v: number): number { return (PostmasterPid = v); }

// IsPostmasterEnvironment is true in a postmaster process and any postmaster
// child process; it is false in a standalone process (bootstrap or
// standalone backend).  IsUnderPostmaster is true in postmaster child
// processes.  Note that "child process" includes all children, not only
// regular backends.  These should be set correctly as early as possible
// in the execution of a process, so that error handling will do the right
// things if an error should occur during process initialization.
//
// These are initialized for the bootstrap/standalone case.
export let IsPostmasterEnvironment: boolean = false;
export function set_IsPostmasterEnvironment(v: boolean): boolean { return (IsPostmasterEnvironment = v); }

export let IsUnderPostmaster: boolean = false;
export function set_IsUnderPostmaster(v: boolean): boolean { return (IsUnderPostmaster = v); }

export let IsBinaryUpgrade: boolean = false;
export function set_IsBinaryUpgrade(v: boolean): boolean { return (IsBinaryUpgrade = v); }

export let ExitOnAnyError: boolean = false;
export function set_ExitOnAnyError(v: boolean): boolean { return (ExitOnAnyError = v); }

export let DateStyle: number = USE_ISO_DATES;
export function set_DateStyle(v: number): number { return (DateStyle = v); }

export let DateOrder: number = DATEORDER_MDY;
export function set_DateOrder(v: number): number { return (DateOrder = v); }

export let IntervalStyle: number = INTSTYLE_POSTGRES;
export function set_IntervalStyle(v: number): number { return (IntervalStyle = v); }

export let enableFsync: boolean = true;
export function set_enableFsync(v: boolean): boolean { return (enableFsync = v); }

export let allowSystemTableMods: boolean = false;
export function set_allowSystemTableMods(v: boolean): boolean { return (allowSystemTableMods = v); }

export let work_mem: number = 4096;
export function set_work_mem(v: number): number { return (work_mem = v); }

export let hash_mem_multiplier: number = 2;
export function set_hash_mem_multiplier(v: number): number { return (hash_mem_multiplier = v); }

export let maintenance_work_mem: number = 65536;
export function set_maintenance_work_mem(v: number): number { return (maintenance_work_mem = v); }

export let max_parallel_maintenance_workers: number = 2;
export function set_max_parallel_maintenance_workers(v: number): number { return (max_parallel_maintenance_workers = v); }

// Primary determinants of sizes of shared-memory structures.
//
// MaxBackends is computed by PostmasterMain after modules have had a chance to
// register background workers.
export let NBuffers: number = 16384;
export function set_NBuffers(v: number): number { return (NBuffers = v); }

export let MaxConnections: number = 100;
export function set_MaxConnections(v: number): number { return (MaxConnections = v); }

export let max_worker_processes: number = 8;
export function set_max_worker_processes(v: number): number { return (max_worker_processes = v); }

export let max_parallel_workers: number = 8;
export function set_max_parallel_workers(v: number): number { return (max_parallel_workers = v); }

export let autovacuum_max_parallel_workers: number = 0;
export function set_autovacuum_max_parallel_workers(v: number): number { return (autovacuum_max_parallel_workers = v); }

export let MaxBackends: number = 0;
export function set_MaxBackends(v: number): number { return (MaxBackends = v); }

// GUC parameters for vacuum
export let VacuumBufferUsageLimit: number = 2048;
export function set_VacuumBufferUsageLimit(v: number): number { return (VacuumBufferUsageLimit = v); }

export let VacuumCostPageHit: number = 1;
export function set_VacuumCostPageHit(v: number): number { return (VacuumCostPageHit = v); }

export let VacuumCostPageMiss: number = 2;
export function set_VacuumCostPageMiss(v: number): number { return (VacuumCostPageMiss = v); }

export let VacuumCostPageDirty: number = 20;
export function set_VacuumCostPageDirty(v: number): number { return (VacuumCostPageDirty = v); }

export let VacuumCostLimit: number = 200;
export function set_VacuumCostLimit(v: number): number { return (VacuumCostLimit = v); }

export let VacuumCostDelay: number = 0;
export function set_VacuumCostDelay(v: number): number { return (VacuumCostDelay = v); }

export let VacuumCostBalance: number = 0; // working state for vacuum
export function set_VacuumCostBalance(v: number): number { return (VacuumCostBalance = v); }

export let VacuumCostActive: boolean = false;
export function set_VacuumCostActive(v: boolean): boolean { return (VacuumCostActive = v); }

// configurable SLRU buffer sizes
export let commit_timestamp_buffers: number = 0;
export function set_commit_timestamp_buffers(v: number): number { return (commit_timestamp_buffers = v); }

export let multixact_member_buffers: number = 32;
export function set_multixact_member_buffers(v: number): number { return (multixact_member_buffers = v); }

export let multixact_offset_buffers: number = 16;
export function set_multixact_offset_buffers(v: number): number { return (multixact_offset_buffers = v); }

export let notify_buffers: number = 16;
export function set_notify_buffers(v: number): number { return (notify_buffers = v); }

export let serializable_buffers: number = 32;
export function set_serializable_buffers(v: number): number { return (serializable_buffers = v); }

export let subtransaction_buffers: number = 0;
export function set_subtransaction_buffers(v: number): number { return (subtransaction_buffers = v); }

export let transaction_buffers: number = 0;
export function set_transaction_buffers(v: number): number { return (transaction_buffers = v); }
