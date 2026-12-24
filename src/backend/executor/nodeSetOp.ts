// nodeSetOp.c
//   Routines to handle INTERSECT and EXCEPT selection
//
// The input of a SetOp node consists of two relations (outer and inner)
// with identical column sets.  In EXCEPT queries the outer relation is
// always the left side, while in INTERSECT cases the planner tries to
// make the outer relation be the smaller of the two inputs.
//
// In SETOP_SORTED mode, each input has been sorted according to all the
// grouping columns.  The SetOp node essentially performs a merge join on
// the grouping columns, except that it is only interested in counting how
// many tuples from each input match.  Then it is a simple matter to emit
// the output demanded by the SQL spec for INTERSECT, INTERSECT ALL, EXCEPT,
// or EXCEPT ALL.
//
// In SETOP_HASHED mode, the inputs are delivered in no particular order.
// We read the outer relation and build a hash table in memory with one entry
// for each group of identical tuples, counting the number of tuples in the
// group.  Then we read the inner relation and count the number of tuples
// matching each outer group.  (We can disregard any tuples appearing only
// in the inner relation, since they cannot result in any output.)  After
// seeing all the input, we scan the hashtable and generate the correct
// output using those counts.
//
// This node type is not used for UNION or UNION ALL, since those can be
// implemented more cheaply (there's no need to count the number of
// matching tuples).
//
// Note that SetOp does no qual checking nor projection.  The delivered
// output tuples are just copies of the first-to-arrive tuple in each
// input group.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeSetOp.c
import { ExecReScan } from './execAmi.ts';
import { BuildTupleHashTable, EstimateTupleHashTableSpace, LookupTupleHashEntry, ResetTupleHashTable, execTuplesHashPrepare, tuplehash_iterate, tuplehash_start_iterate } from './execGrouping.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecInitExtraTupleSlot, ExecInitResultTupleSlotTL, ExecStoreMinimalTuple, TTSOpsMinimalTuple } from './execTuples.ts';
import { ExecAssignExprContext, ExecGetCommonChildSlotOps, ExecGetResultType } from './execUtils.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { PrepareSortSupportFromOrderingOp } from '../utils/sort/sortsupport.ts';
import { EXEC_FLAG_REWIND } from '../../include/executor/executor.ts';
import { ExecProcNode, TupleHashEntryGetAdditional, TupleHashEntryGetTuple } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple, ExecCopySlotMinimalTuple, slot_getallattrs } from '../../include/executor/tuptable.inline.ts';
import { SetOpState } from '../../include/nodes/execnodes.ts';
import { SETOPCMD_EXCEPT, SETOPCMD_EXCEPT_ALL, SETOPCMD_INTERSECT, SETOPCMD_INTERSECT_ALL, SETOP_HASHED, T_SetOpState } from '../../include/nodes/nodes.ts';
import { SortSupportData } from '../../include/utils/sortsupport.ts';
import { ApplySortComparator } from '../../include/utils/sortsupport.inline.ts';
import { $, Datum, Layout, Struct, allocObjs, elemAt, makeNode } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { BumpContextCreate } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, PlanState, SetOpStatePerInput, TupleHashEntryData, TupleHashTableData } from '../../include/nodes/execnodes.ts';
import type { SetOp } from '../../include/nodes/plannodes.ts';

/**
 * SetOpStatePerGroupData - per-group working state
 *
 * In SETOP_SORTED mode, we need only one of these structs, and it's just a
 * local in setop_retrieve_sorted.  In SETOP_HASHED mode, the hash table
 * contains one of these for each tuple group.
 */
export class SetOpStatePerGroupData extends Struct {
  /** number of left-input dups in group */
  numLeft: bigint = 0n;
  /** number of right-input dups in group */
  numRight: bigint = 0n;
  $copy(s: any): void { this.numLeft = s.numLeft; this.numRight = s.numRight; }
  $clear(): void { this.numLeft = 0n; this.numRight = 0n; }
  static at(p: SetOpStatePerGroupData, i: number): SetOpStatePerGroupData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["numLeft", 0, "i64", 0], ["numRight", 8, "i64", 0]];
}

/** For error reports. */
const $c = 'nodeSetOp.c';

// SetOpStatePerGroupData - per-group working state
//
// In SETOP_SORTED mode, we need only one of these structs, and it's just a
// local in setop_retrieve_sorted.  In SETOP_HASHED mode, the hash table
// contains one of these for each tuple group.

// number of left-input dups in group

// number of right-input dups in group

/** Initialize the hash table to empty. */
export function build_hash_table(setopstate: SetOpState): void {
  const node: SetOp = setopstate.plan as any as SetOp;
  const econtext: ExprContext = setopstate.ps_ExprContext;
  const desc: TupleDescData = ExecGetResultType(setopstate.lefttree);
  // If both child plans deliver the same fixed tuple slot type, we can tell
  // BuildTupleHashTable to expect that slot type as input.  Otherwise,
  // we'll pass NULL denoting that any slot type is possible.
  setopstate.hashtable = BuildTupleHashTable(setopstate, desc, ExecGetCommonChildSlotOps(setopstate), node.numCols, node.cmpColIdx, setopstate.eqfuncoids, setopstate.hashfunctions, node.cmpCollations, node.numGroups, SetOpStatePerGroupData.$size, setopstate.state.es_query_cxt, setopstate.tuplesContext, econtext.ecxt_per_tuple_memory, false);
}

/** Planner support routine to estimate space needed for hash table */
export function EstimateSetOpHashTableSpace(nentries: number, tupleWidth: number): number {
  return EstimateTupleHashTableSpace(nentries, tupleWidth, SetOpStatePerGroupData.$size);
}

/**
 * We've completed processing a tuple group.  Decide how many copies (if any)
 * of its representative row to emit, and store the count into numOutput.
 * This logic is straight from the SQL92 specification.
 */
export function set_output_count(setopstate: SetOpState, pergroup: SetOpStatePerGroupData): void {
  const plannode: SetOp = setopstate.plan as any as SetOp;
  switch (plannode.cmd) {
    case SETOPCMD_INTERSECT:
      if (pergroup.numLeft > 0n && pergroup.numRight > 0n) {
        setopstate.numOutput = 1n;
      } else {
        setopstate.numOutput = 0n;
      }
      break;
    case SETOPCMD_INTERSECT_ALL:
      setopstate.numOutput = pergroup.numLeft < pergroup.numRight ? pergroup.numLeft : pergroup.numRight;
      break;
    case SETOPCMD_EXCEPT:
      if (pergroup.numLeft > 0n && pergroup.numRight === 0n) {
        setopstate.numOutput = 1n;
      } else {
        setopstate.numOutput = 0n;
      }
      break;
    case SETOPCMD_EXCEPT_ALL:
      setopstate.numOutput = pergroup.numLeft < pergroup.numRight ? 0n : BigInt.asIntN(64, pergroup.numLeft - pergroup.numRight);
      break;
    default:
      throw elog(21, $c, 158, 'set_output_count')("unrecognized set op: %d", plannode.cmd | 0);
      break;
  }
}

/** ExecSetOp */
export function ExecSetOp(pstate: PlanState): TupleTableSlot {
  const node: SetOpState = pstate as any as SetOpState;
  const plannode: SetOp = node.plan as any as SetOp;
  const resultTupleSlot: TupleTableSlot = node.ps_ResultTupleSlot;
  CHECK_FOR_INTERRUPTS();
  // If the previously-returned tuple needs to be returned more than once,
  // keep returning it.
  if (node.numOutput > 0n) {
    node.numOutput--;
    return resultTupleSlot;
  }
  // Otherwise, we're done if we are out of groups
  if (node.setop_done) {
    return null;
  }
  // Fetch the next tuple group according to the correct strategy
  if (plannode.strategy === SETOP_HASHED) {
    if (!node.table_filled) {
      setop_fill_hash_table(node);
    }
    return setop_retrieve_hash_table(node);
  } else {
    return setop_retrieve_sorted(node);
  }
}

/** ExecSetOp for non-hashed case */
export function setop_retrieve_sorted(setopstate: SetOpState): TupleTableSlot {
  let outerPlan: PlanState = null;
  let innerPlan: PlanState = null;
  let resultTupleSlot: TupleTableSlot = null;
  // get state info from node
  outerPlan = setopstate.lefttree;
  innerPlan = setopstate.righttree;
  resultTupleSlot = setopstate.ps_ResultTupleSlot;
  // If first time through, establish the invariant that setop_load_group
  // expects: each side's nextTupleSlot is the next output from the child
  // plan, or empty if there is no more output from it.
  if (setopstate.need_init) {
    setopstate.need_init = false;
    setopstate.leftInput.nextTupleSlot = ExecProcNode(outerPlan);
    // If the outer relation is empty, then we will emit nothing, and we
    // don't need to read the inner relation at all.
    if (setopstate.leftInput.nextTupleSlot === null || (setopstate.leftInput.nextTupleSlot.tts_flags & 2) !== 0) {
      setopstate.setop_done = true;
      return null;
    }
    setopstate.rightInput.nextTupleSlot = ExecProcNode(innerPlan);
    // Set flags that we've not completed either side's group
    setopstate.leftInput.needGroup = true;
    setopstate.rightInput.needGroup = true;
  }
  // We loop retrieving groups until we find one we should return
  while (!setopstate.setop_done) {
    let cmpresult: number = 0;
    // Fetch the rest of the current outer group, if we didn't already.
    if (setopstate.leftInput.needGroup) {
      setop_load_group(setopstate.leftInput, outerPlan, setopstate);
    }
    // If no more outer groups, we're done, and don't need to look at any
    // more of the inner relation.
    if (setopstate.leftInput.numTuples === 0n) {
      setopstate.setop_done = true;
      break;
    }
    // Fetch the rest of the current inner group, if we didn't already.
    if (setopstate.rightInput.needGroup) {
      setop_load_group(setopstate.rightInput, innerPlan, setopstate);
    }
    // Determine whether we have matching groups on both sides (this is
    // basically like the core logic of a merge join).
    if (setopstate.rightInput.numTuples === 0n) {
      cmpresult = -1; // as though left input is lesser
    } else {
      cmpresult = setop_compare_slots(setopstate.leftInput.firstTupleSlot, setopstate.rightInput.firstTupleSlot, setopstate);
    }
    const pergroup = new SetOpStatePerGroupData();
    if (cmpresult < 0) {
      // Left group is first, and has no right matches
      pergroup.numLeft = setopstate.leftInput.numTuples;
      pergroup.numRight = 0n;
      // We'll need another left group next time
      setopstate.leftInput.needGroup = true;
    } else if (cmpresult === 0) {
      // We have matching groups
      pergroup.numLeft = setopstate.leftInput.numTuples;
      pergroup.numRight = setopstate.rightInput.numTuples;
      // We'll need to read from both sides next time
      setopstate.leftInput.needGroup = true;
      setopstate.rightInput.needGroup = true;
    } else {
      // Right group has no left matches, so we can ignore it
      setopstate.rightInput.needGroup = true;
      continue;
    }
    // Done scanning these input tuple groups.  See if we should emit any
    // copies of result tuple, and if so return the first copy.  (Note
    // that the result tuple is the same as the left input's firstTuple
    // slot.)
    set_output_count(setopstate, pergroup);
    if (setopstate.numOutput > 0n) {
      setopstate.numOutput--;
      return resultTupleSlot;
    }
  }
  // No more groups
  ExecClearTuple(resultTupleSlot);
  return null;
}

/**
 * Load next group of tuples from one child plan or the other.
 *
 * On entry, we've already read the first tuple of the next group
 * (if there is one) into input->nextTupleSlot.  This invariant
 * is maintained on exit.
 */
export function setop_load_group(input: SetOpStatePerInput, inputPlan: PlanState, setopstate: SetOpState): void {
  input.needGroup = false;
  // If we've exhausted this child plan, report an empty group
  if (input.nextTupleSlot === null || (input.nextTupleSlot.tts_flags & 2) !== 0) {
    ExecClearTuple(input.firstTupleSlot);
    input.numTuples = 0n;
    return;
  }
  // Make a local copy of the first tuple for comparisons
  ExecStoreMinimalTuple(ExecCopySlotMinimalTuple(input.nextTupleSlot), input.firstTupleSlot, true);
  // and count it
  input.numTuples = 1n;
  // Scan till we find the end-of-group
  for (;;) {
    let cmpresult: number = 0;
    // Get next input tuple, if there is one
    input.nextTupleSlot = ExecProcNode(inputPlan);
    if (input.nextTupleSlot === null || (input.nextTupleSlot.tts_flags & 2) !== 0) {
      break;
    }
    // There is; does it belong to same group as firstTuple?
    cmpresult = setop_compare_slots(input.firstTupleSlot, input.nextTupleSlot, setopstate); // else input is mis-sorted
    if (cmpresult !== 0) {
      break;
    }
    // Still in same group, so count this tuple
    input.numTuples++;
  }
}

/** Compare the tuples in the two given slots. */
export function setop_compare_slots(s1: TupleTableSlot, s2: TupleTableSlot, setopstate: SetOpState): number {
  // We'll often need to fetch all the columns, so just do it
  slot_getallattrs(s1);
  slot_getallattrs(s2);
  for (let nkey: number = 0; nkey < setopstate.numCols; nkey++) {
    const sortKey: SortSupportData = SortSupportData.at(setopstate.sortKeys, nkey);
    const attno: AttrNumber = sortKey.ssup_attno;
    const datum1: Datum = s1.tts_values[attno - 1];
    const datum2: Datum = s2.tts_values[attno - 1];
    const isNull1: boolean = s1.tts_isnull[attno - 1];
    const isNull2: boolean = s2.tts_isnull[attno - 1];
    let compare: number = 0;
    compare = ApplySortComparator(datum1, isNull1, datum2, isNull2, sortKey);
    if (compare !== 0) {
      return compare;
    }
  }
  return 0;
}

/** ExecSetOp for hashed case: phase 1, read inputs and build hash table */
export function setop_fill_hash_table(setopstate: SetOpState): void {
  let outerPlan: PlanState = null;
  let innerPlan: PlanState = null;
  const econtext: ExprContext = setopstate.ps_ExprContext;
  let have_tuples: boolean = false;
  // get state info from node
  outerPlan = setopstate.lefttree;
  innerPlan = setopstate.righttree;
  // Process each outer-plan tuple, and then fetch the next one, until we
  // exhaust the outer plan.
  for (;;) {
    let outerslot: TupleTableSlot = null;
    const hashtable: TupleHashTableData = setopstate.hashtable;
    let entry: TupleHashEntryData = null;
    let pergroup: SetOpStatePerGroupData = null;
    const isnew = [false];
    outerslot = ExecProcNode(outerPlan);
    if (outerslot === null || (outerslot.tts_flags & 2) !== 0) {
      break;
    }
    have_tuples = true;
    // Find or build hashtable entry for this tuple's group
    entry = LookupTupleHashEntry(hashtable, outerslot, isnew, null);
    if (isnew[0]) {
      entry.additional = new SetOpStatePerGroupData();
    }
    pergroup = TupleHashEntryGetAdditional(hashtable, entry);
    // If new tuple group, initialize counts to zero
    if (isnew[0]) {
      pergroup.numLeft = 0n;
      pergroup.numRight = 0n;
    }
    // Advance the counts
    pergroup.numLeft++;
    // Must reset expression context after each hashtable lookup
    MemoryContextReset(econtext.ecxt_per_tuple_memory);
  }
  // If the outer relation is empty, then we will emit nothing, and we don't
  // need to read the inner relation at all.
  if (have_tuples) {
    // Process each inner-plan tuple, and then fetch the next one, until
    // we exhaust the inner plan.
    for (;;) {
      let innerslot: TupleTableSlot = null;
      const hashtable: TupleHashTableData = setopstate.hashtable;
      let entry: TupleHashEntryData = null;
      innerslot = ExecProcNode(innerPlan);
      if (innerslot === null || (innerslot.tts_flags & 2) !== 0) {
        break;
      }
      // For tuples not seen previously, do not make hashtable entry
      entry = LookupTupleHashEntry(hashtable, innerslot, null, null);
      // Advance the counts if entry is already present
      if (entry) {
        const pergroup: SetOpStatePerGroupData = TupleHashEntryGetAdditional(hashtable, entry);
        pergroup.numRight++;
      }
      // Must reset expression context after each hashtable lookup
      MemoryContextReset(econtext.ecxt_per_tuple_memory);
    }
  }
  setopstate.table_filled = true;
  // Initialize to walk the hash table
  tuplehash_start_iterate(setopstate.hashtable.hashtab, setopstate.hashiter);
}

/** ExecSetOp for hashed case: phase 2, retrieving groups from hash table */
export function setop_retrieve_hash_table(setopstate: SetOpState): TupleTableSlot {
  let entry: TupleHashEntryData = null;
  let resultTupleSlot: TupleTableSlot = null;
  // get state info from node
  resultTupleSlot = setopstate.ps_ResultTupleSlot;
  // We loop retrieving groups until we find one we should return
  while (!setopstate.setop_done) {
    const hashtable: TupleHashTableData = setopstate.hashtable;
    let pergroup: SetOpStatePerGroupData = null;
    CHECK_FOR_INTERRUPTS();
    // Find the next entry in the hash table
    entry = tuplehash_iterate(hashtable.hashtab, setopstate.hashiter);
    if (entry === null) {
      // No more entries in hashtable, so done
      setopstate.setop_done = true;
      return null;
    }
    // See if we should emit any copies of this tuple, and if so return
    // the first copy.
    pergroup = TupleHashEntryGetAdditional(hashtable, entry);
    set_output_count(setopstate, pergroup);
    if (setopstate.numOutput > 0n) {
      setopstate.numOutput--;
      return ExecStoreMinimalTuple(TupleHashEntryGetTuple(entry), resultTupleSlot, false);
    }
  }
  // No more groups
  ExecClearTuple(resultTupleSlot);
  return null;
}

/**
 *   ExecInitSetOp
 *
 *   This initializes the setop node state structures and
 *   the node's subplan.
 */
export function ExecInitSetOp(node: SetOp, estate: EState, eflags: number): SetOpState {
  let setopstate: SetOpState = null;
  // check for unsupported flags
  // create state structure
  setopstate = makeNode(SetOpState, T_SetOpState);
  setopstate.plan = node;
  setopstate.state = estate;
  setopstate.ExecProcNode = ExecSetOp;
  setopstate.setop_done = false;
  setopstate.numOutput = 0n;
  setopstate.numCols = node.numCols;
  setopstate.need_init = true;
  // create expression context
  ExecAssignExprContext(estate, setopstate);
  // If hashing, we also need a longer-lived context to store the hash
  // table.  The table can't just be kept in the per-query context because
  // we want to be able to throw it away in ExecReScanSetOp.  We can use a
  // BumpContext to save storage, because we will have no need to delete
  // individual table entries.
  if (node.strategy === SETOP_HASHED) {
    setopstate.tuplesContext = BumpContextCreate(CurrentMemoryContext, $("SetOp hashed tuples"), 0, 8192, 8388608);
  }
  // initialize child nodes
  //
  // If we are hashing then the child plans do not need to handle REWIND
  // efficiently; see ExecReScanSetOp.
  if (node.strategy === SETOP_HASHED) {
    eflags &= ~EXEC_FLAG_REWIND;
  }
  setopstate.lefttree = ExecInitNode(node.lefttree, estate, eflags);
  setopstate.righttree = ExecInitNode(node.righttree, estate, eflags);
  // Initialize locally-allocated slots.  In hashed mode, we just need a
  // result slot.  In sorted mode, we need one first-tuple-of-group slot for
  // each input; we use the result slot for the left input's slot and create
  // another for the right input.  (Note: the nextTupleSlot slots are not
  // ours, but just point to the last slot returned by the input plan node.)
  ExecInitResultTupleSlotTL(setopstate, TTSOpsMinimalTuple);
  if (node.strategy !== SETOP_HASHED) {
    setopstate.leftInput.firstTupleSlot = setopstate.ps_ResultTupleSlot;
    setopstate.rightInput.firstTupleSlot = ExecInitExtraTupleSlot(estate, setopstate.ps_ResultTupleDesc, TTSOpsMinimalTuple);
  }
  // Setop nodes do no projections.
  setopstate.ps_ProjInfo = null;
  // Precompute fmgr lookup data for inner loop.  We need equality and
  // hashing functions to do it by hashing, while for sorting we need
  // SortSupport data.
  if (node.strategy === SETOP_HASHED) {
    execTuplesHashPrepare(node.numCols, node.cmpOperators, setopstate.eqfuncoids$, setopstate.hashfunctions$);
  } else {
    const nkeys: number = node.numCols;
    setopstate.sortKeys = allocObjs(SortSupportData, nkeys);
    for (let i: number = 0; i < nkeys; i++) {
      const sortKey: SortSupportData = SortSupportData.at(setopstate.sortKeys, i);
      sortKey.ssup_cxt = CurrentMemoryContext;
      sortKey.ssup_collation = node.cmpCollations[i];
      sortKey.ssup_nulls_first = node.cmpNullsFirst[i];
      sortKey.ssup_attno = node.cmpColIdx[i];
      // abbreviated key conversion is not useful here
      sortKey.abbreviate = false;
      PrepareSortSupportFromOrderingOp(node.cmpOperators[i], sortKey);
    }
  }
  // Create a hash table if needed
  if (node.strategy === SETOP_HASHED) {
    build_hash_table(setopstate);
    setopstate.table_filled = false;
  }
  return setopstate;
}

/**
 *   ExecEndSetOp
 *
 *   This shuts down the subplans and frees resources allocated
 *   to this node.
 */
export function ExecEndSetOp(node: SetOpState): void {
  // free subsidiary stuff including hashtable data
  if (node.tuplesContext) {
    MemoryContextDelete(node.tuplesContext);
  }
  ExecEndNode(node.lefttree);
  ExecEndNode(node.righttree);
}

export function ExecReScanSetOp(node: SetOpState): void {
  const outerPlan: PlanState = node.lefttree;
  const innerPlan: PlanState = node.righttree;
  ExecClearTuple(node.ps_ResultTupleSlot);
  node.setop_done = false;
  node.numOutput = 0n;
  if ((node.plan as any as SetOp).strategy === SETOP_HASHED) {
    // In the hashed case, if we haven't yet built the hash table then we
    // can just return; nothing done yet, so nothing to undo. If subnode's
    // chgParam is not NULL then it will be re-scanned by ExecProcNode,
    // else no reason to re-scan it at all.
    if (!node.table_filled) {
      return;
    }
    // If we do have the hash table and the subplans do not have any
    // parameter changes, then we can just rescan the existing hash table;
    // no need to build it again.
    if (outerPlan.chgParam === null && innerPlan.chgParam === null) {
      tuplehash_start_iterate(node.hashtable.hashtab, node.hashiter);
      return;
    }
    // Else, we must rebuild the hashtable
    ResetTupleHashTable(node.hashtable);
    node.table_filled = false;
  } else {
    // Need to re-read first input from each side
    node.need_init = true;
  }
  // if chgParam of subnode is not null then plan will be re-scanned by
  // first ExecProcNode.
  if (outerPlan.chgParam === null) {
    ExecReScan(outerPlan);
  }
  if (innerPlan.chgParam === null) {
    ExecReScan(innerPlan);
  }
}
