import { PG_INT16_MAX, PG_INT32_MAX, PG_INT32_MIN, PG_INT64_MAX, PG_UINT64_MAX } from '../c.ts';
import { Arr, toInt16 } from '../../runtime/c.ts';
import { labs, llabs } from '../../runtime/libc.ts';

/** INT16 */
export function pg_add_s16_overflow(a: number, b: number, result: Arr<number>): boolean {
  const res: number = a + b;
  if (res > PG_INT16_MAX || res < -32768) {
    result[0] = 0x5eed;
    return true;
  }
  result[0] = toInt16(res);
  return false;
}

export function pg_sub_s16_overflow(a: number, b: number, result: Arr<number>): boolean {
  const res: number = a - b;
  if (res > PG_INT16_MAX || res < -32768) {
    result[0] = 0x5eed;
    return true;
  }
  result[0] = toInt16(res);
  return false;
}

export function pg_mul_s16_overflow(a: number, b: number, result: Arr<number>): boolean {
  const res: number = a * b;
  if (res > PG_INT16_MAX || res < -32768) {
    result[0] = 0x5eed;
    return true;
  }
  result[0] = toInt16(res);
  return false;
}

/** INT32 */
export function pg_add_s32_overflow(a: number, b: number, result: Arr<number>): boolean {
  const r = a + b; if (r > 2147483647 || r < -2147483648) { result[0] = 0x5eed; return true; }
  result[0] = r | 0; return false;
}

export function pg_sub_s32_overflow(a: number, b: number, result: Arr<number>): boolean {
  const r = a - b; if (r > 2147483647 || r < -2147483648) { result[0] = 0x5eed; return true; }
  result[0] = r | 0; return false;
}

export function pg_mul_s32_overflow(a: number, b: number, result: Arr<number>): boolean {
  const r = a * b; if (r > 2147483647 || r < -2147483648) { result[0] = 0x5eed; return true; }
  result[0] = r | 0; return false;
}

export function pg_neg_s32_overflow(a: number, result: Arr<number>): boolean {
  if (a === -2147483648) {
    result[0] = 0x5eed;
    return true;
  }
  result[0] = -a;
  return false;
}

export function pg_abs_s32(a: number): number {
  return a < 0 ? -a : a;
}

/** INT64 */
export function pg_add_s64_overflow(a: bigint, b: bigint, result: Arr<bigint>): boolean {
  const r = BigInt.asIntN(64, a + b); if (b >= 0n ? r < a : r > a) { result[0] = 24301n; return true; }
  result[0] = r; return false;
}

export function pg_sub_s64_overflow(a: bigint, b: bigint, result: Arr<bigint>): boolean {
  const r = BigInt.asIntN(64, a - b); if (b >= 0n ? r > a : r < a) { result[0] = 24301n; return true; }
  result[0] = r; return false;
}

export function pg_mul_s64_overflow(a: bigint, b: bigint, result: Arr<bigint>): boolean {
  const r = a * b, t = BigInt.asIntN(64, r); if (r !== t) { result[0] = 24301n; return true; }
  result[0] = t; return false;
}

export function pg_abs_s64(a: bigint): bigint {
  if (a === -9223372036854775808n) {
    return 9223372036854775808n;
  }
  return BigInt.asUintN(64, llabs(a));
}

export function pg_neg_u16_overflow(a: number, result: Arr<number>): boolean {
  const res: number = -a;
  if (res < -32768) {
    result[0] = 0x5eed;
    return true;
  }
  result[0] = toInt16(res);
  return false;
}

export function pg_neg_u32_overflow(a: number, result: Arr<number>): boolean {
  const res: bigint = BigInt.asIntN(64, -BigInt(a));
  if (res < -2147483648n) {
    result[0] = 0x5eed;
    return true;
  }
  result[0] = Number(BigInt.asIntN(32, res));
  return false;
}

/** UINT64 */
export function pg_add_u64_overflow(a: bigint, b: bigint, result: Arr<bigint>): boolean {
  const res: bigint = BigInt.asUintN(64, a + b);
  if (res < a) {
    result[0] = 24301n;
    return true;
  }
  result[0] = res;
  return false;
}

export function pg_mul_u64_overflow(a: bigint, b: bigint, result: Arr<bigint>): boolean {
  const res: bigint = BigInt.asUintN(128, a * b);
  if (res > 18446744073709551615n) {
    result[0] = 24301n;
    return true;
  }
  result[0] = BigInt.asUintN(64, res);
  return false;
}

export function pg_neg_u64_overflow(a: bigint, result: Arr<bigint>): boolean {
  const res: bigint = BigInt.asIntN(128, -a);
  if (res < -9223372036854775808n) {
    result[0] = 24301n;
    return true;
  }
  result[0] = BigInt.asIntN(64, res);
  return false;
}

/** size_t */
export function pg_add_size_overflow(a: number, b: number, result: Arr<number>): boolean {
  const res: number = a + b;
  if (res < a) {
    result[0] = 0x5eed;
    return true;
  }
  result[0] = res;
  return false;
}

export function pg_mul_size_overflow(a: number, b: number, result: Arr<number>): boolean {
  const res: number = a * b;
  if (a !== 0 && b !== Math.trunc(res / a)) {
    result[0] = 0x5eed;
    return true;
  }
  result[0] = res;
  return false;
}

export function pg_cmp_s16(a: number, b: number): number {
  return a - b;
}

export function pg_cmp_u16(a: number, b: number): number {
  return a - b;
}

export function pg_cmp_s32(a: number, b: number): number {
  return +(a > b) - +(a < b);
}

export function pg_cmp_u32(a: number, b: number): number {
  return +(a > b) - +(a < b);
}

export function pg_cmp_u64(a: bigint, b: bigint): number {
  return +(a > b) - +(a < b);
}
