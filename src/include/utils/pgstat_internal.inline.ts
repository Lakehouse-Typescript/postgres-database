import { pgStatLocal, pgstat_get_kind_info } from '../../backend/utils/activity/pgstat.ts';
import { CritSectionCount, set_CritSectionCount } from '../../backend/utils/init/globals.ts';
import { fasthash32 } from '../common/hashfn_unstable.inline.ts';
import { PgStat_HashKey } from './pgstat_internal.ts';
import { PGSTAT_KIND_CUSTOM_MIN } from './pgstat_kind.ts';
import { $, Arr, Ptr, compareAs, copyAs, toBytes } from '../../runtime/c.ts';
import { CHECK_FOR_INTERRUPTS, pg_read_barrier, pg_write_barrier } from '../../runtime/process.ts';
import type { PgStatShared_Common } from './pgstat_internal.ts';

export const slru_names: Arr<Ptr> = [$("commit_timestamp"), $("multixact_member"), $("multixact_offset"), $("notify"), $("serializable"), $("subtransaction"), $("transaction"), $("other")];

export function pgstat_begin_changecount_write(cc: Arr<number>): void {
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  cc[0] = (cc[0] + 1) >>> 0;
  pg_write_barrier();
}

export function pgstat_end_changecount_write(cc: Arr<number>): void {
  pg_write_barrier();
  cc[0] = (cc[0] + 1) >>> 0;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

export function pgstat_begin_changecount_read(cc: Arr<number>): number {
  const before_cc: number = cc[0];
  CHECK_FOR_INTERRUPTS();
  pg_read_barrier();
  return before_cc;
}

/** Returns true if the read succeeded, false if it needs to be repeated. */
export function pgstat_end_changecount_read(cc: Arr<number>, before_cc: number): boolean {
  let after_cc: number = 0;
  pg_read_barrier();
  after_cc = cc[0];
  if (before_cc & 1) {
    return false;
  }
  return before_cc === after_cc;
}

/**
 * helper function for PgStat_KindInfo->snapshot_cb
 * PgStat_KindInfo->reset_all_cb callbacks.
 *
 * Copies out the specified memory area following change-count protocol.
 */
export function pgstat_copy_changecounted_stats(dst: any, src: any, len: number, cc: Arr<number>): void {
  let cc_before: number = 0;
  do {
    cc_before = pgstat_begin_changecount_read(cc);
    copyAs(dst, "any", src, "any", len);
  } while (!pgstat_end_changecount_read(cc, cc_before));
}

/** helpers for dshash / simplehash hashtables */
export function pgstat_cmp_hash_key(a: any, b: any, size: number, arg: any): number {
  return compareAs(a, "any", b, "any", PgStat_HashKey.$size);
}

export function pgstat_hash_hash_key(d: any, size: number, arg: any): number {
  const key: Ptr = toBytes(d);
  return fasthash32(key, size, 0n);
}

/**
 * The length of the data portion of a shared memory stats entry (i.e. without
 * transient data such as refcounts, lwlocks, ...).
 */
export function pgstat_get_entry_len(kind: number): number {
  return pgstat_get_kind_info(kind).shared_data_len;
}

/** Returns a pointer to the data portion of a shared memory stats entry. */
export function pgstat_get_entry_data(kind: number, entry: PgStatShared_Common): any {
  const off: number = pgstat_get_kind_info(kind).shared_data_off;
  return entry.$add(off);
}

/**
 * Returns a pointer to the shared memory area of custom stats for
 * fixed-numbered statistics.
 */
export function pgstat_get_custom_shmem_data(kind: number): any {
  const idx: number = (kind - PGSTAT_KIND_CUSTOM_MIN) >>> 0 | 0;
  return pgStatLocal.shmem.custom_data[idx];
}

/**
 * Returns a pointer to the portion of custom data for fixed-numbered
 * statistics in the current snapshot.
 */
export function pgstat_get_custom_snapshot_data(kind: number): any {
  const idx: number = (kind - PGSTAT_KIND_CUSTOM_MIN) >>> 0 | 0;
  return pgStatLocal.snapshot.custom_data[idx];
}
