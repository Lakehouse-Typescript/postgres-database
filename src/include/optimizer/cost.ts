

export const DEFAULT_SEQ_PAGE_COST = 1;
export const DEFAULT_RANDOM_PAGE_COST = 4;
export const DEFAULT_CPU_TUPLE_COST = 0.01;
export const DEFAULT_CPU_INDEX_TUPLE_COST = 0.005;
export const DEFAULT_CPU_OPERATOR_COST = 0.0025;
export const DEFAULT_PARALLEL_TUPLE_COST = 0.1;
export const DEFAULT_PARALLEL_SETUP_COST = 1000;
export const DEFAULT_RECURSIVE_WORKTABLE_FACTOR = 10;
export const DEFAULT_EFFECTIVE_CACHE_SIZE = 524288;
export type ConstraintExclusionType = number;
export const CONSTRAINT_EXCLUSION_OFF: number = 0;
export const CONSTRAINT_EXCLUSION_ON: number = 1;
export const CONSTRAINT_EXCLUSION_PARTITION: number = 2;
