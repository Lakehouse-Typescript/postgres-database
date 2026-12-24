import { Ptr } from '../../runtime/c.ts';

/** Some handy functions for Unicode-specific tests. */
export function is_valid_unicode_codepoint(c: number): boolean {
  return c > 0 && c <= 0x10ffff;
}

export function is_utf16_surrogate_first(c: number): boolean {
  return c >= 0xd800 && c <= 0xdbff;
}

export function is_utf16_surrogate_second(c: number): boolean {
  return c >= 0xdc00 && c <= 0xdfff;
}

export function surrogate_pair_to_codepoint(first: number, second: number): number {
  return ((first & 0x3ff) << 10) + 0x10000 + (second & 0x3ff) >>> 0;
}

/**
 * Convert a UTF-8 character to a Unicode code point.
 * This is a one-character version of pg_utf2wchar_with_len.
 *
 * No error checks here, c must point to a long-enough string.
 */
export function utf8_to_unicode(c: Ptr): number {
  if ((c.$m.u8[c.$o] & 0x80) === 0) {
    return c.$m.u8[c.$o];
  } else if ((c.$m.u8[c.$o] & 0xe0) === 0xc0) {
    return ((c.$m.u8[c.$o] & 0x1f) << 6 | c.$m.u8[c.$o + 1] & 0x3f) >>> 0;
  } else if ((c.$m.u8[c.$o] & 0xf0) === 0xe0) {
    return ((c.$m.u8[c.$o] & 0xf) << 12 | (c.$m.u8[c.$o + 1] & 0x3f) << 6 | c.$m.u8[c.$o + 2] & 0x3f) >>> 0;
  } else if ((c.$m.u8[c.$o] & 0xf8) === 0xf0) {
    return ((c.$m.u8[c.$o] & 0x7) << 18 | (c.$m.u8[c.$o + 1] & 0x3f) << 12 | (c.$m.u8[c.$o + 2] & 0x3f) << 6 | c.$m.u8[c.$o + 3] & 0x3f) >>> 0;
  } else {
    return 0xffffffff;
  }
}

/**
 * Map a Unicode code point to UTF-8.  utf8string must have at least
 * unicode_utf8len(c) bytes available.
 */
export function unicode_to_utf8(c: number, utf8string: Ptr): Ptr {
  if (c <= 0x7f) {
    utf8string.$m.u8[utf8string.$o] = c & 0xff;
  } else if (c <= 0x7ff) {
    utf8string.$m.u8[utf8string.$o] = (0xc0 | c >>> 6 & 0x1f) >>> 0 & 0xff;
    utf8string.$m.u8[utf8string.$o + 1] = (0x80 | c & 0x3f) >>> 0 & 0xff;
  } else if (c <= 0xffff) {
    utf8string.$m.u8[utf8string.$o] = (0xe0 | c >>> 12 & 0xf) >>> 0 & 0xff;
    utf8string.$m.u8[utf8string.$o + 1] = (0x80 | c >>> 6 & 0x3f) >>> 0 & 0xff;
    utf8string.$m.u8[utf8string.$o + 2] = (0x80 | c & 0x3f) >>> 0 & 0xff;
  } else {
    utf8string.$m.u8[utf8string.$o] = (0xf0 | c >>> 18 & 0x7) >>> 0 & 0xff;
    utf8string.$m.u8[utf8string.$o + 1] = (0x80 | c >>> 12 & 0x3f) >>> 0 & 0xff;
    utf8string.$m.u8[utf8string.$o + 2] = (0x80 | c >>> 6 & 0x3f) >>> 0 & 0xff;
    utf8string.$m.u8[utf8string.$o + 3] = (0x80 | c & 0x3f) >>> 0 & 0xff;
  }
  return utf8string;
}

/** Number of bytes needed to represent the given char in UTF8. */
export function unicode_utf8len(c: number): number {
  if (c <= 0x7f) {
    return 1;
  } else if (c <= 0x7ff) {
    return 2;
  } else if (c <= 0xffff) {
    return 3;
  } else {
    return 4;
  }
}
