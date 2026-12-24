import { EvalPlanQualFetchRowMark } from '../../backend/executor/execMain.ts';
import { bms_is_member } from '../../backend/nodes/bitmapset.ts';
import { MemoryContextReset } from '../../backend/utils/mmgr/mcxt.ts';
import { ExecProject, ExecQual } from './executor.inline.ts';
import { ExecClearTuple } from './tuptable.inline.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { Index } from '../c.ts';
import type { ExecScanAccessMtd, ExecScanRecheckMtd } from './executor.ts';
import type { TupleTableSlot } from './tuptable.ts';
import type { EPQState, ExprContext, ExprState, ProjectionInfo, ScanState } from '../nodes/execnodes.ts';
import type { Scan } from '../nodes/plannodes.ts';

/**
 * ExecScanFetch -- check interrupts & fetch next potential tuple
 *
 * This routine substitutes a test tuple if inside an EvalPlanQual recheck.
 * Otherwise, it simply executes the access method's next-tuple routine.
 *
 * The pg_always_inline attribute allows the compiler to inline this function
 * into its caller. When EPQState is NULL, the EvalPlanQual logic is completely
 * eliminated at compile time, avoiding unnecessary run-time checks and code
 * for cases where EPQ is not required.
 */
export function ExecScanFetch(node: ScanState, epqstate: EPQState, accessMtd: ExecScanAccessMtd, recheckMtd: ExecScanRecheckMtd): TupleTableSlot {
  CHECK_FOR_INTERRUPTS();
  if (epqstate !== null) {
    const scanrelid: Index = (node.plan as any as Scan).scanrelid;
    if (scanrelid === 0) {
      if (bms_is_member(epqstate.epqParam, node.plan.extParam)) {
        const slot: TupleTableSlot = node.ss_ScanTupleSlot;
        if (!recheckMtd(node, slot)) {
          ExecClearTuple(slot);
        }
        return slot;
      }
    } else if (epqstate.relsubs_done[(scanrelid - 1) >>> 0]) {
      const slot: TupleTableSlot = node.ss_ScanTupleSlot;
      return ExecClearTuple(slot);
    } else if (epqstate.relsubs_slot[(scanrelid - 1) >>> 0] !== null) {
      const slot: TupleTableSlot = epqstate.relsubs_slot[(scanrelid - 1) >>> 0];
      epqstate.relsubs_done[(scanrelid - 1) >>> 0] = true;
      if (slot === null || (slot.tts_flags & 2) !== 0) {
        return null;
      }
      if (!recheckMtd(node, slot)) {
        return ExecClearTuple(slot);
      }
      return slot;
    } else if (epqstate.relsubs_rowmark[(scanrelid - 1) >>> 0] !== null) {
      const slot: TupleTableSlot = node.ss_ScanTupleSlot;
      epqstate.relsubs_done[(scanrelid - 1) >>> 0] = true;
      if (!EvalPlanQualFetchRowMark(epqstate, scanrelid, slot)) {
        return null;
      }
      if (slot === null || (slot.tts_flags & 2) !== 0) {
        return null;
      }
      if (!recheckMtd(node, slot)) {
        return ExecClearTuple(slot);
      }
      return slot;
    }
  }
  return accessMtd(node);
}

/**
 * ExecScanExtended
 *   Scans the relation using the specified 'access method' and returns the
 *   next tuple.  Optionally checks the tuple against 'qual' and applies
 *   'projInfo' if provided.
 *
 * The 'recheck method' validates an arbitrary tuple of the relation against
 * conditions enforced by the access method.
 *
 * This function is an alternative to ExecScan, used when callers may omit
 * 'qual' or 'projInfo'. The pg_always_inline attribute allows the compiler
 * to eliminate non-relevant branches at compile time, avoiding run-time
 * checks in those cases.
 *
 * Conditions:
 * -- The AMI "cursor" is positioned at the previously returned tuple.
 *
 * Initial States:
 * -- The relation is opened for scanning, with the "cursor"
 * positioned before the first qualifying tuple.
 */
export function ExecScanExtended(node: ScanState, accessMtd: ExecScanAccessMtd, recheckMtd: ExecScanRecheckMtd, epqstate: EPQState, qual: ExprState, projInfo: ProjectionInfo): TupleTableSlot {
  const econtext: ExprContext = node.ps_ExprContext;
  if (qual === null && projInfo === null) {
    MemoryContextReset(econtext.ecxt_per_tuple_memory);
    return ExecScanFetch(node, epqstate, accessMtd, recheckMtd);
  }
  MemoryContextReset(econtext.ecxt_per_tuple_memory);
  for (;;) {
    let slot: TupleTableSlot = null;
    slot = ExecScanFetch(node, epqstate, accessMtd, recheckMtd);
    if (slot === null || (slot.tts_flags & 2) !== 0) {
      if (projInfo) {
        return ExecClearTuple(projInfo.pi_state.resultslot);
      } else {
        return slot;
      }
    }
    econtext.ecxt_scantuple = slot;
    if (qual === null || ExecQual(qual, econtext)) {
      if (projInfo) {
        return ExecProject(projInfo);
      } else {
        return slot;
      }
    } else {
      if (node.instrument) {
        node.instrument.nfiltered1 += 1;
      }
    }
    MemoryContextReset(econtext.ecxt_per_tuple_memory);
  }
}
