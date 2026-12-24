// tableamapi.c
//   Support routines for API for Postgres table access methods
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/access/table/tableamapi.c
import { IsTransactionState } from '../transam/xact.ts';
import { get_table_am_oid } from '../../commands/amcmds.ts';
import { errcode, errmsg, format_elog_string, pre_format_elog_string } from '../../utils/error/elog.ts';
import { OidFunctionCall0Coll } from '../../utils/fmgr/fmgr.ts';
import { MyDatabaseId } from '../../utils/init/globals.ts';
import { set_GUC_check_errdetail_string } from '../../utils/misc/guc.ts';
import { T_TableAmRoutine } from '../../../include/nodes/nodes.ts';
import { NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { PGC_S_TEST } from '../../../include/utils/guc.ts';
import { Arr, Datum, Ptr } from '../../../runtime/c.ts';
import { DatumGetPointer } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { errno, strlen } from '../../../runtime/libc.ts';
import type { TableAmRoutine } from '../../../include/access/tableam.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { GucSource } from '../../../include/utils/guc.ts';

/** For error reports. */
const $c = 'tableamapi.c';

/**
 * GetTableAmRoutine
 *   Call the specified access method handler routine to get its
 *   TableAmRoutine struct, which we expect to be statically allocated.
 */
export function GetTableAmRoutine(amhandler: Oid): TableAmRoutine {
  let datum: Datum = 0;
  let routine: TableAmRoutine = null;
  datum = OidFunctionCall0Coll(amhandler, 0);
  routine = DatumGetPointer(datum);
  if (routine === null || (routine as any as Node).type !== T_TableAmRoutine) {
    throw elog(21, $c, 36, 'GetTableAmRoutine')("table access method handler %u did not return a TableAmRoutine struct", amhandler);
  }
  // Assert that all required callbacks are present. That makes it a bit
  // easier to keep AMs up to date, e.g. when forward porting them to a new
  // major version.
  // Could be made optional, but would require throwing error during
  // parse-analysis.
  return routine;
}

/** check_hook: validate new default_table_access_method */
export function check_default_table_access_method(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  if (newval[0].$i8(0) === 0 /* \x0 */) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("\"%s\" cannot be empty.", "default_table_access_method"));
    return false;
  }
  if (strlen(newval[0]) >= NAMEDATALEN) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("\"%s\" is too long (maximum %d characters).", "default_table_access_method", NAMEDATALEN - 1));
    return false;
  }
  // If we aren't inside a transaction, or not connected to a database, we
  // cannot do the catalog access necessary to verify the method.  Must
  // accept the value on faith.
  if (IsTransactionState() && MyDatabaseId !== InvalidOid) {
    if (!(get_table_am_oid(newval[0], true) !== 0)) {
      // When source == PGC_S_TEST, don't throw a hard error for a
      // nonexistent table access method, only a NOTICE. See comments in
      // guc.h.
      if (source === PGC_S_TEST) {
        ereport(18, $c, 133, 'check_default_table_access_method')?.(errcode(67137668), errmsg("table access method \"%s\" does not exist", newval[0]));
      } else {
        pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Table access method \"%s\" does not exist.", newval[0]));
        return false;
      }
    }
  }
  return true;
}
