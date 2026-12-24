// sha1.c
//   Implements the SHA1 Secure Hash Algorithm
//
// Fallback implementation of SHA1, as specified in RFC 3174.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/common/sha1.c
import { pg_sha1_ctx } from './sha1_int.ts';
import { Arr, Ptr, memmove, memset } from '../runtime/c.ts';

// $KAME: sha1.c,v 1.3 2000/02/22 14:01:18 itojun Exp $
// Copyright (C) 1995, 1996, 1997, and 1998 WIDE Project.
// All rights reserved.
//
// Redistribution and use in source and binary forms, with or without
// modification, are permitted provided that the following conditions
// are met:
// 1. Redistributions of source code must retain the above copyright
//   notice, this list of conditions and the following disclaimer.
// 2. Redistributions in binary form must reproduce the above copyright
//   notice, this list of conditions and the following disclaimer in the
//   documentation and/or other materials provided with the distribution.
// 3. Neither the name of the project nor the names of its contributors
//   may be used to endorse or promote products derived from this software
//   without specific prior written permission.
//
// THIS SOFTWARE IS PROVIDED BY THE PROJECT AND CONTRIBUTORS ``AS IS'' AND
// ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
// IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
// ARE DISCLAIMED.  IN NO EVENT SHALL THE PROJECT OR CONTRIBUTORS BE LIABLE
// FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
// DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS
// OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION)
// HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT
// LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY
// OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF
// SUCH DAMAGE.
// FIPS pub 180-1: Secure Hash Algorithm (SHA-1)
// based on: http://www.itl.nist.gov/fipspubs/fip180-1.htm
// implemented by Jun-ichiro itojun Itoh <itojun@itojun.org>
// constant table
export const _K: Arr<number> = new Uint32Array([0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6]);

export function sha1_step(ctx: pg_sha1_ctx): void {
  let a: number = 0;
  let b: number = 0;
  let c: number = 0;
  let d: number = 0;
  let e: number = 0;
  let t: number = 0;
  let s: number = 0;
  let tmp: number = 0;
  const tctx = pg_sha1_ctx.alloc();
  memmove(tctx.m.b8, ctx.m.b8, 64);
  ctx.m.b8$put(0, tctx.m.b8$at(3));
  ctx.m.b8$put(1, tctx.m.b8$at(2));
  ctx.m.b8$put(2, tctx.m.b8$at(1));
  ctx.m.b8$put(3, tctx.m.b8$at(0));
  ctx.m.b8$put(4, tctx.m.b8$at(7));
  ctx.m.b8$put(5, tctx.m.b8$at(6));
  ctx.m.b8$put(6, tctx.m.b8$at(5));
  ctx.m.b8$put(7, tctx.m.b8$at(4));
  ctx.m.b8$put(8, tctx.m.b8$at(11));
  ctx.m.b8$put(9, tctx.m.b8$at(10));
  ctx.m.b8$put(10, tctx.m.b8$at(9));
  ctx.m.b8$put(11, tctx.m.b8$at(8));
  ctx.m.b8$put(12, tctx.m.b8$at(15));
  ctx.m.b8$put(13, tctx.m.b8$at(14));
  ctx.m.b8$put(14, tctx.m.b8$at(13));
  ctx.m.b8$put(15, tctx.m.b8$at(12));
  ctx.m.b8$put(16, tctx.m.b8$at(19));
  ctx.m.b8$put(17, tctx.m.b8$at(18));
  ctx.m.b8$put(18, tctx.m.b8$at(17));
  ctx.m.b8$put(19, tctx.m.b8$at(16));
  ctx.m.b8$put(20, tctx.m.b8$at(23));
  ctx.m.b8$put(21, tctx.m.b8$at(22));
  ctx.m.b8$put(22, tctx.m.b8$at(21));
  ctx.m.b8$put(23, tctx.m.b8$at(20));
  ctx.m.b8$put(24, tctx.m.b8$at(27));
  ctx.m.b8$put(25, tctx.m.b8$at(26));
  ctx.m.b8$put(26, tctx.m.b8$at(25));
  ctx.m.b8$put(27, tctx.m.b8$at(24));
  ctx.m.b8$put(28, tctx.m.b8$at(31));
  ctx.m.b8$put(29, tctx.m.b8$at(30));
  ctx.m.b8$put(30, tctx.m.b8$at(29));
  ctx.m.b8$put(31, tctx.m.b8$at(28));
  ctx.m.b8$put(32, tctx.m.b8$at(35));
  ctx.m.b8$put(33, tctx.m.b8$at(34));
  ctx.m.b8$put(34, tctx.m.b8$at(33));
  ctx.m.b8$put(35, tctx.m.b8$at(32));
  ctx.m.b8$put(36, tctx.m.b8$at(39));
  ctx.m.b8$put(37, tctx.m.b8$at(38));
  ctx.m.b8$put(38, tctx.m.b8$at(37));
  ctx.m.b8$put(39, tctx.m.b8$at(36));
  ctx.m.b8$put(40, tctx.m.b8$at(43));
  ctx.m.b8$put(41, tctx.m.b8$at(42));
  ctx.m.b8$put(42, tctx.m.b8$at(41));
  ctx.m.b8$put(43, tctx.m.b8$at(40));
  ctx.m.b8$put(44, tctx.m.b8$at(47));
  ctx.m.b8$put(45, tctx.m.b8$at(46));
  ctx.m.b8$put(46, tctx.m.b8$at(45));
  ctx.m.b8$put(47, tctx.m.b8$at(44));
  ctx.m.b8$put(48, tctx.m.b8$at(51));
  ctx.m.b8$put(49, tctx.m.b8$at(50));
  ctx.m.b8$put(50, tctx.m.b8$at(49));
  ctx.m.b8$put(51, tctx.m.b8$at(48));
  ctx.m.b8$put(52, tctx.m.b8$at(55));
  ctx.m.b8$put(53, tctx.m.b8$at(54));
  ctx.m.b8$put(54, tctx.m.b8$at(53));
  ctx.m.b8$put(55, tctx.m.b8$at(52));
  ctx.m.b8$put(56, tctx.m.b8$at(59));
  ctx.m.b8$put(57, tctx.m.b8$at(58));
  ctx.m.b8$put(58, tctx.m.b8$at(57));
  ctx.m.b8$put(59, tctx.m.b8$at(56));
  ctx.m.b8$put(60, tctx.m.b8$at(63));
  ctx.m.b8$put(61, tctx.m.b8$at(62));
  ctx.m.b8$put(62, tctx.m.b8$at(61));
  ctx.m.b8$put(63, tctx.m.b8$at(60));
  a = ctx.h.b32$at(0);
  b = ctx.h.b32$at(1);
  c = ctx.h.b32$at(2);
  d = ctx.h.b32$at(3);
  e = ctx.h.b32$at(4);
  for (t = 0; t < 20; t++) {
    s = t & 0xf;
    if (t >= 16) {
      ctx.m.b32$put(s, (((((ctx.m.b32$at(s + 13 & 0xf) ^ ctx.m.b32$at(s + 8 & 0xf)) >>> 0 ^ ctx.m.b32$at(s + 2 & 0xf)) >>> 0 ^ ctx.m.b32$at(s)) >>> 0 << 1) >>> 0 | (((ctx.m.b32$at(s + 13 & 0xf) ^ ctx.m.b32$at(s + 8 & 0xf)) >>> 0 ^ ctx.m.b32$at(s + 2 & 0xf)) >>> 0 ^ ctx.m.b32$at(s)) >>> 0 >>> 31) >>> 0);
    }
    tmp = ((((((((((a << 5) >>> 0 | a >>> 27) >>> 0) + (((b & c) >>> 0 | (~b >>> 0 & d) >>> 0) >>> 0)) >>> 0) + e) >>> 0) + ctx.m.b32$at(s)) >>> 0) + _K[Math.trunc(t / 20)]) >>> 0;
    e = d;
    d = c;
    c = ((b << 30) >>> 0 | b >>> 2) >>> 0;
    b = a;
    a = tmp;
  }
  for (t = 20; t < 40; t++) {
    s = t & 0xf;
    ctx.m.b32$put(s, (((((ctx.m.b32$at(s + 13 & 0xf) ^ ctx.m.b32$at(s + 8 & 0xf)) >>> 0 ^ ctx.m.b32$at(s + 2 & 0xf)) >>> 0 ^ ctx.m.b32$at(s)) >>> 0 << 1) >>> 0 | (((ctx.m.b32$at(s + 13 & 0xf) ^ ctx.m.b32$at(s + 8 & 0xf)) >>> 0 ^ ctx.m.b32$at(s + 2 & 0xf)) >>> 0 ^ ctx.m.b32$at(s)) >>> 0 >>> 31) >>> 0);
    tmp = ((((((((((a << 5) >>> 0 | a >>> 27) >>> 0) + (((b ^ c) >>> 0 ^ d) >>> 0)) >>> 0) + e) >>> 0) + ctx.m.b32$at(s)) >>> 0) + _K[Math.trunc(t / 20)]) >>> 0;
    e = d;
    d = c;
    c = ((b << 30) >>> 0 | b >>> 2) >>> 0;
    b = a;
    a = tmp;
  }
  for (t = 40; t < 60; t++) {
    s = t & 0xf;
    ctx.m.b32$put(s, (((((ctx.m.b32$at(s + 13 & 0xf) ^ ctx.m.b32$at(s + 8 & 0xf)) >>> 0 ^ ctx.m.b32$at(s + 2 & 0xf)) >>> 0 ^ ctx.m.b32$at(s)) >>> 0 << 1) >>> 0 | (((ctx.m.b32$at(s + 13 & 0xf) ^ ctx.m.b32$at(s + 8 & 0xf)) >>> 0 ^ ctx.m.b32$at(s + 2 & 0xf)) >>> 0 ^ ctx.m.b32$at(s)) >>> 0 >>> 31) >>> 0);
    tmp = ((((((((((a << 5) >>> 0 | a >>> 27) >>> 0) + ((((b & c) >>> 0 | (b & d) >>> 0) >>> 0 | (c & d) >>> 0) >>> 0)) >>> 0) + e) >>> 0) + ctx.m.b32$at(s)) >>> 0) + _K[Math.trunc(t / 20)]) >>> 0;
    e = d;
    d = c;
    c = ((b << 30) >>> 0 | b >>> 2) >>> 0;
    b = a;
    a = tmp;
  }
  for (t = 60; t < 80; t++) {
    s = t & 0xf;
    ctx.m.b32$put(s, (((((ctx.m.b32$at(s + 13 & 0xf) ^ ctx.m.b32$at(s + 8 & 0xf)) >>> 0 ^ ctx.m.b32$at(s + 2 & 0xf)) >>> 0 ^ ctx.m.b32$at(s)) >>> 0 << 1) >>> 0 | (((ctx.m.b32$at(s + 13 & 0xf) ^ ctx.m.b32$at(s + 8 & 0xf)) >>> 0 ^ ctx.m.b32$at(s + 2 & 0xf)) >>> 0 ^ ctx.m.b32$at(s)) >>> 0 >>> 31) >>> 0);
    tmp = ((((((((((a << 5) >>> 0 | a >>> 27) >>> 0) + (((b ^ c) >>> 0 ^ d) >>> 0)) >>> 0) + e) >>> 0) + ctx.m.b32$at(s)) >>> 0) + _K[Math.trunc(t / 20)]) >>> 0;
    e = d;
    d = c;
    c = ((b << 30) >>> 0 | b >>> 2) >>> 0;
    b = a;
    a = tmp;
  }
  ctx.h.b32$put(0, (ctx.h.b32$at(0) + a) >>> 0);
  ctx.h.b32$put(1, (ctx.h.b32$at(1) + b) >>> 0);
  ctx.h.b32$put(2, (ctx.h.b32$at(2) + c) >>> 0);
  ctx.h.b32$put(3, (ctx.h.b32$at(3) + d) >>> 0);
  ctx.h.b32$put(4, (ctx.h.b32$at(4) + e) >>> 0);
  memset(ctx.m.b8, 0, 64);
}

export function sha1_pad(ctx: pg_sha1_ctx): void {
  let padlen: number = 0; // pad length in bytes
  let padstart: number = 0;
  ctx.m.b8$put(ctx.count % 64, 0x80);
  ctx.count = ctx.count + 1;
  ctx.count = ctx.count % 64 & 0xff;
  if (ctx.count % 64 === 0) {
    sha1_step(ctx);
  }
  padstart = ctx.count % 64;
  padlen = 64 - padstart;
  if (padlen < 8) {
    memset(ctx.m.b8.$add(padstart), 0, padlen);
    ctx.count = ctx.count + padlen & 0xff;
    ctx.count = ctx.count % 64 & 0xff;
    sha1_step(ctx);
    padstart = ctx.count % 64; // should be 0
    padlen = 64 - padstart; // should be 64
  }
  memset(ctx.m.b8.$add(padstart), 0, padlen - 8);
  ctx.count = ctx.count + (padlen - 8) & 0xff;
  ctx.count = ctx.count % 64 & 0xff;
  ctx.m.b8$put(ctx.count % 64, ctx.c.b8$at(7));
  ctx.count = ctx.count + 1;
  ctx.count = ctx.count % 64 & 0xff;
  if (ctx.count % 64 === 0) {
    sha1_step(ctx);
  }
  ctx.m.b8$put(ctx.count % 64, ctx.c.b8$at(6));
  ctx.count = ctx.count + 1;
  ctx.count = ctx.count % 64 & 0xff;
  if (ctx.count % 64 === 0) {
    sha1_step(ctx);
  }
  ctx.m.b8$put(ctx.count % 64, ctx.c.b8$at(5));
  ctx.count = ctx.count + 1;
  ctx.count = ctx.count % 64 & 0xff;
  if (ctx.count % 64 === 0) {
    sha1_step(ctx);
  }
  ctx.m.b8$put(ctx.count % 64, ctx.c.b8$at(4));
  ctx.count = ctx.count + 1;
  ctx.count = ctx.count % 64 & 0xff;
  if (ctx.count % 64 === 0) {
    sha1_step(ctx);
  }
  ctx.m.b8$put(ctx.count % 64, ctx.c.b8$at(3));
  ctx.count = ctx.count + 1;
  ctx.count = ctx.count % 64 & 0xff;
  if (ctx.count % 64 === 0) {
    sha1_step(ctx);
  }
  ctx.m.b8$put(ctx.count % 64, ctx.c.b8$at(2));
  ctx.count = ctx.count + 1;
  ctx.count = ctx.count % 64 & 0xff;
  if (ctx.count % 64 === 0) {
    sha1_step(ctx);
  }
  ctx.m.b8$put(ctx.count % 64, ctx.c.b8$at(1));
  ctx.count = ctx.count + 1;
  ctx.count = ctx.count % 64 & 0xff;
  if (ctx.count % 64 === 0) {
    sha1_step(ctx);
  }
  ctx.m.b8$put(ctx.count % 64, ctx.c.b8$at(0));
  ctx.count = ctx.count + 1;
  ctx.count = ctx.count % 64 & 0xff;
  if (ctx.count % 64 === 0) {
    sha1_step(ctx);
  }
}

export function sha1_result(digest0: Ptr, ctx: pg_sha1_ctx): void {
  let digest: Ptr = null;
  digest = digest0;
  digest.$m.u8[digest.$o] = ctx.h.b8$at(3);
  digest.$m.u8[digest.$o + 1] = ctx.h.b8$at(2);
  digest.$m.u8[digest.$o + 2] = ctx.h.b8$at(1);
  digest.$m.u8[digest.$o + 3] = ctx.h.b8$at(0);
  digest.$m.u8[digest.$o + 4] = ctx.h.b8$at(7);
  digest.$m.u8[digest.$o + 5] = ctx.h.b8$at(6);
  digest.$m.u8[digest.$o + 6] = ctx.h.b8$at(5);
  digest.$m.u8[digest.$o + 7] = ctx.h.b8$at(4);
  digest.$m.u8[digest.$o + 8] = ctx.h.b8$at(11);
  digest.$m.u8[digest.$o + 9] = ctx.h.b8$at(10);
  digest.$m.u8[digest.$o + 10] = ctx.h.b8$at(9);
  digest.$m.u8[digest.$o + 11] = ctx.h.b8$at(8);
  digest.$m.u8[digest.$o + 12] = ctx.h.b8$at(15);
  digest.$m.u8[digest.$o + 13] = ctx.h.b8$at(14);
  digest.$m.u8[digest.$o + 14] = ctx.h.b8$at(13);
  digest.$m.u8[digest.$o + 15] = ctx.h.b8$at(12);
  digest.$m.u8[digest.$o + 16] = ctx.h.b8$at(19);
  digest.$m.u8[digest.$o + 17] = ctx.h.b8$at(18);
  digest.$m.u8[digest.$o + 18] = ctx.h.b8$at(17);
  digest.$m.u8[digest.$o + 19] = ctx.h.b8$at(16);
}

// External routines for this SHA1 implementation

/**
 * pg_sha1_init
 *
 * Initialize a SHA1 context.
 */
export function pg_sha1_init(ctx: pg_sha1_ctx): void {
  memset(ctx, 0, pg_sha1_ctx.$size);
  ctx.h.b32$put(0, 0x67452301);
  ctx.h.b32$put(1, 0xefcdab89);
  ctx.h.b32$put(2, 0x98badcfe);
  ctx.h.b32$put(3, 0x10325476);
  ctx.h.b32$put(4, 0xc3d2e1f0);
}

/**
 * pg_sha1_update
 *
 * Update a SHA1 context.
 */
export function pg_sha1_update(ctx: pg_sha1_ctx, data: Ptr, len: number): void {
  let input: Ptr = null;
  let gaplen: number = 0;
  let gapstart: number = 0;
  let off: number = 0;
  let copysiz: number = 0;
  input = data;
  off = 0;
  while (off < len) {
    gapstart = ctx.count % 64;
    gaplen = 64 - gapstart;
    copysiz = gaplen < len - off ? gaplen : len - off;
    memmove(ctx.m.b8.$add(gapstart), input.$add(off), copysiz);
    ctx.count = ctx.count + copysiz & 0xff;
    ctx.count = ctx.count % 64 & 0xff;
    ctx.c.b64$put(0, BigInt.asUintN(64, ctx.c.b64$at(0) + BigInt(copysiz * 8)));
    if (ctx.count % 64 === 0) {
      sha1_step(ctx);
    }
    off += copysiz;
  }
}

/**
 * pg_sha1_final
 *
 * Finalize a SHA1 context.
 */
export function pg_sha1_final(ctx: pg_sha1_ctx, dest: Ptr): void {
  sha1_pad(ctx);
  sha1_result(dest, ctx);
}
