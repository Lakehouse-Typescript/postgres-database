import { dlist_node } from '../lib/ilist.ts';
import { shm_toc_estimator } from '../storage/shm_toc.ts';
import { Arr, Layout, Ptr, Struct, elemAt, fieldBox, memset, owned } from '../../runtime/c.ts';
import type { BackgroundWorkerHandle } from '../../backend/postmaster/bgworker.ts';
import type { dsm_segment } from '../../backend/storage/ipc/dsm.ts';
import type { shm_mq_handle } from '../../backend/storage/ipc/shm_mq.ts';
import type { shm_toc } from '../../backend/storage/ipc/shm_toc.ts';
import type { SubTransactionId } from '../c.ts';
import type { ErrorContextCallback } from '../utils/elog.ts';

export type parallel_worker_main_type = (a0: dsm_segment, a1: shm_toc) => void;

export class ParallelWorkerInfo extends Struct {
  bgwhandle$v: BackgroundWorkerHandle = null;
  bgwhandle$p: Arr<BackgroundWorkerHandle> = null;
  get bgwhandle(): BackgroundWorkerHandle { const p = this.bgwhandle$p; return p === null ? this.bgwhandle$v : p[0]; }
  set bgwhandle(v: BackgroundWorkerHandle) { const p = this.bgwhandle$p; if (p === null) this.bgwhandle$v = v; else p[0] = v; }
  get bgwhandle$(): Arr<BackgroundWorkerHandle> { return (this.bgwhandle$p ??= fieldBox(this.bgwhandle$v, "ptr")); }
  error_mqh: shm_mq_handle = null;
  $copy(s: any): void { this.bgwhandle = s.bgwhandle; this.error_mqh = s.error_mqh; }
  $clear(): void { this.bgwhandle = null; this.error_mqh = null; }
  static at(p: ParallelWorkerInfo, i: number): ParallelWorkerInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["bgwhandle", 0, "ptr", 0], ["error_mqh", 8, "ptr", 0]];
}

export class ParallelContext extends Struct {
  node: dlist_node = owned(new dlist_node(), this);
  subid: SubTransactionId = 0;
  /** Maximum number of workers to launch */
  nworkers: number = 0;
  /** Actual number of workers to launch */
  nworkers_to_launch: number = 0;
  nworkers_launched: number = 0;
  library_name: Ptr = null;
  function_name: Ptr = null;
  error_context_stack: ErrorContextCallback = null;
  estimator: shm_toc_estimator = shm_toc_estimator.alloc();
  seg: dsm_segment = null;
  private_memory: any = null;
  toc: shm_toc = null;
  worker: ParallelWorkerInfo = null;
  nknown_attached_workers: number = 0;
  known_attached_workers: Arr<boolean> = null;
  $copy(s: any): void { this.node.$set(s.node); this.subid = s.subid; this.nworkers = s.nworkers; this.nworkers_to_launch = s.nworkers_to_launch; this.nworkers_launched = s.nworkers_launched; this.library_name = s.library_name; this.function_name = s.function_name; this.error_context_stack = s.error_context_stack; this.estimator.$set(s.estimator); this.seg = s.seg; this.private_memory = s.private_memory; this.toc = s.toc; this.worker = s.worker; this.nknown_attached_workers = s.nknown_attached_workers; this.known_attached_workers = s.known_attached_workers; }
  $clear(): void { this.node.$zero(); this.subid = 0; this.nworkers = 0; this.nworkers_to_launch = 0; this.nworkers_launched = 0; this.library_name = null; this.function_name = null; this.error_context_stack = null; memset(this.estimator, 0, shm_toc_estimator.$size); this.seg = null; this.private_memory = null; this.toc = null; this.worker = null; this.nknown_attached_workers = 0; this.known_attached_workers = null; }
  static at(p: ParallelContext, i: number): ParallelContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["node", 0, "obj", 0, () => dlist_node], ["subid", 16, "u32", 0], ["nworkers", 20, "i32", 0], ["nworkers_to_launch", 24, "i32", 0], ["nworkers_launched", 28, "i32", 0], ["library_name", 32, "ptr", 0], ["function_name", 40, "ptr", 0], ["error_context_stack", 48, "ptr", 0], ["estimator", 56, "mem", 0, () => shm_toc_estimator], ["seg", 72, "ptr", 0], ["private_memory", 80, "ptr", 0], ["toc", 88, "ptr", 0], ["worker", 96, "ptr", 0], ["nknown_attached_workers", 104, "i32", 0], ["known_attached_workers", 112, "ptr", 0]];
}

export class ParallelWorkerContext extends Struct {
  seg: dsm_segment = null;
  toc: shm_toc = null;
  $copy(s: any): void { this.seg = s.seg; this.toc = s.toc; }
  $clear(): void { this.seg = null; this.toc = null; }
  static at(p: ParallelWorkerContext, i: number): ParallelWorkerContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["seg", 0, "ptr", 0], ["toc", 8, "ptr", 0]];
}
