// src/backend/utils/mb/wstrncmp.c
//
//
// Copyright (c) 1989, 1993
// The Regents of the University of California.  All rights reserved.
//
// This code is derived from FreeBSD 2.2.1-RELEASE software.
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
// SUCH DAMAGE.
import { Arr, Ptr, arrDiff, memOf, offOf, subArr } from '../../../runtime/c.ts';
import type { pg_wchar } from '../../../include/mb/pg_wchar.ts';

/** can be used in either frontend or backend */
export function pg_wchar_strncmp(s1_in: Arr<pg_wchar>, s2_in: Arr<pg_wchar>, n: number): number {
  let s1$ = s1_in, s1 = 0;
  let s2$ = s2_in, s2 = 0;
  if (n === 0) {
    return 0;
  }
  do {
    if (s1$[s1] !== s2$[s2++]) {
      return (s1$[s1] - s2$[s2 - 1]) >>> 0 | 0;
    }
    if (s1$[s1++] === 0) {
      break;
    }
  } while (--n !== 0);
  return 0;
}

export function pg_char_and_wchar_strncmp(s1_in: Ptr, s2_in: Arr<pg_wchar>, n: number): number {
  let s1$ = memOf(s1_in), s1 = offOf(s1_in);
  let s2$ = s2_in, s2 = 0;
  if (n === 0) {
    return 0;
  }
  do {
    if ((s1$.i8[s1] & 0xff) !== s2$[s2++]) {
      return ((s1$.i8[s1] & 0xff) - s2$[s2 - 1]) >>> 0 | 0;
    }
    if (s1$.i8[s1++] === 0) {
      break;
    }
  } while (--n !== 0);
  return 0;
}

export function pg_wchar_strlen(str: Arr<pg_wchar>): number {
  let s$: Arr<pg_wchar> = null, s = 0;
  for (s$ = str, s = 0; s$[s]; subArr(s$, ++s)) {
  }
  return arrDiff(s$, s, str, 0);
}
