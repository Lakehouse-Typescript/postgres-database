// pg_rusage.c
//   Resource usage measurement support routines.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/misc/pg_rusage.c
import { RUSAGE_SELF } from '../../../include/system.ts';
import { PGRUsage } from '../../../include/utils/pg_rusage.ts';
import { Ptr, newBytes } from '../../../runtime/c.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { getrusage, gettimeofday } from '../../../runtime/sys.ts';

/** Initialize usage snapshot. */
export function pg_rusage_init(ru0: PGRUsage): void {
  getrusage(RUSAGE_SELF, ru0.ru);
  gettimeofday(ru0, null);
}

/**
 * Compute elapsed time since ru0 usage snapshot, and format into
 * a displayable string.  Result is in a static string, which is
 * tacky, but no one ever claimed that the Postgres backend is
 * threadable...
 */
let pg_rusage_show$result: Ptr = newBytes(100);

export function pg_rusage_show(ru0: PGRUsage): Ptr {
  const ru1 = new PGRUsage();
  pg_rusage_init(ru1);
  if (ru1.tv_usec < ru0.tv_usec) {
    ru1.tv_sec--;
    ru1.tv_usec += 1000000;
  }
  if (ru1.ru.ru_stime.tv_usec < ru0.ru.ru_stime.tv_usec) {
    ru1.ru.ru_stime.tv_sec--;
    ru1.ru.ru_stime.tv_usec += 1000000;
  }
  if (ru1.ru.tv_usec < ru0.ru.tv_usec) {
    ru1.ru.tv_sec--;
    ru1.ru.tv_usec += 1000000;
  }
  pg_snprintf(pg_rusage_show$result, 100, "CPU: user: %d.%02d s, system: %d.%02d s, elapsed: %d.%02d s", ru1.ru.tv_sec - ru0.ru.tv_sec | 0, Math.trunc((ru1.ru.tv_usec - ru0.ru.tv_usec | 0) / 10000), ru1.ru.ru_stime.tv_sec - ru0.ru.ru_stime.tv_sec | 0, Math.trunc((ru1.ru.ru_stime.tv_usec - ru0.ru.ru_stime.tv_usec | 0) / 10000), ru1.tv_sec - ru0.tv_sec | 0, Math.trunc((ru1.tv_usec - ru0.tv_usec | 0) / 10000));
  return pg_rusage_show$result;
}
