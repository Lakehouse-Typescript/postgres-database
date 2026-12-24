import { RM_MAX_BUILTIN_ID, RM_MAX_CUSTOM_ID, RM_MIN_CUSTOM_ID } from './rmgr.ts';

export function RmgrIdIsBuiltin(rmid: number): boolean {
  return rmid <= RM_MAX_BUILTIN_ID;
}

export function RmgrIdIsCustom(rmid: number): boolean {
  return rmid >= RM_MIN_CUSTOM_ID && rmid <= RM_MAX_CUSTOM_ID;
}
