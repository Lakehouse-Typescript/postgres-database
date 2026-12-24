// instrument.c
//  functions for instrumentation of plan execution
//
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/executor/instrument.c
import { format_elog_string, pre_format_elog_string } from '../utils/error/elog.ts';
import { set_GUC_check_errdetail_string } from '../utils/misc/guc.ts';
import { BufferUsage, INSTRUMENT_BUFFERS, INSTRUMENT_TIMER, INSTRUMENT_WAL, Instrumentation, NodeInstrumentation, TriggerInstrumentation, WalUsage } from '../../include/executor/instrument.ts';
import { TIMING_CLOCK_SOURCE_AUTO, TIMING_CLOCK_SOURCE_SYSTEM, TIMING_CLOCK_SOURCE_TSC, instr_time } from '../../include/portability/instr_time.ts';
import { pg_current_timing_clock_source } from '../../include/portability/instr_time.inline.ts';
import { $, Arr, Ptr, allocObjs, memset, setPlain, sizeof } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { errno } from '../../runtime/libc.ts';
import { pg_get_ticks_fast, pg_initialize_timing_tsc, pg_set_timing_clock_source, timing_clock_source, timing_initialized, timing_tsc_frequency_khz } from '../../runtime/sys.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { PlanState } from '../../include/nodes/execnodes.ts';
import type { GucSource } from '../../include/utils/guc.ts';

/** For error reports. */
const $c = 'instrument.c';
export const pgBufferUsage: BufferUsage = BufferUsage.alloc();
export const save_pgBufferUsage: BufferUsage = BufferUsage.alloc();
export const pgWalUsage: WalUsage = WalUsage.alloc();
export const save_pgWalUsage: WalUsage = WalUsage.alloc();

/** General purpose instrumentation handling */
export function InstrAlloc(instrument_options: number): Instrumentation {
  const instr: Instrumentation = Instrumentation.palloc();
  InstrInitOptions(instr, instrument_options);
  return instr;
}

export function InstrInitOptions(instr: Instrumentation, instrument_options: number): void {
  instr.need_bufusage = (instrument_options & INSTRUMENT_BUFFERS) !== 0;
  instr.need_walusage = (instrument_options & INSTRUMENT_WAL) !== 0;
  instr.need_timer = (instrument_options & INSTRUMENT_TIMER) !== 0;
}

export function InstrStart(instr: Instrumentation): void {
  if (instr.need_timer) {
    if (instr.starttime.ticks !== 0n) {
      throw elog(21, $c, 58, 'InstrStart')("InstrStart called twice in a row");
    } else {
      instr.starttime.$set(pg_get_ticks_fast());
    }
  }
  // save buffer usage totals at start, if needed
  if (instr.need_bufusage) {
    instr.bufusage_start.$set(pgBufferUsage);
  }
  if (instr.need_walusage) {
    setPlain(instr.walusage_start, pgWalUsage, 40);
  }
}

/**
 * Helper for InstrStop() and InstrStopNode(), to avoid code duplication
 * despite slightly different needs about how time is accumulated.
 */
export function InstrStopCommon(instr: Instrumentation, accum_time: instr_time): void {
  // update the time only if the timer was requested
  if (instr.need_timer) {
    if (instr.starttime.ticks === 0n) {
      throw elog(21, $c, 84, 'InstrStopCommon')("InstrStop called without start");
    }
    let endtime = new instr_time();
    endtime.$set(pg_get_ticks_fast());
    accum_time.ticks = BigInt.asIntN(64, accum_time.ticks + BigInt.asIntN(64, endtime.ticks - instr.starttime.ticks));
    instr.starttime.ticks = 0n;
  }
  // Add delta of buffer usage since InstrStart to the totals
  if (instr.need_bufusage) {
    BufferUsageAccumDiff(instr.bufusage, pgBufferUsage, instr.bufusage_start);
  }
  if (instr.need_walusage) {
    WalUsageAccumDiff(instr.walusage, pgWalUsage, instr.walusage_start);
  }
}

export function InstrStop(instr: Instrumentation): void {
  InstrStopCommon(instr, instr.total);
}

// Node instrumentation handling

/** Allocate new node instrumentation structure */
export function InstrAllocNode(instrument_options: number, async_mode: boolean): NodeInstrumentation {
  const instr: NodeInstrumentation = NodeInstrumentation.palloc();
  InstrInitNode(instr, instrument_options, async_mode);
  return instr;
}

/** Initialize a pre-allocated instrumentation structure. */
export function InstrInitNode(instr: NodeInstrumentation, instrument_options: number, async_mode: boolean): void {
  memset(instr, 0, sizeof(NodeInstrumentation));
  InstrInitOptions(instr, instrument_options);
  instr.async_mode = async_mode;
}

/** Entry to a plan node */
export function InstrStartNode(instr: NodeInstrumentation): void {
  InstrStart(instr);
}

/** Exit from a plan node */
export function InstrStopNode(instr: NodeInstrumentation, nTuples: number): void {
  const save_tuplecount: number = instr.tuplecount;
  // count the returned tuples
  instr.tuplecount += nTuples;
  // Note that in contrast to InstrStop() the time is accumulated into
  // NodeInstrumentation->counter, with total only getting updated in
  // InstrEndLoop.  We need the separate counter variable because we need to
  // calculate start-up time for the first tuple in each cycle, and then
  // accumulate it together.
  InstrStopCommon(instr, instr.counter);
  // Is this the first tuple of this cycle?
  if (!instr.running) {
    instr.running = true;
    instr.firsttuple.$set(instr.counter);
  } else {
    // In async mode, if the plan node hadn't emitted any tuples before,
    // this might be the first tuple
    if (instr.async_mode && save_tuplecount < 1) {
      instr.firsttuple.$set(instr.counter);
    }
  }
}

/**
 * ExecProcNode wrapper that performs instrumentation calls.  By keeping
 * this a separate function, we avoid overhead in the normal case where
 * no instrumentation is wanted.
 *
 * This is implemented in instrument.c as all the functions it calls directly
 * are here, allowing them to be inlined even when not using LTO.
 */
export function ExecProcNodeInstr(node: PlanState): TupleTableSlot {
  let result: TupleTableSlot = null;
  InstrStartNode(node.instrument);
  result = node.ExecProcNodeReal(node);
  InstrStopNode(node.instrument, result === null || (result.tts_flags & 2) !== 0 ? 0 : 1);
  return result;
}

/** Update tuple count */
export function InstrUpdateTupleCount(instr: NodeInstrumentation, nTuples: number): void {
  // count the returned tuples
  instr.tuplecount += nTuples;
}

/** Finish a run cycle for a plan node */
export function InstrEndLoop(instr: NodeInstrumentation): void {
  // Skip if nothing has happened, or already shut down
  if (!instr.running) {
    return;
  }
  if (instr.starttime.ticks !== 0n) {
    throw elog(21, $c, 211, 'InstrEndLoop')("InstrEndLoop called on running node");
  }
  // Accumulate per-cycle statistics into totals
  instr.startup.ticks = BigInt.asIntN(64, instr.startup.ticks + instr.firsttuple.ticks);
  instr.total.ticks = BigInt.asIntN(64, instr.total.ticks + instr.counter.ticks);
  instr.ntuples += instr.tuplecount;
  instr.nloops += 1;
  // Reset for next cycle (if any)
  instr.running = false;
  instr.starttime.ticks = 0n;
  instr.counter.ticks = 0n;
  instr.firsttuple.ticks = 0n;
  instr.tuplecount = 0;
}

/**
 * Aggregate instrumentation from parallel workers. Must be called after
 * InstrEndLoop.
 */
export function InstrAggNode(dst: NodeInstrumentation, add: NodeInstrumentation): void {
  dst.startup.ticks = BigInt.asIntN(64, dst.startup.ticks + add.startup.ticks);
  dst.total.ticks = BigInt.asIntN(64, dst.total.ticks + add.total.ticks);
  dst.ntuples += add.ntuples;
  dst.ntuples2 += add.ntuples2;
  dst.nloops += add.nloops;
  dst.nfiltered1 += add.nfiltered1;
  dst.nfiltered2 += add.nfiltered2;
  if (dst.$m.getBool(dst.$o + 1 /* instr.need_bufusage */)) {
    BufferUsageAdd(dst.bufusage, add.bufusage);
  }
  if (dst.$m.getBool(dst.$o + 2 /* instr.need_walusage */)) {
    WalUsageAdd(dst.walusage, add.walusage);
  }
}

/** Trigger instrumentation handling */
export function InstrAllocTrigger(n: number, instrument_options: number): TriggerInstrumentation {
  const tginstr: TriggerInstrumentation = allocObjs(TriggerInstrumentation, n);
  let i: number = 0;
  for (i = 0; i < n; i++) {
    InstrInitOptions(TriggerInstrumentation.at(tginstr, i).instr, instrument_options);
  }
  return tginstr;
}

export function InstrStartTrigger(tginstr: TriggerInstrumentation): void {
  InstrStart(tginstr.instr);
}

export function InstrStopTrigger(tginstr: TriggerInstrumentation, firings: bigint): void {
  InstrStop(tginstr.instr);
  tginstr.firings = BigInt.asIntN(64, tginstr.firings + firings);
}

/** note current values during parallel executor startup */
export function InstrStartParallelQuery(): void {
  save_pgBufferUsage.$set(pgBufferUsage);
  setPlain(save_pgWalUsage, pgWalUsage, 40);
}

/** report usage after parallel executor shutdown */
export function InstrEndParallelQuery(bufusage: BufferUsage, walusage: WalUsage): void {
  memset(bufusage, 0, BufferUsage.$size);
  BufferUsageAccumDiff(bufusage, pgBufferUsage, save_pgBufferUsage);
  memset(walusage, 0, WalUsage.$size);
  WalUsageAccumDiff(walusage, pgWalUsage, save_pgWalUsage);
}

/** accumulate work done by workers in leader's stats */
export function InstrAccumParallelQuery(bufusage: BufferUsage, walusage: WalUsage): void {
  BufferUsageAdd(pgBufferUsage, bufusage);
  WalUsageAdd(pgWalUsage, walusage);
}

/** dst += add */
export function BufferUsageAdd(dst: BufferUsage, add: BufferUsage): void {
  dst.shared_blks_hit += add.shared_blks_hit;
  dst.shared_blks_read += add.shared_blks_read;
  dst.shared_blks_dirtied += add.shared_blks_dirtied;
  dst.shared_blks_written += add.shared_blks_written;
  dst.local_blks_hit += add.local_blks_hit;
  dst.local_blks_read += add.local_blks_read;
  dst.local_blks_dirtied += add.local_blks_dirtied;
  dst.local_blks_written += add.local_blks_written;
  dst.temp_blks_read += add.temp_blks_read;
  dst.temp_blks_written += add.temp_blks_written;
  dst.shared_blk_read_time.ticks = BigInt.asIntN(64, dst.shared_blk_read_time.ticks + add.shared_blk_read_time.ticks);
  dst.shared_blk_write_time.ticks = BigInt.asIntN(64, dst.shared_blk_write_time.ticks + add.shared_blk_write_time.ticks);
  dst.local_blk_read_time.ticks = BigInt.asIntN(64, dst.local_blk_read_time.ticks + add.local_blk_read_time.ticks);
  dst.local_blk_write_time.ticks = BigInt.asIntN(64, dst.local_blk_write_time.ticks + add.local_blk_write_time.ticks);
  dst.temp_blk_read_time.ticks = BigInt.asIntN(64, dst.temp_blk_read_time.ticks + add.temp_blk_read_time.ticks);
  dst.temp_blk_write_time.ticks = BigInt.asIntN(64, dst.temp_blk_write_time.ticks + add.temp_blk_write_time.ticks);
}

/** dst += add - sub */
export function BufferUsageAccumDiff(dst: BufferUsage, add: BufferUsage, sub: BufferUsage): void {
  dst.shared_blks_hit += Number(BigInt.asIntN(64, BigInt(add.shared_blks_hit) - BigInt(sub.shared_blks_hit)));
  dst.shared_blks_read += Number(BigInt.asIntN(64, BigInt(add.shared_blks_read) - BigInt(sub.shared_blks_read)));
  dst.shared_blks_dirtied += Number(BigInt.asIntN(64, BigInt(add.shared_blks_dirtied) - BigInt(sub.shared_blks_dirtied)));
  dst.shared_blks_written += Number(BigInt.asIntN(64, BigInt(add.shared_blks_written) - BigInt(sub.shared_blks_written)));
  dst.local_blks_hit += Number(BigInt.asIntN(64, BigInt(add.local_blks_hit) - BigInt(sub.local_blks_hit)));
  dst.local_blks_read += Number(BigInt.asIntN(64, BigInt(add.local_blks_read) - BigInt(sub.local_blks_read)));
  dst.local_blks_dirtied += Number(BigInt.asIntN(64, BigInt(add.local_blks_dirtied) - BigInt(sub.local_blks_dirtied)));
  dst.local_blks_written += Number(BigInt.asIntN(64, BigInt(add.local_blks_written) - BigInt(sub.local_blks_written)));
  dst.temp_blks_read += Number(BigInt.asIntN(64, BigInt(add.temp_blks_read) - BigInt(sub.temp_blks_read)));
  dst.temp_blks_written += Number(BigInt.asIntN(64, BigInt(add.temp_blks_written) - BigInt(sub.temp_blks_written)));
  dst.shared_blk_read_time.ticks = BigInt.asIntN(64, dst.shared_blk_read_time.ticks + BigInt.asIntN(64, add.shared_blk_read_time.ticks - sub.shared_blk_read_time.ticks));
  dst.shared_blk_write_time.ticks = BigInt.asIntN(64, dst.shared_blk_write_time.ticks + BigInt.asIntN(64, add.shared_blk_write_time.ticks - sub.shared_blk_write_time.ticks));
  dst.local_blk_read_time.ticks = BigInt.asIntN(64, dst.local_blk_read_time.ticks + BigInt.asIntN(64, add.local_blk_read_time.ticks - sub.local_blk_read_time.ticks));
  dst.local_blk_write_time.ticks = BigInt.asIntN(64, dst.local_blk_write_time.ticks + BigInt.asIntN(64, add.local_blk_write_time.ticks - sub.local_blk_write_time.ticks));
  dst.temp_blk_read_time.ticks = BigInt.asIntN(64, dst.temp_blk_read_time.ticks + BigInt.asIntN(64, add.temp_blk_read_time.ticks - sub.temp_blk_read_time.ticks));
  dst.temp_blk_write_time.ticks = BigInt.asIntN(64, dst.temp_blk_write_time.ticks + BigInt.asIntN(64, add.temp_blk_write_time.ticks - sub.temp_blk_write_time.ticks));
}

/** helper functions for WAL usage accumulation */
export function WalUsageAdd(dst: WalUsage, add: WalUsage): void {
  dst.wal_bytes += add.wal_bytes;
  dst.wal_records += add.wal_records;
  dst.wal_fpi += add.wal_fpi;
  dst.wal_fpi_bytes += add.wal_fpi_bytes;
  dst.wal_buffers_full += add.wal_buffers_full;
}

export function WalUsageAccumDiff(dst: WalUsage, add: WalUsage, sub: WalUsage): void {
  dst.wal_bytes += Number(BigInt.asUintN(64, BigInt(add.wal_bytes) - BigInt(sub.wal_bytes)));
  dst.wal_records += Number(BigInt.asIntN(64, BigInt(add.wal_records) - BigInt(sub.wal_records)));
  dst.wal_fpi += Number(BigInt.asIntN(64, BigInt(add.wal_fpi) - BigInt(sub.wal_fpi)));
  dst.wal_fpi_bytes += Number(BigInt.asUintN(64, BigInt(add.wal_fpi_bytes) - BigInt(sub.wal_fpi_bytes)));
  dst.wal_buffers_full += Number(BigInt.asIntN(64, BigInt(add.wal_buffers_full) - BigInt(sub.wal_buffers_full)));
}

/** GUC hooks for timing_clock_source */
export function check_timing_clock_source(newval: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  // Do nothing if timing is not initialized. This is only expected on child
  // processes in EXEC_BACKEND builds, as GUC hooks can be called during
  // InitializeGUCOptions() before InitProcessGlobals() has had a chance to
  // run pg_initialize_timing(). Instead, TSC will be initialized via
  // restore_backend_variables.
  if (!timing_initialized) {
    return true;
  }
  pg_initialize_timing_tsc();
  if (newval[0] === TIMING_CLOCK_SOURCE_TSC && timing_tsc_frequency_khz <= 0) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("TSC is not supported as timing clock source"));
    return false;
  }
  return true;
}

export function assign_timing_clock_source(newval: number, extra: any): void {
  if (!timing_initialized) {
    return;
  }
  // Ignore the return code since the check hook already verified TSC is
  // usable if it's explicitly requested.
  pg_set_timing_clock_source(newval >>> 0);
}

export function show_timing_clock_source(): Ptr {
  switch (timing_clock_source) {
    case TIMING_CLOCK_SOURCE_AUTO:
      if (pg_current_timing_clock_source() === TIMING_CLOCK_SOURCE_TSC) {
        return $("auto (tsc)");
      }
      return $("auto (system)");
    case TIMING_CLOCK_SOURCE_SYSTEM:
      return $("system");
    case TIMING_CLOCK_SOURCE_TSC:
      return $("tsc");
  }
  // unreachable
  return $("?");
}
