

/**
 * Reasons for signaling the postmaster.  We can cope with simultaneous
 * signals for different reasons.  If the same reason is signaled multiple
 * times in quick succession, however, the postmaster is likely to observe
 * only one notification of it.  This is okay for the present uses.
 */

export const PMSIGNAL_RECOVERY_STARTED: number = 0;
export const PMSIGNAL_RECOVERY_CONSISTENT: number = 1;
export const PMSIGNAL_BEGIN_HOT_STANDBY: number = 2;
export const PMSIGNAL_ROTATE_LOGFILE: number = 3;
export const PMSIGNAL_START_AUTOVAC_LAUNCHER: number = 4;
export const PMSIGNAL_START_AUTOVAC_WORKER: number = 5;
export const PMSIGNAL_IO_WORKER_GROW: number = 6;
export const PMSIGNAL_BACKGROUND_WORKER_CHANGE: number = 7;
export const PMSIGNAL_START_WALRECEIVER: number = 8;
export const PMSIGNAL_ADVANCE_STATE_MACHINE: number = 9;
export const PMSIGNAL_XLOG_IS_SHUTDOWN: number = 10;

/** Reasons why the postmaster would send SIGQUIT to its children. */

export const PMQUIT_NOT_SENT: number = 0;
export const PMQUIT_FOR_CRASH: number = 1;
export const PMQUIT_FOR_STOP: number = 2;
export type PMSignalReason = number;
export type QuitSignalReason = number;
