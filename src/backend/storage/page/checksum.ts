// checksum.c
//   Checksum implementation for data pages.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/page/checksum.c
import { BLCKSZ } from '../../../include/pg_config.ts';
import { N_SUMS } from '../../../include/storage/checksum_impl.ts';
import { checksumBaseOffsets } from '../../../include/storage/checksum_impl.inline.ts';
import { Arr, copyNumbers, numbers } from '../../../runtime/c.ts';
import type { PGChecksummablePage } from '../../../include/storage/checksum_impl.ts';

// The actual code is in storage/checksum_impl.h.  This is done so that
// external programs can incorporate the checksum code by #include'ing
// that file from the exported Postgres headers.  (Compare our legacy
// CRC code in pg_crc.h.)
// The PG_CHECKSUM_INTERNAL symbol allows core to use hardware-specific
// coding without affecting external programs.

/** IWYU pragma: keep */
export function pg_checksum_block_fallback(page: PGChecksummablePage): number {
  let result: number = 0;
  let i: number = 0;
  let j: number = 0;
  const sums = numbers(Uint32Array, 32);
  copyNumbers(sums, 0, checksumBaseOffsets, 0, "u32", 128);
  for (i = 0; i < Math.trunc(BLCKSZ / (4 * N_SUMS)); i++) {
    for (j = 0; j < N_SUMS; j++) {
      {
        const __tmp: number = (sums[j] ^ page.data$at(i, j)) >>> 0;
        sums[j] = (Math.imul(__tmp, 16777619) >>> 0 ^ __tmp >>> 17) >>> 0;
      }
    }
  }
  for (i = 0; i < 2; i++) {
    for (j = 0; j < N_SUMS; j++) {
      {
        const __tmp: number = (sums[j] ^ 0) >>> 0;
        sums[j] = (Math.imul(__tmp, 16777619) >>> 0 ^ __tmp >>> 17) >>> 0;
      }
    }
  }
  // AVX2-optimized block checksum algorithm.
  for (i = 0; i < N_SUMS; i++) {
    result = (result ^ sums[i]) >>> 0;
  }
  return result;
}

// USE_AVX2_WITH_RUNTIME_CHECK

/** Choose the best available checksum implementation. */
export function pg_checksum_choose(page: PGChecksummablePage): number {
  pg_checksum_block = pg_checksum_block_fallback;
  return pg_checksum_block(page);
}

export let pg_checksum_block: (a0: PGChecksummablePage) => number = pg_checksum_choose;
export function set_pg_checksum_block(v: (a0: PGChecksummablePage) => number): (a0: PGChecksummablePage) => number { return (pg_checksum_block = v); }
