

export const PVC_INCLUDE_PLACEHOLDERS = 16;
export const PVC_INCLUDE_AGGREGATES = 1;
export const PVC_INCLUDE_WINDOWFUNCS = 4;
export const PVC_RECURSE_AGGREGATES = 2;
export const PVC_RECURSE_WINDOWFUNCS = 8;
export const PVC_RECURSE_PLACEHOLDERS = 32;

/** possible values for debug_parallel_query */

export type DebugParallelMode = number;
export const DEBUG_PARALLEL_OFF: number = 0;
export const DEBUG_PARALLEL_ON: number = 1;
export const DEBUG_PARALLEL_REGRESS: number = 2;

/** Enum to specify where var_is_nonnullable should look for NOT NULL proofs */

export const NOTNULL_SOURCE_RELOPT: number = 0;
export const NOTNULL_SOURCE_HASHTABLE: number = 1;
export const NOTNULL_SOURCE_CATALOG: number = 2;
export type NotNullSource = number;
