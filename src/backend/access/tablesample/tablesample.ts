// tablesample.c
//     Support functions for TABLESAMPLE feature
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//     src/backend/access/tablesample/tablesample.c
import { OidFunctionCall1Coll } from '../../utils/fmgr/fmgr.ts';
import { T_TsmRoutine } from '../../../include/nodes/nodes.ts';
import { Datum } from '../../../runtime/c.ts';
import { DatumGetPointer } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import type { TsmRoutine } from '../../../include/access/tsmapi.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'tablesample.c';

/**
 * GetTsmRoutine --- get a TsmRoutine struct by invoking the handler.
 *
 * This is a convenience routine that's just meant to check for errors.
 */
export function GetTsmRoutine(tsmhandler: Oid): TsmRoutine {
  let datum: Datum = 0;
  let routine: TsmRoutine = null;
  datum = OidFunctionCall1Coll(tsmhandler, 0, 0);
  routine = DatumGetPointer(datum);
  if (routine === null || (routine as any as Node).type !== T_TsmRoutine) {
    throw elog(21, $c, 36, 'GetTsmRoutine')("tablesample handler function %u did not return a TsmRoutine struct", tsmhandler);
  }
  return routine;
}
