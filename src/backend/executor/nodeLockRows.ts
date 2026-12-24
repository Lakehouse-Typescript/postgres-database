// nodeLockRows.c
//   Routines to handle FOR UPDATE/FOR SHARE row locking
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeLockRows.c
import { XactIsoLevel } from '../access/transam/xact.ts';
import { ExecReScan } from './execAmi.ts';
import { EvalPlanQualBegin, EvalPlanQualEnd, EvalPlanQualInit, EvalPlanQualNext, EvalPlanQualSlot, ExecBuildAuxRowMark, ExecFindRowMark } from './execMain.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecInitResultTypeTL } from './execTuples.ts';
import { ExecGetResultSlotOps } from './execUtils.ts';
import { GetFdwRoutineForRelation } from '../foreign/foreign.ts';
import { bms_is_member } from '../nodes/bitmapset.ts';
import { lappend } from '../nodes/list.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { TM_Deleted, TM_FailureData, TM_Invisible, TM_Ok, TM_SelfModified, TM_Updated, TM_WouldBlock, TUPLE_LOCK_FLAG_FIND_LAST_VERSION, TUPLE_LOCK_FLAG_LOCK_UPDATE_IN_PROGRESS } from '../../include/access/tableam.ts';
import { table_tuple_lock } from '../../include/access/tableam.inline.ts';
import { RELKIND_FOREIGN_TABLE } from '../../include/catalog/pg_class_d.ts';
import { ExecGetJunkAttribute, ExecProcNode, exec_rt_fetch } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { LockRowsState } from '../../include/nodes/execnodes.ts';
import { LockTupleExclusive, LockTupleKeyShare, LockTupleNoKeyExclusive, LockTupleShare } from '../../include/nodes/lockoptions.ts';
import { T_LockRowsState } from '../../include/nodes/nodes.ts';
import { RTE_RELATION } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { ROW_MARK_EXCLUSIVE, ROW_MARK_KEYSHARE, ROW_MARK_NOKEYEXCLUSIVE, ROW_MARK_SHARE } from '../../include/nodes/plannodes.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerSetInvalid } from '../../include/storage/itemptr.inline.ts';
import { Datum, makeNode, setPlain } from '../../runtime/c.ts';
import { DatumGetObjectId, DatumGetPointer } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { TM_Result } from '../../include/access/tableam.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { FdwRoutine } from '../../include/foreign/fdwapi.ts';
import type { EState, ExecAuxRowMark, ExecRowMark, PlanState } from '../../include/nodes/execnodes.ts';
import type { LockTupleMode } from '../../include/nodes/lockoptions.ts';
import type { RangeTblEntry } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { LockRows, Plan, PlanRowMark } from '../../include/nodes/plannodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'nodeLockRows.c';

// INTERFACE ROUTINES
//   ExecLockRows    - fetch locked rows
//   ExecInitLockRows  - initialize node and subnodes..
//   ExecEndLockRows    - shutdown node and subnodes

/** ExecLockRows */
export function ExecLockRows(pstate: PlanState): TupleTableSlot {
  let node: LockRowsState = null;
  let slot: TupleTableSlot = null;
  let estate: EState = null;
  let outerPlan: PlanState = null;
  let epq_needed: boolean = false;
  let lc: ListCell = null;
  node = pstate as any as LockRowsState;
  CHECK_FOR_INTERRUPTS();
  // get information from the node
  estate = node.state;
  outerPlan = node.lefttree;
  lnext$again: for (;;) {
    // Get next tuple from subplan, if any.
    slot = ExecProcNode(outerPlan);
    if (slot === null || (slot.tts_flags & 2) !== 0) {
      // Release any resources held by EPQ mechanism before exiting
      EvalPlanQualEnd(node.lr_epqstate);
      return null;
    }
    // We don't need EvalPlanQual unless we get updated tuple version(s)
    epq_needed = false;
    // Attempt to lock the source tuple(s).  (Note we only have locking
    // rowmarks in lr_arowMarks.)
    for (let lc__state = { l: node.lr_arowMarks, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const aerm: ExecAuxRowMark = lc.ptr_value;
      const erm: ExecRowMark = aerm.rowmark;
      let datum: Datum = 0;
      const isNull = [false];
      let lockmode: LockTupleMode = 0;
      let lockflags: number = 0;
      let test: TM_Result = 0;
      let markSlot: TupleTableSlot = null;
      // clear any leftover test tuple for this rel
      markSlot = EvalPlanQualSlot(node.lr_epqstate, erm.relation, erm.rti);
      ExecClearTuple(markSlot);
      // if child rel, must check whether it produced this row
      if (erm.rti !== erm.prti) {
        let tableoid: Oid = 0;
        datum = ExecGetJunkAttribute(slot, aerm.toidAttNo, isNull);
        // shouldn't ever get a null result...
        if (isNull[0]) {
          throw elog(21, $c, 102, 'ExecLockRows')("tableoid is NULL");
        }
        tableoid = DatumGetObjectId(datum);
        if (tableoid !== erm.relid) {
          // this child is inactive right now
          erm.ermActive = false;
          ItemPointerSetInvalid(erm.curCtid);
          continue;
        }
      }
      erm.ermActive = true;
      // fetch the tuple's ctid
      datum = ExecGetJunkAttribute(slot, aerm.ctidAttNo, isNull);
      // shouldn't ever get a null result...
      if (isNull[0]) {
        throw elog(21, $c, 122, 'ExecLockRows')("ctid is NULL");
      }
      // requests for foreign tables must be passed to their FDW
      if (erm.relation.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
        let fdwroutine: FdwRoutine = null;
        const updated = [false];
        fdwroutine = GetFdwRoutineForRelation(erm.relation, false);
        // this should have been checked already, but let's be safe
        if (fdwroutine.RefetchForeignRow === null) {
          throw ereport(21, $c, 133, 'ExecLockRows')(errcode(1088), errmsg("cannot lock rows in foreign table \"%s\"", erm.relation.rd_rel.relname.data));
        }
        fdwroutine.RefetchForeignRow(estate, erm, datum, markSlot, updated);
        if (markSlot === null || (markSlot.tts_flags & 2) !== 0) {
          // couldn't get the lock, so skip this row
          continue lnext$again;
        }
        // if FDW says tuple was updated before getting locked, we need to
        // perform EPQ testing to see if quals are still satisfied
        if (updated[0]) {
          epq_needed = true;
        }
        continue;
      }
      let tid = ItemPointerData.alloc();
      // okay, try to lock (and fetch) the tuple
      setPlain(tid, ItemPointerData.of(DatumGetPointer(datum)), 6);
      switch (erm.markType) {
        case ROW_MARK_EXCLUSIVE:
          lockmode = LockTupleExclusive;
          break;
        case ROW_MARK_NOKEYEXCLUSIVE:
          lockmode = LockTupleNoKeyExclusive;
          break;
        case ROW_MARK_SHARE:
          lockmode = LockTupleShare;
          break;
        case ROW_MARK_KEYSHARE:
          lockmode = LockTupleKeyShare;
          break;
        default:
          throw elog(21, $c, 176, 'ExecLockRows')("unsupported rowmark type");
          lockmode = LockTupleNoKeyExclusive; // keep compiler quiet
          break;
      }
      lockflags = TUPLE_LOCK_FLAG_LOCK_UPDATE_IN_PROGRESS;
      if (!(XactIsoLevel >= 2)) {
        lockflags |= TUPLE_LOCK_FLAG_FIND_LAST_VERSION;
      }
      const tmfd = new TM_FailureData();
      test = table_tuple_lock(erm.relation, tid, estate.es_snapshot, markSlot, estate.es_output_cid, lockmode, erm.waitPolicy, lockflags & 0xff, tmfd);
      switch (test) {
        case TM_WouldBlock:
          // couldn't lock tuple in SKIP LOCKED mode
          continue lnext$again;
        case TM_SelfModified:
          // The target tuple was already updated or deleted by the
          // current command, or by a later command in the current
          // transaction.  We *must* ignore the tuple in the former
          // case, so as to avoid the "Halloween problem" of repeated
          // update attempts.  In the latter case it might be sensible
          // to fetch the updated tuple instead, but doing so would
          // require changing heap_update and heap_delete to not
          // complain about updating "invisible" tuples, which seems
          // pretty scary (table_tuple_lock will not complain, but few
          // callers expect TM_Invisible, and we're not one of them). So
          // for now, treat the tuple as deleted and do not process.
          continue lnext$again;
        case TM_Ok:
          // Got the lock successfully, the locked tuple saved in
          // markSlot for, if needed, EvalPlanQual testing below.
          if (tmfd.traversed) {
            epq_needed = true;
          }
          break;
        case TM_Updated:
          if (XactIsoLevel >= 2) {
            throw ereport(21, $c, 226, 'ExecLockRows')(errcode(16777220), errmsg("could not serialize access due to concurrent update"));
          }
          throw elog(21, $c, 229, 'ExecLockRows')("unexpected table_tuple_lock status: %u", test);
          break;
        case TM_Deleted:
          if (XactIsoLevel >= 2) {
            throw ereport(21, $c, 235, 'ExecLockRows')(errcode(16777220), errmsg("could not serialize access due to concurrent delete"));
          }
          // tuple was deleted so don't return it
          continue lnext$again;
        case TM_Invisible:
          throw elog(21, $c, 242, 'ExecLockRows')("attempted to lock invisible tuple");
          break;
        default:
          throw elog(21, $c, 246, 'ExecLockRows')("unrecognized table_tuple_lock status: %u", test);
      }
      // Remember locked tuple's TID for EPQ testing and WHERE CURRENT OF
      setPlain(erm.curCtid, tid, 6);
    }
    // If we need to do EvalPlanQual testing, do so.
    if (epq_needed) {
      // Initialize EPQ machinery
      EvalPlanQualBegin(node.lr_epqstate);
      // To fetch non-locked source rows the EPQ logic needs to access junk
      // columns from the tuple being tested.
      node.lr_epqstate.origslot = slot;
      // And finally we can re-evaluate the tuple.
      slot = EvalPlanQualNext(node.lr_epqstate);
      if (slot === null || (slot.tts_flags & 2) !== 0) {
        // Updated tuple fails qual, so ignore it and go on
        continue lnext$again;
      }
    }
    // Got all locks, so return the current tuple
    return slot;
  }
}

/**
 *   ExecInitLockRows
 *
 *   This initializes the LockRows node state structures and
 *   the node's subplan.
 */
export function ExecInitLockRows(node: LockRows, estate: EState, eflags: number): LockRowsState {
  let lrstate: LockRowsState = null;
  const outerPlan: Plan = node.lefttree;
  let epq_arowmarks: List = null;
  let lc: ListCell = null;
  // check for unsupported flags
  // create state structure
  lrstate = makeNode(LockRowsState, T_LockRowsState);
  lrstate.plan = node;
  lrstate.state = estate;
  lrstate.ExecProcNode = ExecLockRows;
  // Miscellaneous initialization
  //
  // LockRows nodes never call ExecQual or ExecProject, therefore no
  // ExprContext is needed.
  // Initialize result type.
  ExecInitResultTypeTL(lrstate);
  // then initialize outer plan
  lrstate.lefttree = ExecInitNode(outerPlan, estate, eflags);
  // node returns unmodified slots from the outer plan
  lrstate.resultopsset = true;
  lrstate.resultops = ExecGetResultSlotOps(lrstate.lefttree, lrstate.resultopsfixed$);
  // LockRows nodes do no projections, so initialize projection info for
  // this node appropriately
  lrstate.ps_ProjInfo = null;
  // Locate the ExecRowMark(s) that this node is responsible for, and
  // construct ExecAuxRowMarks for them.  (InitPlan should already have
  // built the global list of ExecRowMarks.)
  lrstate.lr_arowMarks = null;
  epq_arowmarks = null;
  for (let lc__state = { l: node.rowMarks, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rc: PlanRowMark = lc.ptr_value;
    const rte: RangeTblEntry = exec_rt_fetch(rc.rti, estate);
    let erm: ExecRowMark = null;
    let aerm: ExecAuxRowMark = null;
    // ignore "parent" rowmarks; they are irrelevant at runtime
    if (rc.isParent) {
      continue;
    }
    // Also ignore rowmarks belonging to child tables that have been
    // pruned in ExecDoInitialPruning().
    if (rte.rtekind === RTE_RELATION && !bms_is_member(rc.rti | 0, estate.es_unpruned_relids)) {
      continue;
    }
    // find ExecRowMark and build ExecAuxRowMark
    erm = ExecFindRowMark(estate, rc.rti, false);
    aerm = ExecBuildAuxRowMark(erm, outerPlan.targetlist);
    // Only locking rowmarks go into our own list.  Non-locking marks are
    // passed off to the EvalPlanQual machinery.  This is because we don't
    // want to bother fetching non-locked rows unless we actually have to
    // do an EPQ recheck.
    if (erm.markType <= ROW_MARK_KEYSHARE) {
      lrstate.lr_arowMarks = lappend(lrstate.lr_arowMarks, aerm);
    } else {
      epq_arowmarks = lappend(epq_arowmarks, aerm);
    }
  }
  // Now we have the info needed to set up EPQ state
  EvalPlanQualInit(lrstate.lr_epqstate, estate, outerPlan, epq_arowmarks, node.epqParam, null);
  return lrstate;
}

/**
 *   ExecEndLockRows
 *
 *   This shuts down the subplan and frees resources allocated
 *   to this node.
 */
export function ExecEndLockRows(node: LockRowsState): void {
  // We may have shut down EPQ already, but no harm in another call
  EvalPlanQualEnd(node.lr_epqstate);
  ExecEndNode(node.lefttree);
}

export function ExecReScanLockRows(node: LockRowsState): void {
  const outerPlan: PlanState = node.lefttree;
  // if chgParam of subnode is not null then plan will be re-scanned by
  // first ExecProcNode.
  if (outerPlan.chgParam === null) {
    ExecReScan(outerPlan);
  }
}
