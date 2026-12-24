// base64.c
//   Encoding and decoding routines for base64 without whitespace.
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/common/base64.c
import { Mem, Ptr, byteArray, charArray, memOf, memset, offOf, ptrTo, toInt8 } from '../runtime/c.ts';

// BASE64
export const _base64: Ptr = charArray("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", 65);
export const b64lookup: Ptr = byteArray([-1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 62, -1, -1, -1, 63, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, -1, -1, -1, -1, -1, -1, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, -1, -1, -1, -1, -1, -1, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, -1, -1, -1, -1, -1], 128);

/**
 * pg_b64_encode
 *
 * Encode the 'src' byte array into base64.  Returns the length of the encoded
 * string, and -1 in the event of an error with the result buffer zeroed for
 * safety.
 */
export function pg_b64_encode(src: Ptr, len: number, dst: Ptr, dstlen: number): number {
  let p$: Mem = null, p = 0;
  let s$: Mem = null, s = 0;
  let end: Ptr = null;
  let pos: number = 0;
  let buf: number = 0;
  error: {
    end = src.$add(len);
    pos = 2;
    buf = 0;
    s$ = memOf(src), s = offOf(src);
    p$ = memOf(dst), p = offOf(dst);
    while (s < end.$o) {
      buf = (buf | s$.u8[s] << (pos << 3) >>> 0) >>> 0;
      pos--;
      s++;
      // write it out
      if (pos < 0) {
        // Leave if there is an overflow in the area allocated for the
        // encoded string.
        if (p - dst.$o + 4 > dstlen) {
          break error;
        }
        p$.i8[p++] = _base64.$m.i8[_base64.$o + (buf >>> 18 & 0x3f)];
        p$.i8[p++] = _base64.$m.i8[_base64.$o + (buf >>> 12 & 0x3f)];
        p$.i8[p++] = _base64.$m.i8[_base64.$o + (buf >>> 6 & 0x3f)];
        p$.i8[p++] = _base64.$m.i8[_base64.$o + (buf & 0x3f)];
        pos = 2;
        buf = 0;
      }
    }
    if (pos !== 2) {
      // Leave if there is an overflow in the area allocated for the encoded
      // string.
      if (p - dst.$o + 4 > dstlen) {
        break error;
      }
      p$.i8[p++] = _base64.$m.i8[_base64.$o + (buf >>> 18 & 0x3f)];
      p$.i8[p++] = _base64.$m.i8[_base64.$o + (buf >>> 12 & 0x3f)];
      p$.i8[p++] = toInt8(pos === 0 ? _base64.$m.i8[_base64.$o + (buf >>> 6 & 0x3f)] : 61 /* '=' */);
      p$.i8[p++] = 61 /* '=' */;
    }
    return p - dst.$o | 0;
  }
  memset(dst, 0, dstlen);
  return -1;
}

/**
 * pg_b64_decode
 *
 * Decode the given base64 string.  Returns the length of the decoded
 * string on success, and -1 in the event of an error with the result
 * buffer zeroed for safety.
 */
export function pg_b64_decode(src: Ptr, len: number, dst: Ptr, dstlen: number): number {
  let srcend: Ptr = null;
  let s$: Mem = null, s = 0;
  let p$: Mem = null, p = 0;
  let c: number = 0;
  let b: number = 0;
  let buf: number = 0;
  let pos: number = 0;
  let end: number = 0;
  error: {
    srcend = src.$add(len);
    s$ = memOf(src), s = offOf(src);
    p$ = memOf(dst), p = offOf(dst);
    b = 0;
    buf = 0;
    pos = 0;
    end = 0;
    while (s < srcend.$o) {
      c = s$.i8[s++];
      // Leave if a whitespace is found
      if (c === 32 /* ' ' */ || c === 9 /* \x9 */ || c === 10 /* \xa */ || c === 13 /* \xd */) {
        break error;
      }
      if (c === 61 /* '=' */) {
        // end sequence
        if (end === 0) {
          if (pos === 2) {
            end = 1;
          } else if (pos === 3) {
            end = 2;
          } else {
            // Unexpected "=" character found while decoding base64
            // sequence.
            break error;
          }
        }
        b = 0;
      } else {
        b = -1;
        if (c > 0 && c < 127) {
          b = b64lookup.$m.i8[b64lookup.$o + (c & 0xff)];
        }
        if (b < 0) {
          // invalid symbol found
          break error;
        }
      }
      // add it to buffer
      buf = (((buf << 6) >>> 0) + (b >>> 0)) >>> 0;
      pos++;
      if (pos === 4) {
        // Leave if there is an overflow in the area allocated for the
        // decoded string.
        if (p - dst.$o + 1 > dstlen) {
          break error;
        }
        p$.u8[p++] = (buf >>> 16 & 255) & 0xff;
        if (end === 0 || end > 1) {
          // overflow check
          if (p - dst.$o + 1 > dstlen) {
            break error;
          }
          p$.u8[p++] = (buf >>> 8 & 255) & 0xff;
        }
        if (end === 0 || end > 2) {
          // overflow check
          if (p - dst.$o + 1 > dstlen) {
            break error;
          }
          p$.u8[p++] = (buf & 255) & 0xff;
        }
        buf = 0;
        pos = 0;
      }
    }
    if (pos !== 0) {
      // base64 end sequence is invalid.  Input data is missing padding, is
      // truncated or is otherwise corrupted.
      break error;
    }
    return p - dst.$o | 0;
  }
  memset(dst, 0, dstlen);
  return -1;
}

/**
 * pg_b64_enc_len
 *
 * Returns to caller the length of the string if it were encoded with
 * base64 based on the length provided by caller.  This is useful to
 * estimate how large a buffer allocation needs to be done before doing
 * the actual encoding.
 */
export function pg_b64_enc_len(srclen: number): number {
  // 3 bytes will be converted to 4
  return Math.trunc((srclen + 2) / 3) * 4;
}

/**
 * pg_b64_dec_len
 *
 * Returns to caller the length of the string if it were to be decoded
 * with base64, based on the length given by caller.  This is useful to
 * estimate how large a buffer allocation needs to be done before doing
 * the actual decoding.
 */
export function pg_b64_dec_len(srclen: number): number {
  return srclen * 3 >> 2;
}
