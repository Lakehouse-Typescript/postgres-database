

/** XactLockTableWait operations */

export const XLTW_None: number = 0;
export const XLTW_Update: number = 1;
export const XLTW_Delete: number = 2;
export const XLTW_Lock: number = 3;
export const XLTW_LockUpdated: number = 4;
export const XLTW_InsertIndex: number = 5;
export const XLTW_InsertIndexUnique: number = 6;
export const XLTW_FetchUpdated: number = 7;
export const XLTW_RecheckExclusionConstr: number = 8;
export type XLTW_Oper = number;
