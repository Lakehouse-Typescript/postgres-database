// Copyright (c) 2004 by Internet Systems Consortium, Inc. ("ISC")
// Copyright (c) 1996,1999 by Internet Software Consortium.
//
// Permission to use, copy, modify, and distribute this software for any
// purpose with or without fee is hereby granted, provided that the above
// copyright notice and this permission notice appear in all copies.
//
// THE SOFTWARE IS PROVIDED "AS IS" AND ISC DISCLAIMS ALL WARRANTIES
// WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
// MERCHANTABILITY AND FITNESS.  IN NO EVENT SHALL ISC BE LIABLE FOR
// ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
// WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
// ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT
// OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
//
//   src/backend/utils/adt/inet_cidr_ntop.c
import { EAFNOSUPPORT, EINVAL, EMSGSIZE } from '../../../include/system.ts';
import { PGSQL_AF_INET, PGSQL_AF_INET6 } from '../../../include/utils/inet.ts';
import { Mem, Ptr, memOf, memcpy, memset, newBytes, offOf, ptrTo, samePtr, toBytes, toInt8 } from '../../../runtime/c.ts';
import { set_errno, strcpy, strlen } from '../../../runtime/libc.ts';
import { pg_sprintf } from '../../../runtime/printf.ts';

/**
 * char *
 * pg_inet_cidr_ntop(af, src, bits, dst, size)
 * convert network number from network to presentation format.
 * generates CIDR style result always.
 * return:
 * pointer to dst, or NULL if an error occurred (check errno).
 * author:
 * Paul Vixie (ISC), July 1996
 */
export function pg_inet_cidr_ntop(af: number, src: any, bits: number, dst: Ptr, size: number): Ptr {
  switch (af) {
    case PGSQL_AF_INET:
      return inet_cidr_ntop_ipv4(toBytes(src), bits, dst, size);
    case PGSQL_AF_INET6:
      return inet_cidr_ntop_ipv6(toBytes(src), bits, dst, size);
    default:
      set_errno(EAFNOSUPPORT);
      return null;
  }
}

/**
 * static char *
 * inet_cidr_ntop_ipv4(src, bits, dst, size)
 * convert IPv4 network number from network to presentation format.
 * generates CIDR style result always.
 * return:
 * pointer to dst, or NULL if an error occurred (check errno).
 * note:
 * network byte order assumed.  this means 192.5.5.240/28 has
 * 0b11110000 in its fourth octet.
 * author:
 * Paul Vixie (ISC), July 1996
 */
export function inet_cidr_ntop_ipv4(src_in: Ptr, bits: number, dst_in: Ptr, size: number): Ptr {
  let src$ = memOf(src_in), src = offOf(src_in);
  let dst$ = memOf(dst_in), dst = offOf(dst_in);
  let odst: Ptr = null;
  let t: Ptr = null;
  let m: number = 0;
  let b: number = 0;
  emsgsize: {
    odst = ptrTo(dst$, dst);
    if (bits < 0 || bits > 32) {
      set_errno(EINVAL);
      return null;
    }
    if (bits === 0) {
      if (size < 2) {
        break emsgsize;
      }
      dst$.i8[dst++] = 48 /* '0' */;
      size--;
      dst$.i8[dst] = 0 /* \x0 */;
    }
    // Format whole octets.
    for (b = Math.trunc(bits / 8); b > 0; b--) {
      if (size <= 5) {
        break emsgsize;
      }
      t = ptrTo(dst$, dst);
      dst += pg_sprintf(ptrTo(dst$, dst), "%u", src$.u8[src++]);
      if (b > 1) {
        dst$.i8[dst++] = 46 /* '.' */;
        dst$.i8[dst] = 0 /* \x0 */;
      }
      size -= dst - t.$o;
    }
    // Format partial octet.
    b = bits % 8;
    if (b > 0) {
      if (size <= 5) {
        break emsgsize;
      }
      t = ptrTo(dst$, dst);
      if (!samePtr(ptrTo(dst$, dst), odst)) {
        dst$.i8[dst++] = 46 /* '.' */;
      }
      m = (1 << b) - 1 << 8 - b >>> 0;
      dst += pg_sprintf(ptrTo(dst$, dst), "%u", (src$.u8[src] & m) >>> 0);
      size -= dst - t.$o;
    }
    // Format CIDR /width.
    if (size <= 4) {
      break emsgsize;
    }
    dst += pg_sprintf(ptrTo(dst$, dst), "/%u", bits);
    return odst;
  }
  set_errno(EMSGSIZE);
  return null;
}

/**
 * static char *
 * inet_cidr_ntop_ipv6(src, bits, dst, size)
 * convert IPv6 network number from network to presentation format.
 * generates CIDR style result always. Picks the shortest representation
 * unless the IP is really IPv4.
 * always prints specified number of bits (bits).
 * return:
 * pointer to dst, or NULL if an error occurred (check errno).
 * note:
 * network byte order assumed.  this means 192.5.5.240/28 has
 * 0x11110000 in its fourth octet.
 * author:
 * Vadim Kogan (UCB), June 2001
 * Original version (IPv4) by Paul Vixie (ISC), July 1996
 */
export function inet_cidr_ntop_ipv6(src: Ptr, bits: number, dst: Ptr, size: number): Ptr {
  let m: number = 0;
  let b: number = 0;
  let p: number = 0;
  let zero_s: number = 0;
  let zero_l: number = 0;
  let tmp_zero_s: number = 0;
  let tmp_zero_l: number = 0;
  let i: number = 0;
  let is_ipv4: number = 0;
  let inbuf: Ptr;
  let outbuf: Ptr;
  let cp$: Mem = null, cp = 0;
  let words: number = 0;
  let s$: Mem = null, s = 0;
  emsgsize: {
    is_ipv4 = 0;
    inbuf = newBytes(16);
    outbuf = newBytes(50);
    if (bits < 0 || bits > 128) {
      set_errno(EINVAL);
      return null;
    }
    cp$ = memOf(outbuf), cp = offOf(outbuf);
    if (bits === 0) {
      cp$.i8[cp++] = 58 /* ':' */;
      cp$.i8[cp++] = 58 /* ':' */;
      cp$.i8[cp] = 0 /* \x0 */;
    } else {
      // Copy src to private buffer.  Zero host part.
      p = Math.trunc((bits + 7) / 8);
      memcpy(inbuf, src, p);
      memset(inbuf.$add(p), 0, 16 - p);
      b = bits % 8;
      if (b !== 0) {
        m = (4294967295 << 8 - b) >>> 0;
        inbuf.$m.u8[inbuf.$o + (p - 1)] &= m;
      }
      s$ = memOf(inbuf), s = offOf(inbuf);
      // how many words need to be displayed in output
      words = Math.trunc((bits + 15) / 16);
      if (words === 1) {
        words = 2;
      }
      // Find the longest substring of zero's
      zero_s = zero_l = tmp_zero_s = tmp_zero_l = 0;
      for (i = 0; i < words * 2; i += 2) {
        if ((s$.u8[s + i] | s$.u8[s + (i + 1)]) === 0) {
          if (tmp_zero_l === 0) {
            tmp_zero_s = Math.trunc(i / 2);
          }
          tmp_zero_l++;
        } else {
          if (tmp_zero_l !== 0 && zero_l < tmp_zero_l) {
            zero_s = tmp_zero_s;
            zero_l = tmp_zero_l;
            tmp_zero_l = 0;
          }
        }
      }
      if (tmp_zero_l !== 0 && zero_l < tmp_zero_l) {
        zero_s = tmp_zero_s;
        zero_l = tmp_zero_l;
      }
      if (zero_l !== words && zero_s === 0 && (zero_l === 6 || (zero_l === 5 && s$.u8[s + 10] === 0xff && s$.u8[s + 11] === 0xff || zero_l === 7 && s$.u8[s + 14] !== 0 && s$.u8[s + 15] !== 1))) {
        is_ipv4 = 1;
      }
      // Format whole words.
      for (p = 0; p < words; p++) {
        if (zero_l !== 0 && p >= zero_s && p < zero_s + zero_l) {
          // Time to skip some zeros
          if (p === zero_s) {
            cp$.i8[cp++] = 58 /* ':' */;
          }
          if (p === words - 1) {
            cp$.i8[cp++] = 58 /* ':' */;
          }
          s++;
          s++;
          continue;
        }
        if (is_ipv4 !== 0 && p > 5) {
          cp$.i8[cp++] = toInt8(p === 6 ? 58 /* ':' */ : 46 /* '.' */);
          cp += pg_sprintf(ptrTo(cp$, cp), "%u", s$.u8[s++]);
          // we can potentially drop the last octet
          if (p !== 7 || bits > 120) {
            cp$.i8[cp++] = 46 /* '.' */;
            cp += pg_sprintf(ptrTo(cp$, cp), "%u", s$.u8[s++]);
          }
        } else {
          if (!samePtr(ptrTo(cp$, cp), outbuf)) {
            cp$.i8[cp++] = 58 /* ':' */;
          }
          cp += pg_sprintf(ptrTo(cp$, cp), "%x", s$.u8[s] * 256 + s$.u8[s + 1]);
          s += 2;
        }
      }
    }
    // Format CIDR /width.
    pg_sprintf(ptrTo(cp$, cp), "/%u", bits);
    if (strlen(outbuf) + 1 > size) {
      break emsgsize;
    }
    strcpy(dst, outbuf);
    return dst;
  }
  set_errno(EMSGSIZE);
  return null;
}
