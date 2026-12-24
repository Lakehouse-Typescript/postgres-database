// pg_getopt_ctx.c
//    Thread-safe implementation of getopt()
//
// Copyright (c) 1987, 1993, 1994
// The Regents of the University of California.  All rights reserved.
//
// Redistribution and use in source and binary forms, with or without
// modification, are permitted provided that the following conditions
// are met:
// 1. Redistributions of source code must retain the above copyright
//   notice, this list of conditions and the following disclaimer.
// 2. Redistributions in binary form must reproduce the above copyright
//   notice, this list of conditions and the following disclaimer in the
//   documentation and/or other materials provided with the distribution.
// 3. Neither the name of the University nor the names of its contributors
//   may be used to endorse or promote products derived from this software
//   without specific prior written permission.
//
// THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS ``AS IS'' AND
// ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
// IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
// ARE DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE
// FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
// DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS
// OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION)
// HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT
// LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY
// OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF
//
// IDENTIFICATION
//    src/port/pg_getopt_ctx.c
import { $, Arr, Mem, Ptr, memOf, offOf, ptrTo } from '../runtime/c.ts';
import { strchr } from '../runtime/libc.ts';
import { pg_fprintf, stderr } from '../runtime/stdio.ts';
import type { pg_getopt_ctx } from '../include/port/pg_getopt_ctx.ts';

export const BADCH = 63;
export const BADARG = 58;

/**
 * Start parsing argc/argv argument vector.
 *
 * This is a re-entrant version of the standard library getopt(3) function.
 * To use, first call pg_getopt_start() to initialize the state, and then call
 * pg_getopt_next() until it returns -1.
 */
export function pg_getopt_start(ctx: pg_getopt_ctx, nargc: number, nargv: Arr<Ptr>, ostr: Ptr): void {
  ctx.nargc = nargc;
  ctx.nargv = nargv;
  ctx.ostr = ostr;
  ctx.optind = 1;
  ctx.optarg = null;
  ctx.opterr = 1; // Caller may clear this after the call
  ctx.optopt = 0;
  ctx.place = $(""); // option letter processing
}

/** Parse next option in argc/argv argument vector */
export function pg_getopt_next(ctx: pg_getopt_ctx): number {
  let $tmp: Ptr;
  let oli$: Mem = null, oli = 0; // option letter list index
  if (ctx.place.$i8(0) === 0) {
    // update scanning pointer
    if (ctx.optind >= ctx.nargc || (ctx.place = ctx.nargv[ctx.optind]).$i8(0) !== 45 /* '-' */) {
      ctx.place = $("");
      return -1;
    }
    if (ctx.place.$i8(1) !== 0 && (ctx.place = ctx.place.$add(1)).$i8(0) === 45 /* '-' */ && ctx.place.$i8(1) === 0 /* \x0 */) {
      // found "--"
      ++ctx.optind;
      ctx.place = $("");
      return -1;
    }
  }
  // option letter okay?
  if ((ctx.optopt = (ctx.place = ctx.place.$add(1), ctx.place.$add(-1)).$i8(0)) === 58 /* ':' */ || (oli$ = memOf($tmp = strchr(ctx.ostr, ctx.optopt)), oli = offOf($tmp), $tmp) === null) {
    // if the user didn't specify '-' as an option, assume it means -1.
    if (ctx.optopt === 45 /* '-' */) {
      ctx.place = $("");
      return -1;
    }
    if (ctx.place.$i8(0) === 0) {
      ++ctx.optind;
    }
    if (ctx.opterr !== 0 && ctx.ostr.$i8(0) !== 58 /* ':' */) {
      pg_fprintf(stderr, "illegal option -- %c\n", ctx.optopt);
    }
    return BADCH;
  }
  if (oli$.i8[++oli] !== 58 /* ':' */) {
    // don't need argument
    ctx.optarg = null;
    if (ctx.place.$i8(0) === 0) {
      ++ctx.optind;
    }
  } else {
    // need an argument
    if (ctx.place.$i8(0)) { // no white space
      ctx.optarg = ctx.place;
    } else if (ctx.nargc <= ++ctx.optind) {
      // no arg
      ctx.place = $("");
      if (ctx.ostr.$i8(0) === 58 /* ':' */) {
        return BADARG;
      }
      if (ctx.opterr) {
        pg_fprintf(stderr, "option requires an argument -- %c\n", ctx.optopt);
      }
      return BADCH;
    } else {
      // white space
      ctx.optarg = ctx.nargv[ctx.optind];
    }
    ctx.place = $("");
    ++ctx.optind;
  }
  return ctx.optopt; // dump back option letter
}
