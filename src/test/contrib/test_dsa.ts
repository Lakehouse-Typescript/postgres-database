// test_dsa.c
//   Test dynamic shared memory areas (DSAs)
//
// Copyright (c) 2022-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_dsa/test_dsa.c
import { GetNamedDSMSegment } from '../../backend/storage/ipc/dsm_registry.ts';
import { LWLockNewTrancheId } from '../../backend/storage/lmgr/lwlock.ts';
import { dsa_allocate_extended, dsa_create_ext, dsa_detach, dsa_free, dsa_get_address } from '../../backend/utils/mmgr/dsa.ts';
import { CurrentResourceOwner, ResourceOwnerCreate, ResourceOwnerDelete, ResourceOwnerRelease, set_CurrentResourceOwner } from '../../backend/utils/resowner/resowner.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { RESOURCE_RELEASE_AFTER_LOCKS, RESOURCE_RELEASE_BEFORE_LOCKS, RESOURCE_RELEASE_LOCKS } from '../../include/utils/resowner.ts';
import { $, Arr, Datum, Ptr, asArr, charArray, newBytes, numbers, struct } from '../../runtime/c.ts';
import { DatumGetInt32 } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import type { dsa_area } from '../../backend/utils/mmgr/dsa.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { dsa_pointer } from '../../include/utils/dsa.ts';
import type { ResourceOwnerData } from '../../include/utils/resowner.ts';

/** For error reports. */
const $c = 'test_dsa.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

export function init_tranche(ptr: any, arg: any): void {
  const tranche_id: Arr<number> = asArr(ptr, "i32");
  tranche_id[0] = LWLockNewTrancheId($("test_dsa"));
}

/** Test basic DSA functionality */
let pg_finfo_test_dsa_basic$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_dsa_basic(): Pg_finfo_record {
  return pg_finfo_test_dsa_basic$my_finfo;
}

export function test_dsa_basic(fcinfo: FunctionCallInfoBaseData): Datum {
  let tranche_id: Arr<number> = null;
  const found = [false];
  let a: dsa_area = null;
  tranche_id = asArr(GetNamedDSMSegment($("test_dsa"), 4, init_tranche, found, null), "i32");
  a = dsa_create_ext(tranche_id[0], 1048576, 134217728);
  const p = numbers(Uint32Array, 100);
  for (let i: number = 0; i < 100; i++) {
    p[i] = dsa_allocate_extended(a, 1000, 0);
    pg_snprintf(dsa_get_address(a, p[i]), 1000, "foobar%d", i);
  }
  for (let i: number = 0; i < 100; i++) {
    const buf = newBytes(100);
    pg_snprintf(buf, 100, "foobar%d", i);
    if (strcmp(dsa_get_address(a, p[i]), buf) !== 0) {
      throw elog(21, $c, 58, 'test_dsa_basic')("no match");
    }
  }
  for (let i: number = 0; i < 100; i++) {
    dsa_free(a, p[i]);
  }
  dsa_detach(a);
  return 0;
}

/** Test using DSA across different resource owners */
let pg_finfo_test_dsa_resowners$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_dsa_resowners(): Pg_finfo_record {
  return pg_finfo_test_dsa_resowners$my_finfo;
}

export function test_dsa_resowners(fcinfo: FunctionCallInfoBaseData): Datum {
  let tranche_id: Arr<number> = null;
  const found = [false];
  let a: dsa_area = null;
  let oldowner: ResourceOwnerData = null;
  let childowner: ResourceOwnerData = null;
  tranche_id = asArr(GetNamedDSMSegment($("test_dsa"), 4, init_tranche, found, null), "i32");
  // Create DSA in parent resource owner
  a = dsa_create_ext(tranche_id[0], 1048576, 134217728);
  // Switch to child resource owner, and do a bunch of allocations in the
  // DSA
  oldowner = CurrentResourceOwner;
  childowner = ResourceOwnerCreate(oldowner, $("test_dsa temp owner"));
  set_CurrentResourceOwner(childowner);
  const p = numbers(Uint32Array, 10000);
  for (let i: number = 0; i < 10000; i++) {
    p[i] = dsa_allocate_extended(a, 1000, 0);
    pg_snprintf(dsa_get_address(a, p[i]), 1000, "foobar%d", i);
  }
  // Also test freeing, by freeing some of the allocations.
  for (let i: number = 0; i < 500; i++) {
    dsa_free(a, p[i]);
  }
  // Release the child resource owner
  set_CurrentResourceOwner(oldowner);
  ResourceOwnerRelease(childowner, RESOURCE_RELEASE_BEFORE_LOCKS, true, false);
  ResourceOwnerRelease(childowner, RESOURCE_RELEASE_LOCKS, true, false);
  ResourceOwnerRelease(childowner, RESOURCE_RELEASE_AFTER_LOCKS, true, false);
  ResourceOwnerDelete(childowner);
  dsa_detach(a);
  return 0;
}

/**
 * test_dsa_allocate
 *
 * Test DSA allocation across a range of sizes to exercise the pagemap
 * sizing logic in make_new_segment().  A fresh DSA is created for each
 * iteration so that each allocation triggers a new segment creation,
 * including the odd-sized segment path.
 */
let pg_finfo_test_dsa_allocate$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_dsa_allocate(): Pg_finfo_record {
  return pg_finfo_test_dsa_allocate$my_finfo;
}

export function test_dsa_allocate(fcinfo: FunctionCallInfoBaseData): Datum {
  const start_num_pages: number = DatumGetInt32(fcinfo.args[0].value);
  const end_num_pages: number = DatumGetInt32(fcinfo.args[1].value);
  const step: number = DatumGetInt32(fcinfo.args[2].value);
  let usable_pages: number = 0;
  let tranche_id: Arr<number> = null;
  const found = [false];
  let a: dsa_area = null;
  let dp: dsa_pointer = 0;
  if (start_num_pages > end_num_pages) {
    throw elog(21, $c, 147, 'test_dsa_allocate')("incorrect start and end parameters");
  }
  tranche_id = asArr(GetNamedDSMSegment($("test_dsa"), 4, init_tranche, found, null), "i32");
  for (usable_pages = start_num_pages; usable_pages < end_num_pages; usable_pages += step) {
    a = dsa_create_ext(tranche_id[0], 1048576, 134217728);
    dp = dsa_allocate_extended(a, usable_pages * 4096, 0);
    dsa_free(a, dp);
    dsa_detach(a);
  }
  return 0;
}
