

export const SECURITY_RESTRICTED_OPERATION = 2;
export const InvalidPid = -1;
export const SECURITY_LOCAL_USERID_CHANGE = 1;
export const MIN_BAS_VAC_RING_SIZE_KB = 128;
export const MAX_BAS_VAC_RING_SIZE_KB = 16777216;
export const USE_ISO_DATES = 1;
export const USE_SQL_DATES = 2;
export const USE_POSTGRES_DATES = 0;
export const USE_GERMAN_DATES = 3;
export const DATEORDER_DMY = 1;
export const DATEORDER_YMD = 0;
export const DATEORDER_MDY = 2;
export const INIT_PG_OVERRIDE_ALLOW_CONNS = 2;
export const INIT_PG_OVERRIDE_ROLE_LOGIN = 4;
export const BACKEND_NUM_TYPES = 18;
export const INIT_PG_LOAD_SESSION_LIBS = 1;
export const INTSTYLE_SQL_STANDARD = 2;
export const USE_XSD_DATES = 4;
export const MAXTZLEN = 10;
export const INTSTYLE_ISO_8601 = 3;
export const INTSTYLE_POSTGRES = 0;
export const INTSTYLE_POSTGRES_VERBOSE = 1;
export const SECURITY_NOFORCE_RLS = 4;
export const STACK_DEPTH_SLOP = 524288;

/**
 * MyBackendType indicates what kind of a backend this is.
 *
 * If you add entries, please also update the child_process_kinds array in
 * launch_backend.c.
 */

export const B_INVALID: number = 0;
export const B_BACKEND: number = 1;
export const B_DEAD_END_BACKEND: number = 2;
export const B_AUTOVAC_LAUNCHER: number = 3;
export const B_AUTOVAC_WORKER: number = 4;
export const B_BG_WORKER: number = 5;
export const B_WAL_SENDER: number = 6;
export const B_SLOTSYNC_WORKER: number = 7;
export const B_STANDALONE_BACKEND: number = 8;
export const B_ARCHIVER: number = 9;
export const B_BG_WRITER: number = 10;
export const B_CHECKPOINTER: number = 11;
export const B_IO_WORKER: number = 12;
export const B_STARTUP: number = 13;
export const B_WAL_RECEIVER: number = 14;
export const B_WAL_SUMMARIZER: number = 15;
export const B_WAL_WRITER: number = 16;
export const B_LOGGER: number = 17;
export const BootstrapProcessing: number = 0;
export const InitProcessing: number = 1;
export const NormalProcessing: number = 2;
export type BackendType = number;
export type ProcessingMode = number;
export type ConnectionWarningFilter = () => boolean;
export type shmem_request_hook_type = () => void;
