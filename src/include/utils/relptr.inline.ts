import { Ptr } from '../../runtime/c.ts';

/** We use this inline to avoid double eval of "val" in relptr_store */
export function relptr_store_eval(base: Ptr, val: Ptr): number {
  if (val === null) {
    return 0;
  } else {
    return val.$o - base.$o + 1;
  }
}
