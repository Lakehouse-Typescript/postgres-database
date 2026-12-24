import { Arr, Ptr, bytesOf, copyAs, scalarBox } from '../../runtime/c.ts';

/** Load a chunk of memory into the given vector. */
export function vector8_load(v: Arr<bigint>, s: Ptr): void {
  copyAs(v, "u64", s, "mem", 8);
}

/** Create a vector with all elements set to the same value. */
export function vector8_broadcast(c: number): bigint {
  return BigInt.asUintN(64, 72340172838076673n * BigInt(c));
}

/** Return true if any elements in the vector are equal to the given scalar. */
export function vector8_has(v: bigint, c: number): boolean {
  let result: boolean = false;
  result = vector8_has_zero(v ^ vector8_broadcast(c));
  return result;
}

/** Convenience function equivalent to vector8_has(v, 0) */
export function vector8_has_zero(v: bigint): boolean {
  return vector8_has_le(v, 0);
}

/**
 * Return true if any elements in the vector are less than or equal to the
 * given scalar.
 */
export function vector8_has_le(v_in: bigint, c: number): boolean {
  const v = scalarBox("u64", v_in);
  let result: boolean = false;
  if (BigInt.asIntN(64, v[0]) >= 0n && c < 0x80) {
    result = (BigInt.asUintN(64, v[0] - vector8_broadcast(c + 1 & 0xff)) & BigInt.asUintN(64, ~v[0]) & vector8_broadcast(0x80)) !== 0n;
  } else {
    for (let i: number = 0; i < 8; i++) {
      if (bytesOf(v, "u64").$u8(i) <= c) {
        result = true;
        break;
      }
    }
  }
  return result;
}

/** Return true if the high bit of any element is set */
export function vector8_is_highbit_set(v: bigint): boolean {
  return (v & vector8_broadcast(0x80)) !== 0n;
}

/** Return the bitwise OR of the inputs */
export function vector8_or(v1: bigint, v2: bigint): bigint {
  return v1 | v2;
}
