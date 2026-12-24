

/** Possible lock modes for a tuple. */

export const LockTupleKeyShare: number = 0;
export const LockTupleShare: number = 1;
export const LockTupleNoKeyExclusive: number = 2;
export const LockTupleExclusive: number = 3;

/**
 * This enum controls how to deal with rows being locked by FOR UPDATE/SHARE
 * clauses (i.e., it represents the NOWAIT and SKIP LOCKED options).
 * The ordering here is important, because the highest numerical value takes
 * precedence when a RTE is specified multiple ways.  See applyLockingClause.
 */

export const LockWaitBlock: number = 0;
export const LockWaitSkip: number = 1;
export const LockWaitError: number = 2;

/**
 * This enum represents the different strengths of FOR UPDATE/SHARE clauses.
 * The ordering here is important, because the highest numerical value takes
 * precedence when a RTE is specified multiple ways.  See applyLockingClause.
 */

export const LCS_NONE: number = 0;
export const LCS_FORKEYSHARE: number = 1;
export const LCS_FORSHARE: number = 2;
export const LCS_FORNOKEYUPDATE: number = 3;
export const LCS_FORUPDATE: number = 4;
export type LockTupleMode = number;
export type LockWaitPolicy = number;
export type LockClauseStrength = number;
