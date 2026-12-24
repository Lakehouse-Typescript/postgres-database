// trigfuncs.c
//   Builtin functions for useful trigger support.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/utils/adt/trigfuncs.c
import { errcode, errmsg } from '../error/elog.ts';
import { HEAP_XACT_MASK, SizeofHeapTupleHeader } from '../../../include/access/htup_details.ts';
import { T_TriggerData } from '../../../include/nodes/nodes.ts';
import { Datum, memcmp } from '../../../runtime/c.ts';
import { ereport } from '../../../runtime/error.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { HeapTupleHeaderData } from '../../../include/access/htup_details.ts';
import type { TriggerData } from '../../../include/commands/trigger.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';

/** For error reports. */
const $c = 'trigfuncs.c';

/**
 * suppress_redundant_updates_trigger
 *
 * This trigger function will inhibit an update from being done
 * if the OLD and NEW records are identical.
 */
export function suppress_redundant_updates_trigger(fcinfo: FunctionCallInfoBaseData): Datum {
  const trigdata: TriggerData = fcinfo.context as any as TriggerData;
  let newtuple: HeapTupleData = null;
  let oldtuple: HeapTupleData = null;
  let rettuple: HeapTupleData = null;
  let newheader: HeapTupleHeaderData = null;
  let oldheader: HeapTupleHeaderData = null;
  // make sure it's called as a trigger
  if (!(fcinfo.context !== null && fcinfo.context.type === T_TriggerData)) {
    throw ereport(21, $c, 39, 'suppress_redundant_updates_trigger')(errcode(16908867), errmsg("suppress_redundant_updates_trigger: must be called as trigger"));
  }
  // and that it's called on update
  if (!((trigdata.tg_event & 0x3) === 0x2)) {
    throw ereport(21, $c, 45, 'suppress_redundant_updates_trigger')(errcode(16908867), errmsg("suppress_redundant_updates_trigger: must be called on update"));
  }
  // and that it's called before update
  if (!((trigdata.tg_event & 0x18) === 0x8)) {
    throw ereport(21, $c, 51, 'suppress_redundant_updates_trigger')(errcode(16908867), errmsg("suppress_redundant_updates_trigger: must be called before update"));
  }
  // and that it's called for each row
  if ((trigdata.tg_event & 0x4) === 0) {
    throw ereport(21, $c, 57, 'suppress_redundant_updates_trigger')(errcode(16908867), errmsg("suppress_redundant_updates_trigger: must be called for each row"));
  }
  // get tuple data, set default result
  rettuple = newtuple = trigdata.tg_newtuple;
  oldtuple = trigdata.tg_trigtuple;
  newheader = newtuple.t_data;
  oldheader = oldtuple.t_data;
  // if the tuple payload is the same ...
  if (newtuple.t_len === oldtuple.t_len && newheader.t_hoff === oldheader.t_hoff && (newheader.t_infomask2 & 0x7ff) === (oldheader.t_infomask2 & 0x7ff) && (newheader.t_infomask & ~HEAP_XACT_MASK) === (oldheader.t_infomask & ~HEAP_XACT_MASK) && memcmp(newheader.$add(SizeofHeapTupleHeader), oldheader.$add(SizeofHeapTupleHeader), newtuple.t_len - SizeofHeapTupleHeader) === 0) {
    // ... then suppress the update
    rettuple = null;
  }
  return rettuple ?? 0;
}
