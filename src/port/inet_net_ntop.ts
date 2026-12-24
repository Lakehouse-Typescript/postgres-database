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
//   src/port/inet_net_ntop.c
import { AF_INET6, EAFNOSUPPORT, EINVAL, EMSGSIZE } from '../include/system.ts';
import { PGSQL_AF_INET, PGSQL_AF_INET6 } from '../include/utils/inet.ts';
import { Arr, Layout, Mem, Ptr, Struct, elemAt, fillAs, memOf, newBytes, offOf, ptrTo, samePtr, toBytes } from '../runtime/c.ts';
import { set_errno, strcpy, strlen } from '../runtime/libc.ts';
import { pg_sprintf } from '../runtime/printf.ts';

export const NS_IN6ADDRSZ = 16;
export const NS_INT16SZ = 2;

/**
 * Note that int32_t and int16_t need only be "at least" large enough to
 * contain a value of the specified size.  On some systems, like Crays,
 * there is no such thing as an integer variable with 16 bits. Keep this
 * in mind if you think this function should have been coded to use
 * pointer overlays.  All the world's not a VAX.
 */
export class Anon_inet_net_ntop_c_189 extends Struct {
  base: number = 0;
  len: number = 0;
  $copy(s: any): void { this.base = s.base; this.len = s.len; }
  $clear(): void { this.base = 0; this.len = 0; }
  static at(p: Anon_inet_net_ntop_c_189, i: number): Anon_inet_net_ntop_c_189 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["base", 0, "i32", 0], ["len", 4, "i32", 0]];
}

/**
 * char *
 * pg_inet_net_ntop(af, src, bits, dst, size)
 * convert host/network address from network to presentation format.
 * "src"'s size is determined from its "af".
 * return:
 * pointer to dst, or NULL if an error occurred (check errno).
 * note:
 * 192.5.5.1/28 has a nonzero host part, which means it isn't a network
 * as called for by pg_inet_net_pton() but it can be a host address with
 * an included netmask.
 * author:
 * Paul Vixie (ISC), October 1998
 */
export function pg_inet_net_ntop(af: number, src: any, bits: number, dst: Ptr, size: number): Ptr {
  // We need to cover both the address family constants used by the PG inet
  // type (PGSQL_AF_INET and PGSQL_AF_INET6) and those used by the system
  // libraries (AF_INET and AF_INET6).  We can safely assume PGSQL_AF_INET
  // == AF_INET, but the INET6 constants are very likely to be different.
  switch (af) {
    case PGSQL_AF_INET:
      return inet_net_ntop_ipv4(toBytes(src), bits, dst, size);
    case PGSQL_AF_INET6:
    case AF_INET6:
      return inet_net_ntop_ipv6(toBytes(src), bits, dst, size);
    default:
      set_errno(EAFNOSUPPORT);
      return null;
  }
}

/**
 * static char *
 * inet_net_ntop_ipv4(src, bits, dst, size)
 * convert IPv4 network address from network to presentation format.
 * "src"'s size is determined from its "af".
 * return:
 * pointer to dst, or NULL if an error occurred (check errno).
 * note:
 * network byte order assumed.  this means 192.5.5.240/28 has
 * 0b11110000 in its fourth octet.
 * author:
 * Paul Vixie (ISC), October 1998
 */
export function inet_net_ntop_ipv4(src_in: Ptr, bits: number, dst_in: Ptr, size: number): Ptr {
  let src$ = memOf(src_in), src = offOf(src_in);
  let dst$ = memOf(dst_in), dst = offOf(dst_in);
  let odst: Ptr = null;
  let t: Ptr = null;
  let len: number = 0;
  let b: number = 0;
  emsgsize: {
    odst = ptrTo(dst$, dst);
    len = 4;
    if (bits < 0 || bits > 32) {
      set_errno(EINVAL);
      return null;
    }
    // Always format all four octets, regardless of mask length.
    for (b = len; b > 0; b--) {
      if (size <= 5) {
        break emsgsize;
      }
      t = ptrTo(dst$, dst);
      if (!samePtr(ptrTo(dst$, dst), odst)) {
        dst$.i8[dst++] = 46 /* '.' */;
      }
      dst += pg_sprintf(ptrTo(dst$, dst), "%u", src$.u8[src++]);
      size -= dst - t.$o;
    }
    // don't print masklen if 32 bits
    if (bits !== 32) {
      if (size <= 4) {
        break emsgsize;
      }
      dst += pg_sprintf(ptrTo(dst$, dst), "/%u", bits);
    }
    return odst;
  }
  set_errno(EMSGSIZE);
  return null;
}

export function decoct(src_in: Ptr, bytes: number, dst_in: Ptr, size: number): number {
  let src$ = memOf(src_in), src = offOf(src_in);
  let dst$ = memOf(dst_in), dst = offOf(dst_in);
  const odst: Ptr = ptrTo(dst$, dst);
  let t: Ptr = null;
  let b: number = 0;
  for (b = 1; b <= bytes; b++) {
    if (size <= 5) {
      return 0;
    }
    t = ptrTo(dst$, dst);
    dst += pg_sprintf(ptrTo(dst$, dst), "%u", src$.u8[src++]);
    if (b !== bytes) {
      dst$.i8[dst++] = 46 /* '.' */;
      dst$.i8[dst] = 0 /* \x0 */;
    }
    size -= dst - t.$o;
  }
  return dst - odst.$o | 0;
}

export function inet_net_ntop_ipv6(src: Ptr, bits: number, dst: Ptr, size: number): Ptr {
  // Note that int32_t and int16_t need only be "at least" large enough to
  // contain a value of the specified size.  On some systems, like Crays,
  // there is no such thing as an integer variable with 16 bits. Keep this
  // in mind if you think this function should have been coded to use
  // pointer overlays.  All the world's not a VAX.
  let tp$: Mem = null, tp = 0;
  let i: number = 0;
  if (bits < -1 || bits > 128) {
    set_errno(EINVAL);
    return null;
  }
  const words = new Uint32Array(8);
  // Preprocess: Copy the input (bytewise) array into a wordwise array. Find
  // the longest run of 0x00's in src[] for :: shorthanding.
  fillAs(words, "u32", 0 /* \x0 */, 32);
  for (i = 0; i < NS_IN6ADDRSZ; i++) {
    words[Math.trunc(i / 2)] = (words[Math.trunc(i / 2)] | src.$m.u8[src.$o + i] << (1 - i % 2 << 3) >>> 0) >>> 0;
  }
  let best = new Anon_inet_net_ntop_c_189();
  best.base = -1;
  const cur = new Anon_inet_net_ntop_c_189();
  cur.base = -1;
  best.len = 0;
  cur.len = 0;
  for (i = 0; i < Math.trunc(NS_IN6ADDRSZ / NS_INT16SZ); i++) {
    if (words[i] === 0) {
      if (cur.base === -1) {
        cur.base = i, cur.len = 1;
      } else {
        cur.len++;
      }
    } else {
      if (cur.base !== -1) {
        if (best.base === -1 || cur.len > best.len) {
          best.$set(cur);
        }
        cur.base = -1;
      }
    }
  }
  if (cur.base !== -1) {
    if (best.base === -1 || cur.len > best.len) {
      best.$set(cur);
    }
  }
  if (best.base !== -1 && best.len < 2) {
    best.base = -1;
  }
  const tmp = newBytes(50);
  // Format the result.
  tp$ = memOf(tmp), tp = offOf(tmp);
  for (i = 0; i < Math.trunc(NS_IN6ADDRSZ / NS_INT16SZ); i++) {
    // Are we inside the best run of 0x00's?
    if (best.base !== -1 && i >= best.base && i < best.base + best.len) {
      if (i === best.base) {
        tp$.i8[tp++] = 58 /* ':' */;
      }
      continue;
    }
    // Are we following an initial run of 0x00s or any real hex?
    if (i !== 0) {
      tp$.i8[tp++] = 58 /* ':' */;
    }
    // Is this address an encapsulated IPv4?
    if (i === 6 && best.base === 0 && (best.len === 6 || best.len === 7 && words[7] !== 0x1 || best.len === 5 && words[5] === 0xffff)) {
      let n: number = 0;
      n = decoct(src.$add(12), 4, ptrTo(tp$, tp), 50 - (tp - tmp.$o));
      if (n === 0) {
        set_errno(EMSGSIZE);
        return null;
      }
      tp += strlen(ptrTo(tp$, tp));
      break;
    }
    tp += pg_sprintf(ptrTo(tp$, tp), "%x", words[i]);
  }
  // Was it a trailing run of 0x00's?
  if (best.base !== -1 && best.base + best.len === Math.trunc(NS_IN6ADDRSZ / NS_INT16SZ)) {
    tp$.i8[tp++] = 58 /* ':' */;
  }
  tp$.i8[tp] = 0 /* \x0 */;
  if (bits !== -1 && bits !== 128) {
    tp += pg_sprintf(ptrTo(tp$, tp), "/%u", bits);
  }
  // Check for overflow, copy, and we're done.
  if (tp - tmp.$o > size) {
    set_errno(EMSGSIZE);
    return null;
  }
  strcpy(dst, tmp);
  return dst;
}
