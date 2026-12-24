

export const DSM_HANDLE_INVALID = 0;
export const DSM_IMPL_MMAP = 4;
export const DSM_IMPL_POSIX = 1;
export const DSM_IMPL_SYSV = 2;
export const DEFAULT_DYNAMIC_SHARED_MEMORY_TYPE = 1;

/** All the shared-memory operations we know about. */

export const DSM_OP_CREATE: number = 0;
export const DSM_OP_ATTACH: number = 1;
export const DSM_OP_DETACH: number = 2;
export const DSM_OP_DESTROY: number = 3;
export type dsm_handle = number;
export type dsm_op = number;
