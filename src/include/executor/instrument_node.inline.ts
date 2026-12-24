import type { IOStats } from './instrument_node.ts';

/** merge IO statistics from 'src' into 'dst' */
export function AccumulateIOStats(dst: IOStats, src: IOStats): void {
  dst.prefetch_count = BigInt.asUintN(64, dst.prefetch_count + src.prefetch_count);
  dst.distance_sum = BigInt.asUintN(64, dst.distance_sum + src.distance_sum);
  if (src.distance_max > dst.distance_max) {
    dst.distance_max = src.distance_max;
  }
  if (src.distance_capacity > dst.distance_capacity) {
    dst.distance_capacity = src.distance_capacity;
  }
  dst.wait_count = BigInt.asUintN(64, dst.wait_count + src.wait_count);
  dst.io_count = BigInt.asUintN(64, dst.io_count + src.io_count);
  dst.io_nblocks = BigInt.asUintN(64, dst.io_nblocks + src.io_nblocks);
  dst.io_in_progress = BigInt.asUintN(64, dst.io_in_progress + src.io_in_progress);
}
