// extendplan.c
//   Extend core planner objects with additional private state
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994-5, Regents of the University of California
//
// The interfaces defined in this file make it possible for loadable
// modules to store their own private state inside of key planner data
// structures -- specifically, the PlannerGlobal, PlannerInfo, and
// RelOptInfo structures. This can make it much easier to write
// reasonably efficient planner extensions; for instance, code that
// uses set_join_pathlist_hook can arrange to compute a key intermediate
// result once per joinrel rather than on every call.
//
// IDENTIFICATION
//   src/backend/optimizer/util/extendplan.c
import { TopMemoryContext, mul_size } from '../../utils/mmgr/mcxt.ts';
import { pg_nextpower2_32 } from '../../../include/port/pg_bitutils.inline.ts';
import { Arr, Ptr, allocArr, newArray, reallocArr } from '../../../runtime/c.ts';
import { strcmp } from '../../../runtime/libc.ts';
import { GetMemoryChunkContext } from '../../../runtime/memory.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { PlannerGlobal, PlannerInfo, RelOptInfo } from '../../../include/nodes/pathnodes.ts';

export let PlannerExtensionNameArray: Arr<Ptr> = null;
export function set_PlannerExtensionNameArray(v: Arr<Ptr>): Arr<Ptr> { return (PlannerExtensionNameArray = v); }

export let PlannerExtensionNamesAssigned: number = 0;
export function set_PlannerExtensionNamesAssigned(v: number): number { return (PlannerExtensionNamesAssigned = v); }

export let PlannerExtensionNamesAllocated: number = 0;
export function set_PlannerExtensionNamesAllocated(v: number): number { return (PlannerExtensionNamesAllocated = v); }

/**
 * Map the name of a planner extension to an integer ID.
 *
 * Within the lifetime of a particular backend, the same name will be mapped
 * to the same ID every time. IDs are not stable across backends. Use the ID
 * that you get from this function to call the remaining functions in this
 * file.
 */
export function GetPlannerExtensionId(extension_name: Ptr): number {
  // Search for an existing extension by this name; if found, return ID.
  for (let i: number = 0; i < PlannerExtensionNamesAssigned; ++i) {
    if (strcmp(PlannerExtensionNameArray[i], extension_name) === 0) {
      return i;
    }
  }
  // If there is no array yet, create one.
  if (PlannerExtensionNameArray === null) {
    PlannerExtensionNamesAllocated = 16;
    PlannerExtensionNameArray = newArray(PlannerExtensionNamesAllocated, null);
  }
  // If there's an array but it's currently full, expand it.
  if (PlannerExtensionNamesAssigned >= PlannerExtensionNamesAllocated) {
    const i: number = pg_nextpower2_32(PlannerExtensionNamesAssigned + 1 >>> 0) | 0;
    PlannerExtensionNameArray = reallocArr(PlannerExtensionNameArray, "ptr", i * 8);
    PlannerExtensionNamesAllocated = i;
  }
  // Assign and return new ID.
  PlannerExtensionNameArray[PlannerExtensionNamesAssigned] = extension_name;
  return PlannerExtensionNamesAssigned++;
}

/** Store extension-specific state into a PlannerGlobal. */
export function SetPlannerGlobalExtensionState(glob: PlannerGlobal, extension_id: number, opaque: any): void {
  // If there is no array yet, create one.
  if (glob.extension_state === null) {
    let planner_cxt: MemoryContextData = null;
    let sz: number = 0;
    planner_cxt = GetMemoryChunkContext(glob);
    glob.extension_state_allocated = (4 > pg_nextpower2_32(extension_id + 1 >>> 0) ? 4 : pg_nextpower2_32(extension_id + 1 >>> 0)) | 0;
    sz = glob.extension_state_allocated * 8;
    glob.extension_state = allocArr("ptr", sz);
  }
  // If there's an array but it's currently full, expand it.
  if (extension_id >= glob.extension_state_allocated) {
    let i: number = 0;
    i = pg_nextpower2_32(extension_id + 1 >>> 0) | 0;
    glob.extension_state = reallocArr(glob.extension_state, "ptr", mul_size(8, i));
    glob.extension_state_allocated = i;
  }
  glob.extension_state[extension_id] = opaque;
}

/** Store extension-specific state into a PlannerInfo. */
export function SetPlannerInfoExtensionState(root: PlannerInfo, extension_id: number, opaque: any): void {
  // If there is no array yet, create one.
  if (root.extension_state === null) {
    let sz: number = 0;
    root.extension_state_allocated = (4 > pg_nextpower2_32(extension_id + 1 >>> 0) ? 4 : pg_nextpower2_32(extension_id + 1 >>> 0)) | 0;
    sz = root.extension_state_allocated * 8;
    root.extension_state = allocArr("ptr", sz);
  }
  // If there's an array but it's currently full, expand it.
  if (extension_id >= root.extension_state_allocated) {
    let i: number = 0;
    i = pg_nextpower2_32(extension_id + 1 >>> 0) | 0;
    root.extension_state = reallocArr(root.extension_state, "ptr", mul_size(8, i));
    root.extension_state_allocated = i;
  }
  root.extension_state[extension_id] = opaque;
}

/** Store extension-specific state into a RelOptInfo. */
export function SetRelOptInfoExtensionState(rel: RelOptInfo, extension_id: number, opaque: any): void {
  // If there is no array yet, create one.
  if (rel.extension_state === null) {
    let planner_cxt: MemoryContextData = null;
    let sz: number = 0;
    planner_cxt = GetMemoryChunkContext(rel);
    rel.extension_state_allocated = (4 > pg_nextpower2_32(extension_id + 1 >>> 0) ? 4 : pg_nextpower2_32(extension_id + 1 >>> 0)) | 0;
    sz = rel.extension_state_allocated * 8;
    rel.extension_state = allocArr("ptr", sz);
  }
  // If there's an array but it's currently full, expand it.
  if (extension_id >= rel.extension_state_allocated) {
    let i: number = 0;
    i = pg_nextpower2_32(extension_id + 1 >>> 0) | 0;
    rel.extension_state = reallocArr(rel.extension_state, "ptr", mul_size(8, i));
    rel.extension_state_allocated = i;
  }
  rel.extension_state[extension_id] = opaque;
}
