// discard.c
//   The implementation of the DISCARD command
//
// Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/commands/discard.c
import { PreventInTransactionBlock } from '../access/transam/xact.ts';
import { ResetTempTableNamespace } from '../catalog/namespace.ts';
import { Async_UnlistenAll } from './async.ts';
import { DropAllPreparedStatements } from './prepare.ts';
import { ResetSequenceCaches } from './sequence.ts';
import { LockReleaseAll } from '../storage/lmgr/lock.ts';
import { ResetPlanCache } from '../utils/cache/plancache.ts';
import { ResetAllOptions } from '../utils/misc/guc.ts';
import { SetPGVariable } from '../utils/misc/guc_funcs.ts';
import { PortalHashTableDeleteAll } from '../utils/mmgr/portalmem.ts';
import { DISCARD_ALL, DISCARD_PLANS, DISCARD_SEQUENCES, DISCARD_TEMP } from '../../include/nodes/parsenodes.ts';
import { USER_LOCKMETHOD } from '../../include/storage/locktag.ts';
import { $ } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import type { DiscardStmt } from '../../include/nodes/parsenodes.ts';

/** For error reports. */
const $c = 'discard.c';

/** DISCARD { ALL | SEQUENCES | TEMP | PLANS } */
export function DiscardCommand(stmt: DiscardStmt, isTopLevel: boolean): void {
  switch (stmt.target) {
    case DISCARD_ALL:
      DiscardAll(isTopLevel);
      break;
    case DISCARD_PLANS:
      ResetPlanCache();
      break;
    case DISCARD_SEQUENCES:
      ResetSequenceCaches();
      break;
    case DISCARD_TEMP:
      ResetTempTableNamespace();
      break;
    default:
      throw elog(21, $c, 53, 'DiscardCommand')("unrecognized DISCARD target: %d", stmt.target);
  }
}

export function DiscardAll(isTopLevel: boolean): void {
  // Disallow DISCARD ALL in a transaction block. This is arguably
  // inconsistent (we don't make a similar check in the command sequence
  // that DISCARD ALL is equivalent to), but the idea is to catch mistakes:
  // DISCARD ALL inside a transaction block would leave the transaction
  // still uncommitted.
  PreventInTransactionBlock(isTopLevel, $("DISCARD ALL"));
  // Closing portals might run user-defined code, so do that first.
  PortalHashTableDeleteAll();
  SetPGVariable($("session_authorization"), null, false);
  ResetAllOptions();
  DropAllPreparedStatements();
  Async_UnlistenAll();
  LockReleaseAll(USER_LOCKMETHOD, true);
  ResetPlanCache();
  ResetTempTableNamespace();
  ResetSequenceCaches();
}
