import type { FullTransactionId } from './transam.ts';

export const TWOPHASE_RM_MULTIXACT_ID = 3;
export const TWOPHASE_RM_END_ID = 0;
export const TWOPHASE_RM_LOCK_ID = 1;
export const TWOPHASE_RM_PREDICATELOCK_ID = 4;
export const TWOPHASE_RM_PGSTAT_ID = 2;
export type TwoPhaseRmgrId = number;
export type TwoPhaseCallback = (a0: FullTransactionId, a1: number, a2: any, a3: number) => void;
