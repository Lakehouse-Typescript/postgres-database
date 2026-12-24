// injection_points.c
//   Code for testing injection points.
//
// Injection points are able to trigger user-defined callbacks in pre-defined
// code paths.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/test/modules/injection_points/injection_points.c
import { lappend, list_delete } from '../../backend/nodes/list.ts';
import { makeString } from '../../backend/nodes/value.ts';
import { GetNamedDSMSegment } from '../../backend/storage/ipc/dsm_registry.ts';
import { before_shmem_exit, cancel_before_shmem_exit } from '../../backend/storage/ipc/ipc.ts';
import { RegisterShmemCallbacks, ShmemRequestStructWithOpts } from '../../backend/storage/ipc/shmem.ts';
import { ConditionVariableBroadcast, ConditionVariableCancelSleep, ConditionVariableInit, ConditionVariablePrepareToSleep, ConditionVariableSleep } from '../../backend/storage/lmgr/condition_variable.ts';
import { WaitEventInjectionPointNew } from '../../backend/utils/activity/wait_event.ts';
import { cstring_to_text, text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { InitMaterializedSRF } from '../../backend/utils/fmgr/funcapi.ts';
import { MyProcPid } from '../../backend/utils/init/globals.ts';
import { process_shared_preload_libraries_in_progress } from '../../backend/utils/init/miscinit.ts';
import { InjectionPointAttach, InjectionPointCached, InjectionPointDetach, InjectionPointList, InjectionPointLoad, InjectionPointRun } from '../../backend/utils/misc/injection_point.ts';
import { TopMemoryContext, pstrdup } from '../../backend/utils/mmgr/mcxt.ts';
import { tuplestore_putvalues } from '../../backend/utils/sort/tuplestore.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { ConditionVariable } from '../../include/storage/condition_variable.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../include/storage/shmem.ts';
import { INJ_CONDITION_ALWAYS, INJ_CONDITION_PID, InjectionPointCondition } from '../../include/test/contrib/injection_points.ts';
import { InjectionPointData } from '../../include/utils/injection_point.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Mem, Ptr, View, allocator, arrIn, arrOfArr, asView, charArray, fillAs, globalRef, memset, newArray, refAt, reserve, reserved, setArr, struct, toBytes, viewRef } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer, Int32GetDatum, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { catchError, elog, rethrow, tryEnd, tryStart } from '../../runtime/error.ts';
import { strcmp, strlcpy } from '../../runtime/libc.ts';
import { SpinLockInit, spinOff, spinOn } from '../../runtime/process.ts';
import { testing } from '../../runtime/testing.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { slock_t } from '../../include/storage/s_lock.ts';

export const INJ_MAX_WAIT = 8;
export const INJ_NAME_MAXLEN = 64;

/**
 * Shared state information for injection points.
 *
 * This state data can be initialized in two ways: dynamically with a DSM
 * or when loading the module.
 */
export class InjectionPointSharedState extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get lock(): slock_t { return this.$m.getI32(this.$o); }
  set lock(v: slock_t) { this.$m.setI32(this.$o, v); }
  wait_counts$at(i: number): number { return this.$m.getU32(this.$o + 4 + i * 4); }
  wait_counts$put(i: number, v: number): number { this.$m.setU32(this.$o + 4 + i * 4, v); return v; }
  get wait_counts(): Arr<number> { return arrIn(this.$m, this.$o + 4, "u32", 8) as any; }
  set wait_counts(v: Arr<number>) { setArr(this.wait_counts, v, 8); }
  name$at(i: number, j: number): number { return this.$m.getI8(this.$o + 36 + (i * 64 + j)); }
  name$put(i: number, j: number, v: number): number { this.$m.setI8(this.$o + 36 + (i * 64 + j), v); return v; }
  get name(): Arr<Ptr> { return arrOfArr(this, 36, [8,64], "i8") as any; }
  set name(v: Arr<Ptr>) { setArr(this.name, v, 8); }
  get wait_point(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 548); }
  set wait_point(v: ConditionVariable) { this.wait_point.$set(v); }
  static of(p: any): InjectionPointSharedState { return p === null || p.constructor === InjectionPointSharedState ? p : p.$m !== undefined ? new InjectionPointSharedState(p.$m, p.$o) : asView(InjectionPointSharedState, p); }
  static at(p: Ptr, i: number): InjectionPointSharedState { return new InjectionPointSharedState(p.$m, p.$o + i * 560); }
  static from(p: Ptr, n: number): InjectionPointSharedState { return new InjectionPointSharedState(p.$m, p.$o + n); }
  static alloc(n: number = 560): InjectionPointSharedState { const o = reserve(n); return new InjectionPointSharedState(reserved, o); }
  static palloc(n: number = 560): InjectionPointSharedState { const o = allocator.take(allocator.current(), n); return new InjectionPointSharedState(reserved, o); }
  static $size = 560;
}

/** For error reports. */
const $c = 'injection_points.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// Maximum number of waits usable in injection points at once
// List of injection points stored in TopMemoryContext attached
// locally to this process.
export let inj_list_local: List = null;
export function set_inj_list_local(v: List): List { return (inj_list_local = v); }

// Shared state information for injection points.
//
// This state data can be initialized in two ways: dynamically with a DSM
// or when loading the module.
// Protects access to other fields
// Counters advancing when injection_points_wakeup() is called
// Names of injection points attached to wait counters
// Condition variable used for waits and wakeups
// Pointer to shared-memory state.
export let inj_state: InjectionPointSharedState = null;
export function set_inj_state(v: InjectionPointSharedState): InjectionPointSharedState { return (inj_state = v); }

// track if injection points attached in this process are linked to it
export let injection_point_local: boolean = false;
export function set_injection_point_local(v: boolean): boolean { return (injection_point_local = v); }

export const injection_shmem_callbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: injection_shmem_request, init_fn: injection_shmem_init });

/**
 * Routine for shared memory area initialization, used as a callback
 * when initializing dynamically with a DSM or when loading the module.
 */
export function injection_point_init_state(ptr: any, arg: any): void {
  const state_: InjectionPointSharedState = InjectionPointSharedState.of(ptr);
  SpinLockInit(refAt(state_, 0, "i32"));
  fillAs(state_.wait_counts, "u32", 0, 32);
  memset(state_.name[0], 0, 512);
  ConditionVariableInit(state_.wait_point);
}

export function injection_shmem_request(arg: any): void {
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("injection_points"), size: InjectionPointSharedState.$size, ptr: viewRef(globalRef(() => inj_state, (v) => { inj_state = v; }, "ptr"), InjectionPointSharedState) }));
}

export function injection_shmem_init(arg: any): void {
  // First time through, so initialize.  This is shared with the dynamic
  // initialization using a DSM.
  injection_point_init_state(inj_state, null);
}

/** Initialize shared memory area for this module through DSM. */
export function injection_init_shmem(): void {
  const found = [false];
  if (inj_state !== null) {
    return;
  }
  inj_state = InjectionPointSharedState.of(GetNamedDSMSegment($("injection_points"), InjectionPointSharedState.$size, injection_point_init_state, found, null));
}

/**
 * Check runtime conditions associated to an injection point.
 *
 * Returns true if the named injection point is allowed to run, and false
 * otherwise.
 */
export function injection_point_allowed(condition: InjectionPointCondition): boolean {
  let result: boolean = true;
  switch (condition.type) {
    case INJ_CONDITION_PID:
      if (MyProcPid !== condition.pid) {
        result = false;
      }
      break;
    case INJ_CONDITION_ALWAYS:
      break;
  }
  return result;
}

/**
 * before_shmem_exit callback to remove injection points linked to a
 * specific process.
 */
export function injection_points_cleanup(code: number, arg: Datum): void {
  let lc: ListCell = null;
  // Leave if nothing is tracked locally
  if (!injection_point_local) {
    return;
  }
  // Detach all the local points
  for (let lc__state = { l: inj_list_local, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const name: Ptr = lc.ptr_value.sval;
    InjectionPointDetach(name);
  }
}

/** Set of callbacks available to be attached to an injection point. */
export function injection_error(name: Ptr, private_data: any, arg: any): void {
  const condition: InjectionPointCondition = InjectionPointCondition.of(private_data);
  const argstr: Ptr = toBytes(arg);
  if (!injection_point_allowed(condition)) {
    return;
  }
  if (argstr) {
    throw elog(21, $c, 203, 'injection_error')("error triggered for injection point %s (%s)", name, argstr);
  } else {
    throw elog(21, $c, 206, 'injection_error')("error triggered for injection point %s", name);
  }
}

export function injection_notice(name: Ptr, private_data: any, arg: any): void {
  const condition: InjectionPointCondition = InjectionPointCondition.of(private_data);
  const argstr: Ptr = toBytes(arg);
  if (!injection_point_allowed(condition)) {
    return;
  }
  if (argstr) {
    elog(18, $c, 219, 'injection_notice')?.("notice triggered for injection point %s (%s)", name, argstr);
  } else {
    elog(18, $c, 222, 'injection_notice')?.("notice triggered for injection point %s", name);
  }
}

/** Error cleanup callback for injection point waits. */
export function injection_wait_cleanup(code: number, arg: Datum): void {
  const index: number = DatumGetInt32(arg);
  spinOn(inj_state.$m, inj_state.$o);
  inj_state.name$put(index, 0, 0 /* \x0 */);
  spinOff(inj_state.$m, inj_state.$o);
}

/** Wait on a condition variable, awaken by injection_points_wakeup() */
export function injection_wait(name: Ptr, private_data: any, arg: any): void {
  let old_wait_counts: number = 0;
  let index: number = -1;
  let injection_wait_event: number = 0;
  const condition: InjectionPointCondition = InjectionPointCondition.of(private_data);
  // Check the condition before attaching to the shared state: attaching
  // allocates memory, which a process that is not meant to wait here must
  // not do if the injection point is in a critical section.
  if (!injection_point_allowed(condition)) {
    return;
  }
  if (inj_state === null) {
    injection_init_shmem();
  }
  // Use the injection point name for this custom wait event.  Note that
  // this custom wait event name is not released, but we don't care much for
  // testing as this should be short-lived.
  injection_wait_event = WaitEventInjectionPointNew(name);
  // Find a free slot to wait for, and register this injection point's name.
  spinOn(inj_state.$m, inj_state.$o);
  for (let i: number = 0; i < INJ_MAX_WAIT; i++) {
    if (inj_state.name$at(i, 0) === 0 /* \x0 */) {
      index = i;
      strlcpy(inj_state.name[i], name, INJ_NAME_MAXLEN);
      old_wait_counts = inj_state.wait_counts$at(i);
      break;
    }
  }
  spinOff(inj_state.$m, inj_state.$o);
  if (index < 0) {
    throw elog(21, $c, 282, 'injection_wait')("could not find free slot for wait of injection point %s ", name);
  }
  // And sleep..
  ConditionVariablePrepareToSleep(inj_state.wait_point);
  before_shmem_exit(injection_wait_cleanup, Int32GetDatum(index));
  const $ctx1 = tryStart();
  try {
    {
      for (;;) {
        let new_wait_counts: number = 0;
        spinOn(inj_state.$m, inj_state.$o);
        new_wait_counts = inj_state.wait_counts$at(index);
        spinOff(inj_state.$m, inj_state.$o);
        if (old_wait_counts !== new_wait_counts) {
          break;
        }
        ConditionVariableSleep(inj_state.wait_point, injection_wait_event);
      }
      ConditionVariableCancelSleep();
    }
    cancel_before_shmem_exit(injection_wait_cleanup, Int32GetDatum(index));
  } catch ($e) {
    catchError($e, $ctx1);
    {
      cancel_before_shmem_exit(injection_wait_cleanup, Int32GetDatum(index));
      injection_wait_cleanup(0, Int32GetDatum(index));
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  // Remove this injection point from the waiters.
  injection_wait_cleanup(0, Int32GetDatum(index));
}

/** SQL function for creating an injection point. */
let pg_finfo_injection_points_attach$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_injection_points_attach(): Pg_finfo_record {
  return pg_finfo_injection_points_attach$my_finfo;
}

export function injection_points_attach(fcinfo: FunctionCallInfoBaseData): Datum {
  const name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const action: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  let function_: Ptr = null;
  if (strcmp(action, $("error")) === 0) {
    function_ = $("injection_error");
  } else if (strcmp(action, $("notice")) === 0) {
    function_ = $("injection_notice");
  } else if (strcmp(action, $("wait")) === 0) {
    function_ = $("injection_wait");
  } else {
    throw elog(21, $c, 328, 'injection_points_attach')("incorrect action \"%s\" for injection point creation", action);
  }
  const condition = InjectionPointCondition.alloc();
  if (injection_point_local) {
    condition.type = INJ_CONDITION_PID;
    condition.pid = MyProcPid;
  }
  InjectionPointAttach(name, $("injection_points"), function_, condition, InjectionPointCondition.$size);
  if (injection_point_local) {
    let oldctx: MemoryContextData = null;
    // Local injection point, so track it for automated cleanup
    oldctx = MemoryContextSwitchTo(TopMemoryContext);
    inj_list_local = lappend(inj_list_local, makeString(pstrdup(name)));
    MemoryContextSwitchTo(oldctx);
  }
  return 0;
}

/**
 * SQL function for creating an injection point with library name, function
 * name and private data.
 */
let pg_finfo_injection_points_attach_func$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_injection_points_attach_func(): Pg_finfo_record {
  return pg_finfo_injection_points_attach_func$my_finfo;
}

export function injection_points_attach_func(fcinfo: FunctionCallInfoBaseData): Datum {
  let name: Ptr = null;
  let lib_name: Ptr = null;
  let function_: Ptr = null;
  let private_data: Ptr = null;
  let private_data_size: number = 0;
  if (fcinfo.args[0].isnull) {
    throw elog(21, $c, 367, 'injection_points_attach_func')("injection point name cannot be NULL");
  }
  if (fcinfo.args[1].isnull) {
    throw elog(21, $c, 369, 'injection_points_attach_func')("injection point library cannot be NULL");
  }
  if (fcinfo.args[2].isnull) {
    throw elog(21, $c, 371, 'injection_points_attach_func')("injection point function cannot be NULL");
  }
  name = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  lib_name = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  function_ = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value)));
  if (!fcinfo.args[3].isnull) {
    private_data = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value));
    private_data_size = VARSIZE_ANY_EXHDR(private_data) | 0;
  }
  if (private_data !== null) {
    InjectionPointAttach(name, lib_name, function_, VARDATA_ANY(private_data), private_data_size);
  } else {
    InjectionPointAttach(name, lib_name, function_, null, 0);
  }
  return 0;
}

/** SQL function for loading an injection point. */
let pg_finfo_injection_points_load$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_injection_points_load(): Pg_finfo_record {
  return pg_finfo_injection_points_load$my_finfo;
}

export function injection_points_load(fcinfo: FunctionCallInfoBaseData): Datum {
  const name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  if (inj_state === null) {
    injection_init_shmem();
  }
  if (testing) {
    InjectionPointLoad(name);
  }
  return 0;
}

/** SQL function for triggering an injection point. */
let pg_finfo_injection_points_run$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_injection_points_run(): Pg_finfo_record {
  return pg_finfo_injection_points_run$my_finfo;
}

export function injection_points_run(fcinfo: FunctionCallInfoBaseData): Datum {
  let name: Ptr = null;
  let arg: Ptr = null;
  if (fcinfo.args[0].isnull) {
    return 0;
  }
  name = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  if (!fcinfo.args[1].isnull) {
    arg = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  }
  if (testing) {
    InjectionPointRun(name, arg);
  }
  return 0;
}

/** SQL function for triggering an injection point from cache. */
let pg_finfo_injection_points_cached$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_injection_points_cached(): Pg_finfo_record {
  return pg_finfo_injection_points_cached$my_finfo;
}

export function injection_points_cached(fcinfo: FunctionCallInfoBaseData): Datum {
  let name: Ptr = null;
  let arg: Ptr = null;
  if (fcinfo.args[0].isnull) {
    return 0;
  }
  name = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  if (!fcinfo.args[1].isnull) {
    arg = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  }
  if (testing) {
    InjectionPointCached(name, arg);
  }
  return 0;
}

/** SQL function for waking up an injection point waiting in injection_wait(). */
let pg_finfo_injection_points_wakeup$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_injection_points_wakeup(): Pg_finfo_record {
  return pg_finfo_injection_points_wakeup$my_finfo;
}

export function injection_points_wakeup(fcinfo: FunctionCallInfoBaseData): Datum {
  const name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  let index: number = -1;
  if (inj_state === null) {
    injection_init_shmem();
  }
  // First bump the wait counter for the injection point to wake up
  spinOn(inj_state.$m, inj_state.$o);
  for (let i: number = 0; i < INJ_MAX_WAIT; i++) {
    if (strcmp(name, inj_state.name[i]) === 0) {
      index = i;
      break;
    }
  }
  if (index < 0) {
    spinOff(inj_state.$m, inj_state.$o);
    throw elog(21, $c, 479, 'injection_points_wakeup')("could not find injection point %s to wake up", name);
  }
  inj_state.wait_counts$put(index, (inj_state.wait_counts$at(index) + 1) >>> 0);
  spinOff(inj_state.$m, inj_state.$o);
  // And broadcast the change to the waiters
  ConditionVariableBroadcast(inj_state.wait_point);
  return 0;
}

/**
 * injection_points_set_local
 *
 * Track if any injection point created in this process ought to run only
 * in this process.  Such injection points are detached automatically when
 * this process exits.  This is useful to make test suites concurrent-safe.
 */
let pg_finfo_injection_points_set_local$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_injection_points_set_local(): Pg_finfo_record {
  return pg_finfo_injection_points_set_local$my_finfo;
}

export function injection_points_set_local(fcinfo: FunctionCallInfoBaseData): Datum {
  // Enable flag to add a runtime condition based on this process ID
  injection_point_local = true;
  if (inj_state === null) {
    injection_init_shmem();
  }
  // Register a before_shmem_exit callback to remove any injection points
  // linked to this process.
  before_shmem_exit(injection_points_cleanup, 0);
  return 0;
}

/** SQL function for dropping an injection point. */
let pg_finfo_injection_points_detach$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_injection_points_detach(): Pg_finfo_record {
  return pg_finfo_injection_points_detach$my_finfo;
}

export function injection_points_detach(fcinfo: FunctionCallInfoBaseData): Datum {
  const name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  if (!InjectionPointDetach(name)) {
    throw elog(21, $c, 525, 'injection_points_detach')("could not detach injection point \"%s\"", name);
  }
  // Remove point from local list, if required
  if (inj_list_local !== null) {
    let oldctx: MemoryContextData = null;
    oldctx = MemoryContextSwitchTo(TopMemoryContext);
    inj_list_local = list_delete(inj_list_local, makeString(name));
    MemoryContextSwitchTo(oldctx);
  }
  return 0;
}

/** SQL function for listing all the injection points attached. */
let pg_finfo_injection_points_list$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_injection_points_list(): Pg_finfo_record {
  return pg_finfo_injection_points_list$my_finfo;
}

export function injection_points_list(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let inj_points: List = null;
  let lc: ListCell = null;
  // Build a tuplestore to return our results in
  InitMaterializedSRF(fcinfo, 0);
  inj_points = InjectionPointList();
  for (let lc__state = { l: inj_points, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const inj_point: InjectionPointData = InjectionPointData.of(lc.ptr_value);
    const values = newArray<Datum>(3, 0);
    fillAs(values, "datum", 0, 24);
    const nulls = newArray(3, false);
    fillAs(nulls, "bool", 0, 3);
    values[0] = cstring_to_text(inj_point.name) ?? 0;
    values[1] = cstring_to_text(inj_point.library) ?? 0;
    values[2] = cstring_to_text(inj_point.function) ?? 0;
    // shove row into tuplestore
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  return 0;
}

export function _PG_init(): void {
  if (!process_shared_preload_libraries_in_progress) {
    return;
  }
  RegisterShmemCallbacks(injection_shmem_callbacks);
}
