import { $, Ptr, copyAs, memcpy, scalarBox } from '../runtime/c.ts';

/** Returns e == 0 ? 1 : ceil(log_2(5^e)). */
export function pow5bits(e: number): number {
  return ((Math.imul(e >>> 0, 1217359) >>> 0 >>> 19) + 1) >>> 0;
}

/** Returns floor(log_10(2^e)). */
export function log10Pow2(e: number): number {
  return Math.imul(e >>> 0, 78913) >>> 0 >>> 18 | 0;
}

/** Returns floor(log_10(5^e)). */
export function log10Pow5(e: number): number {
  return Math.imul(e >>> 0, 732923) >>> 0 >>> 20 | 0;
}

export function copy_special_str(result: Ptr, sign: boolean, exponent: boolean, mantissa: boolean): number {
  if (mantissa) {
    memcpy(result, $("NaN"), 3);
    return 3;
  }
  if (sign) {
    result.$m.i8[result.$o] = 45 /* '-' */;
  }
  if (exponent) {
    memcpy(result.$add(+sign), $("Infinity"), 8);
    return +sign + 8;
  }
  result.$m.i8[result.$o + +sign] = 48 /* '0' */;
  return +sign + 1;
}

export function float_to_bits(f_in: number): number {
  const f = scalarBox("f32", f_in);
  const bits = scalarBox("u32", 0);
  copyAs(bits, "u32", f, "f32", 4);
  return bits[0];
}

export function double_to_bits(d_in: number): bigint {
  const d = scalarBox("f64", d_in);
  const bits = scalarBox("u64", 0n);
  copyAs(bits, "u64", d, "f64", 8);
  return bits[0];
}
