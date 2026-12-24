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
//   src/backend/utils/adt/inet_net_pton.c
import { pg_ascii_tolower } from '../../../include/port.inline.ts';
import { EAFNOSUPPORT, EMSGSIZE, ENOENT, _ISdigit, _ISxdigit } from '../../../include/system.ts';
import { PGSQL_AF_INET, PGSQL_AF_INET6 } from '../../../include/utils/inet.ts';
import { Arr, Mem, Ptr, charArray, memOf, memcpy, memset, newBytes, offOf, or64, ptrTo, samePtr, toBytes } from '../../../runtime/c.ts';
import { __ctype_b_loc, set_errno, strchr } from '../../../runtime/libc.ts';

export const NS_IN6ADDRSZ = 16;
export const NS_INT16SZ = 2;
export const NS_INADDRSZ = 4;

// needed on some platforms

/**
 * int
 * pg_inet_net_pton(af, src, dst, size)
 * convert network number from presentation to network format.
 * accepts hex octets, hex strings, decimal octets, and /CIDR.
 * "size" is in bytes and describes "dst".
 * return:
 * number of bits, either imputed classfully or specified with /CIDR,
 * or -1 if some failure occurred (check errno).  ENOENT means it was
 * not a valid network specification.
 * author:
 * Paul Vixie (ISC), June 1996
 *
 * Changes:
 * I added the inet_cidr_pton function (also from Paul) and changed
 * the names to reflect their current use.
 */
export function pg_inet_net_pton(af: number, src: Ptr, dst: any, size: number): number {
  switch (af) {
    case PGSQL_AF_INET:
      return size === -1 ? inet_net_pton_ipv4(src, toBytes(dst)) : inet_cidr_pton_ipv4(src, toBytes(dst), size);
    case PGSQL_AF_INET6:
      return size === -1 ? inet_net_pton_ipv6(src, toBytes(dst)) : inet_cidr_pton_ipv6(src, toBytes(dst), size);
    default:
      set_errno(EAFNOSUPPORT);
      return -1;
  }
}

/**
 * static int
 * inet_cidr_pton_ipv4(src, dst, size)
 * convert IPv4 network number from presentation to network format.
 * accepts hex octets, hex strings, decimal octets, and /CIDR.
 * "size" is in bytes and describes "dst".
 * return:
 * number of bits, either imputed classfully or specified with /CIDR,
 * or -1 if some failure occurred (check errno).  ENOENT means it was
 * not an IPv4 network specification.
 * note:
 * network byte order assumed.  this means 192.5.5.240/28 has
 * 0b11110000 in its fourth octet.
 * author:
 * Paul Vixie (ISC), June 1996
 */
let inet_cidr_pton_ipv4$xdigits: Ptr = charArray("0123456789abcdef", 17);
let inet_cidr_pton_ipv4$digits: Ptr = charArray("0123456789", 11);

export function inet_cidr_pton_ipv4(src_in: Ptr, dst_in: Ptr, size: number): number {
  let src$ = memOf(src_in), src = offOf(src_in);
  let dst$ = memOf(dst_in), dst = offOf(dst_in);
  let n: number = 0;
  let ch: number = 0;
  let tmp: number = 0;
  let dirty: number = 0;
  let bits: number = 0;
  let odst: Ptr = null;
  emsgsize: {
    enoent: {
      tmp = 0;
      odst = ptrTo(dst$, dst);
      ch = src$.i8[src++];
      if (ch === 48 /* '0' */ && (src$.i8[src] === 120 /* 'x' */ || src$.i8[src] === 88 /* 'X' */) && (__ctype_b_loc()[0][src$.i8[src + 1] & 0xff] & _ISxdigit) !== 0) {
        // Hexadecimal: Eat nybble string.
        if (size <= 0) {
          break emsgsize;
        }
        dirty = 0;
        src++; // skip x or X.
        while ((ch = src$.i8[src++]) !== 0 /* \x0 */ && (__ctype_b_loc()[0][ch & 0xff] & _ISxdigit) !== 0) {
          ch = pg_ascii_tolower(ch & 0xff);
          n = strchr(inet_cidr_pton_ipv4$xdigits, ch).$o - inet_cidr_pton_ipv4$xdigits.$o | 0;
          if (dirty === 0) {
            tmp = n;
          } else {
            tmp = tmp << 4 | n;
          }
          if (++dirty === 2) {
            if (size-- <= 0) {
              break emsgsize;
            }
            dst$.u8[dst++] = tmp & 0xff;
            dirty = 0;
          }
        }
        if (dirty) {
          // Odd trailing nybble?
          if (size-- <= 0) {
            break emsgsize;
          }
          dst$.u8[dst++] = tmp << 4 & 0xff;
        }
      } else if (__ctype_b_loc()[0][ch & 0xff] & _ISdigit) {
        // Decimal: eat dotted digit string.
        for (;;) {
          tmp = 0;
          do {
            n = strchr(inet_cidr_pton_ipv4$digits, ch).$o - inet_cidr_pton_ipv4$digits.$o | 0;
            tmp = tmp * 10;
            tmp += n;
            if (tmp > 255) {
              break enoent;
            }
          } while ((ch = src$.i8[src++]) !== 0 /* \x0 */ && (__ctype_b_loc()[0][ch & 0xff] & _ISdigit) !== 0);
          if (size-- <= 0) {
            break emsgsize;
          }
          dst$.u8[dst++] = tmp & 0xff;
          if (ch === 0 /* \x0 */ || ch === 47 /* \x2f */) {
            break;
          }
          if (ch !== 46 /* '.' */) {
            break enoent;
          }
          ch = src$.i8[src++];
          if ((__ctype_b_loc()[0][ch & 0xff] & _ISdigit) === 0) {
            break enoent;
          }
        }
      } else {
        break enoent;
      }
      bits = -1;
      if (ch === 47 /* \x2f */ && (__ctype_b_loc()[0][src$.i8[src] & 0xff] & _ISdigit) !== 0 && dst > odst.$o) {
        // CIDR width specifier.  Nothing can follow it.
        ch = src$.i8[src++]; // Skip over the /.
        bits = 0;
        do {
          n = strchr(inet_cidr_pton_ipv4$digits, ch).$o - inet_cidr_pton_ipv4$digits.$o | 0;
          bits = bits * 10;
          bits += n;
        } while ((ch = src$.i8[src++]) !== 0 /* \x0 */ && (__ctype_b_loc()[0][ch & 0xff] & _ISdigit) !== 0);
        if (ch !== 0 /* \x0 */) {
          break enoent;
        }
        if (bits > 32) {
          break emsgsize;
        }
      }
      // Fiery death and destruction unless we prefetched EOS.
      if (ch !== 0 /* \x0 */) {
        break enoent;
      }
      // If nothing was written to the destination, we found no address.
      if (samePtr(ptrTo(dst$, dst), odst)) {
        break enoent;
      }
      // If no CIDR spec was given, infer width from net class.
      if (bits === -1) {
        if (odst.$m.u8[odst.$o] >= 240) {
          // Class E
          bits = 32;
        } else if (odst.$m.u8[odst.$o] >= 224) {
          // Class D
          bits = 8;
        } else if (odst.$m.u8[odst.$o] >= 192) {
          // Class C
          bits = 24;
        } else if (odst.$m.u8[odst.$o] >= 128) {
          // Class B
          bits = 16;
        } else {
          // Class A
          bits = 8;
        }
        // If imputed mask is narrower than specified octets, widen.
        if (bits < (dst - odst.$o) * 8) {
          bits = (dst - odst.$o) * 8 | 0;
        }
        // If there are no additional bits specified for a class D address
        // adjust bits to 4.
        if (bits === 8 && odst.$m.u8[odst.$o] === 224) {
          bits = 4;
        }
      }
      // Extend network to cover the actual mask.
      while (bits > (dst - odst.$o) * 8) {
        if (size-- <= 0) {
          break emsgsize;
        }
        dst$.u8[dst++] = 0 /* \x0 */;
      }
      return bits;
    }
    set_errno(ENOENT);
    return -1;
  }
  set_errno(EMSGSIZE);
  return -1;
}

/**
 * int
 * inet_net_pton_ipv4(af, src, dst, *bits)
 * convert network address from presentation to network format.
 * accepts inet_pton()'s input for this "af" plus trailing "/CIDR".
 * "dst" is assumed large enough for its "af".  "bits" is set to the
 * /CIDR prefix length, which can have defaults (like /32 for IPv4).
 * return:
 * -1 if an error occurred (inspect errno; ENOENT means bad format).
 * 0 if successful conversion occurred.
 * note:
 * 192.5.5.1/28 has a nonzero host part, which means it isn't a network
 * as called for by inet_cidr_pton() but it can be a host address with
 * an included netmask.
 * author:
 * Paul Vixie (ISC), October 1998
 */
let inet_net_pton_ipv4$digits: Ptr = charArray("0123456789", 11);

export function inet_net_pton_ipv4(src_in: Ptr, dst_in: Ptr): number {
  let src$ = memOf(src_in), src = offOf(src_in);
  let dst$ = memOf(dst_in), dst = offOf(dst_in);
  let odst: Ptr = null;
  let n: number = 0;
  let ch: number = 0;
  let tmp: number = 0;
  let bits: number = 0;
  let size: number = 0;
  emsgsize: {
    enoent: {
      odst = ptrTo(dst$, dst);
      size = 4;
      // Get the mantissa.
      while ((ch = src$.i8[src++], __ctype_b_loc()[0][ch & 0xff] & _ISdigit)) {
        tmp = 0;
        do {
          n = strchr(inet_net_pton_ipv4$digits, ch).$o - inet_net_pton_ipv4$digits.$o | 0;
          tmp = tmp * 10;
          tmp += n;
          if (tmp > 255) {
            break enoent;
          }
        } while ((ch = src$.i8[src++]) !== 0 /* \x0 */ && (__ctype_b_loc()[0][ch & 0xff] & _ISdigit) !== 0);
        if (size-- === 0) {
          break emsgsize;
        }
        dst$.u8[dst++] = tmp & 0xff;
        if (ch === 0 /* \x0 */ || ch === 47 /* \x2f */) {
          break;
        }
        if (ch !== 46 /* '.' */) {
          break enoent;
        }
      }
      // Get the prefix length if any.
      bits = -1;
      if (ch === 47 /* \x2f */ && (__ctype_b_loc()[0][src$.i8[src] & 0xff] & _ISdigit) !== 0 && dst > odst.$o) {
        // CIDR width specifier.  Nothing can follow it.
        ch = src$.i8[src++]; // Skip over the /.
        bits = 0;
        do {
          n = strchr(inet_net_pton_ipv4$digits, ch).$o - inet_net_pton_ipv4$digits.$o | 0;
          bits = bits * 10;
          bits += n;
        } while ((ch = src$.i8[src++]) !== 0 /* \x0 */ && (__ctype_b_loc()[0][ch & 0xff] & _ISdigit) !== 0);
        if (ch !== 0 /* \x0 */) {
          break enoent;
        }
        if (bits > 32) {
          break emsgsize;
        }
      }
      // Fiery death and destruction unless we prefetched EOS.
      if (ch !== 0 /* \x0 */) {
        break enoent;
      }
      // Prefix length can default to /32 only if all four octets spec'd.
      if (bits === -1) {
        if (dst - odst.$o === 4) {
          bits = 32;
        } else {
          break enoent;
        }
      }
      // If nothing was written to the destination, we found no address.
      if (samePtr(ptrTo(dst$, dst), odst)) {
        break enoent;
      }
      // If prefix length overspecifies mantissa, life is bad.
      if (Math.trunc(bits / 8) > dst - odst.$o) {
        break enoent;
      }
      // Extend address to four octets.
      while (size-- > 0) {
        dst$.u8[dst++] = 0;
      }
      return bits;
    }
    set_errno(ENOENT);
    return -1;
  }
  set_errno(EMSGSIZE);
  return -1;
}

let getbits$digits: Ptr = charArray("0123456789", 11);

export function getbits(src_in: Ptr, bitsp: Arr<number>): number {
  let src$ = memOf(src_in), src = offOf(src_in);
  let n: number = 0;
  let val: number = 0;
  let ch: number = 0;
  val = 0;
  n = 0;
  while ((ch = src$.i8[src++]) !== 0 /* \x0 */) {
    let pch: Ptr = null;
    pch = strchr(getbits$digits, ch);
    if (pch !== null) {
      if (n++ !== 0 && val === 0) {
        // no leading zeros
        return 0;
      }
      val = val * 10;
      val = val + (pch.$o - getbits$digits.$o) | 0;
      if (val > 128) {
        // range
        return 0;
      }
      continue;
    }
    return 0;
  }
  if (n === 0) {
    return 0;
  }
  bitsp[0] = val;
  return 1;
}

let getv4$digits: Ptr = charArray("0123456789", 11);

export function getv4(src_in: Ptr, dst_in: Ptr, bitsp: Arr<number>): number {
  let src$ = memOf(src_in), src = offOf(src_in);
  let dst$ = memOf(dst_in), dst = offOf(dst_in);
  const odst: Ptr = ptrTo(dst$, dst);
  let n: number = 0;
  let val: number = 0;
  let ch: number = 0;
  val = 0;
  n = 0;
  while ((ch = src$.i8[src++]) !== 0 /* \x0 */) {
    let pch: Ptr = null;
    pch = strchr(getv4$digits, ch);
    if (pch !== null) {
      if (n++ !== 0 && val === 0) {
        // no leading zeros
        return 0;
      }
      val = Math.imul(val, 10) >>> 0;
      val = val + (pch.$o - getv4$digits.$o) >>> 0;
      if (val > 255) {
        // range
        return 0;
      }
      continue;
    }
    if (ch === 46 /* '.' */ || ch === 47 /* \x2f */) {
      if (dst - odst.$o > 3) {
        // too many octets?
        return 0;
      }
      dst$.u8[dst++] = val & 0xff;
      if (ch === 47 /* \x2f */) {
        return getbits(ptrTo(src$, src), bitsp);
      }
      val = 0;
      n = 0;
      continue;
    }
    return 0;
  }
  if (n === 0) {
    return 0;
  }
  if (dst - odst.$o > 3) {
    // too many octets?
    return 0;
  }
  dst$.u8[dst++] = val & 0xff;
  return 1;
}

export function inet_net_pton_ipv6(src: Ptr, dst: Ptr): number {
  return inet_cidr_pton_ipv6(src, dst, 16);
}

let inet_cidr_pton_ipv6$xdigits_l: Ptr = charArray("0123456789abcdef", 17);
let inet_cidr_pton_ipv6$xdigits_u: Ptr = charArray("0123456789ABCDEF", 17);

export function inet_cidr_pton_ipv6(src_in: Ptr, dst: Ptr, size: number): number {
  let src$ = memOf(src_in), src = offOf(src_in);
  let tmp: Ptr;
  let tp$: Mem = null, tp = 0;
  let endp: Ptr = null;
  let colonp: Ptr = null;
  let xdigits: Ptr = null;
  let curtok: Ptr = null;
  let ch: number = 0;
  let saw_xdigit: number = 0;
  let val: number = 0;
  let digits: number = 0;
  let bits = [0];
  emsgsize: {
    enoent: {
      tmp = newBytes(16);
      if (size < NS_IN6ADDRSZ) {
        break emsgsize;
      }
      memset((tp$ = memOf(tmp), tp = offOf(tmp), tmp), 0 /* \x0 */, NS_IN6ADDRSZ);
      endp = ptrTo(tp$, tp + NS_IN6ADDRSZ);
      colonp = null;
      // Leading :: requires some special handling.
      if (src$.i8[src] === 58 /* ':' */) {
        if (src$.i8[++src] !== 58 /* ':' */) {
          break enoent;
        }
      }
      curtok = ptrTo(src$, src);
      saw_xdigit = 0;
      val = 0;
      digits = 0;
      bits[0] = -1;
      while ((ch = src$.i8[src++]) !== 0 /* \x0 */) {
        let pch: Ptr = null;
        if ((pch = strchr(xdigits = inet_cidr_pton_ipv6$xdigits_l, ch)) === null) {
          pch = strchr(xdigits = inet_cidr_pton_ipv6$xdigits_u, ch);
        }
        if (pch !== null) {
          val = (val << 4) >>> 0;
          val = or64(val, pch.$o - xdigits.$o) >>> 0;
          if (++digits > 4) {
            break enoent;
          }
          saw_xdigit = 1;
          continue;
        }
        if (ch === 58 /* ':' */) {
          curtok = ptrTo(src$, src);
          if (saw_xdigit === 0) {
            if (colonp) {
              break enoent;
            }
            colonp = ptrTo(tp$, tp);
            continue;
          } else if (src$.i8[src] === 0 /* \x0 */) {
            break enoent;
          }
          if (tp + NS_INT16SZ > endp.$o) {
            break enoent;
          }
          tp$.u8[tp++] = (val >>> 8 & 0xff & 0xff) & 0xff;
          tp$.u8[tp++] = (val & 0xff & 0xff) & 0xff;
          saw_xdigit = 0;
          digits = 0;
          val = 0;
          continue;
        }
        if (ch === 46 /* '.' */ && tp + NS_INADDRSZ <= endp.$o && getv4(curtok, ptrTo(tp$, tp), bits) > 0) {
          tp += NS_INADDRSZ;
          saw_xdigit = 0;
          break;
          // '\0' was seen by inet_pton4().
        }
        if (ch === 47 /* \x2f */ && getbits(ptrTo(src$, src), bits) > 0) {
          break;
        }
        break enoent;
      }
      if (saw_xdigit) {
        if (tp + NS_INT16SZ > endp.$o) {
          break enoent;
        }
        tp$.u8[tp++] = (val >>> 8 & 0xff & 0xff) & 0xff;
        tp$.u8[tp++] = (val & 0xff & 0xff) & 0xff;
      }
      if (bits[0] === -1) {
        bits[0] = 128;
      }
      endp = tmp.$add(16);
      if (colonp !== null) {
        // Since some memmove()'s erroneously fail to handle overlapping
        // regions, we'll do the shift by hand.
        const n: number = tp - colonp.$o | 0;
        let i: number = 0;
        if (samePtr(ptrTo(tp$, tp), endp)) {
          break enoent;
        }
        for (i = 1; i <= n; i++) {
          endp.$m.u8[endp.$o + -i] = colonp.$m.u8[colonp.$o + (n - i)];
          colonp.$m.u8[colonp.$o + (n - i)] = 0;
        }
        tp$ = memOf(endp), tp = offOf(endp);
      }
      if (!samePtr(ptrTo(tp$, tp), endp)) {
        break enoent;
      }
      // Copy out the result.
      memcpy(dst, tmp, NS_IN6ADDRSZ);
      return bits[0];
    }
    set_errno(ENOENT);
    return -1;
  }
  set_errno(EMSGSIZE);
  return -1;
}
