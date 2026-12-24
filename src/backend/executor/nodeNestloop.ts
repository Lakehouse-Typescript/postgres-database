// nodeNestloop.c
//   routines to support nest-loop joins
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeNestloop.c
import { ExecReScan } from './execAmi.ts';
import { ExecInitQual } from './execExpr.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecInitNullTupleSlot, ExecInitResultTupleSlotTL, TTSOpsVirtual } from './execTuples.ts';
import { ExecAssignExprContext, ExecAssignProjectionInfo, ExecGetResultType } from './execUtils.ts';
import { bms_add_member } from '../nodes/bitmapset.ts';
import { MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { EXEC_FLAG_REWIND } from '../../include/executor/executor.ts';
import { ExecProcNode, ExecProject, ExecQual } from '../../include/executor/executor.inline.ts';
import { slot_getattr } from '../../include/executor/tuptable.inline.ts';
import { NestLoopState } from '../../include/nodes/execnodes.ts';
import { JOIN_ANTI, JOIN_INNER, JOIN_LEFT, JOIN_SEMI, T_NestLoopState } from '../../include/nodes/nodes.ts';
import { ParamExecData } from '../../include/nodes/params.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { makeNode } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, ExprState, PlanState } from '../../include/nodes/execnodes.ts';
import type { ForEachState } from '../../include/nodes/pg_list.ts';
import type { NestLoop, NestLoopParam } from '../../include/nodes/plannodes.ts';

/** For error reports. */
const $c = 'nodeNestloop.c';

//  INTERFACE ROUTINES
//   ExecNestLoop   - process a nestloop join of two plans
//   ExecInitNestLoop - initialize the join
//   ExecEndNestLoop  - shut down the join

/**
 *   ExecNestLoop(node)
 *
 * old comments
 *   Returns the tuple joined from inner and outer tuples which
 *   satisfies the qualification clause.
 *
 *   It scans the inner relation to join with current outer tuple.
 *
 *   If none is found, next tuple from the outer relation is retrieved
 *   and the inner relation is scanned from the beginning again to join
 *   with the outer tuple.
 *
 *   NULL is returned if all the remaining outer tuples are tried and
 *   all fail to join with the inner tuples.
 *
 *   NULL is also returned if there is no tuple from inner relation.
 *
 *   Conditions:
 *     -- outerTuple contains current tuple from outer relation and
 *      the right son(inner relation) maintains "cursor" at the tuple
 *      returned previously.
 *       This is achieved by maintaining a scan position on the outer
 *       relation.
 *
 *   Initial States:
 *     -- the outer child and the inner child
 *        are prepared to return the first tuple.
 */
export function ExecNestLoop(pstate: PlanState): TupleTableSlot {
  const node: NestLoopState = pstate as any as NestLoopState;
  let nl: NestLoop = null;
  let innerPlan: PlanState = null;
  let outerPlan: PlanState = null;
  let outerTupleSlot: TupleTableSlot = null;
  let innerTupleSlot: TupleTableSlot = null;
  let joinqual: ExprState = null;
  let otherqual: ExprState = null;
  let econtext: ExprContext = null;
  let lc: ListCell = null;
  CHECK_FOR_INTERRUPTS();
  // get information from the node
  nl = node.plan as any as NestLoop;
  joinqual = node.joinqual;
  otherqual = node.qual;
  outerPlan = node.lefttree;
  innerPlan = node.righttree;
  econtext = node.ps_ExprContext;
  // Reset per-tuple memory context to free any expression evaluation
  // storage allocated in the previous tuple cycle.
  MemoryContextReset(econtext.ecxt_per_tuple_memory);
  // Ok, everything is setup for the join so now loop until we return a
  // qualifying join tuple.
  for (;;) {
    // If we don't have an outer tuple, get the next one and reset the
    // inner scan.
    if (node.nl_NeedNewOuter) {
      outerTupleSlot = ExecProcNode(outerPlan);
      // if there are no more outer tuples, then the join is complete..
      if (outerTupleSlot === null || (outerTupleSlot.tts_flags & 2) !== 0) {
        return null;
      }
      econtext.ecxt_outertuple = outerTupleSlot;
      node.nl_NeedNewOuter = false;
      node.nl_MatchedOuter = false;
      // fetch the values of any outer Vars that must be passed to the
      // inner scan, and store them in the appropriate PARAM_EXEC slots.
      for (let lc__state = { l: nl.nestParams, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const nlp: NestLoopParam = lc.ptr_value;
        const paramno: number = nlp.paramno;
        let prm: ParamExecData = null;
        prm = ParamExecData.at(econtext.ecxt_param_exec_vals, paramno);
        // Param value should be an OUTER_VAR var
        prm.value = slot_getattr(outerTupleSlot, nlp.paramval.varattno, prm.isnull$);
        // Flag parameter value as changed
        innerPlan.chgParam = bms_add_member(innerPlan.chgParam, paramno);
      }
      // now rescan the inner plan
      ExecReScan(innerPlan);
    }
    // we have an outerTuple, try to get the next inner tuple.
    innerTupleSlot = ExecProcNode(innerPlan);
    econtext.ecxt_innertuple = innerTupleSlot;
    if (innerTupleSlot === null || (innerTupleSlot.tts_flags & 2) !== 0) {
      node.nl_NeedNewOuter = true;
      if (!node.nl_MatchedOuter && (node.jointype === JOIN_LEFT || node.jointype === JOIN_ANTI)) {
        // We are doing an outer join and there were no join matches
        // for this outer tuple.  Generate a fake join tuple with
        // nulls for the inner tuple, and return it if it passes the
        // non-join quals.
        econtext.ecxt_innertuple = node.nl_NullInnerTupleSlot;
        if (otherqual === null || ExecQual(otherqual, econtext)) {
          // qualification was satisfied so we project and return
          // the slot containing the result tuple using
          // ExecProject().
          return ExecProject(node.ps_ProjInfo);
        } else {
          if (node.instrument) {
            node.instrument.nfiltered2 += 1;
          }
        }
      }
      // Otherwise just return to top of loop for a new outer tuple.
      continue;
    }
    // at this point we have a new pair of inner and outer tuples so we
    // test the inner and outer tuples to see if they satisfy the node's
    // qualification.
    //
    // Only the joinquals determine MatchedOuter status, but all quals
    // must pass to actually return the tuple.
    if (ExecQual(joinqual, econtext)) {
      node.nl_MatchedOuter = true;
      // In an antijoin, we never return a matched tuple
      if (node.jointype === JOIN_ANTI) {
        node.nl_NeedNewOuter = true;
        continue;
        // return to top of loop
      }
      // If we only need to join to the first matching inner tuple, then
      // consider returning this one, but after that continue with next
      // outer tuple.
      if (node.single_match) {
        node.nl_NeedNewOuter = true;
      }
      if (otherqual === null || ExecQual(otherqual, econtext)) {
        // qualification was satisfied so we project and return the
        // slot containing the result tuple using ExecProject().
        return ExecProject(node.ps_ProjInfo);
      } else {
        if (node.instrument) {
          node.instrument.nfiltered2 += 1;
        }
      }
    } else {
      if (node.instrument) {
        node.instrument.nfiltered1 += 1;
      }
    }
    // Tuple fails qual, so free per-tuple memory and try again.
    MemoryContextReset(econtext.ecxt_per_tuple_memory);
  }
}

/** ExecInitNestLoop */
export function ExecInitNestLoop(node: NestLoop, estate: EState, eflags: number): NestLoopState {
  let nlstate: NestLoopState = null;
  // check for unsupported flags
  // create state structure
  nlstate = makeNode(NestLoopState, T_NestLoopState);
  nlstate.plan = node;
  nlstate.state = estate;
  nlstate.ExecProcNode = ExecNestLoop;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, nlstate);
  // initialize child nodes
  //
  // If we have no parameters to pass into the inner rel from the outer,
  // tell the inner child that cheap rescans would be good.  If we do have
  // such parameters, then there is no point in REWIND support at all in the
  // inner child, because it will always be rescanned with fresh parameter
  // values.
  nlstate.lefttree = ExecInitNode(node.lefttree, estate, eflags);
  if (node.nestParams === null) {
    eflags |= EXEC_FLAG_REWIND;
  } else {
    eflags &= ~EXEC_FLAG_REWIND;
  }
  nlstate.righttree = ExecInitNode(node.righttree, estate, eflags);
  // Initialize result slot, type and projection.
  ExecInitResultTupleSlotTL(nlstate, TTSOpsVirtual);
  ExecAssignProjectionInfo(nlstate, null);
  // initialize child expressions
  nlstate.qual = ExecInitQual(node.qual, nlstate);
  nlstate.jointype = node.jointype;
  nlstate.joinqual = ExecInitQual(node.joinqual, nlstate);
  // detect whether we need only consider the first matching inner tuple
  nlstate.single_match = node.inner_unique || node.jointype === JOIN_SEMI;
  // set up null tuples for outer joins, if needed
  switch (node.jointype) {
    case JOIN_INNER:
    case JOIN_SEMI:
      break;
    case JOIN_LEFT:
    case JOIN_ANTI:
      nlstate.nl_NullInnerTupleSlot = ExecInitNullTupleSlot(estate, ExecGetResultType(nlstate.righttree), TTSOpsVirtual);
      break;
    default:
      throw elog(21, $c, 339, 'ExecInitNestLoop')("unrecognized join type: %d", node.jointype | 0);
  }
  // finally, wipe the current outer tuple clean.
  nlstate.nl_NeedNewOuter = true;
  nlstate.nl_MatchedOuter = false;
  return nlstate;
}

/**
 *   ExecEndNestLoop
 *
 *   closes down scans and frees allocated storage
 */
export function ExecEndNestLoop(node: NestLoopState): void {
  // close down subplans
  ExecEndNode(node.lefttree);
  ExecEndNode(node.righttree);
}

/** ExecReScanNestLoop */
export function ExecReScanNestLoop(node: NestLoopState): void {
  const outerPlan: PlanState = node.lefttree;
  // If outerPlan->chgParam is not null then plan will be automatically
  // re-scanned by first ExecProcNode.
  if (outerPlan.chgParam === null) {
    ExecReScan(outerPlan);
  }
  // innerPlan is re-scanned for each new outer tuple and MUST NOT be
  // re-scanned from here or you'll get troubles from inner index scans when
  // outer Vars are used as run-time keys...
  node.nl_NeedNewOuter = true;
  node.nl_MatchedOuter = false;
}
