import { TICKS_TO_NS_SHIFT, TIMING_CLOCK_SOURCE_SYSTEM, TIMING_CLOCK_SOURCE_TSC } from './instr_time.ts';
import { __builtin_ia32_rdtsc, __builtin_ia32_rdtscp } from '../../missing.ts';
import { ticks_per_ns_scaled, timing_tsc_enabled } from '../../runtime/sys.ts';
import type { TimingClockSourceType } from './instr_time.ts';

/**
 * Returns the current timing clock source effectively in use, resolving
 * TIMING_CLOCK_SOURCE_AUTO to either TIMING_CLOCK_SOURCE_SYSTEM or
 * TIMING_CLOCK_SOURCE_TSC.
 */
export function pg_current_timing_clock_source(): TimingClockSourceType {
  if (timing_tsc_enabled) {
    return TIMING_CLOCK_SOURCE_TSC;
  }
  return TIMING_CLOCK_SOURCE_SYSTEM;
}

export function pg_ns_to_ticks(ns: bigint): bigint {
  let ticks: bigint = 0n;
  if (ticks_per_ns_scaled === 0n) {
    return ns;
  }
  if (ns > 562949953421311n) {
    const count: bigint = BigInt.asIntN(64, BigInt.asUintN(64, ns) / ticks_per_ns_scaled);
    ticks = BigInt.asIntN(64, count << 14n);
    ns = BigInt.asIntN(64, BigInt.asUintN(64, ns - BigInt.asUintN(64, BigInt.asUintN(64, count) * ticks_per_ns_scaled)));
  }
  ticks = BigInt.asIntN(64, BigInt.asUintN(64, ticks + BigInt.asUintN(64, BigInt.asIntN(64, ns << 14n)) / ticks_per_ns_scaled));
  return ticks;
}

/** Helpers to abstract compiler differences for reading the x86 TSC. */
export function pg_rdtsc(): bigint {
  return BigInt(__builtin_ia32_rdtsc());
}

export function pg_rdtscp(): bigint {
  const unused = [0];
  return BigInt(__builtin_ia32_rdtscp(unused));
}
