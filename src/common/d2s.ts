// Ryu floating-point output for double precision.
//
// Portions Copyright (c) 2018-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/common/d2s.c
//
// This is a modification of code taken from github.com/ulfjack/ryu under the
// terms of the Boost license (not the Apache license). The original copyright
// notice follows:
//
// Copyright 2018 Ulf Adams
//
// The contents of this file may be used under the terms of the Apache
// License, Version 2.0.
//
//     (See accompanying file LICENSE-Apache or copy at
//      http://www.apache.org/licenses/LICENSE-2.0)
//
// Alternatively, the contents of this file may be used under the terms of the
// Boost Software License, Version 1.0.
//
//     (See accompanying file LICENSE-Boost or copy at
//      https://www.boost.org/LICENSE_1_0.txt)
//
// Unless required by applicable law or agreed to in writing, this software is
// distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
// KIND, either express or implied.
import { DOUBLE_POW5_INV_SPLIT, DOUBLE_POW5_SPLIT } from './d2s_full_table.inline.ts';
import { div10, div100, div1e8, div5 } from './d2s_intrinsics.inline.ts';
import { DIGIT_TABLE } from './digit_table.inline.ts';
import { copy_special_str, double_to_bits, log10Pow2, log10Pow5, pow5bits } from './ryu_common.inline.ts';
import { DOUBLE_SHORTEST_DECIMAL_LEN } from '../include/common/shortest_dec.ts';
import { $, Arr, Layout, Ptr, Struct, elemAt, memcpy, memmove, memset, shl64, toInt8 } from '../runtime/c.ts';
import { palloc } from '../runtime/memory.ts';
import { writeAscii } from '../runtime/text.ts';

export const DOUBLE_BIAS = 1023;
export const DOUBLE_MANTISSA_BITS = 52;
export const DOUBLE_POW5_INV_BITCOUNT = 122;
export const DOUBLE_POW5_BITCOUNT = 121;
export const DOUBLE_EXPONENT_BITS = 11;

/** A floating decimal representing m * 10^e. */
export class floating_decimal_64 extends Struct {
  mantissa: bigint = 0n;
  exponent: number = 0;
  $copy(s: any): void { this.mantissa = s.mantissa; this.exponent = s.exponent; }
  $clear(): void { this.mantissa = 0n; this.exponent = 0; }
  static at(p: floating_decimal_64, i: number): floating_decimal_64 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["mantissa", 0, "u64", 0], ["exponent", 8, "i32", 0]];
}

//  Runtime compiler options:
//
//  -DRYU_ONLY_64_BIT_OPS Avoid using uint128 or 64-bit intrinsics. Slower,
//      depending on your compiler.

/**
 * For consistency, we use 128-bit types if and only if the rest of PG also
 * does, even though we could use them here without worrying about the
 * alignment concerns that apply elsewhere.
 */
export function pow5Factor(value: bigint): number {
  let count: number = 0;
  for (;;) {
    const q: bigint = div5(value);
    const r: number = Number(BigInt.asUintN(32, BigInt.asUintN(64, value - BigInt.asUintN(64, 5n * q))));
    if (r !== 0) {
      break;
    }
    value = q;
    count = (count + 1) >>> 0;
  }
  return count;
}

/** Returns true if value is divisible by 5^p. */
export function multipleOfPowerOf5(value: bigint, p: number): boolean {
  // I tried a case distinction on p, but there was no performance
  // difference.
  return pow5Factor(value) >= p;
}

/** Returns true if value is divisible by 2^p. */
export function multipleOfPowerOf2(value: bigint, p: number): boolean {
  // return __builtin_ctzll(value) >= p;
  return (value & (1n << BigInt(p)) - 1n) === 0n;
}

// We need a 64x128-bit multiplication and a subsequent 128-bit shift.
//
// Multiplication:
//
//    The 64-bit factor is variable and passed in, the 128-bit factor comes
//    from a lookup table. We know that the 64-bit factor only has 55
//    significant bits (i.e., the 9 topmost bits are zeros). The 128-bit
//    factor only has 124 significant bits (i.e., the 4 topmost bits are
//    zeros).
//
// Shift:
//
//    In principle, the multiplication result requires 55 + 124 = 179 bits to
//    represent. However, we then shift this value to the right by j, which is
//    at least j >= 115, so the result is guaranteed to fit into 179 - 115 =
//    64 bits. This means that we only need the topmost 64 significant bits of
//    the 64x128-bit multiplication.
//
// There are several ways to do this:
//
//  1. Best case: the compiler exposes a 128-bit type.
//     We perform two 64x64-bit multiplications, add the higher 64 bits of the
//     lower result to the higher result, and shift by j - 64 bits.
//
//     We explicitly cast from 64-bit to 128-bit, so the compiler can tell
//     that these are only 64-bit inputs, and can map these to the best
//     possible sequence of assembly instructions. x86-64 machines happen to
//     have matching assembly instructions for 64x64-bit multiplications and
//     128-bit shifts.
//
//  2. Second best case: the compiler exposes intrinsics for the x86-64
//     assembly instructions mentioned in 1.
//
//  3. We only have 64x64 bit instructions that return the lower 64 bits of
//     the result, i.e., we have to use plain C.
//
//     Our inputs are less than the full width, so we have three options:
//     a. Ignore this fact and just implement the intrinsics manually.
//     b. Split both into 31-bit pieces, which guarantees no internal
//        overflow, but requires extra work upfront (unless we change the
//        lookup table).
//     c. Split only the first factor into 31-bit pieces, which also
//        guarantees no internal overflow, but requires extra work since the
//        intermediate results are not perfectly aligned.

/** Best case: use 128-bit type. */
export function mulShift(m: bigint, mul: Arr<bigint>, j: number): bigint {
  const b0: bigint = BigInt.asUintN(128, m * mul[0]);
  const b2: bigint = BigInt.asUintN(128, m * mul[1]);
  return BigInt.asUintN(64, BigInt.asUintN(128, (b0 >> 64n) + b2) >> BigInt(j - 64));
}

export function mulShiftAll(m: bigint, mul: Arr<bigint>, j: number, vp: Arr<bigint>, vm: Arr<bigint>, mmShift: number): bigint {
  vp[0] = mulShift(BigInt.asUintN(64, BigInt.asUintN(64, 4n * m) + 2n), mul, j);
  vm[0] = mulShift(BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, 4n * m) - 1n) - BigInt(mmShift)), mul, j);
  return mulShift(BigInt.asUintN(64, 4n * m), mul, j);
}

/** // HAS_64_BIT_INTRINSICS */
export function decimalLength(v: bigint): number {
  // This is slightly faster than a loop.
  // The average output length is 16.38 digits, so we check high-to-low.
  // Function precondition: v is not an 18, 19, or 20-digit number.
  // (17 digits are sufficient for round-tripping.)
  if (v >= 10000000000000000n) {
    return 17;
  }
  if (v >= 1000000000000000n) {
    return 16;
  }
  if (v >= 100000000000000n) {
    return 15;
  }
  if (v >= 10000000000000n) {
    return 14;
  }
  if (v >= 1000000000000n) {
    return 13;
  }
  if (v >= 100000000000n) {
    return 12;
  }
  if (v >= 10000000000n) {
    return 11;
  }
  if (v >= 1000000000n) {
    return 10;
  }
  if (v >= 100000000n) {
    return 9;
  }
  if (v >= 10000000n) {
    return 8;
  }
  if (v >= 1000000n) {
    return 7;
  }
  if (v >= 100000n) {
    return 6;
  }
  if (v >= 10000n) {
    return 5;
  }
  if (v >= 1000n) {
    return 4;
  }
  if (v >= 100n) {
    return 3;
  }
  if (v >= 10n) {
    return 2;
  }
  return 1;
}

/** A floating decimal representing m * 10^e. */
export function d2d(ieeeMantissa: bigint, ieeeExponent: number): floating_decimal_64 {
  let e2: number = 0;
  let m2: bigint = 0n;
  if (ieeeExponent === 0) {
    // We subtract 2 so that the bounds computation has 2 additional bits.
    e2 = -1076;
    m2 = ieeeMantissa;
  } else {
    e2 = (((((ieeeExponent - DOUBLE_BIAS) >>> 0) - DOUBLE_MANTISSA_BITS) >>> 0) - 2) >>> 0 | 0;
    m2 = 4503599627370496n | ieeeMantissa;
  }
  const acceptBounds: boolean = false;
  // Step 2: Determine the interval of legal decimal representations.
  const mv: bigint = BigInt.asUintN(64, 4n * m2);
  // Implicit bool -> int conversion. True is 1, false is 0.
  const mmShift: number = +(ieeeMantissa !== 0n || ieeeExponent <= 1);
  // We would compute mp and mm like this:
  // uint64 mp = 4 * m2 + 2;
  // uint64 mm = mv - 1 - mmShift;
  // Step 3: Convert to a decimal power base using 128-bit arithmetic.
  let vr: bigint = 0n;
  const vp = [0n];
  const vm = [0n];
  let e10: number = 0;
  let vmIsTrailingZeros: boolean = false;
  let vrIsTrailingZeros: boolean = false;
  if (e2 >= 0) {
    // I tried special-casing q == 0, but there was no effect on
    // performance.
    //
    // This expr is slightly faster than max(0, log10Pow2(e2) - 1).
    const q: number = log10Pow2(e2) - +(e2 > 3) >>> 0;
    const k: number = (((DOUBLE_POW5_INV_BITCOUNT + pow5bits(q | 0)) >>> 0) - 1) >>> 0 | 0;
    const i: number = ((((-e2 >>> 0) + q) >>> 0) + (k >>> 0)) >>> 0 | 0;
    e10 = q | 0;
    vr = mulShiftAll(m2, DOUBLE_POW5_INV_SPLIT[q], i, vp, vm, mmShift);
    if (q <= 21) {
      // This should use q <= 22, but I think 21 is also safe. Smaller
      // values may still be safe, but it's more difficult to reason
      // about them.
      //
      // Only one of mp, mv, and mm can be a multiple of 5, if any.
      const mvMod5: number = Number(BigInt.asUintN(32, BigInt.asUintN(64, mv - BigInt.asUintN(64, 5n * div5(mv)))));
      if (mvMod5 === 0) {
        vrIsTrailingZeros = multipleOfPowerOf5(mv, q);
      } else if (acceptBounds) {
        // Same as min(e2 + (~mm & 1), pow5Factor(mm)) >= q
        // <=> e2 + (~mm & 1) >= q && pow5Factor(mm) >= q
        // <=> true && pow5Factor(mm) >= q, since e2 >= q.
        vmIsTrailingZeros = multipleOfPowerOf5(BigInt.asUintN(64, BigInt.asUintN(64, mv - 1n) - BigInt(mmShift)), q);
      } else {
        // Same as min(e2 + 1, pow5Factor(mp)) >= q.
        vp[0] = BigInt.asUintN(64, vp[0] - BigInt(multipleOfPowerOf5(BigInt.asUintN(64, mv + 2n), q)));
      }
    }
  } else {
    // This expression is slightly faster than max(0, log10Pow5(-e2) - 1).
    const q: number = log10Pow5(-e2) - +(-e2 > 1) >>> 0;
    const i: number = ((-e2 >>> 0) - q) >>> 0 | 0;
    const k: number = (pow5bits(i) - DOUBLE_POW5_BITCOUNT) >>> 0 | 0;
    const j: number = (q - (k >>> 0)) >>> 0 | 0;
    e10 = (q + (e2 >>> 0)) >>> 0 | 0;
    vr = mulShiftAll(m2, DOUBLE_POW5_SPLIT[i], j, vp, vm, mmShift);
    if (q <= 1) {
      // {vr,vp,vm} is trailing zeros if {mv,mp,mm} has at least q
      // trailing 0 bits.
      // mv = 4 * m2, so it always has at least two trailing 0 bits.
      vrIsTrailingZeros = true;
      if (acceptBounds) {
        // mm = mv - 1 - mmShift, so it has 1 trailing 0 bit iff
        // mmShift == 1.
        vmIsTrailingZeros = mmShift === 1;
      } else {
        // mp = mv + 2, so it always has at least one trailing 0 bit.
        --vp[0];
      }
    } else if (q < 63) {
      // TODO(ulfjack):Use a tighter bound here.
      // We need to compute min(ntz(mv), pow5Factor(mv) - e2) >= q - 1
      // <=> ntz(mv) >= q - 1 && pow5Factor(mv) - e2 >= q - 1
      // <=> ntz(mv) >= q - 1 (e2 is negative and -e2 >= q)
      // <=> (mv & ((1 << (q - 1)) - 1)) == 0
      // We also need to make sure that the left shift does not
      // overflow.
      vrIsTrailingZeros = multipleOfPowerOf2(mv, (q - 1) >>> 0);
    }
  }
  // Step 4: Find the shortest decimal representation in the interval of
  // legal representations.
  let removed: number = 0;
  let lastRemovedDigit: number = 0;
  let output: bigint = 0n;
  // On average, we remove ~2 digits.
  if (vmIsTrailingZeros || vrIsTrailingZeros) {
    // General case, which happens rarely (~0.7%).
    for (;;) {
      const vpDiv10: bigint = div10(vp[0]);
      const vmDiv10: bigint = div10(vm[0]);
      if (vpDiv10 <= vmDiv10) {
        break;
      }
      const vmMod10: number = Number(BigInt.asUintN(32, BigInt.asUintN(64, vm[0] - BigInt.asUintN(64, 10n * vmDiv10))));
      const vrDiv10: bigint = div10(vr);
      const vrMod10: number = Number(BigInt.asUintN(32, BigInt.asUintN(64, vr - BigInt.asUintN(64, 10n * vrDiv10))));
      vmIsTrailingZeros = (+vmIsTrailingZeros & +(vmMod10 === 0)) !== 0;
      vrIsTrailingZeros = (+vrIsTrailingZeros & +(lastRemovedDigit === 0)) !== 0;
      lastRemovedDigit = vrMod10 & 0xff;
      vr = vrDiv10;
      vp[0] = vpDiv10;
      vm[0] = vmDiv10;
      removed = (removed + 1) >>> 0;
    }
    if (vmIsTrailingZeros) {
      for (;;) {
        const vmDiv10: bigint = div10(vm[0]);
        const vmMod10: number = Number(BigInt.asUintN(32, BigInt.asUintN(64, vm[0] - BigInt.asUintN(64, 10n * vmDiv10))));
        if (vmMod10 !== 0) {
          break;
        }
        const vpDiv10: bigint = div10(vp[0]);
        const vrDiv10: bigint = div10(vr);
        const vrMod10: number = Number(BigInt.asUintN(32, BigInt.asUintN(64, vr - BigInt.asUintN(64, 10n * vrDiv10))));
        vrIsTrailingZeros = (+vrIsTrailingZeros & +(lastRemovedDigit === 0)) !== 0;
        lastRemovedDigit = vrMod10 & 0xff;
        vr = vrDiv10;
        vp[0] = vpDiv10;
        vm[0] = vmDiv10;
        removed = (removed + 1) >>> 0;
      }
    }
    if (vrIsTrailingZeros && lastRemovedDigit === 5 && vr % 2n === 0n) {
      // Round even if the exact number is .....50..0.
      lastRemovedDigit = 4;
    }
    // We need to take vr + 1 if vr is outside bounds or we need to round
    // up.
    output = BigInt.asUintN(64, vr + BigInt(vr === vm[0] && (!acceptBounds || !vmIsTrailingZeros) || lastRemovedDigit >= 5));
  } else {
    // Specialized for the common case (~99.3%). Percentages below are
    // relative to this.
    let roundUp: boolean = false;
    const vpDiv100: bigint = div100(vp[0]);
    const vmDiv100: bigint = div100(vm[0]);
    if (vpDiv100 > vmDiv100) {
      // Optimization:remove two digits at a time(~86.2 %).
      const vrDiv100: bigint = div100(vr);
      const vrMod100: number = Number(BigInt.asUintN(32, BigInt.asUintN(64, vr - BigInt.asUintN(64, 100n * vrDiv100))));
      roundUp = vrMod100 >= 50;
      vr = vrDiv100;
      vp[0] = vpDiv100;
      vm[0] = vmDiv100;
      removed = (removed + 2) >>> 0;
    }
    // Loop iterations below (approximately), without optimization
    // above:
    //
    // 0: 0.03%, 1: 13.8%, 2: 70.6%, 3: 14.0%, 4: 1.40%, 5: 0.14%,
    // 6+: 0.02%
    //
    // Loop iterations below (approximately), with optimization
    // above:
    //
    // 0: 70.6%, 1: 27.8%, 2: 1.40%, 3: 0.14%, 4+: 0.02%
    for (;;) {
      const vpDiv10: bigint = div10(vp[0]);
      const vmDiv10: bigint = div10(vm[0]);
      if (vpDiv10 <= vmDiv10) {
        break;
      }
      const vrDiv10: bigint = div10(vr);
      const vrMod10: number = Number(BigInt.asUintN(32, BigInt.asUintN(64, vr - BigInt.asUintN(64, 10n * vrDiv10))));
      roundUp = vrMod10 >= 5;
      vr = vrDiv10;
      vp[0] = vpDiv10;
      vm[0] = vmDiv10;
      removed = (removed + 1) >>> 0;
    }
    // We need to take vr + 1 if vr is outside bounds or we need to round
    // up.
    output = BigInt.asUintN(64, vr + BigInt(vr === vm[0] || roundUp));
  }
  const exp: number = ((e10 >>> 0) + removed) >>> 0 | 0;
  const fd = new floating_decimal_64();
  fd.exponent = exp;
  fd.mantissa = output;
  return fd;
}

export function to_chars_df(v: floating_decimal_64, olength: number, result: Ptr): number {
  // Step 5: Print the decimal representation.
  let index: number = 0;
  let output: bigint = v.mantissa;
  const exp: number = v.exponent;
  // On entry, mantissa * 10^exp is the result to be output.
  // Caller has already done the - sign if needed.
  //
  // We want to insert the point somewhere depending on the output length
  // and exponent, which might mean adding zeros:
  //
  //            exp  | format
  //            1+   |  ddddddddd000000
  //            0    |  ddddddddd
  //  -1 .. -len+1   |  dddddddd.d to d.ddddddddd
  //  -len ...       |  0.ddddddddd to 0.000dddddd
  let i: number = 0;
  const nexp: number = ((exp >>> 0) + olength) >>> 0 | 0;
  if (nexp <= 0) {
    // -nexp is number of 0s to add after '.'
    // 0.000ddddd
    index = 2 - nexp;
    // won't need more than this many 0s
    memcpy(result, $("0.000000"), 8);
  } else if (exp < 0) {
    // dddd.dddd; leave space at the start and move the '.' in after
    index = 1;
  } else {
    // We can save some code later by pre-filling with zeros. We know that
    // there can be no more than 16 output digits in this form, otherwise
    // we would not choose fixed-point output.
    memset(result, 48 /* '0' */, 16);
  }
  // We prefer 32-bit operations, even on 64-bit platforms. We have at most
  // 17 digits, and uint32 can store 9 digits. If output doesn't fit into
  // uint32, we cut off 8 digits, so the rest will fit into uint32.
  if (output >> 32n !== 0n) {
    // Expensive 64-bit division.
    const q: bigint = div1e8(output);
    let output2: number = Number(BigInt.asUintN(32, BigInt.asUintN(64, output - BigInt.asUintN(64, 100000000n * q))));
    const c: number = output2 % 10000;
    output = q;
    output2 = (output2 / 10000) >>> 0;
    const d: number = output2 % 10000;
    const c0: number = (c % 100 << 1) >>> 0;
    const c1: number = ((c / 100) >>> 0 << 1) >>> 0;
    const d0: number = (d % 100 << 1) >>> 0;
    const d1: number = ((d / 100) >>> 0 << 1) >>> 0;
    memcpy(result.$add(((index + olength) + -i) + -2), DIGIT_TABLE.$add(c0), 2);
    memcpy(result.$add(((index + olength) + -i) + -4), DIGIT_TABLE.$add(c1), 2);
    memcpy(result.$add(((index + olength) + -i) + -6), DIGIT_TABLE.$add(d0), 2);
    memcpy(result.$add(((index + olength) + -i) + -8), DIGIT_TABLE.$add(d1), 2);
    i = (i + 8) >>> 0;
  }
  let output2: number = Number(BigInt.asUintN(32, output));
  while (output2 >= 10000) {
    const c: number = (output2 - (Math.imul(10000, (output2 / 10000) >>> 0) >>> 0)) >>> 0;
    const c0: number = (c % 100 << 1) >>> 0;
    const c1: number = ((c / 100) >>> 0 << 1) >>> 0;
    output2 = (output2 / 10000) >>> 0;
    memcpy(result.$add(((index + olength) + -i) + -2), DIGIT_TABLE.$add(c0), 2);
    memcpy(result.$add(((index + olength) + -i) + -4), DIGIT_TABLE.$add(c1), 2);
    i = (i + 4) >>> 0;
  }
  if (output2 >= 100) {
    const c: number = (output2 % 100 << 1) >>> 0;
    output2 = (output2 / 100) >>> 0;
    memcpy(result.$add(((index + olength) + -i) + -2), DIGIT_TABLE.$add(c), 2);
    i = (i + 2) >>> 0;
  }
  if (output2 >= 10) {
    const c: number = (output2 << 1) >>> 0;
    memcpy(result.$add(((index + olength) + -i) + -2), DIGIT_TABLE.$add(c), 2);
  } else {
    result.$m.i8[result.$o + index] = toInt8((48 /* '0' */ + output2) >>> 0);
  }
  if (index === 1) {
    // nexp is 1..15 here, representing the number of digits before the
    // point. A value of 16 is not possible because we switch to
    // scientific notation when the display exponent reaches 15.
    // gcc only seems to want to optimize memmove for small 2^n
    if (nexp & 8) {
      memmove(result.$add(index + -1), result.$add(index), 8);
      index += 8;
    }
    if (nexp & 4) {
      memmove(result.$add(index + -1), result.$add(index), 4);
      index += 4;
    }
    if (nexp & 2) {
      memmove(result.$add(index + -1), result.$add(index), 2);
      index += 2;
    }
    if (nexp & 1) {
      result.$m.i8[result.$o + (index - 1)] = result.$m.i8[result.$o + index];
    }
    result.$m.i8[result.$o + nexp] = 46 /* '.' */;
    index = (olength + 1) >>> 0 | 0;
  } else if (exp >= 0) {
    // we supplied the trailing zeros earlier, now just set the length.
    index = (olength + (exp >>> 0)) >>> 0 | 0;
  } else {
    index = (olength + (2 - nexp >>> 0)) >>> 0 | 0;
  }
  return index;
}

export function to_chars(v: floating_decimal_64, sign: boolean, result: Ptr): number {
  // Step 5: Print the decimal representation.
  let index: number = 0;
  let output: bigint = v.mantissa;
  let olength: number = decimalLength(output);
  let exp: number = ((((v.exponent >>> 0) + olength) >>> 0) - 1) >>> 0 | 0;
  if (sign) {
    result.$m.i8[result.$o + index++] = 45 /* '-' */;
  }
  // The thresholds for fixed-point output are chosen to match printf
  // defaults. Beware that both the code of to_chars_df and the value of
  // DOUBLE_SHORTEST_DECIMAL_LEN are sensitive to these thresholds.
  if (exp >= -4 && exp < 15) {
    return to_chars_df(v.$clone(), olength, result.$add(index)) + +sign;
  }
  // If v.exponent is exactly 0, we might have reached here via the small
  // integer fast path, in which case v.mantissa might contain trailing
  // (decimal) zeros. For scientific notation we need to move these zeros
  // into the exponent. (For fixed point this doesn't matter, which is why
  // we do this here rather than above.)
  //
  // Since we already calculated the display exponent (exp) above based on
  // the old decimal length, that value does not change here. Instead, we
  // just reduce the display length for each digit removed.
  //
  // If we didn't get here via the fast path, the raw exponent will not
  // usually be 0, and there will be no trailing zeros, so we pay no more
  // than one div10/multiply extra cost. We claw back half of that by
  // checking for divisibility by 2 before dividing by 10.
  if (v.exponent === 0) {
    while ((output & 1n) === 0n) {
      const q: bigint = div10(output);
      const r: number = Number(BigInt.asUintN(32, BigInt.asUintN(64, output - BigInt.asUintN(64, 10n * q))));
      if (r !== 0) {
        break;
      }
      output = q;
      olength = (olength - 1) >>> 0;
    }
  }
  // Print the decimal digits.
  //
  // The following code is equivalent to:
  //
  // for (uint32 i = 0; i < olength - 1; ++i) {
  //   const uint32 c = output % 10; output /= 10;
  //   result[index + olength - i] = (char) ('0' + c);
  // }
  // result[index] = '0' + output % 10;
  let i: number = 0;
  // We prefer 32-bit operations, even on 64-bit platforms. We have at most
  // 17 digits, and uint32 can store 9 digits. If output doesn't fit into
  // uint32, we cut off 8 digits, so the rest will fit into uint32.
  if (output >> 32n !== 0n) {
    // Expensive 64-bit division.
    const q: bigint = div1e8(output);
    let output2: number = Number(BigInt.asUintN(32, BigInt.asUintN(64, output - BigInt.asUintN(64, 100000000n * q))));
    output = q;
    const c: number = output2 % 10000;
    output2 = (output2 / 10000) >>> 0;
    const d: number = output2 % 10000;
    const c0: number = (c % 100 << 1) >>> 0;
    const c1: number = ((c / 100) >>> 0 << 1) >>> 0;
    const d0: number = (d % 100 << 1) >>> 0;
    const d1: number = ((d / 100) >>> 0 << 1) >>> 0;
    memcpy(result.$add(((index + olength) + -i) + -1), DIGIT_TABLE.$add(c0), 2);
    memcpy(result.$add(((index + olength) + -i) + -3), DIGIT_TABLE.$add(c1), 2);
    memcpy(result.$add(((index + olength) + -i) + -5), DIGIT_TABLE.$add(d0), 2);
    memcpy(result.$add(((index + olength) + -i) + -7), DIGIT_TABLE.$add(d1), 2);
    i = (i + 8) >>> 0;
  }
  let output2: number = Number(BigInt.asUintN(32, output));
  while (output2 >= 10000) {
    const c: number = (output2 - (Math.imul(10000, (output2 / 10000) >>> 0) >>> 0)) >>> 0;
    output2 = (output2 / 10000) >>> 0;
    const c0: number = (c % 100 << 1) >>> 0;
    const c1: number = ((c / 100) >>> 0 << 1) >>> 0;
    memcpy(result.$add(((index + olength) + -i) + -1), DIGIT_TABLE.$add(c0), 2);
    memcpy(result.$add(((index + olength) + -i) + -3), DIGIT_TABLE.$add(c1), 2);
    i = (i + 4) >>> 0;
  }
  if (output2 >= 100) {
    const c: number = (output2 % 100 << 1) >>> 0;
    output2 = (output2 / 100) >>> 0;
    memcpy(result.$add(((index + olength) + -i) + -1), DIGIT_TABLE.$add(c), 2);
    i = (i + 2) >>> 0;
  }
  if (output2 >= 10) {
    const c: number = (output2 << 1) >>> 0;
    // We can't use memcpy here: the decimal dot goes between these two
    // digits.
    result.$m.i8[result.$o + (((((index >>> 0) + olength) >>> 0) - i) >>> 0)] = DIGIT_TABLE.$m.i8[DIGIT_TABLE.$o + ((c + 1) >>> 0)];
    result.$m.i8[result.$o + index] = DIGIT_TABLE.$m.i8[DIGIT_TABLE.$o + c];
  } else {
    result.$m.i8[result.$o + index] = toInt8((48 /* '0' */ + output2) >>> 0);
  }
  // Print decimal point if needed.
  if (olength > 1) {
    result.$m.i8[result.$o + (index + 1)] = 46 /* '.' */;
    index = ((index >>> 0) + ((olength + 1) >>> 0)) >>> 0 | 0;
  } else {
    ++index;
  }
  // Print the exponent.
  result.$m.i8[result.$o + index++] = 101 /* 'e' */;
  if (exp < 0) {
    result.$m.i8[result.$o + index++] = 45 /* '-' */;
    exp = -exp;
  } else {
    result.$m.i8[result.$o + index++] = 43 /* '+' */;
  }
  if (exp >= 100) {
    const c: number = exp % 10;
    memcpy(result.$add(index), DIGIT_TABLE.$add(2 * Math.trunc(exp / 10)), 2);
    result.$m.i8[result.$o + (index + 2)] = toInt8(48 /* '0' */ + c);
    index += 3;
  } else {
    memcpy(result.$add(index), DIGIT_TABLE.$add(2 * exp), 2);
    index += 2;
  }
  return index;
}

export function d2d_small_int(ieeeMantissa: bigint, ieeeExponent: number, v: floating_decimal_64): boolean {
  const e2: number = (ieeeExponent | 0) - DOUBLE_BIAS - DOUBLE_MANTISSA_BITS;
  // Avoid using multiple "return false;" here since it tends to provoke the
  // compiler into inlining multiple copies of d2d, which is undesirable.
  if (e2 >= -DOUBLE_MANTISSA_BITS && e2 <= 0) {
    // Since 2^52 <= m2 < 2^53 and 0 <= -e2 <= 52:
    //   1 <= f = m2 / 2^-e2 < 2^53.
    //
    // Test if the lower -e2 bits of the significand are 0, i.e. whether
    // the fraction is 0. We can use ieeeMantissa here, since the implied
    // 1 bit can never be tested by this; the implied 1 can only be part
    // of a fraction if e2 < -DOUBLE_MANTISSA_BITS which we already
    // checked. (e.g. 0.5 gives ieeeMantissa == 0 and e2 == -53)
    const mask: bigint = (1n << BigInt(-e2)) - 1n;
    const fraction: bigint = ieeeMantissa & mask;
    if (fraction === 0n) {
      // f is an integer in the range [1, 2^53).
      // Note: mantissa might contain trailing (decimal) 0's.
      // Note: since 2^53 < 10^16, there is no need to adjust
      // decimalLength().
      const m2: bigint = 4503599627370496n | ieeeMantissa;
      v.mantissa = m2 >> BigInt(-e2 & 63);
      v.exponent = 0;
      return true;
    }
  }
  return false;
}

/**
 * Store the shortest decimal representation of the given double as an
 * UNTERMINATED string in the caller's supplied buffer (which must be at least
 * DOUBLE_SHORTEST_DECIMAL_LEN-1 bytes long).
 *
 * Returns the number of bytes stored.
 */
export function double_to_shortest_decimal_bufn(f: number, result: Ptr): number {
  const size = Math.abs(f);
  if (size >= 1e-4 && size < 1e15) {
    return writeAscii(result, String(f));
  }
  // Step 1: Decode the floating-point number, and unify normalized and
  // subnormal cases.
  const bits: bigint = double_to_bits(f);
  // Decode bits into sign, mantissa, and exponent.
  const ieeeSign: boolean = (bits >> 63n & 1n) !== 0n;
  const ieeeMantissa: bigint = bits & 4503599627370495n;
  const ieeeExponent: number = Number(BigInt.asUintN(32, bits >> 52n & 2047n));
  // Case distinction; exit early for the easy cases.
  if (ieeeExponent === 2047 || ieeeExponent === 0 && ieeeMantissa === 0n) {
    return copy_special_str(result, ieeeSign, ieeeExponent !== 0, ieeeMantissa !== 0n);
  }
  let v = new floating_decimal_64();
  const isSmallInt: boolean = d2d_small_int(ieeeMantissa, ieeeExponent, v);
  if (!isSmallInt) {
    v.$set(d2d(ieeeMantissa, ieeeExponent));
  }
  return to_chars(v.$clone(), ieeeSign, result);
}

/**
 * Store the shortest decimal representation of the given double as a
 * null-terminated string in the caller's supplied buffer (which must be at
 * least DOUBLE_SHORTEST_DECIMAL_LEN bytes long).
 *
 * Returns the string length.
 */
export function double_to_shortest_decimal_buf(f: number, result: Ptr): number {
  const index: number = double_to_shortest_decimal_bufn(f, result);
  // Terminate the string.
  result.$m.i8[result.$o + index] = 0 /* \x0 */;
  return index;
}

/**
 * Return the shortest decimal representation as a null-terminated palloc'd
 * string (outside the backend, uses malloc() instead).
 *
 * Caller is responsible for freeing the result.
 */
export function double_to_shortest_decimal(f: number): Ptr {
  const result: Ptr = palloc(DOUBLE_SHORTEST_DECIMAL_LEN);
  double_to_shortest_decimal_buf(f, result);
  return result;
}
