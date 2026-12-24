import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';

/** Possible results of a send or receive operation. */

export const SHM_MQ_SUCCESS: number = 0;
export const SHM_MQ_WOULD_BLOCK: number = 1;
export const SHM_MQ_DETACHED: number = 2;
export type shm_mq_result = number;

/** Descriptors for a single write spanning multiple locations. */
export class shm_mq_iovec extends Struct {
  data: Ptr = null;
  len: number = 0;
  $copy(s: any): void { this.data = s.data; this.len = s.len; }
  $clear(): void { this.data = null; this.len = 0; }
  static at(p: shm_mq_iovec, i: number): shm_mq_iovec { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["data", 0, "ptr", 0], ["len", 8, "un64", 0]];
}
