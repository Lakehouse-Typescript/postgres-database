// pgstat_shmem.c
//   Storage of stats entries in shared memory
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/activity/pgstat_shmem.c
import { dshash_attach, dshash_create, dshash_delete_current, dshash_delete_entry, dshash_detach, dshash_find, dshash_find_or_insert_extended, dshash_get_hash_table_handle, dshash_memcpy, dshash_release_lock, dshash_seq_init, dshash_seq_next, dshash_seq_term } from '../../lib/dshash.ts';
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { LWLockAcquire, LWLockConditionalAcquire, LWLockInitialize, LWLockRelease } from '../../storage/lmgr/lwlock.ts';
import { pgStatLocal, pgstat_delete_pending_entry, pgstat_get_kind_info } from './pgstat.ts';
import { errcode, errdetail, errmsg } from '../error/elog.ts';
import { dsa_allocate_extended, dsa_attach_in_place, dsa_create_in_place_ext, dsa_detach, dsa_free, dsa_get_address, dsa_pin, dsa_pin_mapping, dsa_release_in_place, dsa_set_size_limit } from '../mmgr/dsa.ts';
import { TopMemoryContext, add_size } from '../mmgr/mcxt.ts';
import { PG_UINT64_MAX } from '../../../include/c.ts';
import { dshash_parameters, dshash_seq_status } from '../../../include/lib/dshash.ts';
import { pgstat_entry_ref_hash_hash, pgstat_entry_ref_hash_iterator } from '../../../include/lib/generated_types.ts';
import { pg_atomic_uint64 } from '../../../include/port/atomics.ts';
import { pg_nextpower2_64 } from '../../../include/port/pg_bitutils.inline.ts';
import { LWTRANCHE_PGSTATS_DATA, LWTRANCHE_PGSTATS_DSA, LWTRANCHE_PGSTATS_HASH, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { DSA_ALLOC_NO_OOM, DSA_ALLOC_ZERO, InvalidDsaPointer } from '../../../include/utils/dsa.ts';
import { MCXT_ALLOC_HUGE, MCXT_ALLOC_ZERO } from '../../../include/utils/palloc.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { PgStatShared_Common, PgStatShared_HashEntry, PgStat_EntryRef, PgStat_HashKey, PgStat_ShmemControl } from '../../../include/utils/pgstat_internal.ts';
import { pgstat_cmp_hash_key, pgstat_get_entry_data, pgstat_get_entry_len, pgstat_hash_hash_key } from '../../../include/utils/pgstat_internal.inline.ts';
import { PGSTAT_KIND_CUSTOM_MAX, PGSTAT_KIND_CUSTOM_MIN, PGSTAT_KIND_DATABASE, PGSTAT_KIND_MAX, PGSTAT_KIND_MIN } from '../../../include/utils/pgstat_kind.ts';
import { pgstat_is_kind_builtin } from '../../../include/utils/pgstat_kind.inline.ts';
import { pg_atomic_fetch_add_u32, pg_atomic_fetch_add_u64, pg_atomic_fetch_sub_u32, pg_atomic_init_u32, pg_atomic_init_u64, pg_atomic_read_u32, pg_atomic_read_u64, pg_atomic_sub_fetch_u32, pg_atomic_sub_fetch_u64 } from '../../../runtime/atomics.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, alignDown, allocObjs, elemAt, fillAs, memOf, memset, offOf, ptrTo, setPlain, sizeof, struct, viewRef } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetObjectId, Int32GetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, MemoryContextAllocExtended, pfree } from '../../../runtime/memory.ts';
import type { dshash_table } from '../../lib/dshash.ts';
import type { dsa_area } from '../mmgr/dsa.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LWLock } from '../../../include/storage/lwlock.ts';
import type { dsa_pointer } from '../../../include/utils/dsa.ts';
import type { PgStat_KindInfo } from '../../../include/utils/pgstat_internal.ts';

export const PGSTAT_ENTRY_REF_HASH_SIZE = 128;
export const SH_STATUS_EMPTY = 0;
export const SH_STATUS_IN_USE = 1;
export const SH_MAX_SIZE = 4294967296;
export const SH_MAX_FILLFACTOR = 0.98;
export const SH_FILLFACTOR = 0.9;
export const SH_GROW_MIN_FILLFACTOR = 0.1;

export type ReleaseMatchCB = (a0: PgStat_EntryRefHashEntry, a1: Datum) => boolean;

/** hash table entry for finding the PgStat_EntryRef for a key */
export class PgStat_EntryRefHashEntry extends Struct {
  /** hash key */
  key: PgStat_HashKey = PgStat_HashKey.alloc();
  /** for simplehash use */
  status: number = 0;
  entry_ref: PgStat_EntryRef = null;
  $copy(s: any): void { this.key.$set(s.key); this.status = s.status; this.entry_ref = s.entry_ref; }
  $clear(): void { memset(this.key, 0, PgStat_HashKey.$size); this.status = 0; this.entry_ref = null; }
  static at(p: PgStat_EntryRefHashEntry, i: number): PgStat_EntryRefHashEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["key", 0, "mem", 0, () => PgStat_HashKey], ["status", 16, "i8", 0], ["entry_ref", 24, "ptr", 0]];
}

/** For error reports. */
const $c = 'pgstat_shmem.c';

export function pgstat_entry_ref_hash_compute_size(newsize: bigint): bigint {
  let size: bigint = 0n;
  size = newsize > 2n ? newsize : 2n;
  size = pg_nextpower2_64(size);
  if (BigInt.asUintN(64, 32n * size) >= 9223372036854775807n) {
    throw elog(21, 'simplehash.h', 332, 'pgstat_entry_ref_hash_compute_size')("hash table too large");
  }
  return size;
}

export function pgstat_entry_ref_hash_update_parameters(tb: pgstat_entry_ref_hash_hash, newsize: bigint): void {
  const size: bigint = pgstat_entry_ref_hash_compute_size(newsize);
  tb.size = size;
  tb.sizemask = Number(BigInt.asUintN(32, BigInt.asUintN(64, size - 1n)));
  if (tb.size === 4294967296n) {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_MAX_FILLFACTOR) >>> 0;
  } else {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_FILLFACTOR) >>> 0;
  }
}

export function pgstat_entry_ref_hash_initial_bucket(tb: pgstat_entry_ref_hash_hash, hash: number): number {
  return (hash & tb.sizemask) >>> 0;
}

export function pgstat_entry_ref_hash_next(tb: pgstat_entry_ref_hash_hash, curelem: number, startelem: number): number {
  curelem = ((curelem + 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function pgstat_entry_ref_hash_prev(tb: pgstat_entry_ref_hash_hash, curelem: number, startelem: number): number {
  curelem = ((curelem - 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function pgstat_entry_ref_hash_distance(tb: pgstat_entry_ref_hash_hash, optimal: number, bucket: number): number {
  if (optimal <= bucket) {
    return (bucket - optimal) >>> 0;
  } else {
    return Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, tb.size + BigInt(bucket)) - BigInt(optimal))));
  }
}

export function pgstat_entry_ref_hash_entry_hash(tb: pgstat_entry_ref_hash_hash, entry: PgStat_EntryRefHashEntry): number {
  return pgstat_hash_hash_key(entry.key, PgStat_HashKey.$size, null);
}

export function pgstat_entry_ref_hash_allocate(type: pgstat_entry_ref_hash_hash, size: number): any {
  return MemoryContextAllocExtended(type.ctx, size, MCXT_ALLOC_HUGE | MCXT_ALLOC_ZERO);
}

export function pgstat_entry_ref_hash_free(type: pgstat_entry_ref_hash_hash, pointer: any): void {
  pfree(pointer);
}

export function pgstat_entry_ref_hash_create(ctx: MemoryContextData, nelements: number, private_data: any): pgstat_entry_ref_hash_hash {
  let tb: pgstat_entry_ref_hash_hash = null;
  let size: bigint = 0n;
  tb = new pgstat_entry_ref_hash_hash();
  tb.ctx = ctx;
  tb.private_data = private_data;
  size = BigInt(Math.trunc(4294967296 < nelements / 0.9 ? 4294967296 : nelements / 0.9));
  size = pgstat_entry_ref_hash_compute_size(size);
  tb.data = allocObjs(PgStat_EntryRefHashEntry, Number(size));
  pgstat_entry_ref_hash_update_parameters(tb, size);
  return tb;
}

export function pgstat_entry_ref_hash_destroy(tb: pgstat_entry_ref_hash_hash): void {
  pgstat_entry_ref_hash_free(tb, tb.data);
  pfree(tb);
}

export function pgstat_entry_ref_hash_grow(tb: pgstat_entry_ref_hash_hash, newsize: bigint): void {
  const oldsize: bigint = tb.size;
  const olddata: PgStat_EntryRefHashEntry = tb.data;
  let newdata: PgStat_EntryRefHashEntry = null;
  let i: number = 0;
  let startelem: number = 0;
  let copyelem: number = 0;
  newsize = pgstat_entry_ref_hash_compute_size(newsize);
  tb.data = allocObjs(PgStat_EntryRefHashEntry, Number(newsize));
  pgstat_entry_ref_hash_update_parameters(tb, newsize);
  newdata = tb.data;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: PgStat_EntryRefHashEntry = PgStat_EntryRefHashEntry.at(olddata, i);
    let hash: number = 0;
    let optimal: number = 0;
    if (oldentry.status !== SH_STATUS_IN_USE) {
      startelem = i;
      break;
    }
    hash = pgstat_entry_ref_hash_entry_hash(tb, oldentry);
    optimal = pgstat_entry_ref_hash_initial_bucket(tb, hash);
    if (optimal === i) {
      startelem = i;
      break;
    }
  }
  copyelem = startelem;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: PgStat_EntryRefHashEntry = PgStat_EntryRefHashEntry.at(olddata, copyelem);
    if (oldentry.status === SH_STATUS_IN_USE) {
      let hash: number = 0;
      let startelem2: number = 0;
      let curelem: number = 0;
      let newentry: PgStat_EntryRefHashEntry = null;
      hash = pgstat_entry_ref_hash_entry_hash(tb, oldentry);
      startelem2 = pgstat_entry_ref_hash_initial_bucket(tb, hash);
      curelem = startelem2;
      while (true) {
        newentry = PgStat_EntryRefHashEntry.at(newdata, curelem);
        if (newentry.status === SH_STATUS_EMPTY) {
          break;
        }
        curelem = pgstat_entry_ref_hash_next(tb, curelem, startelem2);
      }
      newentry.$set(oldentry);
    }
    copyelem = (copyelem + 1) >>> 0;
    if (BigInt(copyelem) >= oldsize) {
      copyelem = 0;
    }
  }
  pgstat_entry_ref_hash_free(tb, olddata);
}

export function pgstat_entry_ref_hash_insert_hash_internal(tb: pgstat_entry_ref_hash_hash, key: PgStat_HashKey, hash: number, found: Arr<boolean>): PgStat_EntryRefHashEntry {
  let startelem: number = 0;
  let curelem: number = 0;
  let data: PgStat_EntryRefHashEntry = null;
  let insertdist: number = 0;
  restart$again: for (;;) {
    insertdist = 0;
    if (tb.members >= tb.grow_threshold) {
      if (tb.size === 4294967296n) {
        throw elog(21, 'simplehash.h', 635, 'pgstat_entry_ref_hash_insert_hash_internal')("hash table size exceeded");
      }
      pgstat_entry_ref_hash_grow(tb, BigInt.asUintN(64, tb.size * 2n));
    }
    data = tb.data;
    startelem = pgstat_entry_ref_hash_initial_bucket(tb, hash);
    curelem = startelem;
    while (true) {
      let curdist: number = 0;
      let curhash: number = 0;
      let curoptimal: number = 0;
      const entry: PgStat_EntryRefHashEntry = PgStat_EntryRefHashEntry.at(data, curelem);
      if (entry.status === SH_STATUS_EMPTY) {
        tb.members = (tb.members + 1) >>> 0;
        setPlain(entry.key, key, 16);
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      if (pgstat_cmp_hash_key(entry.key, key, PgStat_HashKey.$size, null) === 0) {
        found[0] = true;
        return entry;
      }
      curhash = pgstat_entry_ref_hash_entry_hash(tb, entry);
      curoptimal = pgstat_entry_ref_hash_initial_bucket(tb, curhash);
      curdist = pgstat_entry_ref_hash_distance(tb, curoptimal, curelem);
      if (insertdist > curdist) {
        let lastentry: PgStat_EntryRefHashEntry = entry;
        let emptyelem: number = curelem;
        let moveelem: number = 0;
        let emptydist: number = 0;
        while (true) {
          let emptyentry: PgStat_EntryRefHashEntry = null;
          emptyelem = pgstat_entry_ref_hash_next(tb, emptyelem, startelem);
          emptyentry = PgStat_EntryRefHashEntry.at(data, emptyelem);
          if (emptyentry.status === SH_STATUS_EMPTY) {
            lastentry = emptyentry;
            break;
          }
          if (++emptydist > 150 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
            tb.grow_threshold = 0;
            continue restart$again;
          }
        }
        moveelem = emptyelem;
        while (moveelem !== curelem) {
          let moveentry: PgStat_EntryRefHashEntry = null;
          moveelem = pgstat_entry_ref_hash_prev(tb, moveelem, startelem);
          moveentry = PgStat_EntryRefHashEntry.at(data, moveelem);
          lastentry.$set(moveentry);
          lastentry = moveentry;
        }
        tb.members = (tb.members + 1) >>> 0;
        setPlain(entry.key, key, 16);
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      curelem = pgstat_entry_ref_hash_next(tb, curelem, startelem);
      insertdist = (insertdist + 1) >>> 0;
      if (insertdist > 25 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
        tb.grow_threshold = 0;
        continue restart$again;
      }
    }
    break;
  }
}

export function pgstat_entry_ref_hash_insert(tb: pgstat_entry_ref_hash_hash, key: PgStat_HashKey, found: Arr<boolean>): PgStat_EntryRefHashEntry {
  const hash: number = pgstat_hash_hash_key(key, PgStat_HashKey.$size, null);
  return pgstat_entry_ref_hash_insert_hash_internal(tb, setPlain(PgStat_HashKey.alloc(), key, 16), hash, found);
}

export function pgstat_entry_ref_hash_lookup_hash_internal(tb: pgstat_entry_ref_hash_hash, key: PgStat_HashKey, hash: number): PgStat_EntryRefHashEntry {
  const startelem: number = pgstat_entry_ref_hash_initial_bucket(tb, hash);
  let curelem: number = startelem;
  while (true) {
    const entry: PgStat_EntryRefHashEntry = PgStat_EntryRefHashEntry.at(tb.data, curelem);
    if (entry.status === SH_STATUS_EMPTY) {
      return null;
    }
    if (pgstat_cmp_hash_key(entry.key, key, PgStat_HashKey.$size, null) === 0) {
      return entry;
    }
    curelem = pgstat_entry_ref_hash_next(tb, curelem, startelem);
  }
}

export function pgstat_entry_ref_hash_lookup(tb: pgstat_entry_ref_hash_hash, key: PgStat_HashKey): PgStat_EntryRefHashEntry {
  const hash: number = pgstat_hash_hash_key(key, PgStat_HashKey.$size, null);
  return pgstat_entry_ref_hash_lookup_hash_internal(tb, setPlain(PgStat_HashKey.alloc(), key, 16), hash);
}

export function pgstat_entry_ref_hash_delete(tb: pgstat_entry_ref_hash_hash, key: PgStat_HashKey): boolean {
  const hash: number = pgstat_hash_hash_key(key, PgStat_HashKey.$size, null);
  const startelem: number = pgstat_entry_ref_hash_initial_bucket(tb, hash);
  let curelem: number = startelem;
  while (true) {
    const entry: PgStat_EntryRefHashEntry = PgStat_EntryRefHashEntry.at(tb.data, curelem);
    if (entry.status === SH_STATUS_EMPTY) {
      return false;
    }
    if (entry.status === SH_STATUS_IN_USE && pgstat_cmp_hash_key(entry.key, key, PgStat_HashKey.$size, null) === 0) {
      let lastentry: PgStat_EntryRefHashEntry = entry;
      tb.members = (tb.members - 1) >>> 0;
      while (true) {
        let curentry: PgStat_EntryRefHashEntry = null;
        let curhash: number = 0;
        let curoptimal: number = 0;
        curelem = pgstat_entry_ref_hash_next(tb, curelem, startelem);
        curentry = PgStat_EntryRefHashEntry.at(tb.data, curelem);
        if (curentry.status !== SH_STATUS_IN_USE) {
          lastentry.status = SH_STATUS_EMPTY;
          break;
        }
        curhash = pgstat_entry_ref_hash_entry_hash(tb, curentry);
        curoptimal = pgstat_entry_ref_hash_initial_bucket(tb, curhash);
        if (curoptimal === curelem) {
          lastentry.status = SH_STATUS_EMPTY;
          break;
        }
        lastentry.$set(curentry);
        lastentry = curentry;
      }
      return true;
    }
    curelem = pgstat_entry_ref_hash_next(tb, curelem, startelem);
  }
}

export function pgstat_entry_ref_hash_start_iterate(tb: pgstat_entry_ref_hash_hash, iter: pgstat_entry_ref_hash_iterator): void {
  let startelem: bigint = 18446744073709551615n;
  for (let i: number = 0; BigInt(i) < tb.size; i++) {
    const entry: PgStat_EntryRefHashEntry = PgStat_EntryRefHashEntry.at(tb.data, i);
    if (entry.status !== SH_STATUS_IN_USE) {
      startelem = BigInt(i);
      break;
    }
  }
  iter.cur = Number(BigInt.asUintN(32, startelem));
  iter.end = iter.cur;
  iter.done = false;
}

export function pgstat_entry_ref_hash_iterate(tb: pgstat_entry_ref_hash_hash, iter: pgstat_entry_ref_hash_iterator): PgStat_EntryRefHashEntry {
  while (!iter.done) {
    let elem: PgStat_EntryRefHashEntry = null;
    elem = PgStat_EntryRefHashEntry.at(tb.data, iter.cur);
    iter.cur = ((iter.cur - 1) >>> 0 & tb.sizemask) >>> 0;
    if ((iter.cur & tb.sizemask) >>> 0 === (iter.end & tb.sizemask) >>> 0) {
      iter.done = true;
    }
    if (elem.status === SH_STATUS_IN_USE) {
      return elem;
    }
  }
  return null;
}

// hash table entry for finding the PgStat_EntryRef for a key
// hash key
// for simplehash use
// for references to shared statistics entries
export const StatsShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: StatsShmemRequest, init_fn: StatsShmemInit });

// parameter for the shared hash
export const dsh_params: dshash_parameters = struct(dshash_parameters, { key_size: PgStat_HashKey.$size, entry_size: sizeof(PgStatShared_HashEntry), compare_function: pgstat_cmp_hash_key, hash_function: pgstat_hash_hash_key, copy_function: dshash_memcpy, tranche_id: LWTRANCHE_PGSTATS_HASH });

// Backend local references to shared stats entries. If there are pending
// updates to a stats entry, the PgStat_EntryRef is added to the pgStatPending
// list.
//
// When a stats entry is dropped each backend needs to release its reference
// to it before the memory can be released. To trigger that
// pgStatLocal.shmem->gc_request_count is incremented - which each backend
// compares to their copy of pgStatSharedRefAge on a regular basis.
export let pgStatEntryRefHash: pgstat_entry_ref_hash_hash = null;
export function set_pgStatEntryRefHash(v: pgstat_entry_ref_hash_hash): pgstat_entry_ref_hash_hash { return (pgStatEntryRefHash = v); }

export let pgStatSharedRefAge: number = 0; // cache age of pgStatLocal.shmem
export function set_pgStatSharedRefAge(v: number): number { return (pgStatSharedRefAge = v); }

// Memory contexts containing the pgStatEntryRefHash table and the
// pgStatSharedRef entries respectively. Kept separate to make it easier to
// track / attribute memory usage.
export let pgStatSharedRefContext: MemoryContextData = null;
export function set_pgStatSharedRefContext(v: MemoryContextData): MemoryContextData { return (pgStatSharedRefContext = v); }

export let pgStatEntryRefHashContext: MemoryContextData = null;
export function set_pgStatEntryRefHashContext(v: MemoryContextData): MemoryContextData { return (pgStatEntryRefHashContext = v); }

// Public functions called from postmaster follow

/**
 * The size of the shared memory allocation for stats stored in the shared
 * stats hash table. This allocation will be done as part of the main shared
 * memory, rather than dynamic shared memory, allowing it to be initialized in
 * postmaster.
 */
export function pgstat_dsa_init_size(): number {
  let sz: number = 0;
  // The dshash header / initial buckets array needs to fit into "plain"
  // shared memory, but it's beneficial to not need dsm segments
  // immediately. A size of 256kB seems works well and is not
  // disproportional compared to other constant sized shared memory
  // allocations. NB: To avoid DSMs further, the user can configure
  // min_dynamic_shared_memory.
  sz = 262144;
  return alignDown(sz + 7, 8);
}

/** Compute shared memory space needed for cumulative statistics */
export function StatsShmemSize(): number {
  let sz: number = 0;
  sz = 53976;
  sz = add_size(sz, pgstat_dsa_init_size());
  // Add shared memory for all the custom fixed-numbered statistics
  for (let kind: number = PGSTAT_KIND_CUSTOM_MIN; kind <= PGSTAT_KIND_CUSTOM_MAX; kind++) {
    const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
    if (kind_info === null) {
      continue;
    }
    if (!kind_info.fixed_amount) {
      continue;
    }
    sz = add_size(sz, alignDown(kind_info.shared_size + 7, 8));
  }
  return sz;
}

/** Register shared memory area for cumulative statistics */
export function StatsShmemRequest(arg: any): void {
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Shared Memory Stats"), size: StatsShmemSize(), ptr: viewRef(pgStatLocal.shmem$, PgStat_ShmemControl) }));
}

/** Initialize cumulative statistics system during startup */
export function StatsShmemInit(arg: any): void {
  let dsa: dsa_area = null;
  let dsh: dshash_table = null;
  const ctl: PgStat_ShmemControl = pgStatLocal.shmem;
  let p$: Mem = memOf(ctl), p = offOf(ctl);
  // the allocation of pgStatLocal.shmem itself
  p += 53976;
  // Create a small dsa allocation in plain shared memory. This is required
  // because postmaster cannot use dsm segments. It also provides a small
  // efficiency win.
  ctl.raw_dsa_area = ptrTo(p$, p);
  p += pgstat_dsa_init_size();
  dsa = dsa_create_in_place_ext(ctl.raw_dsa_area, pgstat_dsa_init_size(), LWTRANCHE_PGSTATS_DSA, null, 1048576, 134217728);
  dsa_pin(dsa);
  // To ensure dshash is created in "plain" shared memory, temporarily limit
  // size of dsa to the initial size of the dsa.
  dsa_set_size_limit(dsa, pgstat_dsa_init_size());
  // With the limit in place, create the dshash table. XXX: It'd be nice if
  // there were dshash_create_in_place().
  dsh = dshash_create(dsa, dsh_params, null);
  ctl.hash_handle = dshash_get_hash_table_handle(dsh);
  // lift limit set above
  dsa_set_size_limit(dsa, -1);
  // Postmaster will never access these again, thus free the local
  // dsa/dshash references.
  dshash_detach(dsh);
  dsa_detach(dsa);
  pg_atomic_init_u64(ctl.gc_request_count, 1n);
  // Do the per-kind initialization
  for (let kind: number = PGSTAT_KIND_MIN; kind <= PGSTAT_KIND_MAX; kind++) {
    const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
    let ptr: Ptr = null;
    if (kind_info === null) {
      continue;
    }
    // initialize entry count tracking
    if (kind_info.track_entry_count) {
      pg_atomic_init_u64(pg_atomic_uint64.at(ctl.entry_counts, (kind - 1) >>> 0), 0n);
    }
    // initialize fixed-numbered stats
    if (kind_info.fixed_amount) {
      if (pgstat_is_kind_builtin(kind)) {
        ptr = ctl.$add(kind_info.shared_ctl_off);
      } else {
        const idx: number = (kind - PGSTAT_KIND_CUSTOM_MIN) >>> 0 | 0;
        ctl.custom_data[idx] = ptrTo(p$, p);
        p += alignDown(kind_info.shared_size + 7, 8);
        ptr = ctl.custom_data[idx];
      }
      kind_info.init_shmem_cb(ptr);
    }
  }
}

export function pgstat_attach_shmem(): void {
  let oldcontext: MemoryContextData = null;
  // stats shared memory persists for the backend lifetime
  oldcontext = MemoryContextSwitchTo(TopMemoryContext);
  pgStatLocal.dsa = dsa_attach_in_place(pgStatLocal.shmem.raw_dsa_area, null);
  dsa_pin_mapping(pgStatLocal.dsa);
  pgStatLocal.shared_hash = dshash_attach(pgStatLocal.dsa, dsh_params, pgStatLocal.shmem.hash_handle, null);
  MemoryContextSwitchTo(oldcontext);
}

export function pgstat_detach_shmem(): void {
  // we shouldn't leave references to shared stats
  pgstat_release_all_entry_refs(false);
  dshash_detach(pgStatLocal.shared_hash);
  pgStatLocal.shared_hash = null;
  dsa_detach(pgStatLocal.dsa);
  // dsa_detach() does not decrement the DSA reference count as no segment
  // was provided to dsa_attach_in_place(), causing no cleanup callbacks to
  // be registered.  Hence, release it manually now.
  dsa_release_in_place(pgStatLocal.shmem.raw_dsa_area);
  pgStatLocal.dsa = null;
}

// Maintenance of shared memory stats entries

/**
 * Initialize entry newly-created.
 *
 * Returns NULL in the event of an allocation failure, so as callers can
 * take cleanup actions as the entry initialized is already inserted in the
 * shared hashtable.
 */
export function pgstat_init_entry(kind: number, shhashent: PgStatShared_HashEntry): PgStatShared_Common {
  // Create new stats entry.
  let chunk: dsa_pointer = 0;
  let shheader: PgStatShared_Common = null;
  const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
  // Initialize refcount to 1, marking it as valid / not dropped. The entry
  // can't be freed before the initialization because it can't be found as
  // long as we hold the dshash partition lock. Caller needs to increase
  // further if a longer lived reference is needed.
  pg_atomic_init_u32(shhashent.refcount, 1);
  // Initialize "generation" to 0, as freshly created.
  pg_atomic_init_u32(shhashent.generation, 0);
  shhashent.dropped = false;
  chunk = dsa_allocate_extended(pgStatLocal.dsa, kind_info.shared_size, DSA_ALLOC_ZERO | DSA_ALLOC_NO_OOM);
  if (chunk === InvalidDsaPointer) {
    return null;
  }
  shheader = PgStatShared_Common.of(dsa_get_address(pgStatLocal.dsa, chunk));
  shheader.magic = 0xdeadbeef;
  // Link the new entry from the hash entry.
  shhashent.body = chunk;
  // Increment entry count, if required.
  if (kind_info.track_entry_count) {
    pg_atomic_fetch_add_u64(pg_atomic_uint64.at(pgStatLocal.shmem.entry_counts, (kind - 1) >>> 0), 1n);
  }
  LWLockInitialize(shheader.lock, LWTRANCHE_PGSTATS_DATA);
  return shheader;
}

export function pgstat_reinit_entry(kind: number, shhashent: PgStatShared_HashEntry): PgStatShared_Common {
  let shheader: PgStatShared_Common = null;
  shheader = PgStatShared_Common.of(dsa_get_address(pgStatLocal.dsa, shhashent.body));
  // mark as not dropped anymore
  pg_atomic_fetch_add_u32(shhashent.refcount, 1);
  // Increment "generation", to let any backend with local references know
  // that what they point to is outdated.
  pg_atomic_fetch_add_u32(shhashent.generation, 1);
  shhashent.dropped = false;
  // reinitialize content
  fillAs(pgstat_get_entry_data(kind, shheader), "any", 0, pgstat_get_entry_len(kind));
  return shheader;
}

export function pgstat_setup_shared_refs(): void {
  if (pgStatEntryRefHash !== null) {
    return;
  }
  pgStatEntryRefHash = pgstat_entry_ref_hash_create(pgStatEntryRefHashContext, PGSTAT_ENTRY_REF_HASH_SIZE, null);
  pgStatSharedRefAge = Number(BigInt.asIntN(32, pg_atomic_read_u64(pgStatLocal.shmem.gc_request_count)));
}

/** Helper function for pgstat_get_entry_ref(). */
export function pgstat_acquire_entry_ref(entry_ref: PgStat_EntryRef, shhashent: PgStatShared_HashEntry, shheader: PgStatShared_Common): void {
  pg_atomic_fetch_add_u32(shhashent.refcount, 1);
  dshash_release_lock(pgStatLocal.shared_hash, shhashent);
  entry_ref.shared_stats = shheader;
  entry_ref.shared_entry = shhashent;
  entry_ref.generation = pg_atomic_read_u32(shhashent.generation);
}

/** Helper function for pgstat_get_entry_ref(). */
export function pgstat_get_entry_ref_cached(key: PgStat_HashKey, entry_ref_p: Arr<PgStat_EntryRef>): boolean {
  const found = [false];
  let cache_entry: PgStat_EntryRefHashEntry = null;
  // We immediately insert a cache entry, because it avoids 1) multiple
  // hashtable lookups in case of a cache miss 2) having to deal with
  // out-of-memory errors after incrementing PgStatShared_Common->refcount.
  cache_entry = pgstat_entry_ref_hash_insert(pgStatEntryRefHash, setPlain(PgStat_HashKey.alloc(), key, 16), found);
  if (!found[0] || cache_entry.entry_ref === null) {
    let entry_ref: PgStat_EntryRef = null;
    cache_entry.entry_ref = entry_ref = new PgStat_EntryRef();
    entry_ref.shared_stats = null;
    entry_ref.shared_entry = null;
    entry_ref.pending = null;
    found[0] = false;
  } else if (cache_entry.entry_ref.shared_stats === null) {
    found[0] = false;
  } else {
    let entry_ref: PgStat_EntryRef = null;
    entry_ref = cache_entry.entry_ref;
    // should have at least our reference
  }
  entry_ref_p[0] = cache_entry.entry_ref;
  return found[0];
}

/**
 * Get a shared stats reference. If create is true, the shared stats object is
 * created if it does not exist.
 *
 * When create is true, and created_entry is non-NULL, it'll be set to true
 * if the entry is newly created, false otherwise.
 */
export function pgstat_get_entry_ref(kind: number, dboid: Oid, objid: bigint, create: boolean, created_entry: Arr<boolean>): PgStat_EntryRef {
  let shhashent: PgStatShared_HashEntry = null;
  let shheader: PgStatShared_Common = null;
  const entry_ref = [null] as Arr<PgStat_EntryRef>;
  const key = PgStat_HashKey.alloc();
  key.kind = kind;
  key.dboid = dboid;
  key.objid = objid;
  // passing in created_entry only makes sense if we possibly could create
  // entry.
  pgstat_setup_memcxt();
  pgstat_setup_shared_refs();
  if (created_entry !== null) {
    created_entry[0] = false;
  }
  // Check if other backends dropped stats that could not be deleted because
  // somebody held references to it. If so, check this backend's references.
  // This is not expected to happen often. The location of the check is a
  // bit random, but this is a relatively frequently called path, so better
  // than most.
  if (pgstat_need_entry_refs_gc()) {
    pgstat_gc_entry_refs();
  }
  // First check the lookup cache hashtable in local memory. If we find a
  // match here we can avoid taking locks / causing contention.
  if (pgstat_get_entry_ref_cached(setPlain(PgStat_HashKey.alloc(), key, 16), entry_ref)) {
    return entry_ref[0];
  }
  // Do a lookup in the hash table first - it's quite likely that the entry
  // already exists, and that way we only need a shared lock.
  shhashent = PgStatShared_HashEntry.of(dshash_find(pgStatLocal.shared_hash, key, false));
  if (create && shhashent === null) {
    const shfound = [false];
    // It's possible that somebody created the entry since the above
    // lookup. If so, fall through to the same path as if we'd have if it
    // already had been created before the dshash_find() calls.
    shhashent = PgStatShared_HashEntry.of(dshash_find_or_insert_extended(pgStatLocal.shared_hash, key, shfound, 0));
    if (!shfound[0]) {
      shheader = pgstat_init_entry(kind, shhashent);
      if (shheader === null) {
        // Failed the allocation of a new entry, so clean up both the
        // local reference and the shared hashtable before giving up.
        // Clean the local state first, since releasing the dshash
        // lock can process a pending interrupt.
        pgstat_release_entry_ref(setPlain(PgStat_HashKey.alloc(), key, 16), entry_ref[0], false);
        dshash_delete_entry(pgStatLocal.shared_hash, shhashent);
        throw ereport(21, $c, 550, 'pgstat_get_entry_ref')(errcode(8389), errmsg("out of memory"), errdetail("Failed while allocating entry %u/%u/%lu.", key.kind, key.dboid, key.objid));
      }
      pgstat_acquire_entry_ref(entry_ref[0], shhashent, shheader);
      if (created_entry !== null) {
        created_entry[0] = true;
      }
      return entry_ref[0];
    }
  }
  if (shhashent === null) {
    // If we're not creating, delete the reference again. In all
    // likelihood it's just a stats lookup - no point wasting memory for a
    // shared ref to nothing...
    pgstat_release_entry_ref(setPlain(PgStat_HashKey.alloc(), key, 16), entry_ref[0], false);
    return null;
  } else {
    // Can get here either because dshash_find() found a match, or if
    // dshash_find_or_insert() found a concurrently inserted entry.
    if (shhashent.dropped && create) {
      // There are legitimate cases where the old stats entry might not
      // yet have been dropped by the time it's reused. The most obvious
      // case are replication slot stats, where a new slot can be
      // created with the same index just after dropping. But oid
      // wraparound can lead to other cases as well. We just reset the
      // stats to their plain state, while incrementing its "generation"
      // in the shared entry for any remaining local references.
      shheader = pgstat_reinit_entry(kind, shhashent);
      pgstat_acquire_entry_ref(entry_ref[0], shhashent, shheader);
      if (created_entry !== null) {
        created_entry[0] = true;
      }
      return entry_ref[0];
    } else if (shhashent.dropped) {
      dshash_release_lock(pgStatLocal.shared_hash, shhashent);
      pgstat_release_entry_ref(setPlain(PgStat_HashKey.alloc(), key, 16), entry_ref[0], false);
      return null;
    } else {
      shheader = PgStatShared_Common.of(dsa_get_address(pgStatLocal.dsa, shhashent.body));
      pgstat_acquire_entry_ref(entry_ref[0], shhashent, shheader);
      return entry_ref[0];
    }
  }
}

export function pgstat_release_entry_ref(key: PgStat_HashKey, entry_ref: PgStat_EntryRef, discard_pending: boolean): void {
  if (entry_ref !== null && entry_ref.pending !== null) {
    if (discard_pending) {
      pgstat_delete_pending_entry(entry_ref);
    } else {
      throw elog(21, $c, 628, 'pgstat_release_entry_ref')("releasing ref with pending data");
    }
  }
  if (entry_ref !== null && entry_ref.shared_stats !== null) {
    // This can't race with another backend looking up the stats entry and
    // increasing the refcount because it is not "legal" to create
    // additional references to dropped entries.
    if (pg_atomic_fetch_sub_u32(entry_ref.shared_entry.refcount, 1) === 1) {
      let shent: PgStatShared_HashEntry = null;
      // We're the last referrer.  Before we get the lock, the entry may
      // have been reinitialized, or freed and created again, so look it
      // up by key.  If it is gone, it got already dropped and freed.
      shent = PgStatShared_HashEntry.of(dshash_find(pgStatLocal.shared_hash, key, true));
      if (shent) {
        if (shent.dropped && pg_atomic_read_u32(shent.refcount) === 0) {
          // Entry dropped and unreferenced, so free it.
          pgstat_free_entry(shent, null);
        } else {
          // Entry reinitialized or created again, still in use.
          dshash_release_lock(pgStatLocal.shared_hash, shent);
        }
      }
    }
  }
  if (!pgstat_entry_ref_hash_delete(pgStatEntryRefHash, setPlain(PgStat_HashKey.alloc(), key, 16))) {
    throw elog(21, $c, 670, 'pgstat_release_entry_ref')("entry ref vanished before deletion");
  }
  if (entry_ref) {
    pfree(entry_ref);
  }
}

/**
 * Acquire exclusive lock on the entry.
 *
 * If nowait is true, it's just a conditional acquire, and the result
 * *must* be checked to verify success.
 * If nowait is false, waits as necessary, always returning true.
 */
export function pgstat_lock_entry(entry_ref: PgStat_EntryRef, nowait: boolean): boolean {
  const lock: LWLock = entry_ref.shared_stats.lock;
  if (nowait) {
    return LWLockConditionalAcquire(lock, LW_EXCLUSIVE);
  }
  LWLockAcquire(lock, LW_EXCLUSIVE);
  return true;
}

/**
 * Acquire shared lock on the entry.
 *
 * Separate from pgstat_lock_entry() as most callers will need to lock
 * exclusively.  The wait semantics are identical.
 */
export function pgstat_lock_entry_shared(entry_ref: PgStat_EntryRef, nowait: boolean): boolean {
  const lock: LWLock = entry_ref.shared_stats.lock;
  if (nowait) {
    return LWLockConditionalAcquire(lock, LW_SHARED);
  }
  LWLockAcquire(lock, LW_SHARED);
  return true;
}

export function pgstat_unlock_entry(entry_ref: PgStat_EntryRef): void {
  LWLockRelease(entry_ref.shared_stats.lock);
}

/** Helper function to fetch and lock shared stats. */
export function pgstat_get_entry_ref_locked(kind: number, dboid: Oid, objid: bigint, nowait: boolean): PgStat_EntryRef {
  let entry_ref: PgStat_EntryRef = null;
  // find shared table stats entry corresponding to the local entry
  entry_ref = pgstat_get_entry_ref(kind, dboid, objid, true, null);
  // lock the shared entry to protect the content, skip if failed
  if (!pgstat_lock_entry(entry_ref, nowait)) {
    return null;
  }
  return entry_ref;
}

export function pgstat_request_entry_refs_gc(): void {
  pg_atomic_fetch_add_u64(pgStatLocal.shmem.gc_request_count, 1n);
}

export function pgstat_need_entry_refs_gc(): boolean {
  let curage: bigint = 0n;
  if (pgStatEntryRefHash === null) {
    return false;
  }
  // should have been initialized when creating pgStatEntryRefHash
  curage = pg_atomic_read_u64(pgStatLocal.shmem.gc_request_count);
  return BigInt.asUintN(64, BigInt(pgStatSharedRefAge)) !== curage;
}

export function pgstat_gc_entry_refs(): void {
  let ent: PgStat_EntryRefHashEntry = null;
  let curage: bigint = 0n;
  curage = pg_atomic_read_u64(pgStatLocal.shmem.gc_request_count);
  const i = new pgstat_entry_ref_hash_iterator();
  // Some entries have been dropped or reinitialized.  Invalidate cache
  // pointer to them.
  pgstat_entry_ref_hash_start_iterate(pgStatEntryRefHash, i);
  while ((ent = pgstat_entry_ref_hash_iterate(pgStatEntryRefHash, i)) !== null) {
    const entry_ref: PgStat_EntryRef = ent.entry_ref;
    // A NULL shared_entry marks a partial reference.
    if (entry_ref.shared_entry === null) {
      pgstat_release_entry_ref(setPlain(PgStat_HashKey.alloc(), ent.key, 16), entry_ref, false);
      continue;
    }
    // "generation" checks for the case of entries being reinitialized,
    // and "dropped" for the case where these are..  dropped.
    if (!entry_ref.shared_entry.dropped && pg_atomic_read_u32(entry_ref.shared_entry.generation) === entry_ref.generation) {
      continue;
    }
    // cannot gc shared ref that has pending data
    if (entry_ref.pending !== null) {
      continue;
    }
    pgstat_release_entry_ref(setPlain(PgStat_HashKey.alloc(), ent.key, 16), entry_ref, false);
  }
  pgStatSharedRefAge = Number(BigInt.asIntN(32, curage));
}

export function pgstat_release_matching_entry_refs(discard_pending: boolean, match: (a0: PgStat_EntryRefHashEntry, a1: Datum) => boolean, match_data: Datum): void {
  let ent: PgStat_EntryRefHashEntry = null;
  if (pgStatEntryRefHash === null) {
    return;
  }
  const i = new pgstat_entry_ref_hash_iterator();
  pgstat_entry_ref_hash_start_iterate(pgStatEntryRefHash, i);
  while ((ent = pgstat_entry_ref_hash_iterate(pgStatEntryRefHash, i)) !== null) {
    if (match !== null && !match(ent, match_data)) {
      continue;
    }
    pgstat_release_entry_ref(setPlain(PgStat_HashKey.alloc(), ent.key, 16), ent.entry_ref, discard_pending);
  }
}

/**
 * Release all local references to shared stats entries.
 *
 * When a process exits it cannot do so while still holding references onto
 * stats entries, otherwise the shared stats entries could never be freed.
 */
export function pgstat_release_all_entry_refs(discard_pending: boolean): void {
  if (pgStatEntryRefHash === null) {
    return;
  }
  pgstat_release_matching_entry_refs(discard_pending, null, 0);
  pgstat_entry_ref_hash_destroy(pgStatEntryRefHash);
  pgStatEntryRefHash = null;
}

export function match_db(ent: PgStat_EntryRefHashEntry, match_data: Datum): boolean {
  const dboid: Oid = DatumGetObjectId(match_data);
  return ent.key.dboid === dboid;
}

export function pgstat_release_db_entry_refs(dboid: Oid): void {
  pgstat_release_matching_entry_refs(true, match_db, ObjectIdGetDatum(dboid));
  // discard pending =
}

/** Dropping and resetting of stats entries */
export function pgstat_free_entry(shent: PgStatShared_HashEntry, hstat: dshash_seq_status): void {
  let pdsa: dsa_pointer = 0;
  const kind: number = shent.$m.getU32(shent.$o /* key.kind */);
  // Fetch dsa pointer before deleting entry - that way we can free the
  // memory after releasing the lock.
  pdsa = shent.body;
  if (hstat === null) {
    dshash_delete_entry(pgStatLocal.shared_hash, shent);
  } else {
    dshash_delete_current(hstat);
  }
  dsa_free(pgStatLocal.dsa, pdsa);
  // Decrement entry count, if required.
  if (pgstat_get_kind_info(kind).track_entry_count) {
    pg_atomic_sub_fetch_u64(pg_atomic_uint64.at(pgStatLocal.shmem.entry_counts, (kind - 1) >>> 0), 1n);
  }
}

/**
 * Helper for both pgstat_drop_database_and_contents() and
 * pgstat_drop_entry(). If hstat is non-null delete the shared entry using
 * dshash_delete_current(), otherwise use dshash_delete_entry(). In either
 * case the entry needs to be already locked.
 */
export function pgstat_drop_entry_internal(shent: PgStatShared_HashEntry, hstat: dshash_seq_status): boolean {
  // should already have released local reference
  if (pgStatEntryRefHash) {
  }
  // Signal that the entry is dropped - this will eventually cause other
  // backends to release their references.
  shent.dropped = true;
  // release refcount marking entry as not dropped
  if (pg_atomic_sub_fetch_u32(shent.refcount, 1) === 0) {
    pgstat_free_entry(shent, hstat);
    return true;
  } else {
    if (hstat === null) {
      dshash_release_lock(pgStatLocal.shared_hash, shent);
    }
    return false;
  }
}

/** Drop stats for the database and all the objects inside that database. */
export function pgstat_drop_database_and_contents(dboid: Oid): void {
  let p: PgStatShared_HashEntry = null;
  let not_freed_count: bigint = 0n;
  // This backend might very well be the only backend holding a reference to
  // about-to-be-dropped entries. Ensure that we're not preventing it from
  // being cleaned up till later.
  //
  // Doing this separately from the dshash iteration below avoids having to
  // do so while holding a partition lock on the shared hashtable.
  pgstat_release_db_entry_refs(dboid);
  const hstat = new dshash_seq_status();
  // some of the dshash entries are to be removed, take exclusive lock.
  dshash_seq_init(hstat, pgStatLocal.shared_hash, true);
  while ((p = PgStatShared_HashEntry.of(dshash_seq_next(hstat))) !== null) {
    if (p.dropped) {
      continue;
    }
    if (p.$m.getU32(p.$o + 4 /* key.dboid */) !== dboid) {
      continue;
    }
    if (!pgstat_drop_entry_internal(p, hstat)) {
      // Even statistics for a dropped database might currently be
      // accessed (consider e.g. database stats for pg_stat_database).
      not_freed_count++;
    }
  }
  dshash_seq_term(hstat);
  // If some of the stats data could not be freed, signal the reference
  // holders to run garbage collection of their cached pgStatLocal.shmem.
  if (not_freed_count > 0n) {
    pgstat_request_entry_refs_gc();
  }
}

/**
 * Drop a single stats entry.
 *
 * This routine returns false if the stats entry of the dropped object could
 * not be freed, true otherwise.
 *
 * If missing_ok is true, skip entries that have been concurrently dropped.
 *
 * The callers of this function should call pgstat_request_entry_refs_gc()
 * if the stats entry could not be freed, to ensure that this entry's memory
 * can be reclaimed later by a different backend calling
 * pgstat_gc_entry_refs().
 */
export function pgstat_drop_entry(kind: number, dboid: Oid, objid: bigint, missing_ok: boolean): boolean {
  let shent: PgStatShared_HashEntry = null;
  let freed: boolean = true;
  const key = PgStat_HashKey.alloc();
  key.kind = kind;
  key.dboid = dboid;
  key.objid = objid;
  // delete local reference
  if (pgStatEntryRefHash) {
    const lohashent: PgStat_EntryRefHashEntry = pgstat_entry_ref_hash_lookup(pgStatEntryRefHash, setPlain(PgStat_HashKey.alloc(), key, 16));
    if (lohashent) {
      pgstat_release_entry_ref(setPlain(PgStat_HashKey.alloc(), lohashent.key, 16), lohashent.entry_ref, true);
    }
  }
  // mark entry in shared hashtable as deleted, drop if possible
  shent = PgStatShared_HashEntry.of(dshash_find(pgStatLocal.shared_hash, key, true));
  if (shent) {
    if (shent.dropped) {
      if (!missing_ok) {
        throw elog(21, $c, 1031, 'pgstat_drop_entry')("trying to drop stats entry already dropped: kind=%s dboid=%u objid=%lu refcount=%u generation=%u", pgstat_get_kind_info(shent.$m.getU32(shent.$o /* key.kind */)).name, shent.$m.getU32(shent.$o + 4 /* key.dboid */), shent.$m.getU64(shent.$o + 8 /* key.objid */), pg_atomic_read_u32(shent.refcount), pg_atomic_read_u32(shent.generation));
      }
      dshash_release_lock(pgStatLocal.shared_hash, shent);
      return true;
    }
    freed = pgstat_drop_entry_internal(shent, null);
    // Database stats contain other stats. Drop those as well when
    // dropping the database. XXX: Perhaps this should be done in a
    // slightly more principled way? But not obvious what that'd look
    // like, and so far this is the only case...
    if (key.kind === PGSTAT_KIND_DATABASE) {
      pgstat_drop_database_and_contents(key.dboid);
    }
  }
  return freed;
}

/**
 * Scan through the shared hashtable of stats, dropping statistics if
 * approved by the optional do_drop() function.
 */
export function pgstat_drop_matching_entries(do_drop: (a0: PgStatShared_HashEntry, a1: Datum) => boolean, match_data: Datum): void {
  let ps: PgStatShared_HashEntry = null;
  let not_freed_count: bigint = 0n;
  const hstat = new dshash_seq_status();
  // entries are removed, take an exclusive lock
  dshash_seq_init(hstat, pgStatLocal.shared_hash, true);
  while ((ps = PgStatShared_HashEntry.of(dshash_seq_next(hstat))) !== null) {
    if (ps.dropped) {
      continue;
    }
    if (do_drop !== null && !do_drop(ps, match_data)) {
      continue;
    }
    // delete local reference
    if (pgStatEntryRefHash) {
      const lohashent: PgStat_EntryRefHashEntry = pgstat_entry_ref_hash_lookup(pgStatEntryRefHash, setPlain(PgStat_HashKey.alloc(), ps, 16));
      if (lohashent) {
        pgstat_release_entry_ref(setPlain(PgStat_HashKey.alloc(), lohashent.key, 16), lohashent.entry_ref, true);
      }
    }
    if (!pgstat_drop_entry_internal(ps, hstat)) {
      not_freed_count++;
    }
  }
  dshash_seq_term(hstat);
  if (not_freed_count > 0n) {
    pgstat_request_entry_refs_gc();
  }
}

/** Scan through the shared hashtable of stats and drop all entries. */
export function pgstat_drop_all_entries(): void {
  pgstat_drop_matching_entries(null, 0);
}

export function shared_stat_reset_contents(kind: number, header: PgStatShared_Common, ts: TimestampTz): void {
  const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
  fillAs(pgstat_get_entry_data(kind, header), "any", 0, pgstat_get_entry_len(kind));
  if (kind_info.reset_timestamp_cb) {
    kind_info.reset_timestamp_cb(header, ts);
  }
}

/** Reset one variable-numbered stats entry. */
export function pgstat_reset_entry(kind: number, dboid: Oid, objid: bigint, ts: TimestampTz): void {
  let entry_ref: PgStat_EntryRef = null;
  entry_ref = pgstat_get_entry_ref(kind, dboid, objid, false, null);
  if (entry_ref === null || entry_ref.shared_entry.dropped) {
    return;
  }
  pgstat_lock_entry(entry_ref, false);
  shared_stat_reset_contents(kind, entry_ref.shared_stats, ts);
  pgstat_unlock_entry(entry_ref);
}

/**
 * Scan through the shared hashtable of stats, resetting statistics if
 * approved by the provided do_reset() function.
 */
export function pgstat_reset_matching_entries(do_reset: (a0: PgStatShared_HashEntry, a1: Datum) => boolean, match_data: Datum, ts: TimestampTz): void {
  let p: PgStatShared_HashEntry = null;
  const hstat = new dshash_seq_status();
  // dshash entry is not modified, take shared lock
  dshash_seq_init(hstat, pgStatLocal.shared_hash, false);
  while ((p = PgStatShared_HashEntry.of(dshash_seq_next(hstat))) !== null) {
    let header: PgStatShared_Common = null;
    if (p.dropped) {
      continue;
    }
    if (!do_reset(p, match_data)) {
      continue;
    }
    header = PgStatShared_Common.of(dsa_get_address(pgStatLocal.dsa, p.body));
    LWLockAcquire(header.lock, LW_EXCLUSIVE);
    shared_stat_reset_contents(p.$m.getU32(p.$o /* key.kind */), header, ts);
    LWLockRelease(header.lock);
  }
  dshash_seq_term(hstat);
}

export function match_kind(p: PgStatShared_HashEntry, match_data: Datum): boolean {
  return p.$m.getU32(p.$o /* key.kind */) === DatumGetInt32(match_data) >>> 0;
}

export function pgstat_reset_entries_of_kind(kind: number, ts: TimestampTz): void {
  pgstat_reset_matching_entries(match_kind, Int32GetDatum(kind | 0), ts);
}

export function pgstat_setup_memcxt(): void {
  if (pgStatSharedRefContext === null) {
    pgStatSharedRefContext = AllocSetContextCreateInternal(TopMemoryContext, $("PgStat Shared Ref"), 0, 1024, 8192);
  }
  if (pgStatEntryRefHashContext === null) {
    pgStatEntryRefHashContext = AllocSetContextCreateInternal(TopMemoryContext, $("PgStat Shared Ref Hash"), 0, 1024, 8192);
  }
}
