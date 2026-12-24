import { float_overflow_error, float_overflow_error_ext, float_underflow_error, float_underflow_error_ext, float_zero_divide_error, float_zero_divide_error_ext } from '../../backend/utils/adt/float.ts';
import { INFINITY, NAN } from '../system.ts';
import { isinf } from '../../runtime/c.ts';
import type { Node } from '../nodes/nodes.ts';

export function get_float4_infinity(): number {
  return INFINITY;
}

export function get_float8_infinity(): number {
  return INFINITY;
}

export function get_float4_nan(): number {
  return NAN;
}

export function get_float8_nan(): number {
  return NAN;
}

export function float4_pl(val1: number, val2: number): number {
  let result: number = 0;
  result = Math.fround(val1 + val2);
  if (isinf(result) !== 0 && isinf(val1) === 0 && isinf(val2) === 0) {
    float_overflow_error();
  }
  return result;
}

export function float8_pl_safe(val1: number, val2: number, escontext: Node): number {
  let result: number = 0;
  result = val1 + val2;
  if (isinf(result) !== 0 && isinf(val1) === 0 && isinf(val2) === 0) {
    return float_overflow_error_ext(escontext);
  }
  return result;
}

export function float8_pl(val1: number, val2: number): number {
  return float8_pl_safe(val1, val2, null);
}

export function float4_mi(val1: number, val2: number): number {
  let result: number = 0;
  result = Math.fround(val1 - val2);
  if (isinf(result) !== 0 && isinf(val1) === 0 && isinf(val2) === 0) {
    float_overflow_error();
  }
  return result;
}

export function float8_mi_safe(val1: number, val2: number, escontext: Node): number {
  let result: number = 0;
  result = val1 - val2;
  if (isinf(result) !== 0 && isinf(val1) === 0 && isinf(val2) === 0) {
    return float_overflow_error_ext(escontext);
  }
  return result;
}

export function float8_mi(val1: number, val2: number): number {
  return float8_mi_safe(val1, val2, null);
}

export function float4_mul(val1: number, val2: number): number {
  let result: number = 0;
  result = Math.fround(val1 * val2);
  if (isinf(result) !== 0 && isinf(val1) === 0 && isinf(val2) === 0) {
    float_overflow_error();
  }
  if (result === 0 && val1 !== 0 && val2 !== 0) {
    float_underflow_error();
  }
  return result;
}

export function float8_mul_safe(val1: number, val2: number, escontext: Node): number {
  let result: number = 0;
  result = val1 * val2;
  if (isinf(result) !== 0 && isinf(val1) === 0 && isinf(val2) === 0) {
    return float_overflow_error_ext(escontext);
  }
  if (result === 0 && val1 !== 0 && val2 !== 0) {
    return float_underflow_error_ext(escontext);
  }
  return result;
}

export function float8_mul(val1: number, val2: number): number {
  return float8_mul_safe(val1, val2, null);
}

export function float4_div(val1: number, val2: number): number {
  let result: number = 0;
  if (val2 === 0 && !Number.isNaN(val1)) {
    float_zero_divide_error();
  }
  result = Math.fround(val1 / val2);
  if (isinf(result) !== 0 && isinf(val1) === 0) {
    float_overflow_error();
  }
  if (result === 0 && val1 !== 0 && isinf(val2) === 0) {
    float_underflow_error();
  }
  return result;
}

export function float8_div_safe(val1: number, val2: number, escontext: Node): number {
  let result: number = 0;
  if (val2 === 0 && !Number.isNaN(val1)) {
    return float_zero_divide_error_ext(escontext);
  }
  result = val1 / val2;
  if (isinf(result) !== 0 && isinf(val1) === 0) {
    return float_overflow_error_ext(escontext);
  }
  if (result === 0 && val1 !== 0 && isinf(val2) === 0) {
    return float_underflow_error_ext(escontext);
  }
  return result;
}

export function float8_div(val1: number, val2: number): number {
  return float8_div_safe(val1, val2, null);
}

export function float4_eq(val1: number, val2: number): boolean {
  return Number.isNaN(val1) ? Number.isNaN(val2) : !Number.isNaN(val2) && val1 === val2;
}

export function float8_eq(val1: number, val2: number): boolean {
  return Number.isNaN(val1) ? Number.isNaN(val2) : !Number.isNaN(val2) && val1 === val2;
}

export function float4_ne(val1: number, val2: number): boolean {
  return Number.isNaN(val1) ? !Number.isNaN(val2) : Number.isNaN(val2) || val1 !== val2;
}

export function float8_ne(val1: number, val2: number): boolean {
  return Number.isNaN(val1) ? !Number.isNaN(val2) : Number.isNaN(val2) || val1 !== val2;
}

export function float4_lt(val1: number, val2: number): boolean {
  return !Number.isNaN(val1) && (Number.isNaN(val2) || val1 < val2);
}

export function float8_lt(val1: number, val2: number): boolean {
  return !Number.isNaN(val1) && (Number.isNaN(val2) || val1 < val2);
}

export function float4_le(val1: number, val2: number): boolean {
  return Number.isNaN(val2) || !Number.isNaN(val1) && val1 <= val2;
}

export function float8_le(val1: number, val2: number): boolean {
  return Number.isNaN(val2) || !Number.isNaN(val1) && val1 <= val2;
}

export function float4_gt(val1: number, val2: number): boolean {
  return !Number.isNaN(val2) && (Number.isNaN(val1) || val1 > val2);
}

export function float8_gt(val1: number, val2: number): boolean {
  return !Number.isNaN(val2) && (Number.isNaN(val1) || val1 > val2);
}

export function float4_ge(val1: number, val2: number): boolean {
  return Number.isNaN(val1) || !Number.isNaN(val2) && val1 >= val2;
}

export function float8_ge(val1: number, val2: number): boolean {
  return Number.isNaN(val1) || !Number.isNaN(val2) && val1 >= val2;
}

export function float8_min(val1: number, val2: number): number {
  return float8_lt(val1, val2) ? val1 : val2;
}

export function float8_max(val1: number, val2: number): number {
  return float8_gt(val1, val2) ? val1 : val2;
}
