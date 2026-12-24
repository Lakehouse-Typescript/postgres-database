// nodeLimit.c
//   Routines to handle limiting of query results where appropriate
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeLimit.c
import { ExecReScan } from './execAmi.ts';
import { ExecInitExpr } from './execExpr.ts';
import { execTuplesMatchPrepare } from './execGrouping.ts';
import { ExecEndNode, ExecInitNode, ExecSetTupleBound } from './execProcnode.ts';
import { ExecInitExtraTupleSlot, ExecInitResultTypeTL } from './execTuples.ts';
import { ExecAssignExprContext, ExecGetResultSlotOps, ExecGetResultType } from './execUtils.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ExecEvalExprSwitchContext, ExecProcNode, ExecQualAndReset } from '../../include/executor/executor.inline.ts';
import { ExecCopySlot } from '../../include/executor/tuptable.inline.ts';
import { LIMIT_EMPTY, LIMIT_INITIAL, LIMIT_INWINDOW, LIMIT_RESCAN, LIMIT_SUBPLANEOF, LIMIT_WINDOWEND, LIMIT_WINDOWEND_TIES, LIMIT_WINDOWSTART, LimitState } from '../../include/nodes/execnodes.ts';
import { LIMIT_OPTION_COUNT, LIMIT_OPTION_WITH_TIES, T_LimitState } from '../../include/nodes/nodes.ts';
import { Datum, makeNode } from '../../runtime/c.ts';
import { DatumGetInt64 } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { ScanDirection } from '../../include/access/sdir.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TupleTableSlot, TupleTableSlotOps } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, PlanState } from '../../include/nodes/execnodes.ts';
import type { Limit, Plan } from '../../include/nodes/plannodes.ts';
import type { Expr } from '../../include/nodes/primnodes.ts';

/** For error reports. */
const $c = 'nodeLimit.c';

// INTERFACE ROUTINES
//   ExecLimit    - extract a limited range of tuples
//   ExecInitLimit  - initialize node and subnodes..
//   ExecEndLimit  - shutdown node and subnodes

/**
 *   ExecLimit
 *
 *   This is a very simple node which just performs LIMIT/OFFSET
 *   filtering on the stream of tuples returned by a subplan.
 */
export function ExecLimit(pstate: PlanState): TupleTableSlot {
  const node: LimitState = pstate as any as LimitState;
  const econtext: ExprContext = node.ps_ExprContext;
  let direction: ScanDirection = 0;
  let slot: TupleTableSlot = null;
  let outerPlan: PlanState = null;
  CHECK_FOR_INTERRUPTS();
  // get information from the node
  direction = node.state.es_direction;
  outerPlan = node.lefttree;
  // The main logic is a simple state machine.
  switch (node.lstate) {
    case LIMIT_INITIAL:
      // First call for this node, so compute limit/offset. (We can't do
      // this any earlier, because parameters from upper nodes will not
      // be set during ExecInitLimit.)  This also sets position = 0 and
      // changes the state to LIMIT_RESCAN.
      recompute_limits(node);
    case LIMIT_RESCAN:
      // If backwards scan, just return NULL without changing state.
      if (!((direction | 0) === ForwardScanDirection)) {
        return null;
      }
      // Check for empty window; if so, treat like empty subplan.
      if (node.count <= 0n && !node.noCount) {
        node.lstate = LIMIT_EMPTY;
        return null;
      }
      // Fetch rows from subplan until we reach position > offset.
      for (;;) {
        slot = ExecProcNode(outerPlan);
        if (slot === null || (slot.tts_flags & 2) !== 0) {
          // The subplan returns too few tuples for us to produce
          // any output at all.
          node.lstate = LIMIT_EMPTY;
          return null;
        }
        // Tuple at limit is needed for comparison in subsequent
        // execution to detect ties.
        if (node.limitOption === LIMIT_OPTION_WITH_TIES && BigInt.asIntN(64, node.position - node.offset) === BigInt.asIntN(64, node.count - 1n)) {
          ExecCopySlot(node.last_slot, slot);
        }
        node.subSlot = slot;
        if (++node.position > node.offset) {
          break;
        }
      }
      // Okay, we have the first tuple of the window.
      node.lstate = LIMIT_INWINDOW;
      break;
    case LIMIT_EMPTY:
      // The subplan is known to return no tuples (or not more than
      // OFFSET tuples, in general).  So we return no tuples.
      return null;
    case LIMIT_INWINDOW:
      if ((direction | 0) === ForwardScanDirection) {
        // Forwards scan, so check for stepping off end of window.  At
        // the end of the window, the behavior depends on whether WITH
        // TIES was specified: if so, we need to change the state
        // machine to WINDOWEND_TIES, and fall through to the code for
        // that case.  If not (nothing was specified, or ONLY was)
        // return NULL without advancing the subplan or the position
        // variable, but change the state machine to record having
        // done so.
        //
        // Once at the end, ideally, we would shut down parallel
        // resources; but that would destroy the parallel context
        // which might be required for rescans.  To do that, we'll
        // need to find a way to pass down more information about
        // whether rescans are possible.
        if (!node.noCount && BigInt.asIntN(64, node.position - node.offset) >= node.count) {
          if (node.limitOption === LIMIT_OPTION_COUNT) {
            node.lstate = LIMIT_WINDOWEND;
            return null;
          } else {
            node.lstate = LIMIT_WINDOWEND_TIES;
            // we'll fall through to the next case
          }
        } else {
          // Get next tuple from subplan, if any.
          slot = ExecProcNode(outerPlan);
          if (slot === null || (slot.tts_flags & 2) !== 0) {
            node.lstate = LIMIT_SUBPLANEOF;
            return null;
          }
          // If WITH TIES is active, and this is the last in-window
          // tuple, save it to be used in subsequent WINDOWEND_TIES
          // processing.
          if (node.limitOption === LIMIT_OPTION_WITH_TIES && BigInt.asIntN(64, node.position - node.offset) === BigInt.asIntN(64, node.count - 1n)) {
            ExecCopySlot(node.last_slot, slot);
          }
          node.subSlot = slot;
          node.position++;
          break;
        }
      } else {
        // Backwards scan, so check for stepping off start of window.
        // As above, only change state-machine status if so.
        if (node.position <= BigInt.asIntN(64, node.offset + 1n)) {
          node.lstate = LIMIT_WINDOWSTART;
          return null;
        }
        // Get previous tuple from subplan; there should be one!
        slot = ExecProcNode(outerPlan);
        if (slot === null || (slot.tts_flags & 2) !== 0) {
          throw elog(21, $c, 211, 'ExecLimit')("LIMIT subplan failed to run backwards");
        }
        node.subSlot = slot;
        node.position--;
        break;
      }
    case LIMIT_WINDOWEND_TIES:
      if ((direction | 0) === ForwardScanDirection) {
        // Advance the subplan until we find the first row with
        // different ORDER BY pathkeys.
        slot = ExecProcNode(outerPlan);
        if (slot === null || (slot.tts_flags & 2) !== 0) {
          node.lstate = LIMIT_SUBPLANEOF;
          return null;
        }
        // Test if the new tuple and the last tuple match. If so we
        // return the tuple.
        econtext.ecxt_innertuple = slot;
        econtext.ecxt_outertuple = node.last_slot;
        if (ExecQualAndReset(node.eqfunction, econtext)) {
          node.subSlot = slot;
          node.position++;
        } else {
          node.lstate = LIMIT_WINDOWEND;
          return null;
        }
      } else {
        // Backwards scan, so check for stepping off start of window.
        // Change only state-machine status if so.
        if (node.position <= BigInt.asIntN(64, node.offset + 1n)) {
          node.lstate = LIMIT_WINDOWSTART;
          return null;
        }
        // Get previous tuple from subplan; there should be one! And
        // change state-machine status.
        slot = ExecProcNode(outerPlan);
        if (slot === null || (slot.tts_flags & 2) !== 0) {
          throw elog(21, $c, 269, 'ExecLimit')("LIMIT subplan failed to run backwards");
        }
        node.subSlot = slot;
        node.position--;
        node.lstate = LIMIT_INWINDOW;
      }
      break;
    case LIMIT_SUBPLANEOF:
      if ((direction | 0) === ForwardScanDirection) {
        return null;
      }
      // Backing up from subplan EOF, so re-fetch previous tuple; there
      // should be one!  Note previous tuple must be in window.
      slot = ExecProcNode(outerPlan);
      if (slot === null || (slot.tts_flags & 2) !== 0) {
        throw elog(21, $c, 286, 'ExecLimit')("LIMIT subplan failed to run backwards");
      }
      node.subSlot = slot;
      node.lstate = LIMIT_INWINDOW;
      // position does not change 'cause we didn't advance it before
      break;
    case LIMIT_WINDOWEND:
      if ((direction | 0) === ForwardScanDirection) {
        return null;
      }
      // We already past one position to detect ties so re-fetch
      // previous tuple; there should be one!  Note previous tuple must
      // be in window.
      if (node.limitOption === LIMIT_OPTION_WITH_TIES) {
        slot = ExecProcNode(outerPlan);
        if (slot === null || (slot.tts_flags & 2) !== 0) {
          throw elog(21, $c, 305, 'ExecLimit')("LIMIT subplan failed to run backwards");
        }
        node.subSlot = slot;
        node.lstate = LIMIT_INWINDOW;
      } else {
        // Backing up from window end: simply re-return the last tuple
        // fetched from the subplan.
        slot = node.subSlot;
        node.lstate = LIMIT_INWINDOW;
        // position does not change 'cause we didn't advance it before
      }
      break;
    case LIMIT_WINDOWSTART:
      if (!((direction | 0) === ForwardScanDirection)) {
        return null;
      }
      // Advancing after having backed off window start: simply
      // re-return the last tuple fetched from the subplan.
      slot = node.subSlot;
      node.lstate = LIMIT_INWINDOW;
      // position does not change 'cause we didn't change it before
      break;
    default:
      throw elog(21, $c, 335, 'ExecLimit')("impossible LIMIT state: %d", node.lstate | 0);
      slot = null; // keep compiler quiet
      break;
  }
  // Return the current tuple
  return slot;
}

/**
 * Evaluate the limit/offset expressions --- done at startup or rescan.
 *
 * This is also a handy place to reset the current-position state info.
 */
export function recompute_limits(node: LimitState): void {
  const econtext: ExprContext = node.ps_ExprContext;
  let val: Datum = 0;
  const isNull = [false];
  if (node.limitOffset) {
    val = ExecEvalExprSwitchContext(node.limitOffset, econtext, isNull);
    // Interpret NULL offset as no offset
    if (isNull[0]) {
      node.offset = 0n;
    } else {
      node.offset = DatumGetInt64(val);
      if (node.offset < 0n) {
        throw ereport(21, $c, 371, 'recompute_limits')(errcode(671350914), errmsg("OFFSET must not be negative"));
      }
    }
  } else {
    // No OFFSET supplied
    node.offset = 0n;
  }
  if (node.limitCount) {
    val = ExecEvalExprSwitchContext(node.limitCount, econtext, isNull);
    // Interpret NULL count as no count (LIMIT ALL)
    if (isNull[0]) {
      node.count = 0n;
      node.noCount = true;
    } else {
      node.count = DatumGetInt64(val);
      if (node.count < 0n) {
        throw ereport(21, $c, 397, 'recompute_limits')(errcode(654573698), errmsg("LIMIT must not be negative"));
      }
      node.noCount = false;
    }
  } else {
    // No COUNT supplied
    node.count = 0n;
    node.noCount = true;
  }
  // Reset position to start-of-scan
  node.position = 0n;
  node.subSlot = null;
  // Set state-machine state
  node.lstate = LIMIT_RESCAN;
  // Notify child node about limit.  Note: think not to "optimize" by
  // skipping ExecSetTupleBound if compute_tuples_needed returns < 0.  We
  // must update the child node anyway, in case this is a rescan and the
  // previous time we got a different result.
  ExecSetTupleBound(compute_tuples_needed(node), node.lefttree);
}

/**
 * Compute the maximum number of tuples needed to satisfy this Limit node.
 * Return a negative value if there is not a determinable limit.
 */
export function compute_tuples_needed(node: LimitState): bigint {
  if (node.noCount || node.limitOption === LIMIT_OPTION_WITH_TIES) {
    return -1n;
  }
  // Note: if this overflows, we'll return a negative value, which is OK
  return BigInt.asIntN(64, node.count + node.offset);
}

/**
 *   ExecInitLimit
 *
 *   This initializes the limit node state structures and
 *   the node's subplan.
 */
export function ExecInitLimit(node: Limit, estate: EState, eflags: number): LimitState {
  let limitstate: LimitState = null;
  let outerPlan: Plan = null;
  // check for unsupported flags
  // create state structure
  limitstate = makeNode(LimitState, T_LimitState);
  limitstate.plan = node;
  limitstate.state = estate;
  limitstate.ExecProcNode = ExecLimit;
  limitstate.lstate = LIMIT_INITIAL;
  // Miscellaneous initialization
  //
  // Limit nodes never call ExecQual or ExecProject, but they need an
  // exprcontext anyway to evaluate the limit/offset parameters in.
  ExecAssignExprContext(estate, limitstate);
  // initialize outer plan
  outerPlan = node.lefttree;
  limitstate.lefttree = ExecInitNode(outerPlan, estate, eflags);
  // initialize child expressions
  limitstate.limitOffset = ExecInitExpr(node.limitOffset as any as Expr, limitstate);
  limitstate.limitCount = ExecInitExpr(node.limitCount as any as Expr, limitstate);
  limitstate.limitOption = node.limitOption;
  // Initialize result type.
  ExecInitResultTypeTL(limitstate);
  limitstate.resultopsset = true;
  limitstate.resultops = ExecGetResultSlotOps(limitstate.lefttree, limitstate.resultopsfixed$);
  // limit nodes do no projections, so initialize projection info for this
  // node appropriately
  limitstate.ps_ProjInfo = null;
  // Initialize the equality evaluation, to detect ties.
  if (node.limitOption === LIMIT_OPTION_WITH_TIES) {
    let desc: TupleDescData = null;
    let ops: TupleTableSlotOps = null;
    desc = ExecGetResultType(limitstate.lefttree);
    ops = ExecGetResultSlotOps(limitstate.lefttree, null);
    limitstate.last_slot = ExecInitExtraTupleSlot(estate, desc, ops);
    limitstate.eqfunction = execTuplesMatchPrepare(desc, node.uniqNumCols, node.uniqColIdx, node.uniqOperators, node.uniqCollations, limitstate);
  }
  return limitstate;
}

/**
 *   ExecEndLimit
 *
 *   This shuts down the subplan and frees resources allocated
 *   to this node.
 */
export function ExecEndLimit(node: LimitState): void {
  ExecEndNode(node.lefttree);
}

export function ExecReScanLimit(node: LimitState): void {
  const outerPlan: PlanState = node.lefttree;
  // Recompute limit/offset in case parameters changed, and reset the state
  // machine.  We must do this before rescanning our child node, in case
  // it's a Sort that we are passing the parameters down to.
  recompute_limits(node);
  // if chgParam of subnode is not null then plan will be re-scanned by
  // first ExecProcNode.
  if (outerPlan.chgParam === null) {
    ExecReScan(outerPlan);
  }
}
