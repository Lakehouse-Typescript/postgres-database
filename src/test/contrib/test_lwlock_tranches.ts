// test_lwlock_tranches.c
//   Test code for LWLock tranches allocated by extensions.
//
// Copyright (c) 2025-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_lwlock_tranches/test_lwlock_tranches.c
import { GetLWLockIdentifier, GetNamedLWLockTranche, LWLockAcquire, LWLockInitialize, LWLockNewTrancheId, LWLockRelease, RequestNamedLWLockTranche } from '../../backend/storage/lmgr/lwlock.ts';
import { cstring_to_text, text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { set_shmem_request_hook, shmem_request_hook } from '../../backend/utils/init/miscinit.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { LWLock, LWLockPadded, LWTRANCHE_FIRST_USER_DEFINED, LW_EXCLUSIVE } from '../../include/storage/lwlock.ts';
import { PG_WAIT_LWLOCK } from '../../include/utils/wait_classes.ts';
import { $, Datum, Ptr, charArray, struct } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer, Int32GetDatum } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { shmem_request_hook_type } from '../../include/miscadmin.ts';

/** For error reports. */
const $c = 'test_lwlock_tranches.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

export let prev_shmem_request_hook: shmem_request_hook_type = null;
export function set_prev_shmem_request_hook(v: shmem_request_hook_type): shmem_request_hook_type { return (prev_shmem_request_hook = v); }

export function _PG_init(): void {
  prev_shmem_request_hook = shmem_request_hook;
  set_shmem_request_hook(test_lwlock_tranches_shmem_request);
}

export function test_lwlock_tranches_shmem_request(): void {
  if (prev_shmem_request_hook) {
    prev_shmem_request_hook();
  }
  // Request some tranches with RequestNamedLWLockTranche() for
  // test_startup_lwlocks()
  RequestNamedLWLockTranche($("test_lwlock_tranches_startup"), 1);
  RequestNamedLWLockTranche($("test_lwlock_tranches_startup10"), 10);
}

/** Test locks requested with RequestNamedLWLockTranche */
let pg_finfo_test_startup_lwlocks$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_startup_lwlocks(): Pg_finfo_record {
  return pg_finfo_test_startup_lwlocks$my_finfo;
}

export function test_startup_lwlocks(fcinfo: FunctionCallInfoBaseData): Datum {
  let lwlock_startup: LWLockPadded = null;
  let lwlock_startup10: LWLockPadded = null;
  // Check that the locks can be used
  lwlock_startup = GetNamedLWLockTranche($("test_lwlock_tranches_startup"));
  lwlock_startup10 = GetNamedLWLockTranche($("test_lwlock_tranches_startup10"));
  LWLockAcquire(lwlock_startup.lock, LW_EXCLUSIVE);
  for (let i: number = 0; i < 10; i++) {
    LWLockAcquire(LWLockPadded.at(lwlock_startup10, i).lock, LW_EXCLUSIVE);
  }
  LWLockRelease(lwlock_startup.lock);
  for (let i: number = 0; i < 10; i++) {
    LWLockRelease(LWLockPadded.at(lwlock_startup10, i).lock);
  }
  // Check that GetLWLockIdentifier() returns the expected value for
  // tranches
  if (strcmp($("test_lwlock_tranches_startup"), GetLWLockIdentifier(PG_WAIT_LWLOCK, LWTRANCHE_FIRST_USER_DEFINED)) !== 0) {
    throw elog(21, $c, 76, 'test_startup_lwlocks')("incorrect startup lock tranche name");
  }
  if (strcmp($("test_lwlock_tranches_startup10"), GetLWLockIdentifier(PG_WAIT_LWLOCK, LWTRANCHE_FIRST_USER_DEFINED + 1)) !== 0) {
    throw elog(21, $c, 79, 'test_startup_lwlocks')("incorrect startup lock tranche name");
  }
  return 0;
}

/** Wrapper for LWLockNewTrancheId(). */
let pg_finfo_test_lwlock_tranche_create$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_lwlock_tranche_create(): Pg_finfo_record {
  return pg_finfo_test_lwlock_tranche_create$my_finfo;
}

export function test_lwlock_tranche_create(fcinfo: FunctionCallInfoBaseData): Datum {
  const tranche_name: Ptr = fcinfo.args[0].isnull ? null : text_to_cstring(DatumGetPointer(fcinfo.args[0].value));
  let tranche_id: number = 0;
  tranche_id = LWLockNewTrancheId(tranche_name);
  return Int32GetDatum(tranche_id);
}

/** Wrapper for GetNamedLWLockTranche(). */
let pg_finfo_test_lwlock_tranche_lookup$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_lwlock_tranche_lookup(): Pg_finfo_record {
  return pg_finfo_test_lwlock_tranche_lookup$my_finfo;
}

export function test_lwlock_tranche_lookup(fcinfo: FunctionCallInfoBaseData): Datum {
  const tranche_name: Ptr = text_to_cstring(DatumGetPointer(fcinfo.args[0].value));
  GetNamedLWLockTranche(tranche_name);
  return 0;
}

let pg_finfo_test_lwlock_get_lwlock_identifier$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_lwlock_get_lwlock_identifier(): Pg_finfo_record {
  return pg_finfo_test_lwlock_get_lwlock_identifier$my_finfo;
}

export function test_lwlock_get_lwlock_identifier(fcinfo: FunctionCallInfoBaseData): Datum {
  const eventId: number = DatumGetInt32(fcinfo.args[0].value);
  let tranche_name: Ptr = null;
  tranche_name = GetLWLockIdentifier(PG_WAIT_LWLOCK, eventId & 0xffff);
  if (tranche_name) {
    return cstring_to_text(tranche_name) ?? 0;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

/** Wrapper for LWLockInitialize(). */
let pg_finfo_test_lwlock_initialize$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_lwlock_initialize(): Pg_finfo_record {
  return pg_finfo_test_lwlock_initialize$my_finfo;
}

export function test_lwlock_initialize(fcinfo: FunctionCallInfoBaseData): Datum {
  const tranche_id: number = DatumGetInt32(fcinfo.args[0].value);
  const lock = LWLock.alloc();
  LWLockInitialize(lock, tranche_id);
  return 0;
}
