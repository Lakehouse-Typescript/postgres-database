// test_shmem.c
//   Helpers to test shmem allocation routines
//
// Test basic memory allocation in an extension module. One notable feature
// that is not exercised by any other module in the repository is the
// allocating (non-DSM) shared memory after postmaster startup.
//
// Copyright (c) 2020-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_shmem/test_shmem.c
import { RegisterShmemCallbacks, ShmemRequestStructWithOpts } from '../../backend/storage/ipc/shmem.ts';
import { text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { DefineCustomIntVariable, MarkGUCPrefixReserved } from '../../backend/utils/misc/guc.ts';
import { InjectionPointRun } from '../../backend/utils/misc/injection_point.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { SHMEM_CALLBACKS_ALLOW_AFTER_STARTUP, ShmemCallbacks, ShmemStructOpts } from '../../include/storage/shmem.ts';
import { GUC_UNIT_BYTE, PGC_USERSET } from '../../include/utils/guc.ts';
import { $, Arr, Datum, Mem, Ptr, View, allocator, arrRef, asView, charArray, globalRef, reserve, reserved, setArr, struct, viewRef } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetInt64, DatumGetPointer, Int32GetDatum } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { testing } from '../../runtime/testing.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';

export const DEFAULT_TEST_AREA_BYTES = 8;
export const MAX_TEST_AREA_BYTES = 1000000;

export class TestShmemData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get initialized(): boolean { return this.$m.getBool(this.$o); }
  set initialized(v: boolean) { this.$m.setBool(this.$o, v); }
  get attach_count(): number { return this.$m.getI32(this.$o + 4); }
  set attach_count(v: number) { this.$m.setI32(this.$o + 4, v); }
  dummy_data$at(i: number): number { return this.$m.getI8(this.$o + 8 + i); }
  dummy_data$put(i: number, v: number): number { this.$m.setI8(this.$o + 8 + i, v); return v; }
  get dummy_data(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  set dummy_data(v: Ptr) { setArr(this.dummy_data, v, -1); }
  static of(p: any): TestShmemData { return p === null || p.constructor === TestShmemData ? p : p.$m !== undefined ? new TestShmemData(p.$m, p.$o) : asView(TestShmemData, p); }
  static at(p: Ptr, i: number): TestShmemData { return new TestShmemData(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): TestShmemData { return new TestShmemData(p.$m, p.$o + n); }
  static alloc(n: number = 8): TestShmemData { const o = reserve(n); return new TestShmemData(reserved, o); }
  static palloc(n: number = 8): TestShmemData { const o = allocator.take(allocator.current(), n); return new TestShmemData(reserved, o); }
  static $size = 8;
}

/** For error reports. */
const $c = 'test_shmem.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

export let TestShmem: TestShmemData = null;
export function set_TestShmem(v: TestShmemData): TestShmemData { return (TestShmem = v); }

export let attached_or_initialized: boolean = false;
export function set_attached_or_initialized(v: boolean): boolean { return (attached_or_initialized = v); }

export let test_shmem_area_size: number = DEFAULT_TEST_AREA_BYTES;
export function set_test_shmem_area_size(v: number): number { return (test_shmem_area_size = v); }

export let test_shmem_guc_defined: boolean = false;
export function set_test_shmem_guc_defined(v: boolean): boolean { return (test_shmem_guc_defined = v); }

export const TestShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { flags: SHMEM_CALLBACKS_ALLOW_AFTER_STARTUP, request_fn: test_shmem_request, init_fn: test_shmem_init, attach_fn: test_shmem_attach });

export function test_shmem_request(arg: any): void {
  elog(15, $c, 60, 'test_shmem_request')?.("test_shmem_request callback called");
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("test_shmem area"), size: test_shmem_area_size, ptr: viewRef(globalRef(() => TestShmem, (v) => { TestShmem = v; }, "ptr"), TestShmemData) }));
}

export function test_shmem_init(arg: any): void {
  elog(15, $c, 70, 'test_shmem_init')?.("init callback called");
  if (testing) {
    InjectionPointRun($("test-shmem-init"), null);
  }
  if (TestShmem.initialized) {
    throw elog(21, $c, 75, 'test_shmem_init')("shmem area already initialized");
  }
  TestShmem.initialized = true;
  if (attached_or_initialized) {
    throw elog(21, $c, 79, 'test_shmem_init')("attach or initialize already called in this process");
  }
  attached_or_initialized = true;
}

export function test_shmem_attach(arg: any): void {
  elog(15, $c, 86, 'test_shmem_attach')?.("test_shmem_attach callback called");
  if (!TestShmem.initialized) {
    throw elog(21, $c, 88, 'test_shmem_attach')("shmem area not yet initialized");
  }
  TestShmem.attach_count++;
  if (attached_or_initialized) {
    throw elog(21, $c, 92, 'test_shmem_attach')("attach or initialize already called in this process");
  }
  attached_or_initialized = true;
}

export function _PG_init(): void {
  elog(15, $c, 99, '_PG_init')?.("test_shmem module's _PG_init called");
  if (!test_shmem_guc_defined) {
    // The minimum size that makes sense is sizeof(TestShmemData), but we
    // allow -1 so that we can test passing SHMEM_ATTACH_UNKNOWN_SIZE.
    DefineCustomIntVariable($("test_shmem.area_size"), $("Size of the shmem area to request."), null, globalRef(() => test_shmem_area_size, (v) => { test_shmem_area_size = v; }, "i32"), DEFAULT_TEST_AREA_BYTES, -1, MAX_TEST_AREA_BYTES, PGC_USERSET, GUC_UNIT_BYTE, null, null, null);
    MarkGUCPrefixReserved($("test_shmem"));
    test_shmem_guc_defined = true;
  }
  RegisterShmemCallbacks(TestShmemCallbacks);
}

let pg_finfo_get_test_shmem_attach_count$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_get_test_shmem_attach_count(): Pg_finfo_record {
  return pg_finfo_get_test_shmem_attach_count$my_finfo;
}

export function get_test_shmem_attach_count(fcinfo: FunctionCallInfoBaseData): Datum {
  if (!attached_or_initialized) {
    throw elog(21, $c, 128, 'get_test_shmem_attach_count')("shmem area not attached or initialized in this process");
  }
  if (!TestShmem.initialized) {
    throw elog(21, $c, 130, 'get_test_shmem_attach_count')("shmem area not yet initialized");
  }
  return Int32GetDatum(TestShmem.attach_count);
}

/**
 * Callback for test_shmem_register().  test_shmem_register() provides the
 * options, we just pass them through to ShmemRequestStruct.
 */
export function test_shmem_after_startup_request(arg: any): void {
  const opts: ShmemStructOpts = arg;
  elog(15, $c, 144, 'test_shmem_after_startup_request')?.("test_shmem_after_startup_request callback called");
  ShmemRequestStructWithOpts(opts);
}

/**
 * Allocate or attach to a shmem structure, with the caller-supplied name and
 * size.
 *
 * The given integer 'new_value' is stored in the area, and the old value
 * is returned.
 */
let pg_finfo_test_shmem_register$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_shmem_register(): Pg_finfo_record {
  return pg_finfo_test_shmem_register$my_finfo;
}

export function test_shmem_register(fcinfo: FunctionCallInfoBaseData): Datum {
  const name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const size: bigint = DatumGetInt64(fcinfo.args[1].value);
  const new_value: number = DatumGetInt32(fcinfo.args[2].value);
  let old_value: number = 0;
  const attached = [null] as Arr<Arr<number>>;
  const opts = new ShmemStructOpts();
  opts.name = name;
  opts.size = Number(size);
  opts.ptr = arrRef(attached, "i32");
  const callbacks = new ShmemCallbacks();
  callbacks.flags = SHMEM_CALLBACKS_ALLOW_AFTER_STARTUP;
  callbacks.request_fn = test_shmem_after_startup_request;
  callbacks.opaque_arg = opts;
  RegisterShmemCallbacks(callbacks);
  if (attached[0] === null) {
    throw elog(21, $c, 180, 'test_shmem_register')("could not attach to shared memory");
  }
  old_value = attached[0][0];
  attached[0][0] = new_value;
  return Int32GetDatum(old_value);
}
