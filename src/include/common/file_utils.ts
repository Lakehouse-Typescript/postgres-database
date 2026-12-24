

export const PGFILETYPE_ERROR: number = 0;
export const PGFILETYPE_UNKNOWN: number = 1;
export const PGFILETYPE_REG: number = 2;
export const PGFILETYPE_DIR: number = 3;
export const PGFILETYPE_LNK: number = 4;
export type DataDirSyncMethod = number;
export const DATA_DIR_SYNC_METHOD_FSYNC: number = 0;
export const DATA_DIR_SYNC_METHOD_SYNCFS: number = 1;
export type PGFileType = number;
