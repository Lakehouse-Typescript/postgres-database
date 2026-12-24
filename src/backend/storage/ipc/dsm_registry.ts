// dsm_registry.c
//   Functions for interfacing with the dynamic shared memory registry.
//
// This provides a way for libraries to use shared memory without needing
// to request it at startup time via a shmem_request_hook.  The registry
// stores dynamic shared memory (DSM) segment handles keyed by a
// library-specified string.
//
// The registry is accessed by calling GetNamedDSMSegment().  If a segment
// with the provided name does not yet exist, it is created and initialized
// with the provided init_callback callback function.  Otherwise,
// GetNamedDSMSegment() simply ensures that the segment is attached to the
// current backend.  This function guarantees that only one backend
// initializes the segment and that all other backends just attach it.
//
// A DSA can be created in or retrieved from the registry by calling
// GetNamedDSA().  As with GetNamedDSMSegment(), if a DSA with the provided
// name does not yet exist, it is created.  Otherwise, GetNamedDSA()
// ensures the DSA is attached to the current backend.  This function
// guarantees that only one backend initializes the DSA and that all other
// backends just attach it.
//
// A dshash table can be created in or retrieved from the registry by
// calling GetNamedDSHash().  As with GetNamedDSMSegment(), if a hash
// table with the provided name does not yet exist, it is created.
// Otherwise, GetNamedDSHash() ensures the hash table is attached to the
// current backend.  This function guarantees that only one backend
// initializes the table and that all other backends just attach it.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/ipc/dsm_registry.c
import { dshash_attach, dshash_create, dshash_find_or_insert_extended, dshash_get_hash_table_handle, dshash_release_lock, dshash_seq_init, dshash_seq_next, dshash_seq_term, dshash_strcmp, dshash_strcpy, dshash_strhash } from '../../lib/dshash.ts';
import { dsm_attach, dsm_create, dsm_find_mapping, dsm_pin_mapping, dsm_pin_segment, dsm_segment_address, dsm_segment_handle } from './dsm.ts';
import { ShmemRequestStructWithOpts } from './shmem.ts';
import { LWLockAcquire, LWLockNewTrancheId, LWLockRelease, MainLWLockArray } from '../lmgr/lwlock.ts';
import { cstring_to_text } from '../../utils/adt/varlena.ts';
import { errmsg } from '../../utils/error/elog.ts';
import { InitMaterializedSRF } from '../../utils/fmgr/funcapi.ts';
import { dsa_attach, dsa_create_ext, dsa_get_handle, dsa_get_total_size_from_handle, dsa_is_attached, dsa_pin, dsa_pin_mapping } from '../../utils/mmgr/dsa.ts';
import { TopMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { tuplestore_putvalues } from '../../utils/sort/tuplestore.ts';
import { MAT_SRF_USE_EXPECTED_DESC } from '../../../include/funcapi.ts';
import { DSHASH_HANDLE_INVALID, dshash_parameters, dshash_seq_status } from '../../../include/lib/dshash.ts';
import { DSM_HANDLE_INVALID } from '../../../include/storage/dsm_impl.ts';
import { LWLockPadded, LWTRANCHE_DSM_REGISTRY_DSA, LWTRANCHE_DSM_REGISTRY_HASH, LW_EXCLUSIVE } from '../../../include/storage/lwlock.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { DSA_HANDLE_INVALID } from '../../../include/utils/dsa.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Mem, Ptr, View, allocator, asView, globalRef, newArray, padArray, reserve, reserved, setArr, struct, viewRef } from '../../../runtime/c.ts';
import { Int64GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import type { dshash_table } from '../../lib/dshash.ts';
import type { dsm_segment } from './dsm.ts';
import type { dsa_area } from '../../utils/mmgr/dsa.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { dshash_table_handle } from '../../../include/lib/dshash.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { dsm_handle } from '../../../include/storage/dsm_impl.ts';
import type { dsa_handle } from '../../../include/utils/dsa.ts';

export const DSMR_ENTRY_TYPE_DSM: number = 0;
export const DSMR_ENTRY_TYPE_DSA: number = 1;
export const DSMR_ENTRY_TYPE_DSH: number = 2;

export type DSMREntryType = number;

export class DSMRegistryCtxStruct extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get dsah(): dsa_handle { return this.$m.getU32(this.$o); }
  set dsah(v: dsa_handle) { this.$m.setU32(this.$o, v); }
  get dshh(): dshash_table_handle { return this.$m.getU32(this.$o + 4); }
  set dshh(v: dshash_table_handle) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): DSMRegistryCtxStruct { return p === null || p.constructor === DSMRegistryCtxStruct ? p : p.$m !== undefined ? new DSMRegistryCtxStruct(p.$m, p.$o) : asView(DSMRegistryCtxStruct, p); }
  static at(p: Ptr, i: number): DSMRegistryCtxStruct { return new DSMRegistryCtxStruct(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): DSMRegistryCtxStruct { return new DSMRegistryCtxStruct(p.$m, p.$o + n); }
  static alloc(n: number = 8): DSMRegistryCtxStruct { const o = reserve(n); return new DSMRegistryCtxStruct(reserved, o); }
  static palloc(n: number = 8): DSMRegistryCtxStruct { const o = allocator.take(allocator.current(), n); return new DSMRegistryCtxStruct(reserved, o); }
  static $size = 8;
}

export class NamedDSMState extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get handle(): dsm_handle { return this.$m.getU32(this.$o); }
  set handle(v: dsm_handle) { this.$m.setU32(this.$o, v); }
  get size(): number { return this.$m.getUn64(this.$o + 8); }
  set size(v: number) { this.$m.setUn64(this.$o + 8, v); }
  static of(p: any): NamedDSMState { return p === null || p.constructor === NamedDSMState ? p : p.$m !== undefined ? new NamedDSMState(p.$m, p.$o) : asView(NamedDSMState, p); }
  static at(p: Ptr, i: number): NamedDSMState { return new NamedDSMState(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): NamedDSMState { return new NamedDSMState(p.$m, p.$o + n); }
  static alloc(n: number = 16): NamedDSMState { const o = reserve(n); return new NamedDSMState(reserved, o); }
  static palloc(n: number = 16): NamedDSMState { const o = allocator.take(allocator.current(), n); return new NamedDSMState(reserved, o); }
  static $size = 16;
}

export class NamedDSAState extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get handle(): dsa_handle { return this.$m.getU32(this.$o); }
  set handle(v: dsa_handle) { this.$m.setU32(this.$o, v); }
  get tranche(): number { return this.$m.getI32(this.$o + 4); }
  set tranche(v: number) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): NamedDSAState { return p === null || p.constructor === NamedDSAState ? p : p.$m !== undefined ? new NamedDSAState(p.$m, p.$o) : asView(NamedDSAState, p); }
  static at(p: Ptr, i: number): NamedDSAState { return new NamedDSAState(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): NamedDSAState { return new NamedDSAState(p.$m, p.$o + n); }
  static alloc(n: number = 8): NamedDSAState { const o = reserve(n); return new NamedDSAState(reserved, o); }
  static palloc(n: number = 8): NamedDSAState { const o = allocator.take(allocator.current(), n); return new NamedDSAState(reserved, o); }
  static $size = 8;
}

export class NamedDSHState extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get dsa_handle(): dsa_handle { return this.$m.getU32(this.$o); }
  set dsa_handle(v: dsa_handle) { this.$m.setU32(this.$o, v); }
  get dsh_handle(): dshash_table_handle { return this.$m.getU32(this.$o + 4); }
  set dsh_handle(v: dshash_table_handle) { this.$m.setU32(this.$o + 4, v); }
  get tranche(): number { return this.$m.getI32(this.$o + 8); }
  set tranche(v: number) { this.$m.setI32(this.$o + 8, v); }
  static of(p: any): NamedDSHState { return p === null || p.constructor === NamedDSHState ? p : p.$m !== undefined ? new NamedDSHState(p.$m, p.$o) : asView(NamedDSHState, p); }
  static at(p: Ptr, i: number): NamedDSHState { return new NamedDSHState(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): NamedDSHState { return new NamedDSHState(p.$m, p.$o + n); }
  static alloc(n: number = 12): NamedDSHState { const o = reserve(n); return new NamedDSHState(reserved, o); }
  static palloc(n: number = 12): NamedDSHState { const o = allocator.take(allocator.current(), n); return new NamedDSHState(reserved, o); }
  static $size = 12;
}

export class DSMRegistryEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  name$at(i: number): number { return this.$m.getI8(this.$o + i); }
  name$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get name(): Ptr { return new Ptr(this.$m, this.$o); }
  set name(v: Ptr) { setArr(this.name, v, 64); }
  get type(): number { return this.$m.getI32(this.$o + 64); }
  set type(v: number) { this.$m.setI32(this.$o + 64, v); }
  get dsm(): NamedDSMState { return new NamedDSMState(this.$m, this.$o + 72); }
  set dsm(v: NamedDSMState) { this.dsm.$set(v); }
  get dsa(): NamedDSAState { return new NamedDSAState(this.$m, this.$o + 72); }
  set dsa(v: NamedDSAState) { this.dsa.$set(v); }
  get dsh(): NamedDSHState { return new NamedDSHState(this.$m, this.$o + 72); }
  set dsh(v: NamedDSHState) { this.dsh.$set(v); }
  static of(p: any): DSMRegistryEntry { return p === null || p.constructor === DSMRegistryEntry ? p : p.$m !== undefined ? new DSMRegistryEntry(p.$m, p.$o) : asView(DSMRegistryEntry, p); }
  static at(p: Ptr, i: number): DSMRegistryEntry { return new DSMRegistryEntry(p.$m, p.$o + i * 88); }
  static from(p: Ptr, n: number): DSMRegistryEntry { return new DSMRegistryEntry(p.$m, p.$o + n); }
  static alloc(n: number = 88): DSMRegistryEntry { const o = reserve(n); return new DSMRegistryEntry(reserved, o); }
  static palloc(n: number = 88): DSMRegistryEntry { const o = allocator.take(allocator.current(), n); return new DSMRegistryEntry(reserved, o); }
  static $size = 88;
}

export class DSMRegistryEntry_u2 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get dsm(): NamedDSMState { return new NamedDSMState(this.$m, this.$o); }
  set dsm(v: NamedDSMState) { this.dsm.$set(v); }
  get dsa(): NamedDSAState { return new NamedDSAState(this.$m, this.$o); }
  set dsa(v: NamedDSAState) { this.dsa.$set(v); }
  get dsh(): NamedDSHState { return new NamedDSHState(this.$m, this.$o); }
  set dsh(v: NamedDSHState) { this.dsh.$set(v); }
  static of(p: any): DSMRegistryEntry_u2 { return p === null || p.constructor === DSMRegistryEntry_u2 ? p : p.$m !== undefined ? new DSMRegistryEntry_u2(p.$m, p.$o) : asView(DSMRegistryEntry_u2, p); }
  static at(p: Ptr, i: number): DSMRegistryEntry_u2 { return new DSMRegistryEntry_u2(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): DSMRegistryEntry_u2 { return new DSMRegistryEntry_u2(p.$m, p.$o + n); }
  static alloc(n: number = 16): DSMRegistryEntry_u2 { const o = reserve(n); return new DSMRegistryEntry_u2(reserved, o); }
  static palloc(n: number = 16): DSMRegistryEntry_u2 { const o = allocator.take(allocator.current(), n); return new DSMRegistryEntry_u2(reserved, o); }
  static $size = 16;
}

/** For error reports. */
const $c = 'dsm_registry.c';

export let DSMRegistryCtx: DSMRegistryCtxStruct = null;
export function set_DSMRegistryCtx(v: DSMRegistryCtxStruct): DSMRegistryCtxStruct { return (DSMRegistryCtx = v); }

export const DSMRegistryShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: DSMRegistryShmemRequest, init_fn: DSMRegistryShmemInit });
export const DSMREntryTypeNames: Arr<Ptr> = [$("segment"), $("area"), $("hash")];
export const dsh_params: dshash_parameters = struct(dshash_parameters, { key_size: 64 /* type */, entry_size: DSMRegistryEntry.$size, compare_function: dshash_strcmp, hash_function: dshash_strhash, copy_function: dshash_strcpy, tranche_id: LWTRANCHE_DSM_REGISTRY_HASH });

export let dsm_registry_dsa: dsa_area = null;
export function set_dsm_registry_dsa(v: dsa_area): dsa_area { return (dsm_registry_dsa = v); }

export let dsm_registry_table: dshash_table = null;
export function set_dsm_registry_table(v: dshash_table): dshash_table { return (dsm_registry_table = v); }

export function DSMRegistryShmemRequest(arg: any): void {
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("DSM Registry Data"), size: DSMRegistryCtxStruct.$size, ptr: viewRef(globalRef(() => DSMRegistryCtx, (v) => { DSMRegistryCtx = v; }, "ptr"), DSMRegistryCtxStruct) }));
}

export function DSMRegistryShmemInit(arg: any): void {
  DSMRegistryCtx.dsah = DSA_HANDLE_INVALID;
  DSMRegistryCtx.dshh = DSHASH_HANDLE_INVALID;
}

/**
 * Initialize or attach to the dynamic shared hash table that stores the DSM
 * registry entries, if not already done.  This must be called before accessing
 * the table.
 */
export function init_dsm_registry(): void {
  // Quick exit if we already did this.
  if (dsm_registry_table) {
    return;
  }
  // Otherwise, use a lock to ensure only one process creates the table.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 50).lock, LW_EXCLUSIVE);
  if (DSMRegistryCtx.dshh === DSHASH_HANDLE_INVALID) {
    // Initialize dynamic shared hash table for registry.
    dsm_registry_dsa = dsa_create_ext(LWTRANCHE_DSM_REGISTRY_DSA, 1048576, 134217728);
    dsm_registry_table = dshash_create(dsm_registry_dsa, dsh_params, null);
    dsa_pin(dsm_registry_dsa);
    dsa_pin_mapping(dsm_registry_dsa);
    // Store handles in shared memory for other backends to use.
    DSMRegistryCtx.dsah = dsa_get_handle(dsm_registry_dsa);
    DSMRegistryCtx.dshh = dshash_get_hash_table_handle(dsm_registry_table);
  } else {
    // Attach to existing dynamic shared hash table.
    dsm_registry_dsa = dsa_attach(DSMRegistryCtx.dsah);
    dsa_pin_mapping(dsm_registry_dsa);
    dsm_registry_table = dshash_attach(dsm_registry_dsa, dsh_params, DSMRegistryCtx.dshh, null);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 50).lock);
}

/**
 * Initialize or attach a named DSM segment.
 *
 * This routine returns the address of the segment.  init_callback is called to
 * initialize the segment when it is first created.  'arg' is passed through to
 * the initialization callback function.
 */
export function GetNamedDSMSegment(name: Ptr, size: number, init_callback: (a0: any, a1: any) => void, found: Arr<boolean>, arg: any): any {
  let entry: DSMRegistryEntry = null;
  let oldcontext: MemoryContextData = null;
  let ret: any = null;
  let state_: NamedDSMState = null;
  let seg: dsm_segment = null;
  if (name === null || name.$m.i8[name.$o] === 0 /* \x0 */) {
    throw ereport(21, $c, 203, 'GetNamedDSMSegment')(errmsg("DSM segment name cannot be empty"));
  }
  if (strlen(name) >= 64 /* type */) {
    throw ereport(21, $c, 207, 'GetNamedDSMSegment')(errmsg("DSM segment name too long"));
  }
  if (size === 0) {
    throw ereport(21, $c, 211, 'GetNamedDSMSegment')(errmsg("DSM segment size must be nonzero"));
  }
  // Be sure any local memory allocated by DSM/DSA routines is persistent.
  oldcontext = MemoryContextSwitchTo(TopMemoryContext);
  // Connect to the registry.
  init_dsm_registry();
  entry = DSMRegistryEntry.of(dshash_find_or_insert_extended(dsm_registry_table, name, found, 0));
  state_ = entry.dsm;
  if (!found[0]) {
    entry.type = DSMR_ENTRY_TYPE_DSM;
    state_.handle = DSM_HANDLE_INVALID;
    state_.size = size;
  } else if (entry.type !== DSMR_ENTRY_TYPE_DSM) {
    throw ereport(21, $c, 229, 'GetNamedDSMSegment')(errmsg("requested DSM segment does not match type of existing entry"));
  } else if (state_.size !== size) {
    throw ereport(21, $c, 232, 'GetNamedDSMSegment')(errmsg("requested DSM segment size does not match size of existing segment"));
  }
  if (state_.handle === DSM_HANDLE_INVALID) {
    found[0] = false;
    // Initialize the segment.
    seg = dsm_create(size, 0);
    if (init_callback) {
      init_callback(dsm_segment_address(seg), arg);
    }
    dsm_pin_segment(seg);
    dsm_pin_mapping(seg);
    state_.handle = dsm_segment_handle(seg);
  } else {
    // If the existing segment is not already attached, attach it now.
    seg = dsm_find_mapping(state_.handle);
    if (seg === null) {
      seg = dsm_attach(state_.handle);
      if (seg === null) {
        throw elog(21, $c, 257, 'GetNamedDSMSegment')("could not map dynamic shared memory segment");
      }
      dsm_pin_mapping(seg);
    }
  }
  ret = dsm_segment_address(seg);
  dshash_release_lock(dsm_registry_table, entry);
  MemoryContextSwitchTo(oldcontext);
  return ret;
}

/**
 * Initialize or attach a named DSA.
 *
 * This routine returns a pointer to the DSA.  A new LWLock tranche ID will be
 * generated if needed.  Note that the lock tranche will be registered with the
 * provided name.  Also note that this should be called at most once for a
 * given DSA in each backend.
 */
export function GetNamedDSA(name: Ptr, found: Arr<boolean>): dsa_area {
  let entry: DSMRegistryEntry = null;
  let oldcontext: MemoryContextData = null;
  let ret: dsa_area = null;
  let state_: NamedDSAState = null;
  if (name === null || name.$m.i8[name.$o] === 0 /* \x0 */) {
    throw ereport(21, $c, 289, 'GetNamedDSA')(errmsg("DSA name cannot be empty"));
  }
  if (strlen(name) >= 64 /* type */) {
    throw ereport(21, $c, 293, 'GetNamedDSA')(errmsg("DSA name too long"));
  }
  // Be sure any local memory allocated by DSM/DSA routines is persistent.
  oldcontext = MemoryContextSwitchTo(TopMemoryContext);
  // Connect to the registry.
  init_dsm_registry();
  entry = DSMRegistryEntry.of(dshash_find_or_insert_extended(dsm_registry_table, name, found, 0));
  state_ = entry.dsa;
  if (!found[0]) {
    entry.type = DSMR_ENTRY_TYPE_DSA;
    state_.handle = DSA_HANDLE_INVALID;
    state_.tranche = -1;
  } else if (entry.type !== DSMR_ENTRY_TYPE_DSA) {
    throw ereport(21, $c, 311, 'GetNamedDSA')(errmsg("requested DSA does not match type of existing entry"));
  }
  if (state_.tranche === -1) {
    found[0] = false;
    // Initialize the LWLock tranche for the DSA.
    state_.tranche = LWLockNewTrancheId(name);
  }
  if (state_.handle === DSA_HANDLE_INVALID) {
    found[0] = false;
    // Initialize the DSA.
    ret = dsa_create_ext(state_.tranche, 1048576, 134217728);
    dsa_pin(ret);
    dsa_pin_mapping(ret);
    // Store handle for other backends to use.
    state_.handle = dsa_get_handle(ret);
  } else if (dsa_is_attached(state_.handle)) {
    throw ereport(21, $c, 335, 'GetNamedDSA')(errmsg("requested DSA already attached to current process"));
  } else {
    // Attach to existing DSA.
    ret = dsa_attach(state_.handle);
    dsa_pin_mapping(ret);
  }
  dshash_release_lock(dsm_registry_table, entry);
  MemoryContextSwitchTo(oldcontext);
  return ret;
}

/**
 * Initialize or attach a named dshash table.
 *
 * This routine returns the address of the table.  The tranche_id member of
 * params is ignored; a new LWLock tranche ID will be generated if needed.
 * Note that the lock tranche will be registered with the provided name.  Also
 * note that this should be called at most once for a given table in each
 * backend.
 */
export function GetNamedDSHash(name: Ptr, params: dshash_parameters, found: Arr<boolean>): dshash_table {
  let entry: DSMRegistryEntry = null;
  let oldcontext: MemoryContextData = null;
  let ret: dshash_table = null;
  let dsh_state: NamedDSHState = null;
  if (name === null || name.$m.i8[name.$o] === 0 /* \x0 */) {
    throw ereport(21, $c, 371, 'GetNamedDSHash')(errmsg("DSHash name cannot be empty"));
  }
  if (strlen(name) >= 64 /* type */) {
    throw ereport(21, $c, 375, 'GetNamedDSHash')(errmsg("DSHash name too long"));
  }
  // Be sure any local memory allocated by DSM/DSA routines is persistent.
  oldcontext = MemoryContextSwitchTo(TopMemoryContext);
  // Connect to the registry.
  init_dsm_registry();
  entry = DSMRegistryEntry.of(dshash_find_or_insert_extended(dsm_registry_table, name, found, 0));
  dsh_state = entry.dsh;
  if (!found[0]) {
    entry.type = DSMR_ENTRY_TYPE_DSH;
    dsh_state.dsa_handle = DSA_HANDLE_INVALID;
    dsh_state.dsh_handle = DSHASH_HANDLE_INVALID;
    dsh_state.tranche = -1;
  } else if (entry.type !== DSMR_ENTRY_TYPE_DSH) {
    throw ereport(21, $c, 394, 'GetNamedDSHash')(errmsg("requested DSHash does not match type of existing entry"));
  }
  if (dsh_state.tranche === -1) {
    found[0] = false;
    // Initialize the LWLock tranche for the hash table.
    dsh_state.tranche = LWLockNewTrancheId(name);
  }
  if (dsh_state.dsa_handle === DSA_HANDLE_INVALID) {
    let dsa: dsa_area = null;
    found[0] = false;
    // Initialize the DSA for the hash table.
    dsa = dsa_create_ext(dsh_state.tranche, 1048576, 134217728);
    const params_copy = new dshash_parameters();
    // Initialize the dshash table.
    params_copy.$set(params);
    params_copy.tranche_id = dsh_state.tranche;
    ret = dshash_create(dsa, params_copy, null);
    dsa_pin(dsa);
    dsa_pin_mapping(dsa);
    // Store handles for other backends to use.
    dsh_state.dsa_handle = dsa_get_handle(dsa);
    dsh_state.dsh_handle = dshash_get_hash_table_handle(ret);
  } else if (dsa_is_attached(dsh_state.dsa_handle)) {
    throw ereport(21, $c, 428, 'GetNamedDSHash')(errmsg("requested DSHash already attached to current process"));
  } else {
    let dsa: dsa_area = null;
    // XXX: Should we verify params matches what table was created with?
    // Attach to existing DSA for the hash table.
    dsa = dsa_attach(dsh_state.dsa_handle);
    dsa_pin_mapping(dsa);
    // Attach to existing dshash table.
    ret = dshash_attach(dsa, params, dsh_state.dsh_handle, null);
  }
  dshash_release_lock(dsm_registry_table, entry);
  MemoryContextSwitchTo(oldcontext);
  return ret;
}

export function pg_get_dsm_registry_allocations(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let entry: DSMRegistryEntry = null;
  let oldcontext: MemoryContextData = null;
  InitMaterializedSRF(fcinfo, MAT_SRF_USE_EXPECTED_DESC);
  // Be sure any local memory allocated by DSM/DSA routines is persistent.
  oldcontext = MemoryContextSwitchTo(TopMemoryContext);
  init_dsm_registry();
  MemoryContextSwitchTo(oldcontext);
  const status = new dshash_seq_status();
  dshash_seq_init(status, dsm_registry_table, false);
  while ((entry = DSMRegistryEntry.of(dshash_seq_next(status))) !== null) {
    const vals = newArray<Datum>(3, 0);
    vals[0] = cstring_to_text(entry.name) ?? 0;
    vals[1] = cstring_to_text(DSMREntryTypeNames[entry.type]) ?? 0;
    const nulls = padArray(newArray(3, false), [false]);
    // Be careful to only return the sizes of initialized entries.
    if (entry.type === DSMR_ENTRY_TYPE_DSM && entry.$m.getU32(entry.$o + 72 /* dsm.handle */) !== DSM_HANDLE_INVALID) {
      vals[2] = Int64GetDatum(BigInt(entry.$m.getUn64(entry.$o + 80 /* dsm.size */)));
    } else if (entry.type === DSMR_ENTRY_TYPE_DSA && entry.$m.getU32(entry.$o + 72 /* dsa.handle */) !== DSA_HANDLE_INVALID) {
      vals[2] = Int64GetDatum(BigInt(dsa_get_total_size_from_handle(entry.$m.getU32(entry.$o + 72 /* dsa.handle */))));
    } else if (entry.type === DSMR_ENTRY_TYPE_DSH && entry.$m.getU32(entry.$o + 72 /* dsh.dsa_handle */) !== DSA_HANDLE_INVALID) {
      vals[2] = Int64GetDatum(BigInt(dsa_get_total_size_from_handle(entry.$m.getU32(entry.$o + 72 /* dsh.dsa_handle */))));
    } else {
      nulls[2] = true;
    }
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, vals, nulls);
  }
  dshash_seq_term(status);
  return 0;
}
