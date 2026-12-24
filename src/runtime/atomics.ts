// pg_atomic_*: atomic numbers in shared memory.
// 64-bit values are bigint, as everywhere else.
import type { View } from './c.ts';

type A = View;
export function pg_atomic_init_u32(p: A, v: number): void { p.$m.setI32(p.$o, v | 0); }
export function pg_atomic_read_u32(p: A): number { return Atomics.load(p.$m.i32, p.$o >> 2) >>> 0; }
export function pg_atomic_write_u32(p: A, v: number): void { Atomics.store(p.$m.i32, p.$o >> 2, v | 0); }
export const pg_atomic_read_membarrier_u32 = pg_atomic_read_u32, pg_atomic_write_membarrier_u32 = pg_atomic_write_u32, pg_atomic_unlocked_write_u32 = pg_atomic_write_u32;
export function pg_atomic_exchange_u32(p: A, v: number): number { return Atomics.exchange(p.$m.i32, p.$o >> 2, v | 0) >>> 0; }
export function pg_atomic_compare_exchange_u32(p: A, expected: any, v: number): boolean { const e = expected[0] | 0; const was = Atomics.compareExchange(p.$m.i32, p.$o >> 2, e, v | 0); if (was === e) return true; expected[0] = was >>> 0; return false; }
export function pg_atomic_fetch_add_u32(p: A, n: number): number { return Atomics.add(p.$m.i32, p.$o >> 2, n | 0) >>> 0; }
export function pg_atomic_fetch_sub_u32(p: A, n: number): number { return Atomics.sub(p.$m.i32, p.$o >> 2, n | 0) >>> 0; }
export function pg_atomic_fetch_and_u32(p: A, n: number): number { return Atomics.and(p.$m.i32, p.$o >> 2, n | 0) >>> 0; }
export function pg_atomic_fetch_or_u32(p: A, n: number): number { return Atomics.or(p.$m.i32, p.$o >> 2, n | 0) >>> 0; }
export function pg_atomic_add_fetch_u32(p: A, n: number): number { return (Atomics.add(p.$m.i32, p.$o >> 2, n | 0) + n) >>> 0; }
export function pg_atomic_sub_fetch_u32(p: A, n: number): number { return (Atomics.sub(p.$m.i32, p.$o >> 2, n | 0) - n) >>> 0; }

const U = (v: bigint): bigint => BigInt.asUintN(64, v);
const big = (v: any): bigint => BigInt.asIntN(64, typeof v === 'bigint' ? v : BigInt(v));
export function pg_atomic_init_u64(p: A, v: bigint): void { p.$m.dv.setBigInt64(p.$o, big(v), true); }
export function pg_atomic_read_u64(p: A): bigint { return U(Atomics.load(p.$m.i64, p.$o >>> 3)); }
export function pg_atomic_write_u64(p: A, v: bigint): void { Atomics.store(p.$m.i64, p.$o >>> 3, big(v)); }
export const pg_atomic_read_membarrier_u64 = pg_atomic_read_u64, pg_atomic_write_membarrier_u64 = pg_atomic_write_u64, pg_atomic_unlocked_write_u64 = pg_atomic_write_u64;
export function pg_atomic_exchange_u64(p: A, v: bigint): bigint { return U(Atomics.exchange(p.$m.i64, p.$o >>> 3, big(v))); }
export function pg_atomic_compare_exchange_u64(p: A, expected: any, v: bigint): boolean { const e = big(expected[0]); const was = Atomics.compareExchange(p.$m.i64, p.$o >>> 3, e, big(v)); if (was === e) return true; expected[0] = U(was); return false; }
export function pg_atomic_fetch_add_u64(p: A, n: bigint): bigint { return U(Atomics.add(p.$m.i64, p.$o >>> 3, big(n))); }
export function pg_atomic_fetch_sub_u64(p: A, n: bigint): bigint { return U(Atomics.sub(p.$m.i64, p.$o >>> 3, big(n))); }
export function pg_atomic_fetch_and_u64(p: A, n: bigint): bigint { return U(Atomics.and(p.$m.i64, p.$o >>> 3, big(n))); }
export function pg_atomic_fetch_or_u64(p: A, n: bigint): bigint { return U(Atomics.or(p.$m.i64, p.$o >>> 3, big(n))); }
export function pg_atomic_add_fetch_u64(p: A, n: bigint): bigint { return U(Atomics.add(p.$m.i64, p.$o >>> 3, big(n)) + big(n)); }
export function pg_atomic_sub_fetch_u64(p: A, n: bigint): bigint { return U(Atomics.sub(p.$m.i64, p.$o >>> 3, big(n)) - big(n)); }
/** Raise to at least v; returns the value that is there afterwards. */
export function pg_atomic_monotonic_advance_u64(p: A, v: bigint): bigint { for (;;) { const now = pg_atomic_read_u64(p); if (now >= v) return now; if (Atomics.compareExchange(p.$m.i64, p.$o >>> 3, big(now), big(v)) === big(now)) return v; } }

export function pg_atomic_init_flag(p: A): void { p.$m.u8[p.$o] = 0; }
export function pg_atomic_test_set_flag(p: A): boolean { return Atomics.exchange(p.$m.u8, p.$o, 1) === 0; }
export function pg_atomic_unlocked_test_flag(p: A): boolean { return Atomics.load(p.$m.u8, p.$o) === 0; }
export function pg_atomic_clear_flag(p: A): void { Atomics.store(p.$m.u8, p.$o, 0); }
