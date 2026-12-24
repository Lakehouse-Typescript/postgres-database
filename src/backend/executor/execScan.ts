// execScan.c
//   This code provides support for generalized relation scans. ExecScan
//   is passed a node and a pointer to a function to "do the right thing"
//   and return a tuple from the relation. ExecScan then does the tedious
//   stuff - checking the qualification and projecting the tuple
//   appropriately.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/execScan.c
import { ExecConditionalAssignProjectionInfo } from './execUtils.ts';
import { bms_next_member } from '../nodes/bitmapset.ts';
import { ExecScanExtended } from '../../include/executor/execScan.inline.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { T_CustomScan, T_ForeignScan } from '../../include/nodes/nodes.ts';
import { elog } from '../../runtime/error.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { Index } from '../../include/c.ts';
import type { ExecScanAccessMtd, ExecScanRecheckMtd } from '../../include/executor/executor.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { EPQState, EState, ExprState, ProjectionInfo, ScanState } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { CustomScan, ForeignScan, Scan } from '../../include/nodes/plannodes.ts';

/** For error reports. */
const $c = 'execScan.c';

/**
 *   ExecScan
 *
 *   Scans the relation using the 'access method' indicated and
 *   returns the next qualifying tuple.
 *   The access method returns the next tuple and ExecScan() is
 *   responsible for checking the tuple returned against the qual-clause.
 *
 *   A 'recheck method' must also be provided that can check an
 *   arbitrary tuple of the relation against any qual conditions
 *   that are implemented internal to the access method.
 *
 *   Conditions:
 *     -- the "cursor" maintained by the AMI is positioned at the tuple
 *      returned previously.
 *
 *   Initial States:
 *     -- the relation indicated is opened for scanning so that the
 *      "cursor" is positioned before the first qualifying tuple.
 */
export function ExecScan(node: ScanState, accessMtd: ExecScanAccessMtd, recheckMtd: ExecScanRecheckMtd): TupleTableSlot {
  let epqstate: EPQState = null;
  let qual: ExprState = null;
  let projInfo: ProjectionInfo = null;
  epqstate = node.state.es_epq_active;
  qual = node.qual;
  projInfo = node.ps_ProjInfo;
  return ExecScanExtended(node, accessMtd, recheckMtd, epqstate, qual, projInfo);
}

/**
 * ExecAssignScanProjectionInfo
 *   Set up projection info for a scan node, if necessary.
 *
 * We can avoid a projection step if the requested tlist exactly matches
 * the underlying tuple type.  If so, we just set ps_ProjInfo to NULL.
 * Note that this case occurs not only for simple "SELECT * FROM ...", but
 * also in most cases where there are joins or other processing nodes above
 * the scan node, because the planner will preferentially generate a matching
 * tlist.
 *
 * The scan slot's descriptor must have been set already.
 */
export function ExecAssignScanProjectionInfo(node: ScanState): void {
  const scan: Scan = node.plan as any as Scan;
  const tupdesc: TupleDescData = node.ss_ScanTupleSlot.tts_tupleDescriptor;
  ExecConditionalAssignProjectionInfo(node, tupdesc, scan.scanrelid | 0);
}

/**
 * ExecAssignScanProjectionInfoWithVarno
 *   As above, but caller can specify varno expected in Vars in the tlist.
 */
export function ExecAssignScanProjectionInfoWithVarno(node: ScanState, varno: number): void {
  const tupdesc: TupleDescData = node.ss_ScanTupleSlot.tts_tupleDescriptor;
  ExecConditionalAssignProjectionInfo(node, tupdesc, varno);
}

/**
 * ExecScanReScan
 *
 * This must be called within the ReScan function of any plan node type
 * that uses ExecScan().
 */
export function ExecScanReScan(node: ScanState): void {
  const estate: EState = node.state;
  // We must clear the scan tuple so that observers (e.g., execCurrent.c)
  // can tell that this plan node is not positioned on a tuple.
  ExecClearTuple(node.ss_ScanTupleSlot);
  // Rescan EvalPlanQual tuple(s) if we're inside an EvalPlanQual recheck.
  // But don't lose the "blocked" status of blocked target relations.
  if (estate.es_epq_active !== null) {
    const epqstate: EPQState = estate.es_epq_active;
    const scanrelid: Index = (node.plan as any as Scan).scanrelid;
    if (scanrelid > 0) {
      epqstate.relsubs_done[(scanrelid - 1) >>> 0] = epqstate.relsubs_blocked[(scanrelid - 1) >>> 0];
    } else {
      let relids: Bitmapset = null;
      let rtindex: number = -1;
      // If an FDW or custom scan provider has replaced the join with a
      // scan, there are multiple RTIs; reset the relsubs_done flag for
      // all of them.
      if ((node.plan as any as Node).type === T_ForeignScan) {
        relids = (node.plan as any as ForeignScan).fs_base_relids;
      } else if ((node.plan as any as Node).type === T_CustomScan) {
        relids = (node.plan as any as CustomScan).custom_relids;
      } else {
        throw elog(21, $c, 145, 'ExecScanReScan')("unexpected scan node: %d", (node.plan as any as Node).type | 0);
      }
      while ((rtindex = bms_next_member(relids, rtindex)) >= 0) {
        epqstate.relsubs_done[rtindex - 1] = epqstate.relsubs_blocked[rtindex - 1];
      }
    }
  }
}
