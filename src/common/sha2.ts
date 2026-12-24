// sha2.c
//    SHA functions for SHA-224, SHA-256, SHA-384 and SHA-512.
//
// This includes the fallback implementation for SHA2 cryptographic
// hashes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/common/sha2.c
import { pg_sha224_ctx, pg_sha384_ctx } from './sha2_int.ts';
import { PG_SHA224_DIGEST_LENGTH, PG_SHA256_BLOCK_LENGTH, PG_SHA256_DIGEST_LENGTH, PG_SHA384_BLOCK_LENGTH, PG_SHA384_DIGEST_LENGTH, PG_SHA512_BLOCK_LENGTH, PG_SHA512_DIGEST_LENGTH } from '../include/common/sha2.ts';
import { Arr, Ptr, and64, arrAt, copyAs, copyNumbers, memOf, memcpy, memset, offOf, or64, ptrTo, shl64, shr64 } from '../runtime/c.ts';

export const PG_SHA256_SHORT_BLOCK_LENGTH = 56;
export const PG_SHA512_SHORT_BLOCK_LENGTH = 112;

// $OpenBSD: sha2.c,v 1.6 2004/05/03 02:57:36 millert Exp $
// FILE:  sha2.c
// AUTHOR:  Aaron D. Gifford <me@aarongifford.com>
//
// Copyright (c) 2000-2001, Aaron D. Gifford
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
// 3. Neither the name of the copyright holder nor the names of contributors
//   may be used to endorse or promote products derived from this software
//   without specific prior written permission.
//
// THIS SOFTWARE IS PROVIDED BY THE AUTHOR AND CONTRIBUTOR(S) ``AS IS'' AND
// ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
// IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
// ARE DISCLAIMED.  IN NO EVENT SHALL THE AUTHOR OR CONTRIBUTOR(S) BE LIABLE
// FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
// DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS
// OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION)
// HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT
// LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY
// OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF
// SUCH DAMAGE.
//
// $From: sha2.c,v 1.1 2001/11/08 00:01:51 adg Exp adg $
// In backend, use palloc/pfree to ease the error handling.  In frontend,
// use malloc to be able to return a failure status back to the caller.
// UNROLLED TRANSFORM LOOP NOTE:
// You can define SHA2_UNROLL_TRANSFORM to use the unrolled transform
// loop version for the hash transform rounds (defined using macros
// later in this file).  Either define on the command line, for example:
//
//  cc -DSHA2_UNROLL_TRANSFORM -o sha2 sha2.c sha2prog.c
//
// or define below:
//
//  #define SHA2_UNROLL_TRANSFORM
// SHA-256/384/512 Various Length Definitions
// ENDIAN REVERSAL MACROS
// not bigendian
// Macro for incrementally adding the unsigned 64-bit integer n to the
// unsigned 128-bit integer (represented using a two-element array of
// 64-bit words):
// THE SIX LOGICAL FUNCTIONS
// Bit shifting and rotation (used by the six SHA-XYZ logical functions:
//
//  NOTE:  The naming of R and S appears backwards here (R is a SHIFT and
//  S is a ROTATION) because the SHA-256/384/512 description document
//  (see http://www.iwar.org.uk/comsec/resources/cipher/sha256-384-512.pdf)
//  uses this same "backwards" definition.
// Shift-right (used in SHA-256, SHA-384, and SHA-512):
// 32-bit Rotate-right (used in SHA-256):
// 64-bit Rotate-right (used in SHA-384 and SHA-512):
// Two of six logical functions used in SHA-256, SHA-384, and SHA-512:
// Four of six logical functions used in SHA-256:
// Four of six logical functions used in SHA-384 and SHA-512:
// INTERNAL FUNCTION PROTOTYPES
// NOTE: These should not be accessed directly from outside this
// library -- they are intended for private internal visibility/use
// only.
// SHA-XYZ INITIAL HASH VALUES AND CONSTANTS
// Hash constant words K for SHA-256:
export const K256: Arr<number> = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0xfc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x6ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);

// Initial hash value H for SHA-224:
export const sha224_initial_hash_value: Arr<number> = new Uint32Array([0xc1059ed8, 0x367cd507, 0x3070dd17, 0xf70e5939, 0xffc00b31, 0x68581511, 0x64f98fa7, 0xbefa4fa4]);

// Initial hash value H for SHA-256:
export const sha256_initial_hash_value: Arr<number> = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);

// Hash constant words K for SHA-384 and SHA-512:
export const K512: Arr<bigint> = new BigUint64Array([4794697086780616226n, 8158064640168781261n, 13096744586834688815n, 16840607885511220156n, 4131703408338449720n, 6480981068601479193n, 10538285296894168987n, 12329834152419229976n, 15566598209576043074n, 1334009975649890238n, 2608012711638119052n, 6128411473006802146n, 8268148722764581231n, 9286055187155687089n, 11230858885718282805n, 13951009754708518548n, 16472876342353939154n, 17275323862435702243n, 1135362057144423861n, 2597628984639134821n, 3308224258029322869n, 5365058923640841347n, 6679025012923562964n, 8573033837759648693n, 10970295158949994411n, 12119686244451234320n, 12683024718118986047n, 13788192230050041572n, 14330467153632333762n, 15395433587784984357n, 489312712824947311n, 1452737877330783856n, 2861767655752347644n, 3322285676063803686n, 5560940570517711597n, 5996557281743188959n, 7280758554555802590n, 8532644243296465576n, 9350256976987008742n, 10552545826968843579n, 11727347734174303076n, 12113106623233404929n, 14000437183269869457n, 14369950271660146224n, 15101387698204529176n, 15463397548674623760n, 17586052441742319658n, 1182934255886127544n, 1847814050463011016n, 2177327727835720531n, 2830643537854262169n, 3796741975233480872n, 4115178125766777443n, 5681478168544905931n, 6601373596472566643n, 7507060721942968483n, 8399075790359081724n, 8693463985226723168n, 9568029438360202098n, 10144078919501101548n, 10430055236837252648n, 11840083180663258601n, 13761210420658862357n, 14299343276471374635n, 14566680578165727644n, 15097957966210449927n, 16922976911328602910n, 17689382322260857208n, 500013540394364858n, 748580250866718886n, 1242879168328830382n, 1977374033974150939n, 2944078676154940804n, 3659926193048069267n, 4368137639120453308n, 4836135668995329356n, 5532061633213252278n, 6448918945643986474n, 6902733635092675308n, 7801388544844847127n]);

// Initial hash value H for SHA-384
export const sha384_initial_hash_value: Arr<bigint> = new BigUint64Array([14680500436340154072n, 7105036623409894663n, 10473403895298186519n, 1526699215303891257n, 7436329637833083697n, 10282925794625328401n, 15784041429090275239n, 5167115440072839076n]);

// Initial hash value H for SHA-512
export const sha512_initial_hash_value: Arr<bigint> = new BigUint64Array([7640891576956012808n, 13503953896175478587n, 4354685564936845355n, 11912009170470909681n, 5840696475078001361n, 11170449401992604703n, 2270897969802886507n, 6620516959819538809n]);

/** SHA-256: */
export function pg_sha256_init(context: pg_sha224_ctx): void {
  if (context === null) {
    return;
  }
  copyNumbers(context.state, 0, sha256_initial_hash_value, 0, "u32", PG_SHA256_DIGEST_LENGTH);
  memset(context.buffer, 0, PG_SHA256_BLOCK_LENGTH);
  context.bitcount = 0n;
}

/** SHA2_UNROLL_TRANSFORM */
export function SHA256_Transform(context: pg_sha224_ctx, data_in: Ptr): void {
  let data$ = memOf(data_in), data = offOf(data_in);
  let a: number = 0;
  let b: number = 0;
  let c: number = 0;
  let d: number = 0;
  let e: number = 0;
  let f: number = 0;
  let g: number = 0;
  let h: number = 0;
  let s0: number = 0;
  let s1: number = 0;
  let T1: number = 0;
  let T2: number = 0;
  let W256: Arr<number> = null;
  let j: number = 0;
  W256 = arrAt(context.buffer, "u32");
  // Initialize registers with the prev. intermediate value
  a = context.state$at(0);
  b = context.state$at(1);
  c = context.state$at(2);
  d = context.state$at(3);
  e = context.state$at(4);
  f = context.state$at(5);
  g = context.state$at(6);
  h = context.state$at(7);
  j = 0;
  do {
    W256[j] = (((data$.u8[data + 3] | (data$.u8[data + 2] << 8) >>> 0) >>> 0 | (data$.u8[data + 1] << 16) >>> 0) >>> 0 | (data$.u8[data] << 24) >>> 0) >>> 0;
    data += 4;
    // Apply the SHA-256 compression function to update a..h
    T1 = (((((((h + ((((e >>> 6 | (e << 26) >>> 0) >>> 0 ^ (e >>> 11 | (e << 21) >>> 0) >>> 0) >>> 0 ^ (e >>> 25 | (e << 7) >>> 0) >>> 0) >>> 0)) >>> 0) + (((e & f) >>> 0 ^ (~e >>> 0 & g) >>> 0) >>> 0)) >>> 0) + K256[j]) >>> 0) + W256[j]) >>> 0;
    T2 = (((((a >>> 2 | (a << 30) >>> 0) >>> 0 ^ (a >>> 13 | (a << 19) >>> 0) >>> 0) >>> 0 ^ (a >>> 22 | (a << 10) >>> 0) >>> 0) >>> 0) + ((((a & b) >>> 0 ^ (a & c) >>> 0) >>> 0 ^ (b & c) >>> 0) >>> 0)) >>> 0;
    h = g;
    g = f;
    f = e;
    e = (d + T1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (T1 + T2) >>> 0;
    j++;
  } while (j < 16);
  do {
    // Part of the message block expansion:
    s0 = W256[j + 1 & 0xf];
    s0 = (((s0 >>> 7 | (s0 << 25) >>> 0) >>> 0 ^ (s0 >>> 18 | (s0 << 14) >>> 0) >>> 0) >>> 0 ^ s0 >>> 3) >>> 0;
    s1 = W256[j + 14 & 0xf];
    s1 = (((s1 >>> 17 | (s1 << 15) >>> 0) >>> 0 ^ (s1 >>> 19 | (s1 << 13) >>> 0) >>> 0) >>> 0 ^ s1 >>> 10) >>> 0;
    // Apply the SHA-256 compression function to update a..h
    T1 = (((((((h + ((((e >>> 6 | (e << 26) >>> 0) >>> 0 ^ (e >>> 11 | (e << 21) >>> 0) >>> 0) >>> 0 ^ (e >>> 25 | (e << 7) >>> 0) >>> 0) >>> 0)) >>> 0) + (((e & f) >>> 0 ^ (~e >>> 0 & g) >>> 0) >>> 0)) >>> 0) + K256[j]) >>> 0) + (W256[j & 0xf] = (W256[j & 0xf] + ((((s1 + W256[j + 9 & 0xf]) >>> 0) + s0) >>> 0)) >>> 0)) >>> 0;
    T2 = (((((a >>> 2 | (a << 30) >>> 0) >>> 0 ^ (a >>> 13 | (a << 19) >>> 0) >>> 0) >>> 0 ^ (a >>> 22 | (a << 10) >>> 0) >>> 0) >>> 0) + ((((a & b) >>> 0 ^ (a & c) >>> 0) >>> 0 ^ (b & c) >>> 0) >>> 0)) >>> 0;
    h = g;
    g = f;
    f = e;
    e = (d + T1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (T1 + T2) >>> 0;
    j++;
  } while (j < 64);
  // Compute the current intermediate hash value
  context.state$put(0, (context.state$at(0) + a) >>> 0);
  context.state$put(1, (context.state$at(1) + b) >>> 0);
  context.state$put(2, (context.state$at(2) + c) >>> 0);
  context.state$put(3, (context.state$at(3) + d) >>> 0);
  context.state$put(4, (context.state$at(4) + e) >>> 0);
  context.state$put(5, (context.state$at(5) + f) >>> 0);
  context.state$put(6, (context.state$at(6) + g) >>> 0);
  context.state$put(7, (context.state$at(7) + h) >>> 0);
  // Clean up
  a = b = c = d = e = f = g = h = T1 = T2 = 0;
}

/** SHA2_UNROLL_TRANSFORM */
export function pg_sha256_update(context: pg_sha224_ctx, data_in: Ptr, len: number): void {
  let data$ = memOf(data_in), data = offOf(data_in);
  let freespace: number = 0;
  let usedspace: number = 0;
  // Calling with no data is valid (we do nothing)
  if (len === 0) {
    return;
  }
  usedspace = Number((context.bitcount >> 3n) % 64n);
  if (usedspace > 0) {
    // Calculate how much free space is available in the buffer
    freespace = PG_SHA256_BLOCK_LENGTH - usedspace;
    if (len >= freespace) {
      // Fill the buffer completely and process it
      memcpy(context.buffer.$add(usedspace), ptrTo(data$, data), freespace);
      context.bitcount = BigInt.asUintN(64, context.bitcount + BigInt(shl64(freespace, 3)));
      len -= freespace;
      data += freespace;
      SHA256_Transform(context, context.buffer);
    } else {
      // The buffer is not yet full
      memcpy(context.buffer.$add(usedspace), ptrTo(data$, data), len);
      context.bitcount = BigInt.asUintN(64, context.bitcount + BigInt(shl64(len, 3)));
      // Clean up:
      usedspace = freespace = 0;
      return;
    }
  }
  while (len >= PG_SHA256_BLOCK_LENGTH) {
    // Process as many complete blocks as we can
    SHA256_Transform(context, ptrTo(data$, data));
    context.bitcount = BigInt.asUintN(64, context.bitcount + 512n);
    len -= 64;
    data += PG_SHA256_BLOCK_LENGTH;
  }
  if (len > 0) {
    // There's left-overs, so save 'em
    memcpy(context.buffer, ptrTo(data$, data), len);
    context.bitcount = BigInt.asUintN(64, context.bitcount + BigInt(shl64(len, 3)));
  }
  // Clean up:
  usedspace = freespace = 0;
}

export function SHA256_Last(context: pg_sha224_ctx): void {
  let usedspace: number = 0;
  usedspace = Number(BigInt.asUintN(32, (context.bitcount >> 3n) % 64n));
  {
    // Convert FROM host byte order
    let tmp: bigint = context.bitcount;
    tmp = tmp >> 32n | BigInt.asUintN(64, tmp << 32n);
    tmp = (tmp & 0xff00ff00ff00ff00n) >> 8n | BigInt.asUintN(64, (tmp & 0xff00ff00ff00ffn) << 8n);
    context.bitcount = (tmp & 0xffff0000ffff0000n) >> 16n | BigInt.asUintN(64, (tmp & 281470681808895n) << 16n);
  }
  if (usedspace > 0) {
    // Begin padding with a 1 bit:
    context.buffer$put(usedspace++, 0x80);
    if (usedspace <= PG_SHA256_SHORT_BLOCK_LENGTH) {
      // Set-up for the last transform:
      memset(context.buffer.$add(usedspace), 0, (PG_SHA256_SHORT_BLOCK_LENGTH - usedspace) >>> 0);
    } else {
      if (usedspace < PG_SHA256_BLOCK_LENGTH) {
        memset(context.buffer.$add(usedspace), 0, (PG_SHA256_BLOCK_LENGTH - usedspace) >>> 0);
      }
      // Do second-to-last transform:
      SHA256_Transform(context, context.buffer);
      // And set-up for the last transform:
      memset(context.buffer, 0, PG_SHA256_SHORT_BLOCK_LENGTH);
    }
  } else {
    // Set-up for the last transform:
    memset(context.buffer, 0, PG_SHA256_SHORT_BLOCK_LENGTH);
    // Begin padding with a 1 bit:
    context.buffer.$put(0, 0x80);
  }
  // Set the bit count:
  arrAt(context.buffer.$add(PG_SHA256_SHORT_BLOCK_LENGTH), "u64")[0] = context.bitcount;
  // Final transform:
  SHA256_Transform(context, context.buffer);
}

export function pg_sha256_final(context: pg_sha224_ctx, digest: Ptr): void {
  // If no digest buffer is passed, we don't bother doing this:
  if (digest !== null) {
    SHA256_Last(context);
    {
      // Convert TO host byte order
      let j: number = 0;
      for (j = 0; j < 8; j++) {
        {
          let tmp: number = context.state$at(j);
          tmp = (tmp >>> 16 | (tmp << 16) >>> 0) >>> 0;
          context.state$put(j, or64(shr64(and64(tmp, 0xff00ff00), 8), shl64(tmp & 0xff00ff, 8)) >>> 0);
        }
      }
    }
    copyAs(digest, "mem", context.state, "u32", PG_SHA256_DIGEST_LENGTH);
  }
  // Clean up state data:
  memset(context, 0, pg_sha224_ctx.$size);
}

/** SHA-512: */
export function pg_sha512_init(context: pg_sha384_ctx): void {
  if (context === null) {
    return;
  }
  copyNumbers(context.state, 0, sha512_initial_hash_value, 0, "u64", PG_SHA512_DIGEST_LENGTH);
  memset(context.buffer, 0, PG_SHA512_BLOCK_LENGTH);
  context.bitcount$put(0, context.bitcount$put(1, 0n));
}

/** SHA2_UNROLL_TRANSFORM */
export function SHA512_Transform(context: pg_sha384_ctx, data_in: Ptr): void {
  let data$ = memOf(data_in), data = offOf(data_in);
  let a: bigint = 0n;
  let b: bigint = 0n;
  let c: bigint = 0n;
  let d: bigint = 0n;
  let e: bigint = 0n;
  let f: bigint = 0n;
  let g: bigint = 0n;
  let h: bigint = 0n;
  let s0: bigint = 0n;
  let s1: bigint = 0n;
  let T1: bigint = 0n;
  let T2: bigint = 0n;
  const W512: Arr<bigint> = arrAt(context.buffer, "u64");
  let j: number = 0;
  // Initialize registers with the prev. intermediate value
  a = context.state$at(0);
  b = context.state$at(1);
  c = context.state$at(2);
  d = context.state$at(3);
  e = context.state$at(4);
  f = context.state$at(5);
  g = context.state$at(6);
  h = context.state$at(7);
  j = 0;
  do {
    W512[j] = BigInt(data$.u8[data + 7]) | BigInt.asUintN(64, BigInt(data$.u8[data + 6]) << 8n) | BigInt.asUintN(64, BigInt(data$.u8[data + 5]) << 16n) | BigInt.asUintN(64, BigInt(data$.u8[data + 4]) << 24n) | BigInt.asUintN(64, BigInt(data$.u8[data + 3]) << 32n) | BigInt.asUintN(64, BigInt(data$.u8[data + 2]) << 40n) | BigInt.asUintN(64, BigInt(data$.u8[data + 1]) << 48n) | BigInt.asUintN(64, BigInt(data$.u8[data]) << 56n);
    data += 8;
    // Apply the SHA-512 compression function to update a..h
    T1 = BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, h + ((e >> 14n | BigInt.asUintN(64, e << 50n)) ^ (e >> 18n | BigInt.asUintN(64, e << 46n)) ^ (e >> 41n | BigInt.asUintN(64, e << 23n)))) + (e & f ^ BigInt.asUintN(64, ~e) & g)) + K512[j]) + W512[j]);
    T2 = BigInt.asUintN(64, ((a >> 28n | BigInt.asUintN(64, a << 36n)) ^ (a >> 34n | BigInt.asUintN(64, a << 30n)) ^ (a >> 39n | BigInt.asUintN(64, a << 25n))) + (a & b ^ a & c ^ b & c));
    h = g;
    g = f;
    f = e;
    e = BigInt.asUintN(64, d + T1);
    d = c;
    c = b;
    b = a;
    a = BigInt.asUintN(64, T1 + T2);
    j++;
  } while (j < 16);
  do {
    // Part of the message block expansion:
    s0 = W512[j + 1 & 0xf];
    s0 = (s0 >> 1n | BigInt.asUintN(64, s0 << 63n)) ^ (s0 >> 8n | BigInt.asUintN(64, s0 << 56n)) ^ s0 >> 7n;
    s1 = W512[j + 14 & 0xf];
    s1 = (s1 >> 19n | BigInt.asUintN(64, s1 << 45n)) ^ (s1 >> 61n | BigInt.asUintN(64, s1 << 3n)) ^ s1 >> 6n;
    // Apply the SHA-512 compression function to update a..h
    T1 = BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, h + ((e >> 14n | BigInt.asUintN(64, e << 50n)) ^ (e >> 18n | BigInt.asUintN(64, e << 46n)) ^ (e >> 41n | BigInt.asUintN(64, e << 23n)))) + (e & f ^ BigInt.asUintN(64, ~e) & g)) + K512[j]) + (W512[j & 0xf] = BigInt.asUintN(64, W512[j & 0xf] + BigInt.asUintN(64, BigInt.asUintN(64, s1 + W512[j + 9 & 0xf]) + s0))));
    T2 = BigInt.asUintN(64, ((a >> 28n | BigInt.asUintN(64, a << 36n)) ^ (a >> 34n | BigInt.asUintN(64, a << 30n)) ^ (a >> 39n | BigInt.asUintN(64, a << 25n))) + (a & b ^ a & c ^ b & c));
    h = g;
    g = f;
    f = e;
    e = BigInt.asUintN(64, d + T1);
    d = c;
    c = b;
    b = a;
    a = BigInt.asUintN(64, T1 + T2);
    j++;
  } while (j < 80);
  // Compute the current intermediate hash value
  context.state$put(0, BigInt.asUintN(64, context.state$at(0) + a));
  context.state$put(1, BigInt.asUintN(64, context.state$at(1) + b));
  context.state$put(2, BigInt.asUintN(64, context.state$at(2) + c));
  context.state$put(3, BigInt.asUintN(64, context.state$at(3) + d));
  context.state$put(4, BigInt.asUintN(64, context.state$at(4) + e));
  context.state$put(5, BigInt.asUintN(64, context.state$at(5) + f));
  context.state$put(6, BigInt.asUintN(64, context.state$at(6) + g));
  context.state$put(7, BigInt.asUintN(64, context.state$at(7) + h));
  // Clean up
  a = b = c = d = e = f = g = h = T1 = T2 = 0n;
}

/** SHA2_UNROLL_TRANSFORM */
export function pg_sha512_update(context: pg_sha384_ctx, data_in: Ptr, len: number): void {
  let data$ = memOf(data_in), data = offOf(data_in);
  let freespace: number = 0;
  let usedspace: number = 0;
  // Calling with no data is valid (we do nothing)
  if (len === 0) {
    return;
  }
  usedspace = Number((context.bitcount$at(0) >> 3n) % 128n);
  if (usedspace > 0) {
    // Calculate how much free space is available in the buffer
    freespace = PG_SHA512_BLOCK_LENGTH - usedspace;
    if (len >= freespace) {
      // Fill the buffer completely and process it
      memcpy(context.buffer.$add(usedspace), ptrTo(data$, data), freespace);
      {
        context.bitcount$put(0, BigInt.asUintN(64, context.bitcount$at(0) + BigInt(shl64(freespace, 3))));
        if (context.bitcount$at(0) < BigInt(shl64(freespace, 3))) {
          context.bitcount$put(1, BigInt.asUintN(64, context.bitcount$at(1) + 1n));
        }
      }
      len -= freespace;
      data += freespace;
      SHA512_Transform(context, context.buffer);
    } else {
      // The buffer is not yet full
      memcpy(context.buffer.$add(usedspace), ptrTo(data$, data), len);
      {
        context.bitcount$put(0, BigInt.asUintN(64, context.bitcount$at(0) + BigInt(shl64(len, 3))));
        if (context.bitcount$at(0) < BigInt(shl64(len, 3))) {
          context.bitcount$put(1, BigInt.asUintN(64, context.bitcount$at(1) + 1n));
        }
      }
      // Clean up:
      usedspace = freespace = 0;
      return;
    }
  }
  while (len >= PG_SHA512_BLOCK_LENGTH) {
    // Process as many complete blocks as we can
    SHA512_Transform(context, ptrTo(data$, data));
    {
      context.bitcount$put(0, BigInt.asUintN(64, context.bitcount$at(0) + 1024n));
      if (context.bitcount$at(0) < 1024n) {
        context.bitcount$put(1, BigInt.asUintN(64, context.bitcount$at(1) + 1n));
      }
    }
    len -= 128;
    data += PG_SHA512_BLOCK_LENGTH;
  }
  if (len > 0) {
    // There's left-overs, so save 'em
    memcpy(context.buffer, ptrTo(data$, data), len);
    {
      context.bitcount$put(0, BigInt.asUintN(64, context.bitcount$at(0) + BigInt(shl64(len, 3))));
      if (context.bitcount$at(0) < BigInt(shl64(len, 3))) {
        context.bitcount$put(1, BigInt.asUintN(64, context.bitcount$at(1) + 1n));
      }
    }
  }
  // Clean up:
  usedspace = freespace = 0;
}

export function SHA512_Last(context: pg_sha384_ctx): void {
  let usedspace: number = 0;
  usedspace = Number(BigInt.asUintN(32, (context.bitcount$at(0) >> 3n) % 128n));
  {
    // Convert FROM host byte order
    let tmp: bigint = context.bitcount$at(0);
    tmp = tmp >> 32n | BigInt.asUintN(64, tmp << 32n);
    tmp = (tmp & 0xff00ff00ff00ff00n) >> 8n | BigInt.asUintN(64, (tmp & 0xff00ff00ff00ffn) << 8n);
    context.bitcount$put(0, (tmp & 0xffff0000ffff0000n) >> 16n | BigInt.asUintN(64, (tmp & 281470681808895n) << 16n));
  }
  {
    let tmp: bigint = context.bitcount$at(1);
    tmp = tmp >> 32n | BigInt.asUintN(64, tmp << 32n);
    tmp = (tmp & 0xff00ff00ff00ff00n) >> 8n | BigInt.asUintN(64, (tmp & 0xff00ff00ff00ffn) << 8n);
    context.bitcount$put(1, (tmp & 0xffff0000ffff0000n) >> 16n | BigInt.asUintN(64, (tmp & 281470681808895n) << 16n));
  }
  if (usedspace > 0) {
    // Begin padding with a 1 bit:
    context.buffer$put(usedspace++, 0x80);
    if (usedspace <= PG_SHA512_SHORT_BLOCK_LENGTH) {
      // Set-up for the last transform:
      memset(context.buffer.$add(usedspace), 0, (PG_SHA512_SHORT_BLOCK_LENGTH - usedspace) >>> 0);
    } else {
      if (usedspace < PG_SHA512_BLOCK_LENGTH) {
        memset(context.buffer.$add(usedspace), 0, (PG_SHA512_BLOCK_LENGTH - usedspace) >>> 0);
      }
      // Do second-to-last transform:
      SHA512_Transform(context, context.buffer);
      // And set-up for the last transform:
      memset(context.buffer, 0, PG_SHA512_BLOCK_LENGTH - 2);
    }
  } else {
    // Prepare for final transform:
    memset(context.buffer, 0, PG_SHA512_SHORT_BLOCK_LENGTH);
    // Begin padding with a 1 bit:
    context.buffer.$put(0, 0x80);
  }
  // Store the length of input data (in bits):
  arrAt(context.buffer.$add(PG_SHA512_SHORT_BLOCK_LENGTH), "u64")[0] = context.bitcount$at(1);
  arrAt(context.buffer.$add(PG_SHA512_SHORT_BLOCK_LENGTH + 8), "u64")[0] = context.bitcount$at(0);
  // Final transform:
  SHA512_Transform(context, context.buffer);
}

export function pg_sha512_final(context: pg_sha384_ctx, digest: Ptr): void {
  // If no digest buffer is passed, we don't bother doing this:
  if (digest !== null) {
    SHA512_Last(context);
    {
      // Save the hash data for output:
      // Convert TO host byte order
      let j: number = 0;
      for (j = 0; j < 8; j++) {
        {
          let tmp: bigint = context.state$at(j);
          tmp = tmp >> 32n | BigInt.asUintN(64, tmp << 32n);
          tmp = (tmp & 0xff00ff00ff00ff00n) >> 8n | BigInt.asUintN(64, (tmp & 0xff00ff00ff00ffn) << 8n);
          context.state$put(j, (tmp & 0xffff0000ffff0000n) >> 16n | BigInt.asUintN(64, (tmp & 281470681808895n) << 16n));
        }
      }
    }
    copyAs(digest, "mem", context.state, "u64", PG_SHA512_DIGEST_LENGTH);
  }
  // Zero out state data
  memset(context, 0, pg_sha384_ctx.$size);
}

/** SHA-384: */
export function pg_sha384_init(context: pg_sha384_ctx): void {
  if (context === null) {
    return;
  }
  copyNumbers(context.state, 0, sha384_initial_hash_value, 0, "u64", PG_SHA512_DIGEST_LENGTH);
  memset(context.buffer, 0, PG_SHA384_BLOCK_LENGTH);
  context.bitcount$put(0, context.bitcount$put(1, 0n));
}

export function pg_sha384_update(context: pg_sha384_ctx, data: Ptr, len: number): void {
  pg_sha512_update(context, data, len);
}

export function pg_sha384_final(context: pg_sha384_ctx, digest: Ptr): void {
  // If no digest buffer is passed, we don't bother doing this:
  if (digest !== null) {
    SHA512_Last(context);
    {
      // Save the hash data for output:
      // Convert TO host byte order
      let j: number = 0;
      for (j = 0; j < 6; j++) {
        {
          let tmp: bigint = context.state$at(j);
          tmp = tmp >> 32n | BigInt.asUintN(64, tmp << 32n);
          tmp = (tmp & 0xff00ff00ff00ff00n) >> 8n | BigInt.asUintN(64, (tmp & 0xff00ff00ff00ffn) << 8n);
          context.state$put(j, (tmp & 0xffff0000ffff0000n) >> 16n | BigInt.asUintN(64, (tmp & 281470681808895n) << 16n));
        }
      }
    }
    copyAs(digest, "mem", context.state, "u64", PG_SHA384_DIGEST_LENGTH);
  }
  // Zero out state data
  memset(context, 0, pg_sha384_ctx.$size);
}

/** SHA-224: */
export function pg_sha224_init(context: pg_sha224_ctx): void {
  if (context === null) {
    return;
  }
  copyNumbers(context.state, 0, sha224_initial_hash_value, 0, "u32", PG_SHA256_DIGEST_LENGTH);
  memset(context.buffer, 0, PG_SHA256_BLOCK_LENGTH);
  context.bitcount = 0n;
}

export function pg_sha224_update(context: pg_sha224_ctx, data: Ptr, len: number): void {
  pg_sha256_update(context, data, len);
}

export function pg_sha224_final(context: pg_sha224_ctx, digest: Ptr): void {
  // If no digest buffer is passed, we don't bother doing this:
  if (digest !== null) {
    SHA256_Last(context);
    {
      // Convert TO host byte order
      let j: number = 0;
      for (j = 0; j < 8; j++) {
        {
          let tmp: number = context.state$at(j);
          tmp = (tmp >>> 16 | (tmp << 16) >>> 0) >>> 0;
          context.state$put(j, or64(shr64(and64(tmp, 0xff00ff00), 8), shl64(tmp & 0xff00ff, 8)) >>> 0);
        }
      }
    }
    copyAs(digest, "mem", context.state, "u32", PG_SHA224_DIGEST_LENGTH);
  }
  // Clean up state data:
  memset(context, 0, pg_sha224_ctx.$size);
}
