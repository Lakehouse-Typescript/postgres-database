// pg_db_role_setting.c
//   Routines to support manipulation of the pg_db_role_setting relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/catalog/pg_db_role_setting.c
import { heap_form_tuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { heap_getnext } from '../access/heap/heapam.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { table_beginscan_catalog } from '../access/table/tableam.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from './indexing.ts';
import { RunObjectPostAlterHook, object_access_hook } from './objectaccess.ts';
import { pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { GUCArrayAdd, GUCArrayDelete, GUCArrayReset, ProcessGUCArray } from '../utils/misc/guc.ts';
import { ExtractSetVariableArgs } from '../utils/misc/guc_funcs.ts';
import { heap_getattr } from '../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { table_endscan } from '../../include/access/tableam.inline.ts';
import { Anum_pg_db_role_setting_setconfig, Anum_pg_db_role_setting_setdatabase, Anum_pg_db_role_setting_setrole, DbRoleSettingDatidRolidIndexId, DbRoleSettingRelationId } from '../../include/catalog/pg_db_role_setting_d.ts';
import { VAR_RESET_ALL } from '../../include/nodes/parsenodes.ts';
import { NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { GUC_ACTION_SET, PGC_SUSET } from '../../include/utils/guc.ts';
import { Arr, Datum, Ptr, allocArray, fillAs, firstOf, newArray } from '../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum } from '../../runtime/datum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData, TableScanDescData } from '../../include/access/relscan.ts';
import type { VariableSetStmt } from '../../include/nodes/parsenodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { GucSource } from '../../include/utils/guc.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';

export function AlterSetting(databaseid: Oid, roleid: Oid, setstmt: VariableSetStmt): void {
  let valuestr: Ptr = null;
  let tuple: HeapTupleData = null;
  let rel: RelationData = null;
  let scan: SysScanDescData = null;
  valuestr = ExtractSetVariableArgs(setstmt);
  // Get the old tuple, if any.
  rel = table_open(DbRoleSettingRelationId, RowExclusiveLock);
  const scankey = allocArray(ScanKeyData, 2);
  ScanKeyInit(scankey[0], Anum_pg_db_role_setting_setdatabase, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(databaseid));
  ScanKeyInit(scankey[1], Anum_pg_db_role_setting_setrole, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(roleid));
  scan = systable_beginscan(rel, DbRoleSettingDatidRolidIndexId, true, null, 2, firstOf(scankey));
  tuple = systable_getnext(scan);
  // There are three cases:
  //
  // - in RESET ALL, request GUC to reset the settings array and update the
  // catalog if there's anything left, delete it otherwise
  //
  // - in other commands, if there's a tuple in pg_db_role_setting, update
  // it; if it ends up empty, delete it
  //
  // - otherwise, insert a new pg_db_role_setting tuple, but only if the
  // command is not RESET
  if (setstmt.kind === VAR_RESET_ALL) {
    if (tuple !== null) {
      let new_: ArrayType = null;
      let datum: Datum = 0;
      const isnull = [false];
      datum = heap_getattr(tuple, Anum_pg_db_role_setting_setconfig, rel.rd_att, isnull);
      if (!isnull[0]) {
        new_ = GUCArrayReset(ArrayType.of(pg_detoast_datum(DatumGetPointer(datum))));
      }
      if (new_) {
        let newtuple: HeapTupleData = null;
        const repl_repl = newArray(3, false);
        fillAs(repl_repl, "bool", 0, 3);
        const repl_val = newArray<Datum>(3, 0);
        repl_val[Anum_pg_db_role_setting_setconfig - 1] = new_ ?? 0;
        repl_repl[Anum_pg_db_role_setting_setconfig - 1] = true;
        const repl_null = newArray(3, false);
        repl_null[Anum_pg_db_role_setting_setconfig - 1] = false;
        newtuple = heap_modify_tuple(tuple, rel.rd_att, repl_val, repl_null, repl_repl);
        CatalogTupleUpdate(rel, tuple.t_self, newtuple);
      } else {
        CatalogTupleDelete(rel, tuple.t_self);
      }
    }
  } else if (tuple !== null) {
    let newtuple: HeapTupleData = null;
    let datum: Datum = 0;
    const isnull = [false];
    let a: ArrayType = null;
    const repl_repl = newArray(3, false);
    fillAs(repl_repl, "bool", 0, 3);
    repl_repl[Anum_pg_db_role_setting_setconfig - 1] = true;
    const repl_null = newArray(3, false);
    repl_null[Anum_pg_db_role_setting_setconfig - 1] = false;
    // Extract old value of setconfig
    datum = heap_getattr(tuple, Anum_pg_db_role_setting_setconfig, rel.rd_att, isnull);
    a = isnull[0] ? null : ArrayType.of(pg_detoast_datum(DatumGetPointer(datum)));
    // Update (valuestr is NULL in RESET cases)
    if (valuestr) {
      a = GUCArrayAdd(a, setstmt.name, valuestr);
    } else {
      a = GUCArrayDelete(a, setstmt.name);
    }
    if (a) {
      const repl_val = newArray<Datum>(3, 0);
      repl_val[Anum_pg_db_role_setting_setconfig - 1] = a ?? 0;
      newtuple = heap_modify_tuple(tuple, rel.rd_att, repl_val, repl_null, repl_repl);
      CatalogTupleUpdate(rel, tuple.t_self, newtuple);
    } else {
      CatalogTupleDelete(rel, tuple.t_self);
    }
  } else if (valuestr) {
    // non-null valuestr means it's not RESET, so insert a new tuple
    let newtuple: HeapTupleData = null;
    let a: ArrayType = null;
    const nulls = newArray(3, false);
    fillAs(nulls, "bool", 0, 3);
    a = GUCArrayAdd(null, setstmt.name, valuestr);
    const values = newArray<Datum>(3, 0);
    values[Anum_pg_db_role_setting_setdatabase - 1] = ObjectIdGetDatum(databaseid);
    values[Anum_pg_db_role_setting_setrole - 1] = ObjectIdGetDatum(roleid);
    values[Anum_pg_db_role_setting_setconfig - 1] = a ?? 0;
    newtuple = heap_form_tuple(rel.rd_att, values, nulls);
    CatalogTupleInsert(rel, newtuple);
  } else {
    // RESET doesn't need to change any state if there's no pre-existing
    // pg_db_role_setting entry, but for consistency we should still check
    // that the option is valid and we're allowed to set it.
    GUCArrayDelete(null, setstmt.name);
  }
  if (object_access_hook) {
    RunObjectPostAlterHook(2964, databaseid, 0, roleid, false);
  }
  systable_endscan(scan);
  // Close pg_db_role_setting, but keep lock till commit
  table_close(rel, NoLock);
}

/**
 * Drop some settings from the catalog.  These can be for a particular
 * database, or for a particular role.  (It is of course possible to do both
 * too, but it doesn't make sense for current uses.)
 */
export function DropSetting(databaseid: Oid, roleid: Oid): void {
  let relsetting: RelationData = null;
  let scan: TableScanDescData = null;
  let tup: HeapTupleData = null;
  let numkeys: number = 0;
  relsetting = table_open(DbRoleSettingRelationId, RowExclusiveLock);
  const keys = allocArray(ScanKeyData, 2);
  if (databaseid !== 0) {
    ScanKeyInit(keys[numkeys], Anum_pg_db_role_setting_setdatabase, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(databaseid));
    numkeys++;
  }
  if (roleid !== 0) {
    ScanKeyInit(keys[numkeys], Anum_pg_db_role_setting_setrole, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(roleid));
    numkeys++;
  }
  scan = table_beginscan_catalog(relsetting, numkeys, firstOf(keys));
  while ((tup = heap_getnext(scan, ForwardScanDirection)) !== null) {
    CatalogTupleDelete(relsetting, tup.t_self);
  }
  table_endscan(scan);
  table_close(relsetting, RowExclusiveLock);
}

/**
 * Scan pg_db_role_setting looking for applicable settings, and load them on
 * the current process.
 *
 * relsetting is pg_db_role_setting, already opened and locked.
 *
 * Note: we only consider setting for the exact databaseid/roleid combination.
 * This probably needs to be called more than once, with InvalidOid passed as
 * databaseid/roleid.
 */
export function ApplySetting(snapshot: SnapshotData, databaseid: Oid, roleid: Oid, relsetting: RelationData, source: GucSource): void {
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  const keys = allocArray(ScanKeyData, 2);
  ScanKeyInit(keys[0], Anum_pg_db_role_setting_setdatabase, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(databaseid));
  ScanKeyInit(keys[1], Anum_pg_db_role_setting_setrole, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(roleid));
  scan = systable_beginscan(relsetting, DbRoleSettingDatidRolidIndexId, true, snapshot, 2, firstOf(keys));
  while ((tup = systable_getnext(scan)) !== null) {
    const isnull = [false];
    let datum: Datum = 0;
    datum = heap_getattr(tup, Anum_pg_db_role_setting_setconfig, relsetting.rd_att, isnull);
    if (!isnull[0]) {
      const a: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(datum)));
      // We process all the options at SUSET level.  We assume that the
      // right to insert an option into pg_db_role_setting was checked
      // when it was inserted.
      ProcessGUCArray(a, PGC_SUSET, source, GUC_ACTION_SET);
    }
  }
  systable_endscan(scan);
}
