// This is adapted from FreeBSD's src/bin/mkdir/mkdir.c, which bears
// the following copyright notice:
//
// Copyright (c) 1983, 1992, 1993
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
// 4. Neither the name of the University nor the names of its contributors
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
import { EEXIST, S_IRWXG, S_IRWXO, S_IRWXU, S_IWUSR, S_IXUSR, stat_ } from '../include/system.ts';
import { Mem, Ptr, memOf, offOf, ptrTo } from '../runtime/c.ts';
import { mkdir, stat, umask } from '../runtime/io.ts';
import { errno, set_errno } from '../runtime/libc.ts';

/**
 * pg_mkdir_p --- create a directory and, if necessary, parent directories
 *
 * This is equivalent to "mkdir -p" except we don't complain if the target
 * directory already exists.
 *
 * We assume the path is in canonical form, i.e., uses / as the separator.
 *
 * omode is the file permissions bits for the target directory.  Note that any
 * parent directories that have to be created get permissions according to the
 * prevailing umask, but with u+wx forced on to ensure we can create there.
 * (We declare omode as int, not mode_t, to minimize dependencies for port.h.)
 *
 * Returns 0 on success, -1 (with errno set) on failure.
 *
 * Note that on failure, the path arg has been modified to show the particular
 * directory level we had problems with.
 */
export function pg_mkdir_p(path: Ptr, omode: number): number {
  let numask: number = 0;
  let oumask: number = 0;
  let last: number = 0;
  let retval: number = 0;
  let p$: Mem = null, p = 0;
  retval = 0;
  p$ = memOf(path), p = offOf(path);
  // POSIX 1003.2: For each dir operand that does not name an existing
  // directory, effects equivalent to those caused by the following command
  // shall occur:
  //
  // mkdir -p -m $(umask -S),u+wx $(dirname dir) && mkdir [-m mode] dir
  //
  // We change the user's umask and then restore it, instead of doing
  // chmod's.  Note we assume umask() can't change errno.
  oumask = umask(0);
  numask = (oumask & 4294967103) >>> 0;
  umask(numask);
  if (p$.i8[p] === 47 /* \x2f */) {
    // Skip leading '/'.
    ++p;
  }
  for (last = 0; last === 0; ptrTo(p$, ++p)) {
    if (p$.i8[p] === 0 /* \x0 */) {
      last = 1;
    } else if (p$.i8[p] !== 47 /* \x2f */) {
      continue;
    }
    p$.i8[p] = 0 /* \x0 */;
    if (last === 0 && p$.i8[p + 1] === 0 /* \x0 */) {
      last = 1;
    }
    if (last) {
      umask(oumask);
    }
    if (mkdir(path, (last ? omode : S_IRWXU | S_IRWXG | S_IRWXO) >>> 0) < 0) {
      // If we got EEXIST because there's already a directory there,
      // don't complain.
      const save_errno: number = errno;
      const sb = new stat_();
      if (save_errno !== EEXIST || stat(path, sb) !== 0 || !((sb.st_mode & 61440) === 16384)) {
        // Don't let stat replace mkdir's errno
        set_errno(save_errno);
        retval = -1;
        break;
      }
      // WIN32
      // WIN32
    }
    if (last === 0) {
      p$.i8[p] = 47 /* \x2f */;
    }
  }
  // ensure we restored umask
  umask(oumask);
  return retval;
}
