// constraint.c
//   PostgreSQL CONSTRAINT support code.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/commands/constraint.c
import { index_close, index_insert, index_insert_cleanup, index_open } from '../access/index/indexam.ts';
import { table_slot_create } from '../access/table/tableam.ts';
import { BuildIndexInfo, FormIndexDatum } from '../catalog/index.ts';
import { check_exclusion_constraint } from '../executor/execIndexing.ts';
import { ExecDropSingleTupleTableSlot } from '../executor/execTuples.ts';
import { CreateExecutorState, FreeExecutorState, MakePerTupleExprContext } from '../executor/execUtils.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { SnapshotSelfData } from '../utils/time/snapmgr.ts';
import { UNIQUE_CHECK_EXISTING } from '../../include/access/genam.ts';
import { SO_NONE } from '../../include/access/tableam.ts';
import { table_index_fetch_begin, table_index_fetch_end, table_index_fetch_tuple } from '../../include/access/tableam.inline.ts';
import { T_TriggerData } from '../../include/nodes/nodes.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerSetInvalid } from '../../include/storage/itemptr.inline.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { $, Arr, Datum, Ptr, newArray, setPlain } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import type { IndexFetchTableData } from '../../include/access/relscan.ts';
import type { TriggerData } from '../../include/commands/trigger.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { EState, ExprContext, IndexInfo } from '../../include/nodes/execnodes.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'constraint.c';

/**
 * unique_key_recheck - trigger function to do a deferred uniqueness check.
 *
 * This now also does deferred exclusion-constraint checks, so the name is
 * somewhat historical.
 *
 * This is invoked as an AFTER ROW trigger for both INSERT and UPDATE,
 * for any rows recorded as potentially violating a deferrable unique
 * or exclusion constraint.
 *
 * This may be an end-of-statement check, a commit-time check, or a
 * check triggered by a SET CONSTRAINTS command.
 */
export function unique_key_recheck(fcinfo: FunctionCallInfoBaseData): Datum {
  const trigdata: TriggerData = fcinfo.context as any as TriggerData;
  const funcname: Ptr = $("unique_key_recheck");
  let indexRel: RelationData = null;
  let indexInfo: IndexInfo = null;
  let estate: EState = null;
  let econtext: ExprContext = null;
  let slot: TupleTableSlot = null;
  // Make sure this is being called as an AFTER ROW trigger.  Note:
  // translatable error strings are shared with ri_triggers.c, so resist the
  // temptation to fold the function name into them.
  if (!(fcinfo.context !== null && fcinfo.context.type === T_TriggerData)) {
    throw ereport(21, $c, 59, 'unique_key_recheck')(errcode(16908867), errmsg("function \"%s\" was not called by trigger manager", funcname));
  }
  if (!((trigdata.tg_event & 0x18) === 0x0) || (trigdata.tg_event & 0x4) === 0) {
    throw ereport(21, $c, 66, 'unique_key_recheck')(errcode(16908867), errmsg("function \"%s\" must be fired AFTER ROW", funcname));
  }
  let checktid = ItemPointerData.alloc();
  // Get the new data that was inserted/updated.
  if ((trigdata.tg_event & 0x3) === 0x0) {
    setPlain(checktid, trigdata.tg_trigslot.tts_tid, 6);
  } else if ((trigdata.tg_event & 0x3) === 0x2) {
    setPlain(checktid, trigdata.tg_newslot.tts_tid, 6);
  } else {
    throw ereport(21, $c, 80, 'unique_key_recheck')(errcode(16908867), errmsg("function \"%s\" must be fired for INSERT or UPDATE", funcname));
    ItemPointerSetInvalid(checktid); // keep compiler quiet
  }
  slot = table_slot_create(trigdata.tg_relation, null);
  let tmptid = ItemPointerData.alloc();
  // If the row pointed at by checktid is now dead (ie, inserted and then
  // deleted within our transaction), we can skip the check.  However, we
  // have to be careful, because this trigger gets queued only in response
  // to index insertions; which means it does not get queued e.g. for HOT
  // updates.  The row we are called for might now be dead, but have a live
  // HOT child, in which case we still need to make the check ---
  // effectively, we're applying the check against the live child row,
  // although we can use the values from this row since by definition all
  // columns of interest to us are the same.
  //
  // This might look like just an optimization, because the index AM will
  // make this identical test before throwing an error.  But it's actually
  // needed for correctness, because the index AM will also throw an error
  // if it doesn't find the index entry for the row.  If the row's dead then
  // it's possible the index entry has also been marked dead, and even
  // removed.
  setPlain(tmptid, checktid, 6);
  {
    const scan: IndexFetchTableData = table_index_fetch_begin(trigdata.tg_relation, SO_NONE);
    const call_again = [false];
    if (!table_index_fetch_tuple(scan, tmptid, SnapshotSelfData, slot, call_again, null)) {
      // All rows referenced by the index entry are dead, so skip the
      // check.
      ExecDropSingleTupleTableSlot(slot);
      table_index_fetch_end(scan);
      return 0;
    }
    table_index_fetch_end(scan);
  }
  // Open the index, acquiring a RowExclusiveLock, just as if we were going
  // to update it.  (This protects against possible changes of the index
  // schema, not against concurrent updates.)
  indexRel = index_open(trigdata.tg_trigger.tgconstrindid, RowExclusiveLock);
  indexInfo = BuildIndexInfo(indexRel);
  // Typically the index won't have expressions, but if it does we need an
  // EState to evaluate them.  We need it for exclusion constraints too,
  // even if they are just on simple columns.
  if (indexInfo.ii_Expressions !== null || indexInfo.ii_ExclusionOps !== null) {
    estate = CreateExecutorState();
    econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
    econtext.ecxt_scantuple = slot;
  } else {
    estate = null;
  }
  const isnull = newArray(32, false);
  const values = newArray<Datum>(32, 0);
  // Form the index values and isnull flags for the index entry that we need
  // to check.
  //
  // Note: if the index uses functions that are not as immutable as they are
  // supposed to be, this could produce an index tuple different from the
  // original.  The index AM can catch such errors by verifying that it
  // finds a matching index entry with the tuple's TID.  For exclusion
  // constraints we check this in check_exclusion_constraint().
  FormIndexDatum(indexInfo, slot, estate, values, isnull);
  // Now do the appropriate check.
  if (indexInfo.ii_ExclusionOps === null) {
    // Note: this is not a real insert; it is a check that the index entry
    // that has already been inserted is unique.  Passing the tuple's tid
    // (i.e. unmodified by table_index_fetch_tuple()) is correct even if
    // the row is now dead, because that is the TID the index will know
    // about.
    index_insert(indexRel, values, isnull, checktid, trigdata.tg_relation, UNIQUE_CHECK_EXISTING, false, indexInfo);
    // Cleanup cache possibly initialized by index_insert.
    index_insert_cleanup(indexRel, indexInfo);
  } else {
    // For exclusion constraints we just do the normal check, but now it's
    // okay to throw error.  In the HOT-update case, we must use the live
    // HOT child's TID here, else check_exclusion_constraint will think
    // the child is a conflict.
    check_exclusion_constraint(trigdata.tg_relation, indexRel, indexInfo, tmptid, values, isnull, estate, false);
  }
  // If that worked, then this index entry is unique or non-excluded, and we
  // are done.
  if (estate !== null) {
    FreeExecutorState(estate);
  }
  ExecDropSingleTupleTableSlot(slot);
  index_close(indexRel, RowExclusiveLock);
  return 0;
}
