// pgrepack.c
//   Logical Replication output plugin for REPACK command
//
// Copyright (c) 2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//     src/backend/replication/pgrepack/pgrepack.c
import { detoast_external_attr } from '../../access/common/detoast.ts';
import { AmRepackWorker } from '../../commands/repack_worker.ts';
import { ExecStoreHeapTuple, MakeSingleTupleTableSlot, TTSOpsHeapTuple } from '../../executor/execTuples.ts';
import { lappend } from '../../nodes/list.ts';
import { BufFileWrite } from '../../storage/file/buffile.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { CurrentResourceOwner, set_CurrentResourceOwner } from '../../utils/resowner/resowner.ts';
import { HeapTupleHasExternal } from '../../../include/access/htup_details.inline.ts';
import { TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { CHANGE_DELETE, CHANGE_INSERT, CHANGE_UPDATE_NEW, CHANGE_UPDATE_OLD, RepackDecodingState } from '../../../include/commands/repack_internal.ts';
import { ExecClearTuple, slot_attisnull, slot_getsomeattrs } from '../../../include/executor/tuptable.inline.ts';
import { Pg_magic_struct } from '../../../include/fmgr.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length } from '../../../include/nodes/pg_list.inline.ts';
import { OUTPUT_PLUGIN_BINARY_OUTPUT } from '../../../include/replication/output_plugin.ts';
import { REORDER_BUFFER_CHANGE_DELETE, REORDER_BUFFER_CHANGE_INSERT, REORDER_BUFFER_CHANGE_UPDATE } from '../../../include/replication/reorderbuffer.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Ptr, byteBox, charArray, intPtr, scalarBox, struct, typed } from '../../../runtime/c.ts';
import { DatumGetPointer, VARATT_IS_EXTERNAL, VARATT_IS_EXTERNAL_INDIRECT, VARSIZE_ANY } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import type { BufFile } from '../../storage/file/buffile.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { CompactAttribute, TupleDescData } from '../../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { ConcurrentChangeKind } from '../../../include/commands/repack_internal.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { LogicalDecodingContext } from '../../../include/replication/logical.ts';
import type { OutputPluginCallbacks, OutputPluginOptions } from '../../../include/replication/output_plugin.ts';
import type { ReorderBufferChange, ReorderBufferTXN } from '../../../include/replication/reorderbuffer.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';

/** For error reports. */
const $c = 'pgrepack.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("pgrepack"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

export function _PG_output_plugin_init(cb: OutputPluginCallbacks): void {
  cb.startup_cb = repack_startup;
  cb.begin_cb = repack_begin_txn;
  cb.change_cb = repack_process_change;
  cb.commit_cb = repack_commit_txn;
  cb.shutdown_cb = repack_shutdown;
}

/** initialize this plugin */
export function repack_startup(ctx: LogicalDecodingContext, opt: OutputPluginOptions, is_init: boolean): void {
  let dstate: RepackDecodingState = null;
  if (!AmRepackWorker()) {
    // StartupDecodingContext() should have caught this case already
    throw elog(22, $c, 59, 'repack_startup')("unexpected pgrepack startup outside of repack worker");
  }
  // Initial setup of our private state
  dstate = new RepackDecodingState();
  dstate.change_cxt = AllocSetContextCreateInternal(ctx.context, $("REPACK - change"), 0, 8192, 8388608);
  // repack_setup_logical_decoding fills in the rest
  ctx.output_writer_private = dstate;
  // Probably unnecessary, as we don't use the SQL interface ...
  opt.output_type = OUTPUT_PLUGIN_BINARY_OUTPUT;
  if (ctx.output_plugin_options !== null) {
    throw ereport(21, $c, 76, 'repack_startup')(errcode(50856066), errmsg("this plugin does not expect any options"));
  }
}

export function repack_shutdown(ctx: LogicalDecodingContext): void {

}

// As we don't release the slot during processing of particular table, there's
// no room for SQL interface, even for debugging purposes. Therefore we need
// neither OutputPluginPrepareWrite() nor OutputPluginWrite() in the plugin
// callbacks. (Although we might want to write custom callbacks, this API
// seems to be unnecessarily generic for our purposes.)

/** BEGIN callback */
export function repack_begin_txn(ctx: LogicalDecodingContext, txn: ReorderBufferTXN): void {

}

/** COMMIT callback */
export function repack_commit_txn(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, commit_lsn: XLogRecPtr): void {

}

/** Callback for individual changed tuples */
export function repack_process_change(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, relation: RelationData, change: ReorderBufferChange): void {
  const private_: RepackDecodingState = ctx.output_writer_private;
  // Changes of other relation should not have been decoded.
  // Decode entry depending on its type
  switch (change.action) {
    case REORDER_BUFFER_CHANGE_INSERT:
      {
        let newtuple: HeapTupleData = null;
        newtuple = change.data.tp.newtuple;
        // Identity checks in the main function should have made this
        // impossible.
        if (newtuple === null) {
          throw elog(21, $c, 135, 'repack_process_change')("incomplete insert info");
        }
        repack_store_change(ctx, relation, CHANGE_INSERT, newtuple);
      }
      break;
    case REORDER_BUFFER_CHANGE_UPDATE:
      {
        let oldtuple: HeapTupleData = null;
        let newtuple: HeapTupleData = null;
        oldtuple = change.data.tp.oldtuple;
        newtuple = change.data.tp.newtuple;
        if (newtuple === null) {
          throw elog(21, $c, 149, 'repack_process_change')("incomplete update info");
        }
        if (oldtuple !== null) {
          repack_store_change(ctx, relation, CHANGE_UPDATE_OLD, oldtuple);
        }
        repack_store_change(ctx, relation, CHANGE_UPDATE_NEW, newtuple);
      }
      break;
    case REORDER_BUFFER_CHANGE_DELETE:
      {
        let oldtuple: HeapTupleData = null;
        oldtuple = change.data.tp.oldtuple;
        if (oldtuple === null) {
          throw elog(21, $c, 164, 'repack_process_change')("incomplete delete info");
        }
        repack_store_change(ctx, relation, CHANGE_DELETE, oldtuple);
      }
      break;
    default:
      // Should not come here. This includes TRUNCATE of the table being
      // processed. heap_decode() cannot check the file locator easily,
      // but we assume that TRUNCATE uses AccessExclusiveLock on the
      // table so it should not occur during REPACK (CONCURRENTLY).
      break;
  }
}

/**
 * Write the given tuple, with the given change kind, to the repack spill
 * file.  Later, the repack steering process can read these and replay
 * the operations on the new copy of the table.
 *
 * For each change affecting the table being repacked, we store enough
 * information about each tuple in it, so that it can be replayed in the
 * new copy of the table.
 */
export function repack_store_change(ctx: LogicalDecodingContext, relation: RelationData, kind_in: ConcurrentChangeKind, tuple: HeapTupleData): void {
  const kind = byteBox(kind_in);
  let dstate: RepackDecodingState = null;
  let oldcxt: MemoryContextData = null;
  let file: BufFile = null;
  let attrs_ext: List = null;
  const natt_ext = scalarBox("i32", 0);
  dstate = ctx.output_writer_private;
  file = dstate.file;
  // Store the change kind.
  BufFileWrite(file, kind, 1);
  // Use a frequently-reset context to avoid dealing with leaks manually
  oldcxt = MemoryContextSwitchTo(dstate.change_cxt);
  // If the tuple contains "external indirect" attributes, we need to write
  // the contents to the file because we have no control over that memory.
  if (HeapTupleHasExternal(tuple)) {
    const desc: TupleDescData = relation.rd_att;
    let slot: TupleTableSlot = null;
    // Initialize the slot, if not done already
    if (dstate.slot === null) {
      let saveResourceOwner: ResourceOwnerData = null;
      MemoryContextSwitchTo(dstate.worker_cxt);
      saveResourceOwner = CurrentResourceOwner;
      set_CurrentResourceOwner(dstate.worker_resowner);
      dstate.slot = MakeSingleTupleTableSlot(desc, TTSOpsHeapTuple);
      MemoryContextSwitchTo(dstate.change_cxt);
      set_CurrentResourceOwner(saveResourceOwner);
    }
    slot = dstate.slot;
    ExecStoreHeapTuple(tuple, slot, false);
    // Loop over all attributes, and find out which ones we need to spill
    // separately, to wit: each one that's a non-null varlena and stored
    // out of line.
    for (let i: number = 0; i < desc.natts; i++) {
      const attr: CompactAttribute = TupleDescCompactAttr(desc, i);
      let varlen: Ptr = null;
      if (attr.attisdropped || attr.attlen !== -1 || slot_attisnull(slot, i + 1)) {
        continue;
      }
      slot_getsomeattrs(slot, i + 1);
      // This is a non-null varlena datum, but we only care if it's
      // out-of-line
      varlen = DatumGetPointer(slot.tts_values[i]);
      if (!VARATT_IS_EXTERNAL(varlen)) {
        continue;
      }
      // We spill any indirect-external attributes separately from the
      // heap tuple.  Anything else is written as is.
      if (VARATT_IS_EXTERNAL_INDIRECT(varlen)) {
        attrs_ext = lappend(attrs_ext, varlen);
      } else {
        // Logical decoding should not produce "external expanded"
        // attributes (those actually should never appear on disk), so
        // only TOASTed attribute can be seen here.
        //
        // We get here if the table has external values but only
        // in-line values are being updated now.
      }
    }
    ExecClearTuple(slot);
  }
  // First, write the original heap tuple, prefixed by its length.  Note
  // that the external-toast tag for each toasted attribute will be present
  // in what we write, so that we know where to restore each one later.
  BufFileWrite(file, typed(tuple.t_len$, "u32"), 4);
  BufFileWrite(file, tuple.t_data, tuple.t_len);
  // Then, write the number of external attributes we found.
  natt_ext[0] = list_length(attrs_ext);
  BufFileWrite(file, typed(natt_ext, "i32"), 4);
  // Finally, the attributes themselves, if any
  {
    let attr_val: Ptr = null;
    let attr_val__outerloop: Ptr = intPtr(1);
    for (; attr_val__outerloop; attr_val__outerloop = null) {
      for (let attr_val__state = { l: attrs_ext, i: 0 } as ForEachState; attr_val__state.l !== null && attr_val__state.i < attr_val__state.l.length && (attr_val = ListCell.at(attr_val__state.l.elements, attr_val__state.i).ptr_value, true); attr_val__state.i++) {
        attr_val = detoast_external_attr(attr_val);
        BufFileWrite(file, attr_val, VARSIZE_ANY(attr_val));
        // These attributes could be large, so free them right away
        pfree(attr_val);
      }
    }
  }
  // Cleanup.
  MemoryContextSwitchTo(oldcxt);
  MemoryContextReset(dstate.change_cxt);
}
