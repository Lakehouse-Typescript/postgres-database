// delay_execution.c
//   Test module to allow delay between parsing and execution of a query.
//
// The delay is implemented by taking and immediately releasing a specified
// advisory lock.  If another process has previously taken that lock, the
// current process will be blocked until the lock is released; otherwise,
// there's no effect.  This allows an isolationtester script to reliably
// test behaviors where some specified action happens in another backend
// between parsing and execution of any desired query.
//
// Copyright (c) 2020-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/delay_execution/delay_execution.c
import { planner_hook, set_planner_hook, standard_planner } from '../../backend/optimizer/plan/planner.ts';
import { pg_advisory_lock_int8, pg_advisory_unlock_int8 } from '../../backend/utils/adt/lockfuncs.ts';
import { AcceptInvalidationMessages } from '../../backend/utils/cache/inval.ts';
import { DirectFunctionCall1Coll } from '../../backend/utils/fmgr/fmgr.ts';
import { DefineCustomIntVariable, MarkGUCPrefixReserved } from '../../backend/utils/misc/guc.ts';
import { Pg_magic_struct } from '../../include/fmgr.ts';
import { INT_MAX } from '../../include/system.ts';
import { PGC_USERSET } from '../../include/utils/guc.ts';
import { $, Ptr, charArray, globalRef, struct } from '../../runtime/c.ts';
import { Int64GetDatum } from '../../runtime/datum.ts';
import type { ExplainState } from '../../include/commands/explain_state.ts';
import type { ParamListInfoData } from '../../include/nodes/params.ts';
import type { Query } from '../../include/nodes/parsenodes.ts';
import type { PlannedStmt } from '../../include/nodes/plannodes.ts';
import type { planner_hook_type } from '../../include/optimizer/planner.ts';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// GUC: advisory lock ID to use.  Zero disables the feature.
export let post_planning_lock_id: number = 0;
export function set_post_planning_lock_id(v: number): number { return (post_planning_lock_id = v); }

// Save previous planner hook user to be a good citizen
export let prev_planner_hook: planner_hook_type = null;
export function set_prev_planner_hook(v: planner_hook_type): planner_hook_type { return (prev_planner_hook = v); }

/** planner_hook function to provide the desired delay */
export function delay_execution_planner(parse: Query, query_string: Ptr, cursorOptions: number, boundParams: ParamListInfoData, es: ExplainState): PlannedStmt {
  let result: PlannedStmt = null;
  // Invoke the planner, possibly via a previous hook user
  if (prev_planner_hook) {
    result = prev_planner_hook(parse, query_string, cursorOptions, boundParams, es);
  } else {
    result = standard_planner(parse, query_string, cursorOptions, boundParams, es);
  }
  // If enabled, delay by taking and releasing the specified lock
  if (post_planning_lock_id !== 0) {
    DirectFunctionCall1Coll(pg_advisory_lock_int8, 0, Int64GetDatum(BigInt(post_planning_lock_id)));
    DirectFunctionCall1Coll(pg_advisory_unlock_int8, 0, Int64GetDatum(BigInt(post_planning_lock_id)));
    // Ensure that we notice any pending invalidations, since the advisory
    // lock functions don't do this.
    AcceptInvalidationMessages();
  }
  return result;
}

/** Module load function */
export function _PG_init(): void {
  // Set up the GUC to control which lock is used
  DefineCustomIntVariable($("delay_execution.post_planning_lock_id"), $("Sets the advisory lock ID to be locked/unlocked after planning."), $("Zero disables the delay."), globalRef(() => post_planning_lock_id, (v) => { post_planning_lock_id = v; }, "i32"), 0, 0, INT_MAX, PGC_USERSET, 0, null, null, null);
  MarkGUCPrefixReserved($("delay_execution"));
  // Install our hook
  prev_planner_hook = planner_hook;
  set_planner_hook(delay_execution_planner);
}
