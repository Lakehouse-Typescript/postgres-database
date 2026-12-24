import type { pg_signal_info } from './c.ts';

export const PGINVALID_SOCKET = -1;
export const PG_IOLBF = 1;
export type qsort_arg_comparator = (a0: any, a1: any, a2: any) => number;
export type pgoff_t = number;
export type pqsigfunc = (a0: number, a1: pg_signal_info) => void;
export type pgsocket = number;
