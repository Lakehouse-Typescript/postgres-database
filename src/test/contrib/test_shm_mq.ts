import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { slock_t } from '../../include/storage/s_lock.ts';

export const PG_TEST_SHM_MQ_MAGIC = 2046501959;

/**
 * This structure is stored in the dynamic shared memory segment.  We use
 * it to determine whether all workers started up OK and successfully
 * attached to their respective shared message queues.
 */
export class test_shm_mq_header extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get mutex(): slock_t { return this.$m.getI32(this.$o); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o, v); }
  get workers_total(): number { return this.$m.getI32(this.$o + 4); }
  set workers_total(v: number) { this.$m.setI32(this.$o + 4, v); }
  get workers_attached(): number { return this.$m.getI32(this.$o + 8); }
  set workers_attached(v: number) { this.$m.setI32(this.$o + 8, v); }
  get workers_ready(): number { return this.$m.getI32(this.$o + 12); }
  set workers_ready(v: number) { this.$m.setI32(this.$o + 12, v); }
  static of(p: any): test_shm_mq_header { return p === null || p.constructor === test_shm_mq_header ? p : p.$m !== undefined ? new test_shm_mq_header(p.$m, p.$o) : asView(test_shm_mq_header, p); }
  static at(p: Ptr, i: number): test_shm_mq_header { return new test_shm_mq_header(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): test_shm_mq_header { return new test_shm_mq_header(p.$m, p.$o + n); }
  static alloc(n: number = 16): test_shm_mq_header { const o = reserve(n); return new test_shm_mq_header(reserved, o); }
  static palloc(n: number = 16): test_shm_mq_header { const o = allocator.take(allocator.current(), n); return new test_shm_mq_header(reserved, o); }
  static $size = 16;
}
