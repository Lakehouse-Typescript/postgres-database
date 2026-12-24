// mcxtfuncs.c
//   Functions to show backend memory context.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/mcxtfuncs.c
import { lappend, lcons_int, list_free, list_make1_impl } from '../../nodes/list.ts';
import { BackendPidGetProc } from '../../storage/ipc/procarray.ts';
import { SendProcSignal } from '../../storage/ipc/procsignal.ts';
import { AuxiliaryPidGetProc, ProcGlobal } from '../../storage/lmgr/proc.ts';
import { construct_array_builtin } from './arrayfuncs.ts';
import { cstring_to_text } from './varlena.ts';
import { errmsg } from '../error/elog.ts';
import { InitMaterializedSRF } from '../fmgr/funcapi.ts';
import { pg_mbcliplen } from '../mb/mbutils.ts';
import { CurrentMemoryContext, TopMemoryContext } from '../mmgr/mcxt.ts';
import { tuplestore_putvalues } from '../sort/tuplestore.ts';
import { INT4OID } from '../../../include/catalog/pg_type_d.ts';
import { MemoryContextCounters } from '../../../include/nodes/memnodes.ts';
import { T_AllocSetContext, T_BumpContext, T_GenerationContext, T_List, T_SlabContext } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell } from '../../../include/nodes/pg_list.inline.ts';
import { PROCSIG_LOG_MEMORY_CONTEXT } from '../../../include/storage/procsignal.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND } from '../../../include/utils/hsearch.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, elemAt, fillAs, intPtr, memcpy, newArray, newBytes } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt32, Int32GetDatum, Int64GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_destroy, hash_search } from '../../../runtime/hash.ts';
import { strcmp, strlen } from '../../../runtime/libc.ts';
import type { Tuplestorestate } from '../sort/tuplestore.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { PGPROC } from '../../../include/storage/proc.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';
import type { ArrayType } from '../../../include/utils/array.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const MEMORY_CONTEXT_IDENT_DISPLAY_SIZE = 1024;

/**
 * MemoryContextId
 *   Used for storage of transient identifiers for
 *   pg_get_backend_memory_contexts.
 */
export class MemoryContextId extends Struct {
  context: MemoryContextData = null;
  context_id: number = 0;
  $copy(s: any): void { this.context = s.context; this.context_id = s.context_id; }
  $clear(): void { this.context = null; this.context_id = 0; }
  static at(p: MemoryContextId, i: number): MemoryContextId { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["context", 0, "ptr", 0], ["context_id", 8, "i32", 0]];
}

/** For error reports. */
const $c = 'mcxtfuncs.c';

// The max bytes for showing identifiers of MemoryContext.

// MemoryContextId
//   Used for storage of transient identifiers for
//   pg_get_backend_memory_contexts.

/**
 * int_list_to_array
 *   Convert an IntList to an array of INT4OIDs.
 */
export function int_list_to_array(list: List): Datum {
  let datum_array: Arr<Datum> = null;
  let length: number = 0;
  let result_array: ArrayType = null;
  length = list_length(list);
  datum_array = newArray<Datum>(length, 0);
  {
    let i: number = 0;
    let i__outerloop: number = 1;
    for (; i__outerloop; i__outerloop = 0) {
      for (let i__state = { l: list, i: 0 } as ForEachState; i__state.l !== null && i__state.i < i__state.l.length && (i = ListCell.at(i__state.l.elements, i__state.i).int_value, true); i__state.i++) {
        datum_array[i__state.i] = Int32GetDatum(i);
      }
    }
  }
  result_array = construct_array_builtin(datum_array, length, INT4OID);
  return result_array ?? 0;
}

/**
 * PutMemoryContextsStatsTupleStore
 *   Add details for the given MemoryContext to 'tupstore'.
 */
export function PutMemoryContextsStatsTupleStore(tupstore: Tuplestorestate, tupdesc: TupleDescData, context: MemoryContextData, context_id_lookup: HTAB): void {
  let path: List = null;
  let name: Ptr = null;
  let ident: Ptr = null;
  let type: Ptr = null;
  // Figure out the transient context_id of this context and each of its
  // ancestors.
  for (let cur = [context]; cur[0] !== null; cur[0] = cur[0].parent) {
    let entry: MemoryContextId = null;
    const found = [false];
    entry = hash_search(context_id_lookup, cur, HASH_FIND, found);
    if (!found[0]) {
      throw elog(21, $c, 101, 'PutMemoryContextsStatsTupleStore')("hash table corrupted");
    }
    path = lcons_int(entry.context_id, path);
  }
  const stat = new MemoryContextCounters();
  // Examine the context itself
  context.methods.stats(context, null, null, stat, true);
  const values = newArray<Datum>(10, 0);
  fillAs(values, "datum", 0, 80);
  const nulls = newArray(10, false);
  fillAs(nulls, "bool", 0, 10);
  name = context.name;
  ident = context.ident;
  // To be consistent with logging output, we label dynahash contexts with
  // just the hash table name as with MemoryContextStatsPrint().
  if (ident !== null && strcmp(name, $("dynahash")) === 0) {
    name = ident;
    ident = null;
  }
  if (name) {
    values[0] = cstring_to_text(name) ?? 0;
  } else {
    nulls[0] = true;
  }
  if (ident) {
    let idlen: number = strlen(ident) | 0;
    // Some identifiers such as SQL query string can be very long,
    // truncate oversize identifiers.
    if (idlen >= MEMORY_CONTEXT_IDENT_DISPLAY_SIZE) {
      idlen = pg_mbcliplen(ident, idlen, MEMORY_CONTEXT_IDENT_DISPLAY_SIZE - 1);
    }
    const clipped_ident = newBytes(1024);
    memcpy(clipped_ident, ident, idlen);
    clipped_ident.$m.i8[clipped_ident.$o + idlen] = 0 /* \x0 */;
    values[1] = cstring_to_text(clipped_ident) ?? 0;
  } else {
    nulls[1] = true;
  }
  switch (context.type) {
    case T_AllocSetContext:
      type = $("AllocSet");
      break;
    case T_GenerationContext:
      type = $("Generation");
      break;
    case T_SlabContext:
      type = $("Slab");
      break;
    case T_BumpContext:
      type = $("Bump");
      break;
    default:
      type = $("???");
      break;
  }
  values[2] = cstring_to_text(type) ?? 0;
  values[3] = Int32GetDatum(list_length(path)); // level
  values[4] = int_list_to_array(path);
  values[5] = Int64GetDatum(BigInt(stat.totalspace));
  values[6] = Int64GetDatum(BigInt(stat.nblocks));
  values[7] = Int64GetDatum(BigInt(stat.freespace));
  values[8] = Int64GetDatum(BigInt(stat.freechunks));
  values[9] = Int64GetDatum(BigInt(stat.totalspace - stat.freespace));
  tuplestore_putvalues(tupstore, tupdesc, values, nulls);
  list_free(path);
}

/**
 * pg_get_backend_memory_contexts
 *   SQL SRF showing backend memory context.
 */
export function pg_get_backend_memory_contexts(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let context_id: number = 0;
  let contexts: List = null;
  let context_id_lookup: HTAB = null;
  const ctl = new HASHCTL();
  ctl.keysize = 8;
  ctl.entrysize = MemoryContextId.$size, ctl.$entry = MemoryContextId;
  ctl.hcxt = CurrentMemoryContext;
  context_id_lookup = hash_create($("pg_get_backend_memory_contexts"), 256n, ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  InitMaterializedSRF(fcinfo, 0);
  // Here we use a non-recursive algorithm to visit all MemoryContexts
  // starting with TopMemoryContext.  The reason we avoid using a recursive
  // algorithm is because we want to assign the context_id breadth-first.
  // I.e. all contexts at level 1 are assigned IDs before contexts at level
  // 2.  Because contexts closer to TopMemoryContext are less likely to
  // change, this makes the assigned context_id more stable.  Otherwise, if
  // the first child of TopMemoryContext obtained an additional grandchild,
  // the context_id for the second child of TopMemoryContext would change.
  contexts = list_make1_impl(T_List, list_make_ptr_cell(TopMemoryContext));
  // TopMemoryContext will always have a context_id of 1
  context_id = 1;
  {
    const cur = [null] as Arr<MemoryContextData>;
    let cur__outerloop: MemoryContextData = intPtr(1);
    for (; cur__outerloop; cur__outerloop = null) {
      for (let cur__state = { l: contexts, i: 0 } as ForEachState; cur__state.l !== null && cur__state.i < cur__state.l.length && (cur[0] = ListCell.at(cur__state.l.elements, cur__state.i).ptr_value, true); cur__state.i++) {
        let entry: MemoryContextId = null;
        const found = [false];
        // Record the context_id that we've assigned to each MemoryContext.
        // PutMemoryContextsStatsTupleStore needs this to populate the "path"
        // column with the parent context_ids.
        entry = hash_search(context_id_lookup, cur, HASH_ENTER, found);
        entry.context_id = context_id++;
        PutMemoryContextsStatsTupleStore(rsinfo.setResult, rsinfo.setDesc, cur[0], context_id_lookup);
        // Append all children onto the contexts list so they're processed by
        // subsequent iterations.
        for (let c: MemoryContextData = cur[0].firstchild; c !== null; c = c.nextchild) {
          contexts = lappend(contexts, c);
        }
      }
    }
  }
  hash_destroy(context_id_lookup);
  return 0;
}

/**
 * pg_log_backend_memory_contexts
 *   Signal a backend or an auxiliary process to log its memory contexts.
 *
 * By default, only superusers are allowed to signal to log the memory
 * contexts because allowing any users to issue this request at an unbounded
 * rate would cause lots of log messages and which can lead to denial of
 * service. Additional roles can be permitted with GRANT.
 *
 * On receipt of this signal, a backend or an auxiliary process sets the flag
 * in the signal handler, which causes the next CHECK_FOR_INTERRUPTS()
 * or process-specific interrupt handler to log the memory contexts.
 */
export function pg_log_backend_memory_contexts(fcinfo: FunctionCallInfoBaseData): Datum {
  const pid: number = DatumGetInt32(fcinfo.args[0].value);
  let proc: PGPROC = null;
  let procNumber: ProcNumber = -1;
  // See if the process with given pid is a backend or an auxiliary process.
  proc = BackendPidGetProc(pid);
  if (proc === null) {
    proc = AuxiliaryPidGetProc(pid);
  }
  // BackendPidGetProc() and AuxiliaryPidGetProc() return NULL if the pid
  // isn't valid; but by the time we reach kill(), a process for which we
  // get a valid proc here might have terminated on its own.  There's no way
  // to acquire a lock on an arbitrary process to prevent that. But since
  // this mechanism is usually used to debug a backend or an auxiliary
  // process running and consuming lots of memory, that it might end on its
  // own first and its memory contexts are not logged is not a problem.
  if (proc === null) {
    // This is just a warning so a loop-through-resultset will not abort
    // if one backend terminated on its own during the run.
    ereport(19, $c, 295, 'pg_log_backend_memory_contexts')?.(errmsg("PID %d is not a PostgreSQL server process", pid));
    return BoolGetDatum(false);
  }
  procNumber = (proc.$o - ProcGlobal.allProcs.$o) / 896 | 0;
  if (SendProcSignal(pid, PROCSIG_LOG_MEMORY_CONTEXT, procNumber) < 0) {
    // Again, just a warning to allow loops
    ereport(19, $c, 304, 'pg_log_backend_memory_contexts')?.(errmsg("could not send signal to process %d: %m", pid));
    return BoolGetDatum(false);
  }
  return BoolGetDatum(true);
}
