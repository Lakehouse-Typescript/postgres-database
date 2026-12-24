// scankey.c
//   scan key support code
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/common/scankey.c
import { fmgr_info, fmgr_info_copy } from '../../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { C_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { Datum } from '../../../runtime/c.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { ScanKeyData } from '../../../include/access/skey.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { RegProcedure } from '../../../include/c.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/**
 * ScanKeyEntryInitialize
 *   Initializes a scan key entry given all the field values.
 *   The target procedure is specified by OID (but can be invalid
 *   if SK_SEARCHNULL or SK_SEARCHNOTNULL is set).
 *
 * Note: CurrentMemoryContext at call should be as long-lived as the ScanKey
 * itself, because that's what will be used for any subsidiary info attached
 * to the ScanKey's FmgrInfo record.
 */
export function ScanKeyEntryInitialize(entry: ScanKeyData, flags: number, attributeNumber: AttrNumber, strategy: StrategyNumber, subtype: Oid, collation: Oid, procedure: RegProcedure, argument: Datum): void {
  entry.sk_flags = flags;
  entry.sk_attno = attributeNumber;
  entry.sk_strategy = strategy;
  entry.sk_subtype = subtype;
  entry.sk_collation = collation;
  entry.sk_argument = argument;
  if (procedure !== 0) {
    fmgr_info(procedure, entry.sk_func);
  } else {
    entry.sk_func.$zero();
  }
}

/**
 * ScanKeyInit
 *   Shorthand version of ScanKeyEntryInitialize: flags and subtype
 *   are assumed to be zero (the usual value), and collation is defaulted.
 *
 * This is the recommended version for hardwired lookups in system catalogs.
 * It cannot handle NULL arguments, unary operators, or nondefault operators,
 * but we need none of those features for most hardwired lookups.
 *
 * We set collation to C_COLLATION_OID always.  This is the correct value
 * for all collation-aware columns in system catalogs, and it will be ignored
 * for other column types, so it's not worth trying to be more finicky.
 *
 * Note: CurrentMemoryContext at call should be as long-lived as the ScanKey
 * itself, because that's what will be used for any subsidiary info attached
 * to the ScanKey's FmgrInfo record.
 */
export function ScanKeyInit(entry: ScanKeyData, attributeNumber: AttrNumber, strategy: StrategyNumber, procedure: RegProcedure, argument: Datum): void {
  entry.sk_flags = 0;
  entry.sk_attno = attributeNumber;
  entry.sk_strategy = strategy;
  entry.sk_subtype = InvalidOid;
  entry.sk_collation = C_COLLATION_OID;
  entry.sk_argument = argument;
  fmgr_info(procedure, entry.sk_func);
}

/**
 * ScanKeyEntryInitializeWithInfo
 *   Initializes a scan key entry using an already-completed FmgrInfo
 *   function lookup record.
 *
 * Note: CurrentMemoryContext at call should be as long-lived as the ScanKey
 * itself, because that's what will be used for any subsidiary info attached
 * to the ScanKey's FmgrInfo record.
 */
export function ScanKeyEntryInitializeWithInfo(entry: ScanKeyData, flags: number, attributeNumber: AttrNumber, strategy: StrategyNumber, subtype: Oid, collation: Oid, finfo: FmgrInfo, argument: Datum): void {
  entry.sk_flags = flags;
  entry.sk_attno = attributeNumber;
  entry.sk_strategy = strategy;
  entry.sk_subtype = subtype;
  entry.sk_collation = collation;
  entry.sk_argument = argument;
  fmgr_info_copy(entry.sk_func, finfo, CurrentMemoryContext);
}
