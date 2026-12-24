import { View, type Mem } from './c.ts';

/** A counter in shared memory that processes sleep on. */
export class PGSemaphoreData extends View { constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; } get count(): number { return this.$m.getI32(this.$o); } static $size = 128; }
