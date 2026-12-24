// md5.c
//   Implements the MD5 Message-Digest Algorithm
//
// Fallback implementation of MD5, as specified in RFC 1321.  This
// implementation is a simple one, in that it needs every input byte
// to be buffered before doing any calculations.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/common/md5.c
import { MD5_BUFLEN } from './md5_int.ts';
import { Arr, Ptr, arrAt, byteArray, memmove, memset } from '../runtime/c.ts';
import type { pg_md5_ctx } from './md5_int.ts';

export const MD5_A0 = 1732584193;
export const MD5_B0 = 4023233417;
export const MD5_C0 = 2562383102;
export const MD5_D0 = 271733878;

// $KAME: md5.c,v 1.3 2000/02/22 14:01:17 itojun Exp $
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
// Integer part of 4294967296 times abs(sin(i)), where i is in radians.
export const T: Arr<number> = new Uint32Array([0, 0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501, 0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821, 0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x2441453, 0xd8a1e681, 0xe7d3fbc8, 0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a, 0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70, 0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x4881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665, 0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1, 0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391]);
export const md5_paddat: Ptr = byteArray([0x80, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 64);

export function md5_calc(b64: Ptr, ctx: pg_md5_ctx): void {
  let A: number = ctx.md5_st.md5_state32$at(0);
  let B: number = ctx.md5_st.md5_state32$at(1);
  let C: number = ctx.md5_st.md5_state32$at(2);
  let D: number = ctx.md5_st.md5_state32$at(3);
  const X: Arr<number> = arrAt(b64, "u32");
  A = (((((A + (((B & C) >>> 0 | (~B >>> 0 & D) >>> 0) >>> 0)) >>> 0) + X[0]) >>> 0) + T[1]) >>> 0;
  A = ((A << 7) >>> 0 | A >>> 25) >>> 0;
  A = (B + A) >>> 0;
  D = (((((D + (((A & B) >>> 0 | (~A >>> 0 & C) >>> 0) >>> 0)) >>> 0) + X[1]) >>> 0) + T[2]) >>> 0;
  D = ((D << 12) >>> 0 | D >>> 20) >>> 0;
  D = (A + D) >>> 0;
  C = (((((C + (((D & A) >>> 0 | (~D >>> 0 & B) >>> 0) >>> 0)) >>> 0) + X[2]) >>> 0) + T[3]) >>> 0;
  C = ((C << 17) >>> 0 | C >>> 15) >>> 0;
  C = (D + C) >>> 0;
  B = (((((B + (((C & D) >>> 0 | (~C >>> 0 & A) >>> 0) >>> 0)) >>> 0) + X[3]) >>> 0) + T[4]) >>> 0;
  B = ((B << 22) >>> 0 | B >>> 10) >>> 0;
  B = (C + B) >>> 0;
  A = (((((A + (((B & C) >>> 0 | (~B >>> 0 & D) >>> 0) >>> 0)) >>> 0) + X[4]) >>> 0) + T[5]) >>> 0;
  A = ((A << 7) >>> 0 | A >>> 25) >>> 0;
  A = (B + A) >>> 0;
  D = (((((D + (((A & B) >>> 0 | (~A >>> 0 & C) >>> 0) >>> 0)) >>> 0) + X[5]) >>> 0) + T[6]) >>> 0;
  D = ((D << 12) >>> 0 | D >>> 20) >>> 0;
  D = (A + D) >>> 0;
  C = (((((C + (((D & A) >>> 0 | (~D >>> 0 & B) >>> 0) >>> 0)) >>> 0) + X[6]) >>> 0) + T[7]) >>> 0;
  C = ((C << 17) >>> 0 | C >>> 15) >>> 0;
  C = (D + C) >>> 0;
  B = (((((B + (((C & D) >>> 0 | (~C >>> 0 & A) >>> 0) >>> 0)) >>> 0) + X[7]) >>> 0) + T[8]) >>> 0;
  B = ((B << 22) >>> 0 | B >>> 10) >>> 0;
  B = (C + B) >>> 0;
  A = (((((A + (((B & C) >>> 0 | (~B >>> 0 & D) >>> 0) >>> 0)) >>> 0) + X[8]) >>> 0) + T[9]) >>> 0;
  A = ((A << 7) >>> 0 | A >>> 25) >>> 0;
  A = (B + A) >>> 0;
  D = (((((D + (((A & B) >>> 0 | (~A >>> 0 & C) >>> 0) >>> 0)) >>> 0) + X[9]) >>> 0) + T[10]) >>> 0;
  D = ((D << 12) >>> 0 | D >>> 20) >>> 0;
  D = (A + D) >>> 0;
  C = (((((C + (((D & A) >>> 0 | (~D >>> 0 & B) >>> 0) >>> 0)) >>> 0) + X[10]) >>> 0) + T[11]) >>> 0;
  C = ((C << 17) >>> 0 | C >>> 15) >>> 0;
  C = (D + C) >>> 0;
  B = (((((B + (((C & D) >>> 0 | (~C >>> 0 & A) >>> 0) >>> 0)) >>> 0) + X[11]) >>> 0) + T[12]) >>> 0;
  B = ((B << 22) >>> 0 | B >>> 10) >>> 0;
  B = (C + B) >>> 0;
  A = (((((A + (((B & C) >>> 0 | (~B >>> 0 & D) >>> 0) >>> 0)) >>> 0) + X[12]) >>> 0) + T[13]) >>> 0;
  A = ((A << 7) >>> 0 | A >>> 25) >>> 0;
  A = (B + A) >>> 0;
  D = (((((D + (((A & B) >>> 0 | (~A >>> 0 & C) >>> 0) >>> 0)) >>> 0) + X[13]) >>> 0) + T[14]) >>> 0;
  D = ((D << 12) >>> 0 | D >>> 20) >>> 0;
  D = (A + D) >>> 0;
  C = (((((C + (((D & A) >>> 0 | (~D >>> 0 & B) >>> 0) >>> 0)) >>> 0) + X[14]) >>> 0) + T[15]) >>> 0;
  C = ((C << 17) >>> 0 | C >>> 15) >>> 0;
  C = (D + C) >>> 0;
  B = (((((B + (((C & D) >>> 0 | (~C >>> 0 & A) >>> 0) >>> 0)) >>> 0) + X[15]) >>> 0) + T[16]) >>> 0;
  B = ((B << 22) >>> 0 | B >>> 10) >>> 0;
  B = (C + B) >>> 0;
  A = (((((A + (((B & D) >>> 0 | (C & ~D >>> 0) >>> 0) >>> 0)) >>> 0) + X[1]) >>> 0) + T[17]) >>> 0;
  A = ((A << 5) >>> 0 | A >>> 27) >>> 0;
  A = (B + A) >>> 0;
  D = (((((D + (((A & C) >>> 0 | (B & ~C >>> 0) >>> 0) >>> 0)) >>> 0) + X[6]) >>> 0) + T[18]) >>> 0;
  D = ((D << 9) >>> 0 | D >>> 23) >>> 0;
  D = (A + D) >>> 0;
  C = (((((C + (((D & B) >>> 0 | (A & ~B >>> 0) >>> 0) >>> 0)) >>> 0) + X[11]) >>> 0) + T[19]) >>> 0;
  C = ((C << 14) >>> 0 | C >>> 18) >>> 0;
  C = (D + C) >>> 0;
  B = (((((B + (((C & A) >>> 0 | (D & ~A >>> 0) >>> 0) >>> 0)) >>> 0) + X[0]) >>> 0) + T[20]) >>> 0;
  B = ((B << 20) >>> 0 | B >>> 12) >>> 0;
  B = (C + B) >>> 0;
  A = (((((A + (((B & D) >>> 0 | (C & ~D >>> 0) >>> 0) >>> 0)) >>> 0) + X[5]) >>> 0) + T[21]) >>> 0;
  A = ((A << 5) >>> 0 | A >>> 27) >>> 0;
  A = (B + A) >>> 0;
  D = (((((D + (((A & C) >>> 0 | (B & ~C >>> 0) >>> 0) >>> 0)) >>> 0) + X[10]) >>> 0) + T[22]) >>> 0;
  D = ((D << 9) >>> 0 | D >>> 23) >>> 0;
  D = (A + D) >>> 0;
  C = (((((C + (((D & B) >>> 0 | (A & ~B >>> 0) >>> 0) >>> 0)) >>> 0) + X[15]) >>> 0) + T[23]) >>> 0;
  C = ((C << 14) >>> 0 | C >>> 18) >>> 0;
  C = (D + C) >>> 0;
  B = (((((B + (((C & A) >>> 0 | (D & ~A >>> 0) >>> 0) >>> 0)) >>> 0) + X[4]) >>> 0) + T[24]) >>> 0;
  B = ((B << 20) >>> 0 | B >>> 12) >>> 0;
  B = (C + B) >>> 0;
  A = (((((A + (((B & D) >>> 0 | (C & ~D >>> 0) >>> 0) >>> 0)) >>> 0) + X[9]) >>> 0) + T[25]) >>> 0;
  A = ((A << 5) >>> 0 | A >>> 27) >>> 0;
  A = (B + A) >>> 0;
  D = (((((D + (((A & C) >>> 0 | (B & ~C >>> 0) >>> 0) >>> 0)) >>> 0) + X[14]) >>> 0) + T[26]) >>> 0;
  D = ((D << 9) >>> 0 | D >>> 23) >>> 0;
  D = (A + D) >>> 0;
  C = (((((C + (((D & B) >>> 0 | (A & ~B >>> 0) >>> 0) >>> 0)) >>> 0) + X[3]) >>> 0) + T[27]) >>> 0;
  C = ((C << 14) >>> 0 | C >>> 18) >>> 0;
  C = (D + C) >>> 0;
  B = (((((B + (((C & A) >>> 0 | (D & ~A >>> 0) >>> 0) >>> 0)) >>> 0) + X[8]) >>> 0) + T[28]) >>> 0;
  B = ((B << 20) >>> 0 | B >>> 12) >>> 0;
  B = (C + B) >>> 0;
  A = (((((A + (((B & D) >>> 0 | (C & ~D >>> 0) >>> 0) >>> 0)) >>> 0) + X[13]) >>> 0) + T[29]) >>> 0;
  A = ((A << 5) >>> 0 | A >>> 27) >>> 0;
  A = (B + A) >>> 0;
  D = (((((D + (((A & C) >>> 0 | (B & ~C >>> 0) >>> 0) >>> 0)) >>> 0) + X[2]) >>> 0) + T[30]) >>> 0;
  D = ((D << 9) >>> 0 | D >>> 23) >>> 0;
  D = (A + D) >>> 0;
  C = (((((C + (((D & B) >>> 0 | (A & ~B >>> 0) >>> 0) >>> 0)) >>> 0) + X[7]) >>> 0) + T[31]) >>> 0;
  C = ((C << 14) >>> 0 | C >>> 18) >>> 0;
  C = (D + C) >>> 0;
  B = (((((B + (((C & A) >>> 0 | (D & ~A >>> 0) >>> 0) >>> 0)) >>> 0) + X[12]) >>> 0) + T[32]) >>> 0;
  B = ((B << 20) >>> 0 | B >>> 12) >>> 0;
  B = (C + B) >>> 0;
  A = (((((A + (((B ^ C) >>> 0 ^ D) >>> 0)) >>> 0) + X[5]) >>> 0) + T[33]) >>> 0;
  A = ((A << 4) >>> 0 | A >>> 28) >>> 0;
  A = (B + A) >>> 0;
  D = (((((D + (((A ^ B) >>> 0 ^ C) >>> 0)) >>> 0) + X[8]) >>> 0) + T[34]) >>> 0;
  D = ((D << 11) >>> 0 | D >>> 21) >>> 0;
  D = (A + D) >>> 0;
  C = (((((C + (((D ^ A) >>> 0 ^ B) >>> 0)) >>> 0) + X[11]) >>> 0) + T[35]) >>> 0;
  C = ((C << 16) >>> 0 | C >>> 16) >>> 0;
  C = (D + C) >>> 0;
  B = (((((B + (((C ^ D) >>> 0 ^ A) >>> 0)) >>> 0) + X[14]) >>> 0) + T[36]) >>> 0;
  B = ((B << 23) >>> 0 | B >>> 9) >>> 0;
  B = (C + B) >>> 0;
  A = (((((A + (((B ^ C) >>> 0 ^ D) >>> 0)) >>> 0) + X[1]) >>> 0) + T[37]) >>> 0;
  A = ((A << 4) >>> 0 | A >>> 28) >>> 0;
  A = (B + A) >>> 0;
  D = (((((D + (((A ^ B) >>> 0 ^ C) >>> 0)) >>> 0) + X[4]) >>> 0) + T[38]) >>> 0;
  D = ((D << 11) >>> 0 | D >>> 21) >>> 0;
  D = (A + D) >>> 0;
  C = (((((C + (((D ^ A) >>> 0 ^ B) >>> 0)) >>> 0) + X[7]) >>> 0) + T[39]) >>> 0;
  C = ((C << 16) >>> 0 | C >>> 16) >>> 0;
  C = (D + C) >>> 0;
  B = (((((B + (((C ^ D) >>> 0 ^ A) >>> 0)) >>> 0) + X[10]) >>> 0) + T[40]) >>> 0;
  B = ((B << 23) >>> 0 | B >>> 9) >>> 0;
  B = (C + B) >>> 0;
  A = (((((A + (((B ^ C) >>> 0 ^ D) >>> 0)) >>> 0) + X[13]) >>> 0) + T[41]) >>> 0;
  A = ((A << 4) >>> 0 | A >>> 28) >>> 0;
  A = (B + A) >>> 0;
  D = (((((D + (((A ^ B) >>> 0 ^ C) >>> 0)) >>> 0) + X[0]) >>> 0) + T[42]) >>> 0;
  D = ((D << 11) >>> 0 | D >>> 21) >>> 0;
  D = (A + D) >>> 0;
  C = (((((C + (((D ^ A) >>> 0 ^ B) >>> 0)) >>> 0) + X[3]) >>> 0) + T[43]) >>> 0;
  C = ((C << 16) >>> 0 | C >>> 16) >>> 0;
  C = (D + C) >>> 0;
  B = (((((B + (((C ^ D) >>> 0 ^ A) >>> 0)) >>> 0) + X[6]) >>> 0) + T[44]) >>> 0;
  B = ((B << 23) >>> 0 | B >>> 9) >>> 0;
  B = (C + B) >>> 0;
  A = (((((A + (((B ^ C) >>> 0 ^ D) >>> 0)) >>> 0) + X[9]) >>> 0) + T[45]) >>> 0;
  A = ((A << 4) >>> 0 | A >>> 28) >>> 0;
  A = (B + A) >>> 0;
  D = (((((D + (((A ^ B) >>> 0 ^ C) >>> 0)) >>> 0) + X[12]) >>> 0) + T[46]) >>> 0;
  D = ((D << 11) >>> 0 | D >>> 21) >>> 0;
  D = (A + D) >>> 0;
  C = (((((C + (((D ^ A) >>> 0 ^ B) >>> 0)) >>> 0) + X[15]) >>> 0) + T[47]) >>> 0;
  C = ((C << 16) >>> 0 | C >>> 16) >>> 0;
  C = (D + C) >>> 0;
  B = (((((B + (((C ^ D) >>> 0 ^ A) >>> 0)) >>> 0) + X[2]) >>> 0) + T[48]) >>> 0;
  B = ((B << 23) >>> 0 | B >>> 9) >>> 0;
  B = (C + B) >>> 0;
  A = (((((A + ((C ^ (B | ~D >>> 0) >>> 0) >>> 0)) >>> 0) + X[0]) >>> 0) + T[49]) >>> 0;
  A = ((A << 6) >>> 0 | A >>> 26) >>> 0;
  A = (B + A) >>> 0;
  D = (((((D + ((B ^ (A | ~C >>> 0) >>> 0) >>> 0)) >>> 0) + X[7]) >>> 0) + T[50]) >>> 0;
  D = ((D << 10) >>> 0 | D >>> 22) >>> 0;
  D = (A + D) >>> 0;
  C = (((((C + ((A ^ (D | ~B >>> 0) >>> 0) >>> 0)) >>> 0) + X[14]) >>> 0) + T[51]) >>> 0;
  C = ((C << 15) >>> 0 | C >>> 17) >>> 0;
  C = (D + C) >>> 0;
  B = (((((B + ((D ^ (C | ~A >>> 0) >>> 0) >>> 0)) >>> 0) + X[5]) >>> 0) + T[52]) >>> 0;
  B = ((B << 21) >>> 0 | B >>> 11) >>> 0;
  B = (C + B) >>> 0;
  A = (((((A + ((C ^ (B | ~D >>> 0) >>> 0) >>> 0)) >>> 0) + X[12]) >>> 0) + T[53]) >>> 0;
  A = ((A << 6) >>> 0 | A >>> 26) >>> 0;
  A = (B + A) >>> 0;
  D = (((((D + ((B ^ (A | ~C >>> 0) >>> 0) >>> 0)) >>> 0) + X[3]) >>> 0) + T[54]) >>> 0;
  D = ((D << 10) >>> 0 | D >>> 22) >>> 0;
  D = (A + D) >>> 0;
  C = (((((C + ((A ^ (D | ~B >>> 0) >>> 0) >>> 0)) >>> 0) + X[10]) >>> 0) + T[55]) >>> 0;
  C = ((C << 15) >>> 0 | C >>> 17) >>> 0;
  C = (D + C) >>> 0;
  B = (((((B + ((D ^ (C | ~A >>> 0) >>> 0) >>> 0)) >>> 0) + X[1]) >>> 0) + T[56]) >>> 0;
  B = ((B << 21) >>> 0 | B >>> 11) >>> 0;
  B = (C + B) >>> 0;
  A = (((((A + ((C ^ (B | ~D >>> 0) >>> 0) >>> 0)) >>> 0) + X[8]) >>> 0) + T[57]) >>> 0;
  A = ((A << 6) >>> 0 | A >>> 26) >>> 0;
  A = (B + A) >>> 0;
  D = (((((D + ((B ^ (A | ~C >>> 0) >>> 0) >>> 0)) >>> 0) + X[15]) >>> 0) + T[58]) >>> 0;
  D = ((D << 10) >>> 0 | D >>> 22) >>> 0;
  D = (A + D) >>> 0;
  C = (((((C + ((A ^ (D | ~B >>> 0) >>> 0) >>> 0)) >>> 0) + X[6]) >>> 0) + T[59]) >>> 0;
  C = ((C << 15) >>> 0 | C >>> 17) >>> 0;
  C = (D + C) >>> 0;
  B = (((((B + ((D ^ (C | ~A >>> 0) >>> 0) >>> 0)) >>> 0) + X[13]) >>> 0) + T[60]) >>> 0;
  B = ((B << 21) >>> 0 | B >>> 11) >>> 0;
  B = (C + B) >>> 0;
  A = (((((A + ((C ^ (B | ~D >>> 0) >>> 0) >>> 0)) >>> 0) + X[4]) >>> 0) + T[61]) >>> 0;
  A = ((A << 6) >>> 0 | A >>> 26) >>> 0;
  A = (B + A) >>> 0;
  D = (((((D + ((B ^ (A | ~C >>> 0) >>> 0) >>> 0)) >>> 0) + X[11]) >>> 0) + T[62]) >>> 0;
  D = ((D << 10) >>> 0 | D >>> 22) >>> 0;
  D = (A + D) >>> 0;
  C = (((((C + ((A ^ (D | ~B >>> 0) >>> 0) >>> 0)) >>> 0) + X[2]) >>> 0) + T[63]) >>> 0;
  C = ((C << 15) >>> 0 | C >>> 17) >>> 0;
  C = (D + C) >>> 0;
  B = (((((B + ((D ^ (C | ~A >>> 0) >>> 0) >>> 0)) >>> 0) + X[9]) >>> 0) + T[64]) >>> 0;
  B = ((B << 21) >>> 0 | B >>> 11) >>> 0;
  B = (C + B) >>> 0;
  ctx.md5_st.md5_state32$put(0, (ctx.md5_st.md5_state32$at(0) + A) >>> 0);
  ctx.md5_st.md5_state32$put(1, (ctx.md5_st.md5_state32$at(1) + B) >>> 0);
  ctx.md5_st.md5_state32$put(2, (ctx.md5_st.md5_state32$at(2) + C) >>> 0);
  ctx.md5_st.md5_state32$put(3, (ctx.md5_st.md5_state32$at(3) + D) >>> 0);
}

export function md5_pad(ctx: pg_md5_ctx): void {
  let gap: number = 0;
  // Don't count up padding. Keep md5_n.
  gap = (MD5_BUFLEN - ctx.md5_i) >>> 0;
  if (gap > 8) {
    memmove(ctx.md5_buf.$add(ctx.md5_i), md5_paddat, gap - 8);
  } else {
    // including gap == 8
    memmove(ctx.md5_buf.$add(ctx.md5_i), md5_paddat, gap);
    md5_calc(ctx.md5_buf, ctx);
    memmove(ctx.md5_buf, md5_paddat.$add(gap), MD5_BUFLEN - 8);
  }
  // 8 byte word
  memmove(ctx.md5_buf.$add(56), ctx.md5_count.md5_count8, 8);
  md5_calc(ctx.md5_buf, ctx);
}

export function md5_result(digest: Ptr, ctx: pg_md5_ctx): void {
  // 4 byte words
  memmove(digest, ctx.md5_st.md5_state8, 16);
}

// External routines for this MD5 implementation

/**
 * pg_md5_init
 *
 * Initialize a MD5 context.
 */
export function pg_md5_init(ctx: pg_md5_ctx): void {
  ctx.$m.setU64(ctx.$o + 16 /* md5_count.md5_count64 */, 0n);
  ctx.md5_i = 0;
  ctx.md5_st.md5_state32$put(0, MD5_A0);
  ctx.md5_st.md5_state32$put(1, MD5_B0);
  ctx.md5_st.md5_state32$put(2, MD5_C0);
  ctx.md5_st.md5_state32$put(3, MD5_D0);
  memset(ctx.md5_buf, 0, 64);
}

/**
 * pg_md5_update
 *
 * Update a MD5 context.
 */
export function pg_md5_update(ctx: pg_md5_ctx, data: Ptr, len: number): void {
  let gap: number = 0;
  let i: number = 0;
  ctx.$m.setU64(ctx.$o + 16 /* md5_count.md5_count64 */, BigInt.asUintN(64, ctx.$m.getU64(ctx.$o + 16 /* md5_count.md5_count64 */) + BigInt(len * 8))); // byte to bit
  gap = (MD5_BUFLEN - ctx.md5_i) >>> 0;
  if (len >= gap) {
    memmove(ctx.md5_buf.$add(ctx.md5_i), data, gap);
    md5_calc(ctx.md5_buf, ctx);
    for (i = gap; (i + MD5_BUFLEN) >>> 0 <= len; i = (i + MD5_BUFLEN) >>> 0) {
      md5_calc(data.$add(i), ctx);
    }
    ctx.md5_i = len - i >>> 0;
    memmove(ctx.md5_buf, data.$add(i), ctx.md5_i);
  } else {
    memmove(ctx.md5_buf.$add(ctx.md5_i), data, len);
    ctx.md5_i = ctx.md5_i + len >>> 0;
  }
}

/**
 * pg_md5_final
 *
 * Finalize a MD5 context.
 */
export function pg_md5_final(ctx: pg_md5_ctx, dest: Ptr): void {
  md5_pad(ctx);
  md5_result(dest, ctx);
}
