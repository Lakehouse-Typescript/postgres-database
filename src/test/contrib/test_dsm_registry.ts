// test_dsm_registry.c
//   Test the dynamic shared memory registry.
//
// Copyright (c) 2024-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_dsm_registry/test_dsm_registry.c
import { dshash_find, dshash_find_or_insert_extended, dshash_release_lock, dshash_strcmp, dshash_strcpy, dshash_strhash } from '../../backend/lib/dshash.ts';
import { GetNamedDSA, GetNamedDSHash, GetNamedDSMSegment } from '../../backend/storage/ipc/dsm_registry.ts';
import { LWLockAcquire, LWLockInitialize, LWLockNewTrancheId, LWLockRelease } from '../../backend/storage/lmgr/lwlock.ts';
import { cstring_to_text, text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { errmsg } from '../../backend/utils/error/elog.ts';
import { dsa_allocate_extended, dsa_free, dsa_get_address } from '../../backend/utils/mmgr/dsa.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { dshash_parameters } from '../../include/lib/dshash.ts';
import { LWLock, LW_EXCLUSIVE, LW_SHARED } from '../../include/storage/lwlock.ts';
import { $, Datum, Mem, Ptr, View, addrOf, allocator, asView, charArray, intPtr, reserve, reserved, setArr, struct } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer, Int32GetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcpy, strlen } from '../../runtime/libc.ts';
import type { dshash_table } from '../../backend/lib/dshash.ts';
import type { dsa_area } from '../../backend/utils/mmgr/dsa.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { dsa_pointer } from '../../include/utils/dsa.ts';

export class TestDSMRegistryStruct extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get val(): number { return this.$m.getI32(this.$o); }
  set val(v: number) { this.$m.setI32(this.$o, v); }
  get lck(): LWLock { return new LWLock(this.$m, this.$o + 4); }
  set lck(v: LWLock) { this.lck.$set(v); }
  static of(p: any): TestDSMRegistryStruct { return p === null || p.constructor === TestDSMRegistryStruct ? p : p.$m !== undefined ? new TestDSMRegistryStruct(p.$m, p.$o) : asView(TestDSMRegistryStruct, p); }
  static at(p: Ptr, i: number): TestDSMRegistryStruct { return new TestDSMRegistryStruct(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): TestDSMRegistryStruct { return new TestDSMRegistryStruct(p.$m, p.$o + n); }
  static alloc(n: number = 20): TestDSMRegistryStruct { const o = reserve(n); return new TestDSMRegistryStruct(reserved, o); }
  static palloc(n: number = 20): TestDSMRegistryStruct { const o = allocator.take(allocator.current(), n); return new TestDSMRegistryStruct(reserved, o); }
  static $size = 20;
}

export class TestDSMRegistryHashEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  key$at(i: number): number { return this.$m.getI8(this.$o + i); }
  key$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get key(): Ptr { return new Ptr(this.$m, this.$o); }
  set key(v: Ptr) { setArr(this.key, v, 64); }
  get val(): dsa_pointer { return this.$m.getU32(this.$o + 64); }
  set val(v: dsa_pointer) { this.$m.setU32(this.$o + 64, v); }
  static of(p: any): TestDSMRegistryHashEntry { return p === null || p.constructor === TestDSMRegistryHashEntry ? p : p.$m !== undefined ? new TestDSMRegistryHashEntry(p.$m, p.$o) : asView(TestDSMRegistryHashEntry, p); }
  static at(p: Ptr, i: number): TestDSMRegistryHashEntry { return new TestDSMRegistryHashEntry(p.$m, p.$o + i * 68); }
  static from(p: Ptr, n: number): TestDSMRegistryHashEntry { return new TestDSMRegistryHashEntry(p.$m, p.$o + n); }
  static alloc(n: number = 68): TestDSMRegistryHashEntry { const o = reserve(n); return new TestDSMRegistryHashEntry(reserved, o); }
  static palloc(n: number = 68): TestDSMRegistryHashEntry { const o = allocator.take(allocator.current(), n); return new TestDSMRegistryHashEntry(reserved, o); }
  static $size = 68;
}

/** For error reports. */
const $c = 'test_dsm_registry.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

export let tdr_dsm: TestDSMRegistryStruct = null;
export function set_tdr_dsm(v: TestDSMRegistryStruct): TestDSMRegistryStruct { return (tdr_dsm = v); }

export let tdr_dsa: dsa_area = null;
export function set_tdr_dsa(v: dsa_area): dsa_area { return (tdr_dsa = v); }

export let tdr_hash: dshash_table = null;
export function set_tdr_hash(v: dshash_table): dshash_table { return (tdr_hash = v); }

export const dsh_params: dshash_parameters = struct(dshash_parameters, { key_size: 64 /* val */, entry_size: TestDSMRegistryHashEntry.$size, compare_function: dshash_strcmp, hash_function: dshash_strhash, copy_function: dshash_strcpy });

export function init_tdr_dsm(ptr: any, arg: any): void {
  const dsm: TestDSMRegistryStruct = TestDSMRegistryStruct.of(ptr);
  if ((addrOf(arg) | 0) !== 5432) {
    throw elog(21, $c, 52, 'init_tdr_dsm')("unexpected arg value %d", addrOf(arg) | 0);
  }
  LWLockInitialize(dsm.lck, LWLockNewTrancheId($("test_dsm_registry")));
  dsm.val = 0;
}

export function tdr_attach_shmem(): void {
  const found = [false];
  tdr_dsm = TestDSMRegistryStruct.of(GetNamedDSMSegment($("test_dsm_registry_dsm"), TestDSMRegistryStruct.$size, init_tdr_dsm, found, intPtr(5432)));
  if (tdr_dsa === null) {
    tdr_dsa = GetNamedDSA($("test_dsm_registry_dsa"), found);
  }
  if (tdr_hash === null) {
    tdr_hash = GetNamedDSHash($("test_dsm_registry_hash"), dsh_params, found);
  }
}

let pg_finfo_set_val_in_shmem$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_set_val_in_shmem(): Pg_finfo_record {
  return pg_finfo_set_val_in_shmem$my_finfo;
}

export function set_val_in_shmem(fcinfo: FunctionCallInfoBaseData): Datum {
  tdr_attach_shmem();
  LWLockAcquire(tdr_dsm.lck, LW_EXCLUSIVE);
  tdr_dsm.val = DatumGetInt32(fcinfo.args[0].value);
  LWLockRelease(tdr_dsm.lck);
  return 0;
}

let pg_finfo_get_val_in_shmem$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_get_val_in_shmem(): Pg_finfo_record {
  return pg_finfo_get_val_in_shmem$my_finfo;
}

export function get_val_in_shmem(fcinfo: FunctionCallInfoBaseData): Datum {
  let ret: number = 0;
  tdr_attach_shmem();
  LWLockAcquire(tdr_dsm.lck, LW_SHARED);
  ret = tdr_dsm.val;
  LWLockRelease(tdr_dsm.lck);
  return Int32GetDatum(ret);
}

let pg_finfo_set_val_in_hash$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_set_val_in_hash(): Pg_finfo_record {
  return pg_finfo_set_val_in_hash$my_finfo;
}

export function set_val_in_hash(fcinfo: FunctionCallInfoBaseData): Datum {
  let entry: TestDSMRegistryHashEntry = null;
  const key: Ptr = text_to_cstring(DatumGetPointer(fcinfo.args[0].value));
  const val: Ptr = text_to_cstring(DatumGetPointer(fcinfo.args[1].value));
  const found = [false];
  if (strlen(key) >= 64 /* val */) {
    throw ereport(21, $c, 113, 'set_val_in_hash')(errmsg("key too long"));
  }
  tdr_attach_shmem();
  entry = TestDSMRegistryHashEntry.of(dshash_find_or_insert_extended(tdr_hash, key, found, 0));
  if (found[0]) {
    dsa_free(tdr_dsa, entry.val);
  }
  entry.val = dsa_allocate_extended(tdr_dsa, strlen(val) + 1, 0);
  strcpy(dsa_get_address(tdr_dsa, entry.val), val);
  dshash_release_lock(tdr_hash, entry);
  return 0;
}

let pg_finfo_get_val_in_hash$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_get_val_in_hash(): Pg_finfo_record {
  return pg_finfo_get_val_in_hash$my_finfo;
}

export function get_val_in_hash(fcinfo: FunctionCallInfoBaseData): Datum {
  let entry: TestDSMRegistryHashEntry = null;
  const key: Ptr = text_to_cstring(DatumGetPointer(fcinfo.args[0].value));
  let val: Ptr = null;
  tdr_attach_shmem();
  entry = TestDSMRegistryHashEntry.of(dshash_find(tdr_hash, key, false));
  if (entry === null) {
    fcinfo.isnull = true;
    return 0;
  }
  val = cstring_to_text(dsa_get_address(tdr_dsa, entry.val));
  dshash_release_lock(tdr_hash, entry);
  return val ?? 0;
}
