// nodeCustom.c
//   Routines to handle execution of custom scan node
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
import { ExecInitQual } from './execExpr.ts';
import { ExecAssignScanProjectionInfoWithVarno } from './execScan.ts';
import { ExecInitResultTupleSlotTL, ExecInitScanTupleSlot, ExecTypeFromTL, TTSOpsVirtual } from './execTuples.ts';
import { ExecAssignExprContext, ExecOpenScanRelation } from './execUtils.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../storage/ipc/shm_toc.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { add_size } from '../utils/mmgr/mcxt.ts';
import { INDEX_VAR } from '../../include/nodes/primnodes.ts';
import { alignDown } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { ParallelContext, ParallelWorkerContext } from '../../include/access/parallel.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { Index } from '../../include/c.ts';
import type { TupleTableSlot, TupleTableSlotOps } from '../../include/executor/tuptable.ts';
import type { CustomScanState, EState, PlanState } from '../../include/nodes/execnodes.ts';
import type { CustomExecMethods } from '../../include/nodes/extensible.ts';
import type { CustomScan } from '../../include/nodes/plannodes.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'nodeCustom.c';

export function ExecInitCustomScan(cscan: CustomScan, estate: EState, eflags: number): CustomScanState {
  let css: CustomScanState = null;
  let slotOps: TupleTableSlotOps = null;
  let scan_rel: RelationData = null;
  const scanrelid: Index = cscan.scanrelid;
  let tlistvarno: number = 0;
  // Allocate the CustomScanState object.  We let the custom scan provider
  // do the palloc, in case it wants to make a larger object that embeds
  // CustomScanState as the first field.  It must set the node tag and the
  // methods field correctly at this time.  Other standard fields should be
  // set to zero.
  css = cscan.methods.CreateCustomScanState(cscan) as any as CustomScanState;
  // ensure flags is filled correctly
  css.flags = cscan.flags;
  // fill up fields of ScanState
  css.plan = cscan;
  css.state = estate;
  css.ExecProcNode = ExecCustomScan;
  // create expression context for node
  ExecAssignExprContext(estate, css);
  // open the scan relation, if any
  if (scanrelid > 0) {
    scan_rel = ExecOpenScanRelation(estate, scanrelid, eflags);
    css.ss_currentRelation = scan_rel;
  }
  // Use a custom slot if specified in CustomScanState or use virtual slot
  // otherwise.
  slotOps = css.slotOps;
  if (slotOps === null) {
    slotOps = TTSOpsVirtual;
  }
  // Determine the scan tuple type.  If the custom scan provider provided a
  // targetlist describing the scan tuples, use that; else use base
  // relation's rowtype.
  if (cscan.custom_scan_tlist !== null || scan_rel === null) {
    let scan_tupdesc: TupleDescData = null;
    scan_tupdesc = ExecTypeFromTL(cscan.custom_scan_tlist);
    ExecInitScanTupleSlot(estate, css, scan_tupdesc, slotOps, 0);
    // Node's targetlist will contain Vars with varno = INDEX_VAR
    tlistvarno = INDEX_VAR;
  } else {
    ExecInitScanTupleSlot(estate, css, scan_rel.rd_att, slotOps, 0);
    // Node's targetlist will contain Vars with varno = scanrelid
    tlistvarno = scanrelid | 0;
  }
  // Initialize result slot, type and projection.
  ExecInitResultTupleSlotTL(css, TTSOpsVirtual);
  ExecAssignScanProjectionInfoWithVarno(css, tlistvarno);
  // initialize child expressions
  css.qual = ExecInitQual(cscan.qual, css);
  // The callback of custom-scan provider applies the final initialization
  // of the custom-scan-state node according to its logic.
  css.methods.BeginCustomScan(css, estate, eflags);
  return css;
}

export function ExecCustomScan(pstate: PlanState): TupleTableSlot {
  const node: CustomScanState = pstate as any as CustomScanState;
  CHECK_FOR_INTERRUPTS();
  return node.methods.ExecCustomScan(node);
}

export function ExecEndCustomScan(node: CustomScanState): void {
  node.methods.EndCustomScan(node);
}

export function ExecReScanCustomScan(node: CustomScanState): void {
  node.methods.ReScanCustomScan(node);
}

export function ExecCustomMarkPos(node: CustomScanState): void {
  if (node.methods.MarkPosCustomScan === null) {
    throw ereport(21, $c, 142, 'ExecCustomMarkPos')(errcode(1088), errmsg("custom scan \"%s\" does not support MarkPos", node.methods.CustomName));
  }
  node.methods.MarkPosCustomScan(node);
}

export function ExecCustomRestrPos(node: CustomScanState): void {
  if (node.methods.RestrPosCustomScan === null) {
    throw ereport(21, $c, 153, 'ExecCustomRestrPos')(errcode(1088), errmsg("custom scan \"%s\" does not support MarkPos", node.methods.CustomName));
  }
  node.methods.RestrPosCustomScan(node);
}

export function ExecCustomScanEstimate(node: CustomScanState, pcxt: ParallelContext): void {
  const methods: CustomExecMethods = node.methods;
  if (methods.EstimateDSMCustomScan) {
    node.pscan_len = methods.EstimateDSMCustomScan(node, pcxt);
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(node.pscan_len + 31, 32));
    pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  }
}

export function ExecCustomScanInitializeDSM(node: CustomScanState, pcxt: ParallelContext): void {
  const methods: CustomExecMethods = node.methods;
  if (methods.InitializeDSMCustomScan) {
    const plan_node_id: number = node.plan.plan_node_id;
    let coordinate: any = null;
    coordinate = shm_toc_allocate(pcxt.toc, node.pscan_len);
    methods.InitializeDSMCustomScan(node, pcxt, coordinate);
    shm_toc_insert(pcxt.toc, BigInt.asUintN(64, BigInt(plan_node_id)), coordinate);
  }
}

export function ExecCustomScanReInitializeDSM(node: CustomScanState, pcxt: ParallelContext): void {
  const methods: CustomExecMethods = node.methods;
  if (methods.ReInitializeDSMCustomScan) {
    const plan_node_id: number = node.plan.plan_node_id;
    let coordinate: any = null;
    coordinate = shm_toc_lookup(pcxt.toc, BigInt.asUintN(64, BigInt(plan_node_id)), false);
    methods.ReInitializeDSMCustomScan(node, pcxt, coordinate);
  }
}

export function ExecCustomScanInitializeWorker(node: CustomScanState, pwcxt: ParallelWorkerContext): void {
  const methods: CustomExecMethods = node.methods;
  if (methods.InitializeWorkerCustomScan) {
    const plan_node_id: number = node.plan.plan_node_id;
    let coordinate: any = null;
    coordinate = shm_toc_lookup(pwcxt.toc, BigInt.asUintN(64, BigInt(plan_node_id)), false);
    methods.InitializeWorkerCustomScan(node, pwcxt.toc, coordinate);
  }
}

export function ExecShutdownCustomScan(node: CustomScanState): void {
  const methods: CustomExecMethods = node.methods;
  if (methods.ShutdownCustomScan) {
    methods.ShutdownCustomScan(node);
  }
}
