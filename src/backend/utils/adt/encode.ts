// encode.c
//   Various data encoding/decoding things.
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/encode.c
import { text_to_cstring } from './varlena.ts';
import { errcode, errhint, errmsg } from '../error/elog.ts';
import { pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { pg_mblen_range } from '../mb/mbutils.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { MaxAllocSize } from '../../../include/utils/memutils.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Datum, Layout, Mem, Ptr, Struct, byteArray, byteBox, charArray, elemAt, memOf, memcpy, offOf, ptrTo, structArray, toInt8 } from '../../../runtime/c.ts';
import { DatumGetPointer, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { palloc } from '../../../runtime/memory.ts';
import { readHex, writeHex } from '../../../runtime/text.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Node } from '../../../include/nodes/nodes.ts';

/**
 * Encoding conversion API.
 * encode_len() and decode_len() compute the amount of space needed, while
 * encode() and decode() perform the actual conversions.  It is okay for
 * the _len functions to return an overestimate, but not an underestimate.
 * (Having said that, large overestimates could cause unnecessary errors,
 * so it's better to get it right.)  The conversion routines write to the
 * buffer at *res and return the true length of their output.
 */
export class pg_encoding extends Struct {
  encode_len: (a0: Ptr, a1: number) => bigint = null;
  decode_len: (a0: Ptr, a1: number) => bigint = null;
  encode: (a0: Ptr, a1: number, a2: Ptr) => bigint = null;
  decode: (a0: Ptr, a1: number, a2: Ptr) => bigint = null;
  $copy(s: any): void { this.encode_len = s.encode_len; this.decode_len = s.decode_len; this.encode = s.encode; this.decode = s.decode; }
  $clear(): void { this.encode_len = null; this.decode_len = null; this.encode = null; this.decode = null; }
  static at(p: pg_encoding, i: number): pg_encoding { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["encode_len", 0, "ptr", 0], ["decode_len", 8, "ptr", 0], ["encode", 16, "ptr", 0], ["decode", 24, "ptr", 0]];
}

export class Anon_encode_c_979 extends Struct {
  name: Ptr = null;
  enc: pg_encoding = new pg_encoding();
  $copy(s: any): void { this.name = s.name; this.enc.$set(s.enc); }
  $clear(): void { this.name = null; this.enc.$zero(); }
  static at(p: Anon_encode_c_979, i: number): Anon_encode_c_979 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["name", 0, "ptr", 0], ["enc", 8, "obj", 0, () => pg_encoding]];
}

/** For error reports. */
const $c = 'encode.c';

// Encoding conversion API.
// encode_len() and decode_len() compute the amount of space needed, while
// encode() and decode() perform the actual conversions.  It is okay for
// the _len functions to return an overestimate, but not an underestimate.
// (Having said that, large overestimates could cause unnecessary errors,
// so it's better to get it right.)  The conversion routines write to the
// buffer at *res and return the true length of their output.

/** SQL functions. */
export function binary_encode(fcinfo: FunctionCallInfoBaseData): Datum {
  const data: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const name: Datum = fcinfo.args[1].value;
  let result: Ptr = null;
  let namebuf: Ptr = null;
  let dataptr: Ptr = null;
  let datalen: number = 0;
  let resultlen: bigint = 0n;
  let res: bigint = 0n;
  let enc: pg_encoding = null;
  namebuf = text_to_cstring(DatumGetPointer(name));
  enc = pg_find_encoding(namebuf);
  if (enc === null) {
    throw ereport(21, $c, 65, 'binary_encode')(errcode(50856066), errmsg("unrecognized encoding: \"%s\"", namebuf), errhint("Valid encodings are \"%s\", \"%s\", \"%s\", \"%s\", and \"%s\".", "base32hex", "base64", "base64url", "escape", "hex"));
  }
  dataptr = VARDATA_ANY(data);
  datalen = VARSIZE_ANY_EXHDR(data);
  resultlen = enc.encode_len(dataptr, datalen);
  // resultlen possibly overflows uint32, therefore on 32-bit machines it's
  // unsafe to rely on palloc's internal check.
  if (resultlen > 1073741819n) {
    throw ereport(21, $c, 81, 'binary_encode')(errcode(261), errmsg("result of encoding conversion is too large"));
  }
  result = palloc(Number(BigInt.asUintN(64, 4n + resultlen)));
  res = enc.encode(dataptr, datalen, VARDATA(result));
  // Make this FATAL 'cause we've trodden on memory ...
  if (res > resultlen) {
    throw elog(22, $c, 91, 'binary_encode')("overflow - encode estimate too small");
  }
  SET_VARSIZE(result, Number(BigInt.asUintN(64, 4n + res)));
  return result ?? 0;
}

export function binary_decode(fcinfo: FunctionCallInfoBaseData): Datum {
  const data: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const name: Datum = fcinfo.args[1].value;
  let result: Ptr = null;
  let namebuf: Ptr = null;
  let dataptr: Ptr = null;
  let datalen: number = 0;
  let resultlen: bigint = 0n;
  let res: bigint = 0n;
  let enc: pg_encoding = null;
  namebuf = text_to_cstring(DatumGetPointer(name));
  enc = pg_find_encoding(namebuf);
  if (enc === null) {
    throw ereport(21, $c, 115, 'binary_decode')(errcode(50856066), errmsg("unrecognized encoding: \"%s\"", namebuf), errhint("Valid encodings are \"%s\", \"%s\", \"%s\", \"%s\", and \"%s\".", "base32hex", "base64", "base64url", "escape", "hex"));
  }
  dataptr = VARDATA_ANY(data);
  datalen = VARSIZE_ANY_EXHDR(data);
  resultlen = enc.decode_len(dataptr, datalen);
  // resultlen possibly overflows uint32, therefore on 32-bit machines it's
  // unsafe to rely on palloc's internal check.
  if (resultlen > 1073741819n) {
    throw ereport(21, $c, 131, 'binary_decode')(errcode(261), errmsg("result of decoding conversion is too large"));
  }
  result = palloc(Number(BigInt.asUintN(64, 4n + resultlen)));
  res = enc.decode(dataptr, datalen, VARDATA(result));
  // Make this FATAL 'cause we've trodden on memory ...
  if (res > resultlen) {
    throw elog(22, $c, 141, 'binary_decode')("overflow - decode estimate too small");
  }
  SET_VARSIZE(result, Number(BigInt.asUintN(64, 4n + res)));
  return result ?? 0;
}

// HEX
// The hex expansion of each possible byte value (two chars per value).
export const hextbl: Ptr = charArray("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f606162636465666768696a6b6c6d6e6f707172737475767778797a7b7c7d7e7f808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9fa0a1a2a3a4a5a6a7a8a9aaabacadaeafb0b1b2b3b4b5b6b7b8b9babbbcbdbebfc0c1c2c3c4c5c6c7c8c9cacbcccdcecfd0d1d2d3d4d5d6d7d8d9dadbdcdddedfe0e1e2e3e4e5e6e7e8e9eaebecedeeeff0f1f2f3f4f5f6f7f8f9fafbfcfdfeff", 512);
export const hexlookup: Ptr = byteArray([-1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, -1, -1, -1, -1, -1, -1, -1, 10, 11, 12, 13, 14, 15, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 10, 11, 12, 13, 14, 15, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1], 128);

export function hex_encode_scalar(src_in: Ptr, len: number, dst_in: Ptr): bigint {
  if (len <= 0x3fffffff) {
    writeHex(src_in, len, dst_in);
    return BigInt(len * 2);
  }
  let src$ = memOf(src_in), src = offOf(src_in);
  let dst$ = memOf(dst_in), dst = offOf(dst_in);
  const end: Ptr = ptrTo(src$, src + len);
  while (src < end.$o) {
    const usrc: number = src$.u8[src];
    memcpy(ptrTo(dst$, dst), hextbl.$add(2 * usrc), 2);
    src++;
    dst += 2;
  }
  return BigInt.asUintN(64, BigInt(len) * 2n);
}

export function hex_encode(src: Ptr, len: number, dst: Ptr): bigint {
  return hex_encode_scalar(src, len, dst);
}

export function get_hex(cp: Ptr, out: Ptr): boolean {
  const c: number = cp.$m.i8[cp.$o] & 0xff;
  let res: number = -1;
  if (c < 127) {
    res = hexlookup.$m.i8[hexlookup.$o + c];
  }
  out.$m.i8[out.$o] = toInt8(res);
  return res >= 0;
}

export function hex_decode(src: Ptr, len: number, dst: Ptr): bigint {
  return hex_decode_safe(src, len, dst, null);
}

export function hex_decode_safe_scalar(src: Ptr, len: number, dst: Ptr, escontext: Node): bigint {
  if (readHex(src, len, dst)) {
    return BigInt(len / 2);
  }
  let s$: Mem = null, s = 0;
  let srcend: Ptr = null;
  const v1 = byteBox(0);
  const v2 = byteBox(0);
  let p$: Mem = null, p = 0;
  srcend = src.$add(len);
  s$ = memOf(src), s = offOf(src);
  p$ = memOf(dst), p = offOf(dst);
  while (s < srcend.$o) {
    if (s$.i8[s] === 32 /* ' ' */ || s$.i8[s] === 10 /* \xa */ || s$.i8[s] === 9 /* \x9 */ || s$.i8[s] === 13 /* \xd */) {
      s++;
      continue;
    }
    if (!get_hex(ptrTo(s$, s), v1)) {
      errsave(escontext, $c, 290, 'hex_decode_safe_scalar')?.(errcode(50856066), errmsg("invalid hexadecimal digit: \"%.*s\"", pg_mblen_range(ptrTo(s$, s), srcend), ptrTo(s$, s)));
      return 0n;
    }
    s++;
    if (s >= srcend.$o) {
      errsave(escontext, $c, 296, 'hex_decode_safe_scalar')?.(errcode(50856066), errmsg("invalid hexadecimal data: odd number of digits"));
      return 0n;
    }
    if (!get_hex(ptrTo(s$, s), v2)) {
      errsave(escontext, $c, 300, 'hex_decode_safe_scalar')?.(errcode(50856066), errmsg("invalid hexadecimal digit: \"%.*s\"", pg_mblen_range(ptrTo(s$, s), srcend), ptrTo(s$, s)));
      return 0n;
    }
    s++;
    p$.i8[p++] = toInt8(v1.$m.i8[v1.$o] << 4 | v2.$m.i8[v2.$o]);
  }
  return BigInt.asUintN(64, BigInt(p - dst.$o));
}

// This helper converts each byte to its binary-equivalent nibble by
// subtraction and combines them to form the return bytes (separated by zero
// bytes).  Returns false if any input bytes are outside the expected ranges of
// ASCII values.  Otherwise, returns true.

/** ! USE_NO_SIMD */
export function hex_decode_safe(src: Ptr, len: number, dst: Ptr, escontext: Node): bigint {
  return hex_decode_safe_scalar(src, len, dst, escontext);
}

export function hex_enc_len(src: Ptr, srclen: number): bigint {
  return BigInt.asUintN(64, BigInt(srclen) << 1n);
}

export function hex_dec_len(src: Ptr, srclen: number): bigint {
  return BigInt(srclen) >> 1n;
}

// BASE64 and BASE64URL
export const _base64: Ptr = charArray("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", 65);
export const _base64url: Ptr = charArray("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_", 65);
export const b64lookup: Ptr = byteArray([-1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 62, -1, -1, -1, 63, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, -1, -1, -1, -1, -1, -1, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, -1, -1, -1, -1, -1, -1, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, -1, -1, -1, -1, -1], 128);

/**
 * pg_base64_encode_internal
 *
 * Helper for decoding base64 or base64url.  When url is passed as true the
 * input will be encoded using base64url.  len bytes in src is encoded into
 * dst.
 */
export function pg_base64_encode_internal(src: Ptr, len: number, dst: Ptr, url: boolean): bigint {
  let p$: Mem = null, p = 0;
  let lend: Ptr = dst.$add(76);
  let s$: Mem = null, s = 0;
  const end: Ptr = src.$add(len);
  let pos: number = 2;
  let buf: number = 0;
  const alphabet: Ptr = url ? _base64url : _base64;
  s$ = memOf(src), s = offOf(src);
  p$ = memOf(dst), p = offOf(dst);
  while (s < end.$o) {
    buf = (buf | (s$.i8[s] & 0xff) << (pos << 3) >>> 0) >>> 0;
    pos--;
    s++;
    // write it out
    if (pos < 0) {
      p$.i8[p++] = alphabet.$m.i8[alphabet.$o + (buf >>> 18 & 0x3f)];
      p$.i8[p++] = alphabet.$m.i8[alphabet.$o + (buf >>> 12 & 0x3f)];
      p$.i8[p++] = alphabet.$m.i8[alphabet.$o + (buf >>> 6 & 0x3f)];
      p$.i8[p++] = alphabet.$m.i8[alphabet.$o + (buf & 0x3f)];
      pos = 2;
      buf = 0;
      if (!url && p >= lend.$o) {
        p$.i8[p++] = 10 /* \xa */;
        lend = ptrTo(p$, p + 76);
      }
    }
  }
  // Handle remaining bytes in buf
  if (pos !== 2) {
    p$.i8[p++] = alphabet.$m.i8[alphabet.$o + (buf >>> 18 & 0x3f)];
    p$.i8[p++] = alphabet.$m.i8[alphabet.$o + (buf >>> 12 & 0x3f)];
    if (pos === 0) {
      p$.i8[p++] = alphabet.$m.i8[alphabet.$o + (buf >>> 6 & 0x3f)];
      if (!url) {
        p$.i8[p++] = 61 /* '=' */;
      }
    } else if (!url) {
      p$.i8[p++] = 61 /* '=' */;
      p$.i8[p++] = 61 /* '=' */;
    }
  }
  return BigInt.asUintN(64, BigInt(p - dst.$o));
}

export function pg_base64_encode(src: Ptr, len: number, dst: Ptr): bigint {
  return pg_base64_encode_internal(src, len, dst, false);
}

export function pg_base64url_encode(src: Ptr, len: number, dst: Ptr): bigint {
  return pg_base64_encode_internal(src, len, dst, true);
}

/**
 * pg_base64_decode_internal
 *
 * Helper for decoding base64 or base64url. When url is passed as true the
 * input will be assumed to be encoded using base64url.
 */
export function pg_base64_decode_internal(src: Ptr, len: number, dst: Ptr, url: boolean): bigint {
  const srcend: Ptr = src.$add(len);
  let s$: Mem = memOf(src), s = offOf(src);
  let p$: Mem = memOf(dst), p = offOf(dst);
  let c: number = 0;
  let b: number = 0;
  let buf: number = 0;
  let pos: number = 0;
  let end: number = 0;
  while (s < srcend.$o) {
    c = s$.i8[s++];
    if (c === 32 /* ' ' */ || c === 9 /* \x9 */ || c === 10 /* \xa */ || c === 13 /* \xd */) {
      continue;
    }
    // convert base64url to base64
    if (url) {
      if (c === 45 /* '-' */) {
        c = 43 /* '+' */;
      } else if (c === 95 /* '_' */) {
        c = 47 /* \x2f */;
      }
    }
    if (c === 61 /* '=' */) {
      // end sequence
      if (end === 0) {
        if (pos === 2) {
          end = 1;
        } else if (pos === 3) {
          end = 2;
        } else {
          // translator: %s is the name of an encoding scheme
          throw ereport(21, $c, 549, 'pg_base64_decode_internal')(errcode(50856066), errmsg("unexpected \"=\" while decoding %s sequence", url ? $("base64url") : $("base64")));
        }
      }
      b = 0;
    } else {
      b = -1;
      if (c > 0 && c < 127) {
        b = b64lookup.$m.i8[b64lookup.$o + (c & 0xff)];
      }
      if (b < 0) {
        // translator: %s is the name of an encoding scheme
        throw ereport(21, $c, 564, 'pg_base64_decode_internal')(errcode(50856066), errmsg("invalid symbol \"%.*s\" found while decoding %s sequence", pg_mblen_range(ptrTo(s$, s - 1), srcend), ptrTo(s$, s - 1), url ? $("base64url") : $("base64")));
      }
    }
    // add it to buffer
    buf = (((buf << 6) >>> 0) + (b >>> 0)) >>> 0;
    pos++;
    if (pos === 4) {
      p$.i8[p++] = toInt8(buf >>> 16 & 255);
      if (end === 0 || end > 1) {
        p$.i8[p++] = toInt8(buf >>> 8 & 255);
      }
      if (end === 0 || end > 2) {
        p$.i8[p++] = toInt8(buf & 255);
      }
      buf = 0;
      pos = 0;
    }
  }
  if (url && pos === 2) {
    buf = (buf << 12) >>> 0;
    p$.i8[p++] = toInt8(buf >>> 16 & 0xff);
  } else if (url && pos === 3) {
    buf = (buf << 6) >>> 0;
    p$.i8[p++] = toInt8(buf >>> 16 & 0xff);
    p$.i8[p++] = toInt8(buf >>> 8 & 0xff);
  } else if (pos !== 0) {
    // translator: %s is the name of an encoding scheme
    throw ereport(21, $c, 600, 'pg_base64_decode_internal')(errcode(50856066), errmsg("invalid %s end sequence", url ? $("base64url") : $("base64")), errhint("Input data is missing padding, is truncated, or is otherwise corrupted."));
  }
  return BigInt.asUintN(64, BigInt(p - dst.$o));
}

export function pg_base64_decode(src: Ptr, len: number, dst: Ptr): bigint {
  return pg_base64_decode_internal(src, len, dst, false);
}

export function pg_base64url_decode(src: Ptr, len: number, dst: Ptr): bigint {
  return pg_base64_decode_internal(src, len, dst, true);
}

export function pg_base64_enc_len(src: Ptr, srclen: number): bigint {
  // 3 bytes will be converted to 4, linefeed after 76 chars
  return BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt(srclen) + 2n) / 3n * 4n) + BigInt(srclen) / 57n);
}

export function pg_base64_dec_len(src: Ptr, srclen: number): bigint {
  return BigInt.asUintN(64, BigInt(srclen) * 3n) >> 2n;
}

export function pg_base64url_enc_len(src: Ptr, srclen: number): bigint {
  // Unlike standard base64, base64url doesn't use padding characters when
  // the input length is not divisible by 3
  return BigInt(Math.trunc((srclen + 2) / 3) * 4);
}

export function pg_base64url_dec_len(src: Ptr, srclen: number): bigint {
  // For base64, each 4 characters of input produce at most 3 bytes of
  // output.  For base64url without padding, we need to round up to the
  // nearest 4
  let adjusted_len: number = srclen;
  if (srclen % 4 !== 0) {
    adjusted_len += 4 - srclen % 4;
  }
  return BigInt(Math.trunc(adjusted_len * 3 / 4));
}

/**
 * Escape
 * Minimally escape bytea to text.
 * De-escape text to bytea.
 *
 * We must escape zero bytes and high-bit-set bytes to avoid generating
 * text that might be invalid in the current encoding, or that might
 * change to something else if passed through an encoding conversion
 * (leading to failing to de-escape to the original bytea value).
 * Also of course backslash itself has to be escaped.
 *
 * De-escaping processes \\ and any \### octal
 */
export function esc_encode(src_in: Ptr, srclen: number, dst: Ptr): bigint {
  let src$ = memOf(src_in), src = offOf(src_in);
  const end: Ptr = ptrTo(src$, src + srclen);
  let rp$: Mem = memOf(dst), rp = offOf(dst);
  let len: bigint = 0n;
  while (src < end.$o) {
    const c: number = src$.i8[src] & 0xff;
    if (c === 0 /* \x0 */ || (c & 0x80) !== 0) {
      rp$.i8[rp] = 92 /* '\' */;
      rp$.i8[rp + 1] = toInt8((c >> 6) + 48 /* '0' */);
      rp$.i8[rp + 2] = toInt8((c >> 3 & 7) + 48 /* '0' */);
      rp$.i8[rp + 3] = toInt8((c & 7) + 48 /* '0' */);
      rp += 4;
      len = BigInt.asUintN(64, len + 4n);
    } else if (c === 92 /* '\' */) {
      rp$.i8[rp] = 92 /* '\' */;
      rp$.i8[rp + 1] = 92 /* '\' */;
      rp += 2;
      len = BigInt.asUintN(64, len + 2n);
    } else {
      rp$.i8[rp++] = toInt8(c);
      len++;
    }
    src++;
  }
  return len;
}

export function esc_decode(src_in: Ptr, srclen: number, dst: Ptr): bigint {
  let src$ = memOf(src_in), src = offOf(src_in);
  const end: Ptr = ptrTo(src$, src + srclen);
  let rp$: Mem = memOf(dst), rp = offOf(dst);
  let len: bigint = 0n;
  while (src < end.$o) {
    if (src$.i8[src] !== 92 /* '\' */) {
      rp$.i8[rp++] = src$.i8[src++];
    } else if (src + 3 < end.$o && (src$.i8[src + 1] >= 48 /* '0' */ && src$.i8[src + 1] <= 51 /* '3' */) && (src$.i8[src + 2] >= 48 /* '0' */ && src$.i8[src + 2] <= 55 /* '7' */) && (src$.i8[src + 3] >= 48 /* '0' */ && src$.i8[src + 3] <= 55 /* '7' */)) {
      let val: number = 0;
      val = src$.i8[src + 1] - 48 /* '0' */;
      val <<= 3;
      val += src$.i8[src + 2] - 48 /* '0' */;
      val <<= 3;
      rp$.i8[rp++] = toInt8(val + (src$.i8[src + 3] - 48 /* '0' */));
      src += 4;
    } else if (src + 1 < end.$o && src$.i8[src + 1] === 92 /* '\' */) {
      rp$.i8[rp++] = 92 /* '\' */;
      src += 2;
    } else {
      // One backslash, not followed by ### valid octal. Should never
      // get here, since esc_dec_len does same check.
      throw ereport(21, $c, 753, 'esc_decode')(errcode(33685634), errmsg("invalid input syntax for type %s", "bytea"));
    }
    len++;
  }
  return len;
}

export function esc_enc_len(src_in: Ptr, srclen: number): bigint {
  let src$ = memOf(src_in), src = offOf(src_in);
  const end: Ptr = ptrTo(src$, src + srclen);
  let len: bigint = 0n;
  while (src < end.$o) {
    if (src$.i8[src] === 0 /* \x0 */ || (src$.i8[src] & 0xff & 0x80) !== 0) {
      len = BigInt.asUintN(64, len + 4n);
    } else if (src$.i8[src] === 92 /* '\' */) {
      len = BigInt.asUintN(64, len + 2n);
    } else {
      len++;
    }
    src++;
  }
  return len;
}

export function esc_dec_len(src_in: Ptr, srclen: number): bigint {
  let src$ = memOf(src_in), src = offOf(src_in);
  const end: Ptr = ptrTo(src$, src + srclen);
  let len: bigint = 0n;
  while (src < end.$o) {
    if (src$.i8[src] !== 92 /* '\' */) {
      src++;
    } else if (src + 3 < end.$o && (src$.i8[src + 1] >= 48 /* '0' */ && src$.i8[src + 1] <= 51 /* '3' */) && (src$.i8[src + 2] >= 48 /* '0' */ && src$.i8[src + 2] <= 55 /* '7' */) && (src$.i8[src + 3] >= 48 /* '0' */ && src$.i8[src + 3] <= 55 /* '7' */)) {
      // backslash + valid octal
      src += 4;
    } else if (src + 1 < end.$o && src$.i8[src + 1] === 92 /* '\' */) {
      // two backslashes = backslash
      src += 2;
    } else {
      // one backslash, not followed by ### valid octal
      throw ereport(21, $c, 818, 'esc_dec_len')(errcode(33685634), errmsg("invalid input syntax for type %s", "bytea"));
    }
    len++;
  }
  return len;
}

// BASE32HEX
export const base32hex_table: Ptr = charArray("0123456789ABCDEFGHIJKLMNOPQRSTUV", 33);
export const b32hexlookup: Ptr = byteArray([-1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, -1, -1, -1, -1, -1, -1, -1, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, -1, -1, -1, -1, -1, -1, -1, -1, -1], 128);

export function base32hex_enc_len(src: Ptr, srclen: number): bigint {
  // 5 bytes encode to 8 characters, round up to multiple of 8 for padding
  return BigInt.asUintN(64, BigInt.asUintN(64, BigInt(srclen) + 4n) / 5n * 8n);
}

export function base32hex_dec_len(src: Ptr, srclen: number): bigint {
  // Each 8 characters of input produces at most 5 bytes of output
  return BigInt.asUintN(64, BigInt(srclen) * 5n) / 8n;
}

export function base32hex_encode(src: Ptr, srclen: number, dst: Ptr): bigint {
  const data: Ptr = src;
  let bits_buffer: number = 0;
  let bits_in_buffer: number = 0;
  let output_pos: bigint = 0n;
  let i: number = 0;
  for (i = 0; i < srclen; i++) {
    // Add 8 bits to the buffer
    bits_buffer = ((bits_buffer << 8) >>> 0 | data.$m.u8[data.$o + i]) >>> 0;
    bits_in_buffer += 8;
    // Extract 5-bit chunks while we have enough bits
    while (bits_in_buffer >= 5) {
      bits_in_buffer -= 5;
      // Extract top 5 bits
      dst.$m.i8[dst.$o + Number(output_pos++)] = base32hex_table.$m.i8[base32hex_table.$o + (bits_buffer >>> bits_in_buffer & 0x1f)];
      // Clear the extracted bits by masking
      bits_buffer = (bits_buffer & (((1 << bits_in_buffer) >>> 0) - 1) >>> 0) >>> 0;
    }
  }
  // Handle remaining bits (if any)
  if (bits_in_buffer > 0) {
    dst.$m.i8[dst.$o + Number(output_pos++)] = base32hex_table.$m.i8[base32hex_table.$o + ((bits_buffer << 5 - bits_in_buffer) >>> 0 & 0x1f)];
  }
  // Add padding to make length a multiple of 8 (per RFC 4648)
  while (output_pos % 8n !== 0n) {
    dst.$m.i8[dst.$o + Number(output_pos++)] = 61 /* '=' */;
  }
  return output_pos;
}

export function base32hex_decode(src: Ptr, srclen: number, dst: Ptr): bigint {
  const srcend: Ptr = src.$add(srclen);
  let s$: Mem = memOf(src), s = offOf(src);
  let bits_buffer: number = 0;
  let bits_in_buffer: number = 0;
  let output_pos: bigint = 0n;
  let pos: number = 0; // position within 8-character group (0-7)
  let end: boolean = false; // have we seen padding?
  while (s < srcend.$o) {
    const c: number = s$.i8[s++];
    let val: number = 0;
    // Skip whitespace
    if (c === 32 /* ' ' */ || c === 9 /* \x9 */ || c === 10 /* \xa */ || c === 13 /* \xd */) {
      continue;
    }
    if (c === 61 /* '=' */) {
      // The first padding is only valid at positions 2, 4, 5, or 7
      // within an 8-character group (corresponding to 1, 2, 3, or 4
      // input bytes). We only check the position for the first '='
      // character.
      if (!end) {
        if (pos !== 2 && pos !== 4 && pos !== 5 && pos !== 7) {
          throw ereport(21, $c, 927, 'base32hex_decode')(errcode(50856066), errmsg("unexpected \"=\" while decoding base32hex sequence"));
        }
        end = true;
      }
      pos++;
      continue;
    }
    // No data characters allowed after padding
    if (end) {
      throw ereport(21, $c, 938, 'base32hex_decode')(errcode(50856066), errmsg("invalid symbol \"%.*s\" found while decoding base32hex sequence", pg_mblen_range(ptrTo(s$, s - 1), srcend), ptrTo(s$, s - 1)));
    }
    // Decode base32hex character (0-9, A-V, case-insensitive)
    val = -1;
    if ((c & 0xff) < 128) {
      val = b32hexlookup.$m.i8[b32hexlookup.$o + (c & 0xff)];
    }
    if (val < 0) {
      throw ereport(21, $c, 948, 'base32hex_decode')(errcode(50856066), errmsg("invalid symbol \"%.*s\" found while decoding base32hex sequence", pg_mblen_range(ptrTo(s$, s - 1), srcend), ptrTo(s$, s - 1)));
    }
    // Add 5 bits to buffer
    bits_buffer = ((bits_buffer << 5) >>> 0 | val >>> 0) >>> 0;
    bits_in_buffer += 5;
    pos++;
    // Extract 8-bit bytes when we have enough bits
    while (bits_in_buffer >= 8) {
      bits_in_buffer -= 8;
      dst.$m.i8[dst.$o + Number(output_pos++)] = toInt8(bits_buffer >>> bits_in_buffer & 0xff);
      // Clear the extracted bits
      bits_buffer = (bits_buffer & (((1 << bits_in_buffer) >>> 0) - 1) >>> 0) >>> 0;
    }
    // Reset position after each complete 8-character group
    if (pos === 8) {
      pos = 0;
    }
  }
  return output_pos;
}

// Common
export const enclist: Anon_encode_c_979[] = structArray(Anon_encode_c_979, 6, [{ name: $("hex"), enc: { encode_len: hex_enc_len, decode_len: hex_dec_len, encode: hex_encode, decode: hex_decode } }, { name: $("base64"), enc: { encode_len: pg_base64_enc_len, decode_len: pg_base64_dec_len, encode: pg_base64_encode, decode: pg_base64_decode } }, { name: $("base64url"), enc: { encode_len: pg_base64url_enc_len, decode_len: pg_base64url_dec_len, encode: pg_base64url_encode, decode: pg_base64url_decode } }, { name: $("base32hex"), enc: { encode_len: base32hex_enc_len, decode_len: base32hex_dec_len, encode: base32hex_encode, decode: base32hex_decode } }, { name: $("escape"), enc: { encode_len: esc_enc_len, decode_len: esc_dec_len, encode: esc_encode, decode: esc_decode } }, { name: null, enc: { encode_len: null, decode_len: null, encode: null, decode: null } }]);

export function pg_find_encoding(name: Ptr): pg_encoding {
  let i: number = 0;
  for (i = 0; enclist[i].name; i++) {
    if (pg_strcasecmp(enclist[i].name, name) === 0) {
      return enclist[i].enc;
    }
  }
  return null;
}
