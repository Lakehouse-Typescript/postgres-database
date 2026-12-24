

export const MAX_CANCEL_KEY_LENGTH = 32;

/**
 * Reasons for signaling a Postgres child process (a backend or an auxiliary
 * process, like checkpointer).  We can cope with concurrent signals for different
 * reasons.  However, if the same reason is signaled multiple times in quick
 * succession, the process is likely to observe only one notification of it.
 * This is okay for the present uses.
 *
 * Also, because of race conditions, it's important that all the signals be
 * defined so that no harm is done if a process mistakenly receives one.
 */

export const PROCSIG_CATCHUP_INTERRUPT: number = 0;
export const PROCSIG_NOTIFY_INTERRUPT: number = 1;
export const PROCSIG_PARALLEL_MESSAGE: number = 2;
export const PROCSIG_WALSND_INIT_STOPPING: number = 3;
export const PROCSIG_BARRIER: number = 4;
export const PROCSIG_LOG_MEMORY_CONTEXT: number = 5;
export const PROCSIG_PARALLEL_APPLY_MESSAGE: number = 6;
export const PROCSIG_SLOTSYNC_MESSAGE: number = 7;
export const PROCSIG_REPACK_MESSAGE: number = 8;
export const PROCSIG_RECOVERY_CONFLICT: number = 9;
export const PROCSIGNAL_BARRIER_SMGRRELEASE: number = 0;
export const PROCSIGNAL_BARRIER_UPDATE_XLOG_LOGICAL_INFO: number = 1;
export type ProcSignalReason = number;
export type ProcSignalBarrierType = number;
