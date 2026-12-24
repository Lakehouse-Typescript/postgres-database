// Ported from ICU 76.1 collationweights.cpp, Copyright (C) 1999-2015, International Business Machines
// Corporation and others, Copyright (C) 2016 and later: Unicode, Inc. and others. Unicode License v3.

interface Range {
  start: number;
  end: number;
  /** Bytes per weight. */
  length: number;
  count: number;
}

const weightLength = (weight: number): number =>
  (weight & 0xffffff) === 0 ? 1 : (weight & 0xffff) === 0 ? 2 : (weight & 0xff) === 0 ? 3 : 4;

// Byte number i is 1..4 from the left. Weights are unsigned.
const getByte = (weight: number, i: number): number => (weight >>> (32 - 8 * i)) & 0xff;

const setByte = (weight: number, i: number, byte: number): number =>
  ((weight & ~(0xff << (32 - 8 * i))) | (byte << (32 - 8 * i))) >>> 0;

const truncate = (weight: number, length: number): number => (weight & (0xffffffff << (32 - 8 * length))) >>> 0;

/** Like setByte for the last byte, with nothing after it. */
const setTrail = (weight: number, length: number, byte: number): number => truncate(setByte(weight, length, byte), length);

const unit = (length: number): number => 2 ** (32 - 8 * length);

/** Finds short weights between two others. */
export class Weights {
  private middleLength = 0;
  private min = [0, 0, 0, 0, 0];
  private max = [0, 0, 0, 0, 0];
  private ranges: Range[] = [];
  private index = 0;

  initForPrimary(compressible: boolean): void {
    this.middleLength = 1;
    this.min = [0, 3, compressible ? 4 : 2, 2, 2];
    this.max = [0, 0xff, compressible ? 0xfe : 0xff, 0xff, 0xff];
  }

  initForSecondary(): void {
    this.middleLength = 3;
    this.min = [0, 0, 0, 2, 2];
    this.max = [0, 0, 0, 0xff, 0xff];
  }

  /** Six bits per byte. */
  initForTertiary(): void {
    this.middleLength = 3;
    this.min = [0, 0, 0, 2, 2];
    this.max = [0, 0, 0, 0x3f, 0x3f];
  }

  /** Prepares n weights greater than lower and less than upper; false if there is not enough room. */
  alloc(lower: number, upper: number, n: number): boolean {
    if (!this.findRanges(lower, upper)) return false;
    const { ranges } = this;
    for (;;) {
      const minLength = ranges[0].length;
      if (this.allocShort(n, minLength)) break;
      if (minLength === 4) return false;
      if (this.allocMinLength(n, minLength)) break;
      for (const range of ranges) {
        if (range.length !== minLength) break;
        this.lengthen(range);
      }
    }
    this.index = 0;
    return true;
  }

  next(): number {
    const range = this.ranges[this.index];
    const weight = range.start;
    if (--range.count === 0) ++this.index;
    else range.start = this.increment(weight, range.length);
    return weight;
  }

  private countBytes(i: number): number {
    return this.max[i] - this.min[i] + 1;
  }

  private increment(weight: number, length: number): number {
    for (;;) {
      const byte = getByte(weight, length);
      if (byte < this.max[length]) return setByte(weight, length, byte + 1);
      weight = setByte(weight, length, this.min[length]);
      --length;
    }
  }

  private add(weight: number, length: number, offset: number): number {
    for (;;) {
      offset += getByte(weight, length);
      if (offset <= this.max[length]) return setByte(weight, length, offset);
      offset -= this.min[length];
      weight = setByte(weight, length, this.min[length] + (offset % this.countBytes(length)));
      offset = Math.floor(offset / this.countBytes(length));
      --length;
    }
  }

  private lengthen(range: Range): void {
    const length = ++range.length;
    range.start = setTrail(range.start, length, this.min[length]);
    range.end = setTrail(range.end, length, this.max[length]);
    range.count *= this.countBytes(length);
  }

  private findRanges(lowerLimit: number, upperLimit: number): boolean {
    const { min, max, middleLength } = this;
    const lowerLength = weightLength(lowerLimit);
    const upperLength = weightLength(upperLimit);
    if (lowerLimit >= upperLimit) return false;
    if (lowerLength < upperLength && lowerLimit === truncate(upperLimit, lowerLength)) return false;

    // Up to seven ranges: longer weights after the lower limit, the middle, longer ones before the upper limit.
    const empty = (): Range => ({ start: 0, end: 0, length: 0, count: 0 });
    const lower = [empty(), empty(), empty(), empty(), empty()];
    const upper = [empty(), empty(), empty(), empty(), empty()];
    const middle = empty();

    let weight = lowerLimit;
    for (let length = lowerLength; length > middleLength; --length) {
      const trail = getByte(weight, length);
      if (trail < max[length]) {
        lower[length] = {
          start: weight + unit(length),
          end: setTrail(weight, length, max[length]),
          length,
          count: max[length] - trail,
        };
      }
      weight = truncate(weight, length - 1);
    }
    middle.start = weight < 0xff000000 ? weight + unit(middleLength) : 0xffffffff;

    weight = upperLimit;
    for (let length = upperLength; length > middleLength; --length) {
      const trail = getByte(weight, length);
      if (trail > min[length]) {
        upper[length] = {
          start: setTrail(weight, length, min[length]),
          end: weight - unit(length),
          length,
          count: trail - min[length],
        };
      }
      weight = truncate(weight, length - 1);
    }
    middle.end = (weight - unit(middleLength)) >>> 0;

    middle.length = middleLength;
    if (middle.end >= middle.start) {
      middle.count = ((middle.end - middle.start) >>> (32 - 8 * middleLength)) + 1;
    } else {
      // no middle range, the others may overlap
      for (let length = 4; length > middleLength; --length) {
        const low = lower[length];
        const high = upper[length];
        if (low.count <= 0 || high.count <= 0) continue;
        if (low.end > high.start) {
          low.end = high.end;
          low.count = getByte(low.end, length) - getByte(low.start, length) + 1;
        } else if (low.end < high.start && this.increment(low.end, length) === high.start) {
          low.end = high.end;
          low.count += high.count;
        } else {
          continue;
        }
        // there is no room for shorter ones
        high.count = 0;
        while (--length > middleLength) lower[length].count = upper[length].count = 0;
        break;
      }
    }

    this.ranges.length = 0;
    if (middle.count > 0) this.ranges.push(middle);
    for (let length = middleLength + 1; length <= 4; ++length) {
      if (upper[length].count > 0) this.ranges.push(upper[length]);
      if (lower[length].count > 0) this.ranges.push(lower[length]);
    }
    return this.ranges.length > 0;
  }

  /** Are there enough weights with the least number of bytes, or one more? */
  private allocShort(n: number, minLength: number): boolean {
    const { ranges } = this;
    for (let i = 0; i < ranges.length && ranges[i].length <= minLength + 1; ++i) {
      if (n <= ranges[i].count) {
        // take all of the shortest ones
        if (ranges[i].length > minLength) ranges[i].count = n;
        ranges.length = i + 1;
        ranges.sort((a, b) => a.start - b.start);
        return true;
      }
      n -= ranges[i].count;
    }
    return false;
  }

  /** Splits the weights with the least number of bytes and makes the second part longer. */
  private allocMinLength(n: number, minLength: number): boolean {
    const { ranges } = this;
    const shortest = ranges.filter((range) => range.length === minLength);
    const count = shortest.reduce((sum, range) => sum + range.count, 0);
    const nextCount = this.countBytes(minLength + 1);
    if (n > count * nextCount) return false;
    const start = Math.min(...shortest.map((range) => range.start));
    const end = Math.max(...shortest.map((range) => range.end));

    // count1 + count2 * nextCount >= n
    let count2 = Math.trunc((n - count) / (nextCount - 1));
    let count1 = count - count2;
    if (count2 === 0 || count1 + count2 * nextCount < n) {
      ++count2;
      --count1;
    }
    ranges.length = 0;
    if (count1 === 0) {
      ranges.push({ start, end, length: minLength, count });
    } else {
      const middle = this.add(start, minLength, count1 - 1);
      ranges.push({ start, end: middle, length: minLength, count: count1 });
      ranges.push({ start: this.increment(middle, minLength), end, length: minLength, count: count2 });
    }
    this.lengthen(ranges[ranges.length - 1]);
    return true;
  }
}
