import { Ptr } from '../../runtime/c.ts';

export const BLOCKREFTABLE_MAGIC = 1697321851;
export type io_callback_fn = (a0: any, a1: any, a2: number) => number;
export type report_error_fn = (a0: any, a1: Ptr | string, ...args: any[]) => void;
