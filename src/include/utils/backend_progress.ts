

export const PGSTAT_NUM_PROGRESS_PARAM = 20;

/** Command type for progress reporting purposes */

export const PROGRESS_COMMAND_INVALID: number = 0;
export const PROGRESS_COMMAND_VACUUM: number = 1;
export const PROGRESS_COMMAND_ANALYZE: number = 2;
export const PROGRESS_COMMAND_CREATE_INDEX: number = 3;
export const PROGRESS_COMMAND_BASEBACKUP: number = 4;
export const PROGRESS_COMMAND_COPY: number = 5;
export const PROGRESS_COMMAND_REPACK: number = 6;
export type ProgressCommandType = number;
