// tstoreReceiver.c
//   An implementation of DestReceiver that stores the result tuples in
//   a Tuplestore.
//
// Optionally, we can force detoasting (but not decompression) of out-of-line
// toasted values.  This is to support cursors WITH HOLD, which must retain
// data even if the underlying table is dropped.
//
// Also optionally, we can apply a tuple conversion map before storing.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/executor/tstoreReceiver.c
import { detoast_external_attr } from '../access/common/detoast.ts';
import { convert_tuples_by_position, execute_attr_map_slot, free_conversion_map } from '../access/common/tupconvert.ts';
import { ExecDropSingleTupleTableSlot, MakeSingleTupleTableSlot, TTSOpsVirtual } from './execTuples.ts';
import { tuplestore_puttupleslot, tuplestore_putvalues } from '../utils/sort/tuplestore.ts';
import { TupleDescCompactAttr } from '../../include/access/tupdesc.inline.ts';
import { slot_getallattrs } from '../../include/executor/tuptable.inline.ts';
import { DestReceiver, DestTuplestore } from '../../include/tcop/dest.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { Arr, Datum, Layout, Ptr, bare, elemAt, newArray, sizeof } from '../../runtime/c.ts';
import { DatumGetPointer, VARATT_IS_EXTERNAL } from '../../runtime/datum.ts';
import { pfree } from '../../runtime/memory.ts';
import type { Tuplestorestate } from '../utils/sort/tuplestore.ts';
import type { TupleConversionMap } from '../../include/access/tupconvert.ts';
import type { CompactAttribute, TupleDescData } from '../../include/access/tupdesc.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';

export class TStoreState extends bare(DestReceiver) {
  /** where to put the data */
  tstore: Tuplestorestate = null;
  /** context containing tstore */
  cxt: MemoryContextData = null;
  /** were we told to detoast? */
  detoast: boolean = false;
  /** target tupdesc, or NULL if none */
  target_tupdesc: TupleDescData = null;
  /** tupdesc mapping failure message */
  map_failure_msg: Ptr = null;
  /** values array for result tuple */
  outvalues: Arr<Datum> = null;
  /** temp values to be pfree'd */
  tofree: Arr<Datum> = null;
  /** conversion map, if needed */
  tupmap: TupleConversionMap = null;
  /** slot for mapped tuples */
  mapslot: TupleTableSlot = null;
  constructor() { super(); this.receiveSlot = null; this.rStartup = null; this.rShutdown = null; this.rDestroy = null; this.mydest = 0; }
  $copy(s: any): void { super.$copy(s); this.tstore = s.tstore; this.cxt = s.cxt; this.detoast = s.detoast; this.target_tupdesc = s.target_tupdesc; this.map_failure_msg = s.map_failure_msg; this.outvalues = s.outvalues; this.tofree = s.tofree; this.tupmap = s.tupmap; this.mapslot = s.mapslot; }
  $clear(): void { super.$clear(); this.tstore = null; this.cxt = null; this.detoast = false; this.target_tupdesc = null; this.map_failure_msg = null; this.outvalues = null; this.tofree = null; this.tupmap = null; this.mapslot = null; }
  static at(p: TStoreState, i: number): TStoreState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["tstore", 40, "ptr", 0], ["cxt", 48, "ptr", 0], ["detoast", 56, "bool", 0], ["target_tupdesc", 64, "ptr", 0], ["map_failure_msg", 72, "ptr", 0], ["outvalues", 80, "ptr", 0], ["tofree", 88, "ptr", 0], ["tupmap", 96, "ptr", 0], ["mapslot", 104, "ptr", 0]];
}

// parameters:

// where to put the data

// context containing tstore

// were we told to detoast?

// target tupdesc, or NULL if none

// tupdesc mapping failure message

// workspace:

// values array for result tuple

// temp values to be pfree'd

// conversion map, if needed

// slot for mapped tuples

/** Prepare to receive tuples from executor. */
export function tstoreStartupReceiver(self: DestReceiver, operation: number, typeinfo: TupleDescData): void {
  const myState: TStoreState = self as any as TStoreState;
  let needtoast: boolean = false;
  const natts: number = typeinfo.natts;
  let i: number = 0;
  // Check if any columns require detoast work
  if (myState.detoast) {
    for (i = 0; i < natts; i++) {
      const attr: CompactAttribute = TupleDescCompactAttr(typeinfo, i);
      if (attr.attisdropped) {
        continue;
      }
      if (attr.attlen === -1) {
        needtoast = true;
        break;
      }
    }
  }
  // Check if tuple conversion is needed
  if (myState.target_tupdesc) {
    myState.tupmap = convert_tuples_by_position(typeinfo, myState.target_tupdesc, myState.map_failure_msg);
  } else {
    myState.tupmap = null;
  }
  // Set up appropriate callback
  if (needtoast) {
    myState.receiveSlot = tstoreReceiveSlot_detoast;
    // Create workspace
    myState.outvalues = newArray<Datum>(natts, 0);
    myState.tofree = newArray<Datum>(natts, 0);
    myState.mapslot = null;
  } else if (myState.tupmap) {
    myState.receiveSlot = tstoreReceiveSlot_tupmap;
    myState.outvalues = null;
    myState.tofree = null;
    myState.mapslot = MakeSingleTupleTableSlot(myState.target_tupdesc, TTSOpsVirtual);
  } else {
    myState.receiveSlot = tstoreReceiveSlot_notoast;
    myState.outvalues = null;
    myState.tofree = null;
    myState.mapslot = null;
  }
}

/**
 * Receive a tuple from the executor and store it in the tuplestore.
 * This is for the easy case where we don't have to detoast nor map anything.
 */
export function tstoreReceiveSlot_notoast(slot: TupleTableSlot, self: DestReceiver): boolean {
  const myState: TStoreState = self as any as TStoreState;
  tuplestore_puttupleslot(myState.tstore, slot);
  return true;
}

/**
 * Receive a tuple from the executor and store it in the tuplestore.
 * This is for the case where we have to detoast any toasted values.
 */
export function tstoreReceiveSlot_detoast(slot: TupleTableSlot, self: DestReceiver): boolean {
  const myState: TStoreState = self as any as TStoreState;
  const typeinfo: TupleDescData = slot.tts_tupleDescriptor;
  const natts: number = typeinfo.natts;
  let nfree: number = 0;
  let i: number = 0;
  let oldcxt: MemoryContextData = null;
  // Make sure the tuple is fully deconstructed
  slot_getallattrs(slot);
  // Fetch back any out-of-line datums.  We build the new datums array in
  // myState->outvalues[] (but we can re-use the slot's isnull array). Also,
  // remember the fetched values to free afterwards.
  nfree = 0;
  for (i = 0; i < natts; i++) {
    let val: Datum = slot.tts_values[i];
    const attr: CompactAttribute = TupleDescCompactAttr(typeinfo, i);
    if (!attr.attisdropped && attr.attlen === -1 && !slot.tts_isnull[i]) {
      if (VARATT_IS_EXTERNAL(DatumGetPointer(val))) {
        val = detoast_external_attr(DatumGetPointer(val)) ?? 0;
        myState.tofree[nfree++] = val;
      }
    }
    myState.outvalues[i] = val;
  }
  // Push the modified tuple into the tuplestore.
  oldcxt = MemoryContextSwitchTo(myState.cxt);
  tuplestore_putvalues(myState.tstore, typeinfo, myState.outvalues, slot.tts_isnull);
  MemoryContextSwitchTo(oldcxt);
  // And release any temporary detoasted values
  for (i = 0; i < nfree; i++) {
    pfree(DatumGetPointer(myState.tofree[i]));
  }
  return true;
}

/**
 * Receive a tuple from the executor and store it in the tuplestore.
 * This is for the case where we must apply a tuple conversion map.
 */
export function tstoreReceiveSlot_tupmap(slot: TupleTableSlot, self: DestReceiver): boolean {
  const myState: TStoreState = self as any as TStoreState;
  execute_attr_map_slot(myState.tupmap.attrMap, slot, myState.mapslot);
  tuplestore_puttupleslot(myState.tstore, myState.mapslot);
  return true;
}

/** Clean up at end of an executor run */
export function tstoreShutdownReceiver(self: DestReceiver): void {
  const myState: TStoreState = self as any as TStoreState;
  // Release workspace if any
  if (myState.outvalues) {
    pfree(myState.outvalues);
  }
  myState.outvalues = null;
  if (myState.tofree) {
    pfree(myState.tofree);
  }
  myState.tofree = null;
  if (myState.tupmap) {
    free_conversion_map(myState.tupmap);
  }
  myState.tupmap = null;
  if (myState.mapslot) {
    ExecDropSingleTupleTableSlot(myState.mapslot);
  }
  myState.mapslot = null;
}

/** Destroy receiver when done with it */
export function tstoreDestroyReceiver(self: DestReceiver): void {
  pfree(self);
}

/** Initially create a DestReceiver object. */
export function CreateTuplestoreDestReceiver(): DestReceiver {
  const self: TStoreState = new TStoreState();
  self.receiveSlot = tstoreReceiveSlot_notoast; // might change
  self.rStartup = tstoreStartupReceiver;
  self.rShutdown = tstoreShutdownReceiver;
  self.rDestroy = tstoreDestroyReceiver;
  self.mydest = DestTuplestore;
  // private fields will be set by SetTuplestoreDestReceiverParams
  return self;
}

/**
 * Set parameters for a TuplestoreDestReceiver
 *
 * tStore: where to store the tuples
 * tContext: memory context containing tStore
 * detoast: forcibly detoast contained data?
 * target_tupdesc: if not NULL, forcibly convert tuples to this rowtype
 * map_failure_msg: error message to use if mapping to target_tupdesc fails
 *
 * We don't currently support both detoast and target_tupdesc at the same
 * time, just because no existing caller needs that combination.
 */
export function SetTuplestoreDestReceiverParams(self: DestReceiver, tStore: Tuplestorestate, tContext: MemoryContextData, detoast: boolean, target_tupdesc: TupleDescData, map_failure_msg: Ptr): void {
  const myState: TStoreState = self as any as TStoreState;
  myState.tstore = tStore;
  myState.cxt = tContext;
  myState.detoast = detoast;
  myState.target_tupdesc = target_tupdesc;
  myState.map_failure_msg = map_failure_msg;
}
