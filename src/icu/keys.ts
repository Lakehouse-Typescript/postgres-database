// Ported from ICU 76.1 collationkeys.cpp and bocsu.cpp, Copyright (C) 1999 and later: Unicode, Inc.
// and others, Copyright (C) 1999-2015, International Business Machines Corporation. Unicode License v3.
import { COMMON_WEIGHT16, MERGE_SEPARATOR_PRIMARY, NO_CE_PRIMARY, NO_CE_WEIGHT16 } from './collation.ts';
import type { CollationIterator } from './iterator.ts';
import { nfd } from './normalizer.ts';
import {
  ALTERNATE_MASK,
  BACKWARD_SECONDARY,
  CASE_LEVEL,
  PRIMARY,
  QUATERNARY,
  SECONDARY,
  type Settings,
  STRENGTH_SHIFT,
  TERTIARY,
  tertiaryMask,
  UPPER_FIRST,
} from './settings.ts';

/** A growing list of bytes. */
export class Bytes {
  bytes = new Uint8Array(256);
  length = 0;

  push(b: number): void {
    if (this.length === this.bytes.length) {
      const bytes = new Uint8Array(this.length * 2);
      bytes.set(this.bytes);
      this.bytes = bytes;
    }
    this.bytes[this.length++] = b;
  }

  /** Without a low byte of 0. */
  push16(w: number): void {
    this.push(w >> 8);
    if ((w & 0xff) !== 0) this.push(w);
  }

  push16Reversed(w: number): void {
    if ((w & 0xff) !== 0) this.push(w);
    this.push(w >> 8);
  }

  /** Without low bytes of 0. */
  push32(w: number): void {
    this.push(w >>> 24);
    if ((w & 0xffffff) === 0) return;
    this.push(w >> 16);
    if ((w & 0xffff) === 0) return;
    this.push(w >> 8);
    if ((w & 0xff) !== 0) this.push(w);
  }

  /** All but the last byte, which stands for the end of the level. */
  pushLevel(level: Bytes): void {
    this.push(1);
    for (let i = 0; i < level.length - 1; ++i) this.push(level.bytes[i]);
  }
}

const COMMON_BYTE = 5;

/**
 * Up to max common weights become one byte: the more of them, the closer it is to the middle.
 * It is counted from the low end before a lower weight, from the high end before a higher one.
 */
function pushCommon(level: Bytes, count: number, low: number, high: number, max: number, before: boolean): void {
  --count;
  for (; count >= max; count -= max) level.push(low + max - 1);
  level.push(before ? low + count : high - count);
}

const SEC_LOW = COMMON_BYTE;
const SEC_HIGH = SEC_LOW + 0x40;
const SEC_MAX_COUNT = 0x21;

const TER_ONLY_LOW = COMMON_BYTE;
const TER_ONLY_HIGH = TER_ONLY_LOW + 0xc0;
const TER_ONLY_MAX_COUNT = 0x61;

const TER_LOWER_FIRST_LOW = COMMON_BYTE;
const TER_LOWER_FIRST_HIGH = TER_LOWER_FIRST_LOW + 0x40;
const TER_LOWER_FIRST_MAX_COUNT = 0x21;

const TER_UPPER_FIRST_LOW = COMMON_BYTE + 0x80;
const TER_UPPER_FIRST_HIGH = TER_UPPER_FIRST_LOW + 0x40;
const TER_UPPER_FIRST_MAX_COUNT = 0x21;

const QUAT_LOW = 0x1c;
const QUAT_HIGH = QUAT_LOW + 0xe0;
const QUAT_MAX_COUNT = 0x71;
const QUAT_SHIFTED_LIMIT_BYTE = QUAT_LOW - 1;

const PRIMARY_COMPRESSION_LOW_BYTE = 3;
const PRIMARY_COMPRESSION_HIGH_BYTE = 0xff;

const secondaries = new Bytes();
const cases = new Bytes();
const tertiaries = new Bytes();
const quaternaries = new Bytes();

/** Stops after the primary level if that has more than max bytes. */
export function writeSortKey(
  iterator: CollationIterator, compressible: Uint8Array, settings: Settings, out: Bytes, max = Infinity,
): void {
  const { options } = settings;
  const strength = options >> STRENGTH_SHIFT;
  const withSecondaries = strength >= SECONDARY;
  const withCases = (options & CASE_LEVEL) !== 0;
  const withTertiaries = strength >= TERTIARY;
  const withQuaternaries = strength >= QUATERNARY;
  const backward = (options & BACKWARD_SECONDARY) !== 0;
  const upperFirst = (options & UPPER_FIRST) !== 0;
  const variableTop = (options & ALTERNATE_MASK) === 0 ? 0 : (settings.variableTop >>> 0) + 1;
  const tertiaryBits = tertiaryMask(options);
  secondaries.length = cases.length = tertiaries.length = quaternaries.length = 0;

  let previousPrimary = 0; // 0: no compression
  let commonSecondaries = 0;
  let commonCases = 0;
  let commonTertiaries = 0;
  let commonQuaternaries = 0;
  let previousSecondary = 0;
  let segmentStart = 0;

  for (;;) {
    // no need to keep the elements
    iterator.clearIfNoneRemaining();
    let p = iterator.nextCE() >>> 0;
    if (p < variableTop && p > MERGE_SEPARATOR_PRIMARY) {
      // Shift the primary weights of variable elements to the quaternary level.
      if (commonQuaternaries !== 0) {
        pushCommon(quaternaries, commonQuaternaries, QUAT_LOW, QUAT_HIGH, QUAT_MAX_COUNT, true);
        commonQuaternaries = 0;
      }
      do {
        if (withQuaternaries) {
          p = settings.reorder(p);
          if (p >>> 24 >= QUAT_SHIFTED_LIMIT_BYTE) quaternaries.push(QUAT_SHIFTED_LIMIT_BYTE);
          quaternaries.push32(p);
        }
        do p = iterator.nextCE() >>> 0;
        while (p === 0);
      } while (p < variableTop && p > MERGE_SEPARATOR_PRIMARY);
    }
    const lower = iterator.lo[iterator.current] >>> 0;

    if (p > NO_CE_PRIMARY) {
      const isCompressible = compressible[p >>> 24] !== 0;
      p = settings.reorder(p);
      const lead = p >>> 24;
      if (!isCompressible || lead !== previousPrimary >>> 24) {
        if (previousPrimary !== 0) {
          if (p >= previousPrimary) out.push(PRIMARY_COMPRESSION_HIGH_BYTE);
          else if (lead > 2) out.push(PRIMARY_COMPRESSION_LOW_BYTE);
        }
        out.push(lead);
        previousPrimary = isCompressible ? p : 0;
      }
      const second = (p >> 16) & 0xff;
      if (second !== 0) {
        out.push(second);
        const third = (p >> 8) & 0xff;
        if (third !== 0) {
          out.push(third);
          if ((p & 0xff) !== 0) out.push(p);
        }
      }
      if (out.length > max) return;
    }
    if (lower === 0) continue;

    if (withSecondaries) {
      const s = lower >>> 16;
      if (s === 0) {
        // secondary ignorable
      } else if (s === COMMON_WEIGHT16 && (!backward || p !== MERGE_SEPARATOR_PRIMARY)) {
        ++commonSecondaries;
      } else if (!backward) {
        if (commonSecondaries !== 0) {
          pushCommon(secondaries, commonSecondaries, SEC_LOW, SEC_HIGH, SEC_MAX_COUNT, s < COMMON_WEIGHT16);
          commonSecondaries = 0;
        }
        secondaries.push16(s);
      } else {
        if (commonSecondaries !== 0) {
          --commonSecondaries;
          // in reverse order, the level is turned around later
          const remainder = commonSecondaries % SEC_MAX_COUNT;
          secondaries.push(previousSecondary < COMMON_WEIGHT16 ? SEC_LOW + remainder : SEC_HIGH - remainder);
          for (let n = commonSecondaries - remainder; n > 0; n -= SEC_MAX_COUNT) {
            secondaries.push(SEC_LOW + SEC_MAX_COUNT - 1);
          }
          commonSecondaries = 0;
        }
        if (0 < p && p <= MERGE_SEPARATOR_PRIMARY) {
          // segments between merge separators (U+FFFE) keep their order
          secondaries.bytes.subarray(segmentStart, secondaries.length).reverse();
          secondaries.push(p === NO_CE_PRIMARY ? 1 : 2);
          previousSecondary = 0;
          segmentStart = secondaries.length;
        } else {
          secondaries.push16Reversed(s);
          previousSecondary = s;
        }
      }
    }

    // As in the comparison, primary or secondary ignorables have no case weight.
    if (withCases && (strength === PRIMARY ? p !== 0 : lower > 0xffff)) {
      let c = (lower >> 8) & 0xff;
      if ((c & 0xc0) === 0 && c > 1) {
        ++commonCases;
      } else {
        // Nibbles in the upper half of a byte; the end has the byte 1.
        if (!upperFirst) {
          // common 1..13, mixed 14, upper 15; nothing if all are common
          if (commonCases !== 0 && (c > 1 || cases.length !== 0)) {
            let count = commonCases - 1;
            for (; count >= 7; count -= 7) cases.push(7 << 4);
            cases.push((c <= 1 ? 1 + count : 13 - count) << 4);
            commonCases = 0;
          }
          if (c > 1) c = (13 + (c >> 6)) << 4;
        } else {
          // upper 1, mixed 2, common 3..15
          if (commonCases !== 0) {
            let count = commonCases - 1;
            for (; count >= 13; count -= 13) cases.push(3 << 4);
            cases.push((3 + count) << 4);
            commonCases = 0;
          }
          if (c > 1) c = (3 - (c >> 6)) << 4;
        }
        cases.push(c);
      }
    }

    if (withTertiaries) {
      let t = lower & tertiaryBits;
      if (t === COMMON_WEIGHT16) {
        ++commonTertiaries;
      } else {
        let low = TER_ONLY_LOW;
        let high = TER_ONLY_HIGH;
        let max = TER_ONLY_MAX_COUNT;
        let before = t < COMMON_WEIGHT16;
        if ((tertiaryBits & 0x8000) === 0) {
          // no case bits: 06..3F becomes C6..FF
          if (!before) t += 0xc000;
        } else if (!upperFirst) {
          // 06..BF becomes 46..FF
          low = TER_LOWER_FIRST_LOW;
          high = TER_LOWER_FIRST_HIGH;
          max = TER_LOWER_FIRST_MAX_COUNT;
          if (!before) t += 0x4000;
        } else {
          // Separators stay, lower case gets 82..FF, mixed 42..7F, upper 02..3F, and elements
          // with only a tertiary weight get C6..FF.
          low = TER_UPPER_FIRST_LOW;
          high = TER_UPPER_FIRST_HIGH;
          max = TER_UPPER_FIRST_MAX_COUNT;
          if (t <= NO_CE_WEIGHT16) {
            // the end
          } else if (lower > 0xffff) {
            t ^= 0xc000;
            if (t < TER_UPPER_FIRST_HIGH << 8) t -= 0x4000;
          } else {
            t += 0x4000;
          }
          before = t < TER_UPPER_FIRST_LOW << 8;
        }
        if (commonTertiaries !== 0) {
          pushCommon(tertiaries, commonTertiaries, low, high, max, before);
          commonTertiaries = 0;
        }
        tertiaries.push16(t);
      }
    }

    if (withQuaternaries) {
      let q = lower & 0xffff;
      if ((q & 0xc0) === 0 && q > NO_CE_WEIGHT16) {
        ++commonQuaternaries;
      } else if (q === NO_CE_WEIGHT16 && (options & ALTERNATE_MASK) === 0 && quaternaries.length === 0) {
        // nothing to write if there are only common weights
        quaternaries.push(1);
      } else {
        q = q === NO_CE_WEIGHT16 ? 1 : 0xfc + ((q >> 6) & 3);
        if (commonQuaternaries !== 0) {
          pushCommon(quaternaries, commonQuaternaries, QUAT_LOW, QUAT_HIGH, QUAT_MAX_COUNT, q < QUAT_LOW);
          commonQuaternaries = 0;
        }
        quaternaries.push(q);
      }
    }

    if (lower >>> 24 === 1) break; // the end
  }

  if (withSecondaries) out.pushLevel(secondaries);
  if (withCases) {
    out.push(1);
    // two nibbles in each byte
    for (let i = 0; i < cases.length - 1; i += 2) {
      out.push(i + 1 < cases.length - 1 ? cases.bytes[i] | (cases.bytes[i + 1] >> 4) : cases.bytes[i]);
    }
  }
  if (withTertiaries) out.pushLevel(tertiaries);
  if (withQuaternaries) out.pushLevel(quaternaries);
}

// ---- identical level: differences of code points in 1 to 4 bytes ----

const SLOPE_MIN = 3;
const SLOPE_MAX = 0xff;
const SLOPE_MIDDLE = 0x81;
const SLOPE_TAIL_COUNT = SLOPE_MAX - SLOPE_MIN + 1;
const SLOPE_SINGLE = 80;
const SLOPE_LEAD_2 = 42;
const SLOPE_LEAD_3 = 3;
const SLOPE_REACH_POS_2 = SLOPE_LEAD_2 * SLOPE_TAIL_COUNT + (SLOPE_LEAD_2 - 1);
const SLOPE_REACH_POS_3 =
  SLOPE_LEAD_3 * SLOPE_TAIL_COUNT * SLOPE_TAIL_COUNT + (SLOPE_LEAD_3 - 1) * SLOPE_TAIL_COUNT + (SLOPE_TAIL_COUNT - 1);
const SLOPE_START_POS_2 = SLOPE_MIDDLE + SLOPE_SINGLE + 1;
const SLOPE_START_POS_3 = SLOPE_START_POS_2 + SLOPE_LEAD_2;
const SLOPE_START_NEG_2 = SLOPE_MIDDLE - SLOPE_SINGLE;
const SLOPE_START_NEG_3 = SLOPE_START_NEG_2 - SLOPE_LEAD_2;

function writeDifference(diff: number, out: Bytes): void {
  if (Math.abs(diff) <= SLOPE_SINGLE) {
    out.push(SLOPE_MIDDLE + diff);
    return;
  }
  let lead: number;
  let tails: number;
  if (diff > 0) {
    tails = diff <= SLOPE_REACH_POS_2 ? 1 : diff <= SLOPE_REACH_POS_3 ? 2 : 3;
    lead = tails === 1 ? SLOPE_START_POS_2 : tails === 2 ? SLOPE_START_POS_3 : SLOPE_MAX;
  } else {
    tails = diff >= -SLOPE_REACH_POS_2 - 1 ? 1 : diff >= -SLOPE_REACH_POS_3 - 1 ? 2 : 3;
    lead = tails === 1 ? SLOPE_START_NEG_2 : tails === 2 ? SLOPE_START_NEG_3 : SLOPE_MIN;
  }
  const tail = [];
  for (let i = 0; i < tails; ++i) {
    const quotient = Math.floor(diff / SLOPE_TAIL_COUNT);
    tail.push(SLOPE_MIN + diff - quotient * SLOPE_TAIL_COUNT);
    diff = quotient;
  }
  out.push(tails === 3 ? lead : lead + diff);
  while (tail.length > 0) out.push(tail.pop());
}

/** Differences to the middle of a block near the previous character. */
export function writeIdenticalLevel(s: string, out: Bytes): void {
  out.push(1);
  let previous = 0;
  for (const character of nfd(s)) {
    previous = previous < 0x4e00 || previous >= 0xa000 ? (previous & ~0x7f) + SLOPE_SINGLE : 0x9fff - SLOPE_REACH_POS_2;
    const c = character.codePointAt(0);
    if (c === 0xfffe) {
      out.push(2); // merge separator
      previous = 0;
    } else {
      writeDifference(c - previous, out);
      previous = c;
    }
  }
}
