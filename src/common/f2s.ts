// Ryu floating-point output for single precision.
//
// Portions Copyright (c) 2018-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/common/f2s.c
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
import { DIGIT_TABLE } from './digit_table.inline.ts';
import { copy_special_str, float_to_bits, log10Pow2, log10Pow5, pow5bits } from './ryu_common.inline.ts';
import { FLOAT_SHORTEST_DECIMAL_LEN } from '../include/common/shortest_dec.ts';
import { $, Arr, Layout, Ptr, Struct, elemAt, memcpy, memmove, memset, toInt8 } from '../runtime/c.ts';
import { palloc } from '../runtime/memory.ts';

export const FLOAT_BIAS = 127;
export const FLOAT_MANTISSA_BITS = 23;
export const FLOAT_POW5_INV_BITCOUNT = 59;
export const FLOAT_POW5_BITCOUNT = 61;
export const FLOAT_EXPONENT_BITS = 8;

/** A floating decimal representing m * 10^e. */
export class floating_decimal_32 extends Struct {
  mantissa: number = 0;
  exponent: number = 0;
  $copy(s: any): void { this.mantissa = s.mantissa; this.exponent = s.exponent; }
  $clear(): void { this.mantissa = 0; this.exponent = 0; }
  static at(p: floating_decimal_32, i: number): floating_decimal_32 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["mantissa", 0, "u32", 0], ["exponent", 4, "i32", 0]];
}

// This table is generated (by the upstream) by PrintFloatLookupTable,
// and modified (by us) to add UINT64CONST.
export const FLOAT_POW5_INV_SPLIT: Arr<bigint> = new BigUint64Array([576460752303423489n, 461168601842738791n, 368934881474191033n, 295147905179352826n, 472236648286964522n, 377789318629571618n, 302231454903657294n, 483570327845851670n, 386856262276681336n, 309485009821345069n, 495176015714152110n, 396140812571321688n, 316912650057057351n, 507060240091291761n, 405648192073033409n, 324518553658426727n, 519229685853482763n, 415383748682786211n, 332306998946228969n, 531691198313966350n, 425352958651173080n, 340282366920938464n, 544451787073501542n, 435561429658801234n, 348449143727040987n, 557518629963265579n, 446014903970612463n, 356811923176489971n, 570899077082383953n, 456719261665907162n, 365375409332725730n]);
export const FLOAT_POW5_SPLIT: Arr<bigint> = new BigUint64Array([1152921504606846976n, 1441151880758558720n, 1801439850948198400n, 2251799813685248000n, 1407374883553280000n, 1759218604441600000n, 2199023255552000000n, 1374389534720000000n, 1717986918400000000n, 2147483648000000000n, 1342177280000000000n, 1677721600000000000n, 2097152000000000000n, 1310720000000000000n, 1638400000000000000n, 2048000000000000000n, 1280000000000000000n, 1600000000000000000n, 2000000000000000000n, 1250000000000000000n, 1562500000000000000n, 1953125000000000000n, 1220703125000000000n, 1525878906250000000n, 1907348632812500000n, 1192092895507812500n, 1490116119384765625n, 1862645149230957031n, 1164153218269348144n, 1455191522836685180n, 1818989403545856475n, 2273736754432320594n, 1421085471520200371n, 1776356839400250464n, 2220446049250313080n, 1387778780781445675n, 1734723475976807094n, 2168404344971008868n, 1355252715606880542n, 1694065894508600678n, 2117582368135750847n, 1323488980084844279n, 1654361225106055349n, 2067951531382569187n, 1292469707114105741n, 1615587133892632177n, 2019483917365790221n]);

export function pow5Factor(value: number): number {
  let count: number = 0;
  for (;;) {
    const q: number = (value / 5) >>> 0;
    const r: number = value % 5;
    if (r !== 0) {
      break;
    }
    value = q;
    count = (count + 1) >>> 0;
  }
  return count;
}

/** Returns true if value is divisible by 5^p. */
export function multipleOfPowerOf5(value: number, p: number): boolean {
  return pow5Factor(value) >= p;
}

/** Returns true if value is divisible by 2^p. */
export function multipleOfPowerOf2(value: number, p: number): boolean {
  // return __builtin_ctz(value) >= p;
  return (value & (((1 << p) >>> 0) - 1) >>> 0) >>> 0 === 0;
}

/**
 * It seems to be slightly faster to avoid uint128_t here, although the
 * generated code for uint128_t looks slightly nicer.
 */
export function mulShift(m: number, factor: bigint, shift: number): number {
  // The casts here help MSVC to avoid calls to the __allmul library
  // function.
  const factorLo: number = Number(BigInt.asUintN(32, factor));
  const factorHi: number = Number(BigInt.asUintN(32, factor >> 32n));
  const bits0: bigint = BigInt.asUintN(64, BigInt(m) * BigInt(factorLo));
  const bits1: bigint = BigInt.asUintN(64, BigInt(m) * BigInt(factorHi));
  // RYU_32_BIT_PLATFORM
  const sum: bigint = BigInt.asUintN(64, (bits0 >> 32n) + bits1);
  const shiftedSum: bigint = sum >> BigInt(shift - 32 & 63);
  return Number(BigInt.asUintN(32, shiftedSum));
  // RYU_32_BIT_PLATFORM
}

export function mulPow5InvDivPow2(m: number, q: number, j: number): number {
  return mulShift(m, FLOAT_POW5_INV_SPLIT[q], j);
}

export function mulPow5divPow2(m: number, i: number, j: number): number {
  return mulShift(m, FLOAT_POW5_SPLIT[i], j);
}

export function decimalLength(v: number): number {
  // Function precondition: v is not a 10-digit number.
  // (9 digits are sufficient for round-tripping.)
  if (v >= 100000000) {
    return 9;
  }
  if (v >= 10000000) {
    return 8;
  }
  if (v >= 1000000) {
    return 7;
  }
  if (v >= 100000) {
    return 6;
  }
  if (v >= 10000) {
    return 5;
  }
  if (v >= 1000) {
    return 4;
  }
  if (v >= 100) {
    return 3;
  }
  if (v >= 10) {
    return 2;
  }
  return 1;
}

/** A floating decimal representing m * 10^e. */
export function f2d(ieeeMantissa: number, ieeeExponent: number): floating_decimal_32 {
  let e2: number = 0;
  let m2: number = 0;
  if (ieeeExponent === 0) {
    // We subtract 2 so that the bounds computation has 2 additional bits.
    e2 = -151;
    m2 = ieeeMantissa;
  } else {
    e2 = (((((ieeeExponent - FLOAT_BIAS) >>> 0) - FLOAT_MANTISSA_BITS) >>> 0) - 2) >>> 0 | 0;
    m2 = ((1 << FLOAT_MANTISSA_BITS) >>> 0 | ieeeMantissa) >>> 0;
  }
  const acceptBounds: boolean = false;
  // Step 2: Determine the interval of legal decimal representations.
  const mv: number = Math.imul(4, m2) >>> 0;
  const mp: number = ((Math.imul(4, m2) >>> 0) + 2) >>> 0;
  // Implicit bool -> int conversion. True is 1, false is 0.
  const mmShift: number = +(ieeeMantissa !== 0 || ieeeExponent <= 1);
  const mm: number = ((((Math.imul(4, m2) >>> 0) - 1) >>> 0) - mmShift) >>> 0;
  // Step 3: Convert to a decimal power base using 64-bit arithmetic.
  let vr: number = 0;
  let vp: number = 0;
  let vm: number = 0;
  let e10: number = 0;
  let vmIsTrailingZeros: boolean = false;
  let vrIsTrailingZeros: boolean = false;
  let lastRemovedDigit: number = 0;
  if (e2 >= 0) {
    const q: number = log10Pow2(e2) >>> 0;
    e10 = q | 0;
    const k: number = (((FLOAT_POW5_INV_BITCOUNT + pow5bits(q | 0)) >>> 0) - 1) >>> 0 | 0;
    const i: number = ((((-e2 >>> 0) + q) >>> 0) + (k >>> 0)) >>> 0 | 0;
    vr = mulPow5InvDivPow2(mv, q, i);
    vp = mulPow5InvDivPow2(mp, q, i);
    vm = mulPow5InvDivPow2(mm, q, i);
    if (q !== 0 && (((vp - 1) >>> 0) / 10) >>> 0 <= (vm / 10) >>> 0) {
      // We need to know one removed digit even if we are not going to
      // loop below. We could use q = X - 1 above, except that would
      // require 33 bits for the result, and we've found that 32-bit
      // arithmetic is faster even on 64-bit machines.
      const l: number = (((FLOAT_POW5_INV_BITCOUNT + pow5bits((q - 1) >>> 0 | 0)) >>> 0) - 1) >>> 0 | 0;
      lastRemovedDigit = mulPow5InvDivPow2(mv, (q - 1) >>> 0, ((((((-e2 >>> 0) + q) >>> 0) - 1) >>> 0) + (l >>> 0)) >>> 0 | 0) % 10 & 0xff;
    }
    if (q <= 9) {
      // The largest power of 5 that fits in 24 bits is 5^10, but q <= 9
      // seems to be safe as well.
      //
      // Only one of mp, mv, and mm can be a multiple of 5, if any.
      if (mv % 5 === 0) {
        vrIsTrailingZeros = multipleOfPowerOf5(mv, q);
      } else if (acceptBounds) {
        vmIsTrailingZeros = multipleOfPowerOf5(mm, q);
      } else {
        vp = (vp - +multipleOfPowerOf5(mp, q)) >>> 0;
      }
    }
  } else {
    const q: number = log10Pow5(-e2) >>> 0;
    e10 = (q + (e2 >>> 0)) >>> 0 | 0;
    const i: number = ((-e2 >>> 0) - q) >>> 0 | 0;
    const k: number = (pow5bits(i) - FLOAT_POW5_BITCOUNT) >>> 0 | 0;
    let j: number = (q - (k >>> 0)) >>> 0 | 0;
    vr = mulPow5divPow2(mv, i >>> 0, j);
    vp = mulPow5divPow2(mp, i >>> 0, j);
    vm = mulPow5divPow2(mm, i >>> 0, j);
    if (q !== 0 && (((vp - 1) >>> 0) / 10) >>> 0 <= (vm / 10) >>> 0) {
      j = (((q - 1) >>> 0) - ((pow5bits(i + 1) - FLOAT_POW5_BITCOUNT) >>> 0)) >>> 0 | 0;
      lastRemovedDigit = mulPow5divPow2(mv, i + 1 >>> 0, j) % 10 & 0xff;
    }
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
        vp = (vp - 1) >>> 0;
      }
    } else if (q < 31) {
      // TODO(ulfjack):Use a tighter bound here.
      vrIsTrailingZeros = multipleOfPowerOf2(mv, (q - 1) >>> 0);
    }
  }
  // Step 4: Find the shortest decimal representation in the interval of
  // legal representations.
  let removed: number = 0;
  let output: number = 0;
  if (vmIsTrailingZeros || vrIsTrailingZeros) {
    // General case, which happens rarely (~4.0%).
    while ((vp / 10) >>> 0 > (vm / 10) >>> 0) {
      vmIsTrailingZeros = (+vmIsTrailingZeros & +((vm - (Math.imul((vm / 10) >>> 0, 10) >>> 0)) >>> 0 === 0)) !== 0;
      vrIsTrailingZeros = (+vrIsTrailingZeros & +(lastRemovedDigit === 0)) !== 0;
      lastRemovedDigit = vr % 10 & 0xff;
      vr = (vr / 10) >>> 0;
      vp = (vp / 10) >>> 0;
      vm = (vm / 10) >>> 0;
      removed = (removed + 1) >>> 0;
    }
    if (vmIsTrailingZeros) {
      while (vm % 10 === 0) {
        vrIsTrailingZeros = (+vrIsTrailingZeros & +(lastRemovedDigit === 0)) !== 0;
        lastRemovedDigit = vr % 10 & 0xff;
        vr = (vr / 10) >>> 0;
        vp = (vp / 10) >>> 0;
        vm = (vm / 10) >>> 0;
        removed = (removed + 1) >>> 0;
      }
    }
    if (vrIsTrailingZeros && lastRemovedDigit === 5 && vr % 2 === 0) {
      // Round even if the exact number is .....50..0.
      lastRemovedDigit = 4;
    }
    // We need to take vr + 1 if vr is outside bounds or we need to round
    // up.
    output = (vr + +(vr === vm && (!acceptBounds || !vmIsTrailingZeros) || lastRemovedDigit >= 5)) >>> 0;
  } else {
    // Specialized for the common case (~96.0%). Percentages below are
    // relative to this.
    //
    // Loop iterations below (approximately): 0: 13.6%, 1: 70.7%, 2:
    // 14.1%, 3: 1.39%, 4: 0.14%, 5+: 0.01%
    while ((vp / 10) >>> 0 > (vm / 10) >>> 0) {
      lastRemovedDigit = vr % 10 & 0xff;
      vr = (vr / 10) >>> 0;
      vp = (vp / 10) >>> 0;
      vm = (vm / 10) >>> 0;
      removed = (removed + 1) >>> 0;
    }
    // We need to take vr + 1 if vr is outside bounds or we need to round
    // up.
    output = (vr + +(vr === vm || lastRemovedDigit >= 5)) >>> 0;
  }
  const exp: number = ((e10 >>> 0) + removed) >>> 0 | 0;
  const fd = new floating_decimal_32();
  fd.exponent = exp;
  fd.mantissa = output;
  return fd;
}

export function to_chars_f(v: floating_decimal_32, olength: number, result: Ptr): number {
  // Step 5: Print the decimal representation.
  let index: number = 0;
  let output: number = v.mantissa;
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
    // copy 8 bytes rather than 5 to let compiler optimize
    memcpy(result, $("0.000000"), 8);
  } else if (exp < 0) {
    // dddd.dddd; leave space at the start and move the '.' in after
    index = 1;
  } else {
    // We can save some code later by pre-filling with zeros. We know that
    // there can be no more than 6 output digits in this form, otherwise
    // we would not choose fixed-point output. memset 8 rather than 6
    // bytes to let the compiler optimize it.
    memset(result, 48 /* '0' */, 8);
  }
  while (output >= 10000) {
    const c: number = (output - (Math.imul(10000, (output / 10000) >>> 0) >>> 0)) >>> 0;
    const c0: number = (c % 100 << 1) >>> 0;
    const c1: number = ((c / 100) >>> 0 << 1) >>> 0;
    output = (output / 10000) >>> 0;
    memcpy(result.$add(((index + olength) + -i) + -2), DIGIT_TABLE.$add(c0), 2);
    memcpy(result.$add(((index + olength) + -i) + -4), DIGIT_TABLE.$add(c1), 2);
    i = (i + 4) >>> 0;
  }
  if (output >= 100) {
    const c: number = (output % 100 << 1) >>> 0;
    output = (output / 100) >>> 0;
    memcpy(result.$add(((index + olength) + -i) + -2), DIGIT_TABLE.$add(c), 2);
    i = (i + 2) >>> 0;
  }
  if (output >= 10) {
    const c: number = (output << 1) >>> 0;
    memcpy(result.$add(((index + olength) + -i) + -2), DIGIT_TABLE.$add(c), 2);
  } else {
    result.$m.i8[result.$o + index] = toInt8((48 /* '0' */ + output) >>> 0);
  }
  if (index === 1) {
    // nexp is 1..6 here, representing the number of digits before the
    // point. A value of 7+ is not possible because we switch to
    // scientific notation when the display exponent reaches 6.
    // gcc only seems to want to optimize memmove for small 2^n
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

export function to_chars(v: floating_decimal_32, sign: boolean, result: Ptr): number {
  // Step 5: Print the decimal representation.
  let index: number = 0;
  let output: number = v.mantissa;
  let olength: number = decimalLength(output);
  let exp: number = ((((v.exponent >>> 0) + olength) >>> 0) - 1) >>> 0 | 0;
  if (sign) {
    result.$m.i8[result.$o + index++] = 45 /* '-' */;
  }
  // The thresholds for fixed-point output are chosen to match printf
  // defaults. Beware that both the code of to_chars_f and the value of
  // FLOAT_SHORTEST_DECIMAL_LEN are sensitive to these thresholds.
  if (exp >= -4 && exp < 6) {
    return to_chars_f(v.$clone(), olength, result.$add(index)) + +sign;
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
    while ((output & 1) === 0) {
      const q: number = (output / 10) >>> 0;
      const r: number = (output - (Math.imul(10, q) >>> 0)) >>> 0;
      if (r !== 0) {
        break;
      }
      output = q;
      olength = (olength - 1) >>> 0;
    }
  }
  // Print the decimal digits.
  // The following code is equivalent to:
  //
  // for (uint32 i = 0; i < olength - 1; ++i) {
  //   const uint32 c = output % 10; output /= 10;
  //   result[index + olength - i] = (char) ('0' + c);
  // }
  // result[index] = '0' + output % 10;
  let i: number = 0;
  while (output >= 10000) {
    const c: number = (output - (Math.imul(10000, (output / 10000) >>> 0) >>> 0)) >>> 0;
    const c0: number = (c % 100 << 1) >>> 0;
    const c1: number = ((c / 100) >>> 0 << 1) >>> 0;
    output = (output / 10000) >>> 0;
    memcpy(result.$add(((index + olength) + -i) + -1), DIGIT_TABLE.$add(c0), 2);
    memcpy(result.$add(((index + olength) + -i) + -3), DIGIT_TABLE.$add(c1), 2);
    i = (i + 4) >>> 0;
  }
  if (output >= 100) {
    const c: number = (output % 100 << 1) >>> 0;
    output = (output / 100) >>> 0;
    memcpy(result.$add(((index + olength) + -i) + -1), DIGIT_TABLE.$add(c), 2);
    i = (i + 2) >>> 0;
  }
  if (output >= 10) {
    const c: number = (output << 1) >>> 0;
    // We can't use memcpy here: the decimal dot goes between these two
    // digits.
    result.$m.i8[result.$o + (((((index >>> 0) + olength) >>> 0) - i) >>> 0)] = DIGIT_TABLE.$m.i8[DIGIT_TABLE.$o + ((c + 1) >>> 0)];
    result.$m.i8[result.$o + index] = DIGIT_TABLE.$m.i8[DIGIT_TABLE.$o + c];
  } else {
    result.$m.i8[result.$o + index] = toInt8((48 /* '0' */ + output) >>> 0);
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
  memcpy(result.$add(index), DIGIT_TABLE.$add(2 * exp), 2);
  index += 2;
  return index;
}

export function f2d_small_int(ieeeMantissa: number, ieeeExponent: number, v: floating_decimal_32): boolean {
  const e2: number = (ieeeExponent | 0) - FLOAT_BIAS - FLOAT_MANTISSA_BITS;
  // Avoid using multiple "return false;" here since it tends to provoke the
  // compiler into inlining multiple copies of f2d, which is undesirable.
  if (e2 >= -FLOAT_MANTISSA_BITS && e2 <= 0) {
    // Since 2^23 <= m2 < 2^24 and 0 <= -e2 <= 23:
    //   1 <= f = m2 / 2^-e2 < 2^24.
    //
    // Test if the lower -e2 bits of the significand are 0, i.e. whether
    // the fraction is 0. We can use ieeeMantissa here, since the implied
    // 1 bit can never be tested by this; the implied 1 can only be part
    // of a fraction if e2 < -FLOAT_MANTISSA_BITS which we already
    // checked. (e.g. 0.5 gives ieeeMantissa == 0 and e2 == -24)
    const mask: number = (((1 << -e2) >>> 0) - 1) >>> 0;
    const fraction: number = (ieeeMantissa & mask) >>> 0;
    if (fraction === 0) {
      // f is an integer in the range [1, 2^24).
      // Note: mantissa might contain trailing (decimal) 0's.
      // Note: since 2^24 < 10^9, there is no need to adjust
      // decimalLength().
      const m2: number = ((1 << FLOAT_MANTISSA_BITS) >>> 0 | ieeeMantissa) >>> 0;
      v.mantissa = m2 >>> -e2;
      v.exponent = 0;
      return true;
    }
  }
  return false;
}

/**
 * Store the shortest decimal representation of the given float as an
 * UNTERMINATED string in the caller's supplied buffer (which must be at least
 * FLOAT_SHORTEST_DECIMAL_LEN-1 bytes long).
 *
 * Returns the number of bytes stored.
 */
export function float_to_shortest_decimal_bufn(f: number, result: Ptr): number {
  // Step 1: Decode the floating-point number, and unify normalized and
  // subnormal cases.
  const bits: number = float_to_bits(f);
  // Decode bits into sign, mantissa, and exponent.
  const ieeeSign: boolean = (bits >>> FLOAT_MANTISSA_BITS + FLOAT_EXPONENT_BITS & 1) !== 0;
  const ieeeMantissa: number = bits & 8388607;
  const ieeeExponent: number = bits >>> FLOAT_MANTISSA_BITS & 255;
  // Case distinction; exit early for the easy cases.
  if (ieeeExponent === 255 || ieeeExponent === 0 && ieeeMantissa === 0) {
    return copy_special_str(result, ieeeSign, ieeeExponent !== 0, ieeeMantissa !== 0);
  }
  let v = new floating_decimal_32();
  const isSmallInt: boolean = f2d_small_int(ieeeMantissa, ieeeExponent, v);
  if (!isSmallInt) {
    v.$set(f2d(ieeeMantissa, ieeeExponent));
  }
  return to_chars(v.$clone(), ieeeSign, result);
}

/**
 * Store the shortest decimal representation of the given float as a
 * null-terminated string in the caller's supplied buffer (which must be at
 * least FLOAT_SHORTEST_DECIMAL_LEN bytes long).
 *
 * Returns the string length.
 */
export function float_to_shortest_decimal_buf(f: number, result: Ptr): number {
  const index: number = float_to_shortest_decimal_bufn(f, result);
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
export function float_to_shortest_decimal(f: number): Ptr {
  const result: Ptr = palloc(FLOAT_SHORTEST_DECIMAL_LEN);
  float_to_shortest_decimal_buf(f, result);
  return result;
}
