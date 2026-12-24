import { Datum } from '../../runtime/c.ts';
import type { dsm_segment } from '../../backend/storage/ipc/dsm.ts';

export const DSM_CREATE_NULL_IF_MAXSEGMENTS = 1;
export type on_dsm_detach_callback = (a0: dsm_segment, a1: Datum) => void;
