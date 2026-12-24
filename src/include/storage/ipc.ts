import { Datum } from '../../runtime/c.ts';

export type pg_on_exit_callback = (a0: number, a1: Datum) => void;
export type shmem_startup_hook_type = () => void;
