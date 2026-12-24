// Sequential scans. Most rows are on the same page as the one before them, so
// they are found, stored in the slot and tested in one loop. Everything else,
// such as the first row of a page or a scan backwards, takes the way C goes.
import { CHECK_FOR_INTERRUPTS } from './process.ts';
import { SeqNext } from '../backend/executor/nodeSeqscan.ts';
import { CurrentMemoryContext, MemoryContextReset, set_CurrentMemoryContext } from '../backend/utils/mmgr/mcxt.ts';
import { HeapTupleHeaderData } from '../include/access/htup_details.ts';
import type { HeapScanDescData } from '../include/access/heapam.ts';
import { ExecProject, ExecQual } from '../include/executor/executor.inline.ts';
import { TTS_FLAG_EMPTY, TTS_FLAG_SHOULDFREE, type BufferHeapTupleTableSlot, type TupleTableSlot } from '../include/executor/tuptable.ts';
import { ExecClearTuple } from '../include/executor/tuptable.inline.ts';
import type { ExprContext, ExprState, ProjectionInfo, SeqScanState } from '../include/nodes/execnodes.ts';

/** Where the line pointers of a page start, and where a tuple's offset number is in its address. */
const LINES = 24, OFFSET_NUMBER = 4;
/** Where the count of the rows returned is in PgStat_TableCounts. */
const RETURNED = 8;
const no = [false];

/** The next row of the page the scan is on that passes the test, or null if the way through C's functions has to find it. */
function nextOnPage(node: SeqScanState, econtext: ExprContext, qual: ExprState | null): TupleTableSlot | null {
  const scan = node.ss_currentScanDesc as any as HeapScanDescData, slot = node.ss_ScanTupleSlot as any as BufferHeapTupleTableSlot;
  if (scan === null || !scan.rs_inited || !scan.page$ || scan.rs_key !== null || node.state.es_direction !== 1) return null;
  const tuple = scan.rs_ctup, count = scan.rs_rd.pgstat_info;
  if (slot.buffer !== scan.rs_cbuf || slot.tuple !== tuple || (slot.tts_flags & TTS_FLAG_SHOULDFREE) !== 0 || (count === null && scan.rs_rd.pgstat_enabled)) return null;
  const m = scan.page$.$m, page = scan.page$.$o, dv = m.dv, lines = scan.rs_vistuples, n = scan.rs_ntuples, memory = econtext.ecxt_per_tuple_memory;
  if (!memory.isReset || memory.firstchild !== null) MemoryContextReset(memory);
  econtext.ecxt_scantuple = slot as any;
  for (let i = scan.rs_cindex + 1; i < n; i++) {
    CHECK_FOR_INTERRUPTS();
    const line = lines[i], lp = dv.getUint32(page + LINES + (line - 1) * 4, true);
    scan.rs_cindex = i;
    tuple.t_data = new HeapTupleHeaderData(m, page + (lp & 0x7fff));
    tuple.t_len = lp >>> 17;
    tuple.t_self.$m.dv.setUint16(tuple.t_self.$o + OFFSET_NUMBER, line, true);
    slot.tts_tid.$m.dv.setUint16(slot.tts_tid.$o + OFFSET_NUMBER, line, true);
    slot.tts_flags &= ~TTS_FLAG_EMPTY;
    slot.tts_nvalid = 0;
    slot.off = 0;
    if (count !== null) {
      const c = count.counts, o = c.$o + RETURNED, low = c.$m.dv.getUint32(o, true);
      if (low === 0xffffffff) count.counts.tuples_returned++; else c.$m.dv.setUint32(o, low + 1, true);
    }
    if (qual === null) return slot as any;
    const before = CurrentMemoryContext;
    set_CurrentMemoryContext(memory);
    const passed = qual.evalfunc(qual, econtext, no);
    set_CurrentMemoryContext(before);
    if (passed !== 0 && passed !== 0n && passed !== null) return slot as any;
    if (node.instrument !== null) node.instrument.nfiltered1 += 1;
    if (!memory.isReset || memory.firstchild !== null) MemoryContextReset(memory);
  }
  return null;
}

/** ExecSeqScan() with a test, a projection, both or neither. */
export function seqScan(node: SeqScanState, qual: ExprState | null, projInfo: ProjectionInfo | null): TupleTableSlot {
  const econtext = node.ps_ExprContext;
  for (;;) {
    if (nextOnPage(node, econtext, qual) === null) {
      MemoryContextReset(econtext.ecxt_per_tuple_memory);
      CHECK_FOR_INTERRUPTS();
      const slot = SeqNext(node);
      if (slot === null || (slot.tts_flags & TTS_FLAG_EMPTY) !== 0) return projInfo !== null ? ExecClearTuple(projInfo.pi_state.resultslot) : slot;
      econtext.ecxt_scantuple = slot;
      if (qual !== null && !ExecQual(qual, econtext)) {
        if (node.instrument !== null) node.instrument.nfiltered1 += 1;
        continue;
      }
    }
    return projInfo !== null ? ExecProject(projInfo) : node.ss_ScanTupleSlot;
  }
}
