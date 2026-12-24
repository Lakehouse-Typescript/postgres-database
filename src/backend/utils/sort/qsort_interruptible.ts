// qsort_interruptible.c: qsort_arg that includes CHECK_FOR_INTERRUPTS
import { Ptr } from '../../../runtime/c.ts';
import type { qsort_arg_comparator } from '../../../include/port.ts';

export function qsort_interruptible_med3(a: any, b: any, c: any, compare: qsort_arg_comparator, arg: any): any {
  return compare(a, b, arg) < 0 ? compare(b, c, arg) < 0 ? b : compare(a, c, arg) < 0 ? c : a : compare(b, c, arg) > 0 ? b : compare(a, c, arg) < 0 ? a : c;
}

export function qsort_interruptible_swap(a: Ptr, b: Ptr): void {
  const tmp: number = a.$m.u8[a.$o];
  a.$m.u8[a.$o] = b.$m.u8[b.$o];
  b.$m.u8[b.$o] = tmp;
}

export function qsort_interruptible_swapn(a: Ptr, b: Ptr, n: number): void {
  for (let i: number = 0; i < n; ++i) {
    qsort_interruptible_swap(a.$add(i), b.$add(i));
  }
}
