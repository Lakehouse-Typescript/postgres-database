// pqsignal.c
//   Backend signal(2) support (see also src/port/pqsignal.c)
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/libpq/pqsignal.c
import { SIGABRT, SIGALRM, SIGBUS, SIGCONT, SIGFPE, SIGILL, SIGQUIT, SIGSEGV, SIGSYS, SIGTERM, SIGTRAP, __sigset_t } from '../../include/system.ts';
import { sigdelset, sigemptyset, sigfillset } from '../../runtime/process.ts';

// Global variables
export const UnBlockSig: __sigset_t = new __sigset_t();
export const BlockSig: __sigset_t = new __sigset_t();
export const StartupBlockSig: __sigset_t = new __sigset_t();

/**
 * Initialize BlockSig, UnBlockSig, and StartupBlockSig.
 *
 * BlockSig is the set of signals to block when we are trying to block
 * signals.  This includes all signals we normally expect to get, but NOT
 * signals that should never be turned off.
 *
 * StartupBlockSig is the set of signals to block during startup packet
 * collection; it's essentially BlockSig minus SIGTERM, SIGQUIT, SIGALRM.
 *
 * UnBlockSig is the set of signals to block when we don't want to block
 * signals.
 */
export function pqinitmask(): void {
  sigemptyset(UnBlockSig);
  // Note: InitializeWaitEventSupport() modifies UnBlockSig.
  // First set all signals, then clear some.
  sigfillset(BlockSig);
  sigfillset(StartupBlockSig);
  // Unmark those signals that should never be blocked. Some of these signal
  // names don't exist on all platforms.  Most do, but might as well ifdef
  // them all for consistency...
  sigdelset(BlockSig, SIGTRAP);
  sigdelset(StartupBlockSig, SIGTRAP);
  sigdelset(BlockSig, SIGABRT);
  sigdelset(StartupBlockSig, SIGABRT);
  sigdelset(BlockSig, SIGILL);
  sigdelset(StartupBlockSig, SIGILL);
  sigdelset(BlockSig, SIGFPE);
  sigdelset(StartupBlockSig, SIGFPE);
  sigdelset(BlockSig, SIGSEGV);
  sigdelset(StartupBlockSig, SIGSEGV);
  sigdelset(BlockSig, SIGBUS);
  sigdelset(StartupBlockSig, SIGBUS);
  sigdelset(BlockSig, SIGSYS);
  sigdelset(StartupBlockSig, SIGSYS);
  sigdelset(BlockSig, SIGCONT);
  sigdelset(StartupBlockSig, SIGCONT);
  // Signals unique to startup
  sigdelset(StartupBlockSig, SIGQUIT);
  sigdelset(StartupBlockSig, SIGTERM);
  sigdelset(StartupBlockSig, SIGALRM);
}
