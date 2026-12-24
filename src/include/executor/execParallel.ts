import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { SharedExecutorInstrumentation } from '../../backend/executor/execParallel.ts';
import type { TupleQueueReader } from '../../backend/executor/tqueue.ts';
import type { shm_mq_handle } from '../../backend/storage/ipc/shm_mq.ts';
import type { dsa_area } from '../../backend/utils/mmgr/dsa.ts';
import type { ParallelContext } from '../access/parallel.ts';
import type { BufferUsage, WalUsage } from './instrument.ts';
import type { SharedJitInstrumentation } from '../jit/jit.ts';
import type { PlanState } from '../nodes/execnodes.ts';
import type { dsa_pointer } from '../utils/dsa.ts';

export class ParallelExecutorInfo extends Struct {
  /** plan subtree we're running in parallel */
  planstate: PlanState = null;
  /** parallel context we're using */
  pcxt: ParallelContext = null;
  /** points to bufusage area in DSM */
  buffer_usage: BufferUsage = null;
  /** walusage area in DSM */
  wal_usage: WalUsage = null;
  /** optional */
  instrumentation: SharedExecutorInstrumentation = null;
  /** optional */
  jit_instrumentation: SharedJitInstrumentation = null;
  /** points to DSA area in DSM */
  area: dsa_area = null;
  /** serialized PARAM_EXEC parameters */
  param_exec: dsa_pointer = 0;
  /** set true by ExecParallelFinish */
  finished: boolean = false;
  /** tuple queues for worker output */
  tqueue: Arr<shm_mq_handle> = null;
  /** tuple reader/writer support */
  reader: Arr<TupleQueueReader> = null;
  $copy(s: any): void { this.planstate = s.planstate; this.pcxt = s.pcxt; this.buffer_usage = s.buffer_usage; this.wal_usage = s.wal_usage; this.instrumentation = s.instrumentation; this.jit_instrumentation = s.jit_instrumentation; this.area = s.area; this.param_exec = s.param_exec; this.finished = s.finished; this.tqueue = s.tqueue; this.reader = s.reader; }
  $clear(): void { this.planstate = null; this.pcxt = null; this.buffer_usage = null; this.wal_usage = null; this.instrumentation = null; this.jit_instrumentation = null; this.area = null; this.param_exec = 0; this.finished = false; this.tqueue = null; this.reader = null; }
  static at(p: ParallelExecutorInfo, i: number): ParallelExecutorInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["planstate", 0, "ptr", 0], ["pcxt", 8, "ptr", 0], ["buffer_usage", 16, "ptr", 0], ["wal_usage", 24, "ptr", 0], ["instrumentation", 32, "ptr", 0], ["jit_instrumentation", 40, "ptr", 0], ["area", 48, "ptr", 0], ["param_exec", 56, "u32", 0], ["finished", 60, "bool", 0], ["tqueue", 64, "ptr", 0], ["reader", 72, "ptr", 0]];
}
