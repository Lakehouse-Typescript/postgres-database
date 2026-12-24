// auxprocess.c
//   functions related to auxiliary processes.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/postmaster/auxprocess.c
import { InitializeProcessXLogLogicalInfo } from '../replication/logical/logicalctl.ts';
import { before_shmem_exit } from '../storage/ipc/ipc.ts';
import { ProcSignalInit } from '../storage/ipc/procsignal.ts';
import { ConditionVariableCancelSleep } from '../storage/lmgr/condition_variable.ts';
import { LWLockReleaseAll } from '../storage/lmgr/lwlock.ts';
import { InitAuxiliaryProcess } from '../storage/lmgr/proc.ts';
import { pgstat_beinit, pgstat_bestart_final, pgstat_bestart_initial } from '../utils/activity/backend_status.ts';
import { set_IgnoreSystemIndexes, set_Mode } from '../utils/init/miscinit.ts';
import { BaseInit } from '../utils/init/postinit.ts';
import { init_ps_display } from '../utils/misc/ps_status.ts';
import { MemoryContextDelete, PostmasterContext, set_PostmasterContext } from '../utils/mmgr/mcxt.ts';
import { CreateAuxProcessResourceOwner } from '../utils/resowner/resowner.ts';
import { NormalProcessing } from '../../include/miscadmin.ts';
import { pgstat_report_wait_end } from '../../include/utils/wait_event.inline.ts';
import { Datum } from '../../runtime/c.ts';

/**
 *  AuxiliaryProcessMainCommon
 *
 *  Common initialization code for auxiliary processes, such as the bgwriter,
 *  walwriter, walreceiver, and the startup process.
 */
export function AuxiliaryProcessMainCommon(): void {
  // Release postmaster's working memory context
  if (PostmasterContext) {
    MemoryContextDelete(PostmasterContext);
    set_PostmasterContext(null);
  }
  init_ps_display(null);
  set_IgnoreSystemIndexes(true);
  // As an auxiliary process, we aren't going to do the full InitPostgres
  // pushups, but there are a couple of things that need to get lit up even
  // in an auxiliary process.
  // Create a PGPROC so we can use LWLocks and access shared memory.
  InitAuxiliaryProcess();
  BaseInit();
  ProcSignalInit(null, 0);
  // Initialize the process-local logical info WAL logging state.
  //
  // This must be called after ProcSignalInit() so that the process can
  // participate in procsignal-based barriers that update this state.
  InitializeProcessXLogLogicalInfo();
  // Auxiliary processes don't run transactions, but they may need a
  // resource owner anyway to manage buffer pins acquired outside
  // transactions (and, perhaps, other things in future).
  CreateAuxProcessResourceOwner();
  // Initialize backend status information
  pgstat_beinit();
  pgstat_bestart_initial();
  pgstat_bestart_final();
  // register a before-shutdown callback for LWLock cleanup
  before_shmem_exit(ShutdownAuxiliaryProcess, 0);
  set_Mode(NormalProcessing);
}

/**
 * Begin shutdown of an auxiliary process.  This is approximately the equivalent
 * of ShutdownPostgres() in postinit.c.  We can't run transactions in an
 * auxiliary process, so most of the work of AbortTransaction() is not needed,
 * but we do need to make sure we've released any LWLocks we are holding.
 * (This is only critical during an error exit.)
 */
export function ShutdownAuxiliaryProcess(code: number, arg: Datum): void {
  LWLockReleaseAll();
  ConditionVariableCancelSleep();
  pgstat_report_wait_end();
}
