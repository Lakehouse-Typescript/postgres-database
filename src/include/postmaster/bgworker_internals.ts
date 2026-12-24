import { dlist_node } from '../lib/ilist.ts';
import { BackgroundWorker } from './bgworker.ts';
import { Layout, Struct, elemAt, memset, owned } from '../../runtime/c.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';

export const MAX_PARALLEL_WORKER_LIMIT = 1024;

/**
 * List of background workers, private to postmaster.
 *
 * All workers that are currently running will also have an entry in
 * ActiveChildList.
 */
export class RegisteredBgWorker extends Struct {
  /** its registry entry */
  rw_worker: BackgroundWorker = BackgroundWorker.alloc();
  /** 0 if not running */
  rw_pid: number = 0;
  /** if not 0, time it last crashed */
  rw_crashed_at: TimestampTz = 0n;
  rw_shmem_slot: number = 0;
  rw_terminate: boolean = false;
  /** list link */
  rw_lnode: dlist_node = owned(new dlist_node(), this);
  $copy(s: any): void { this.rw_worker.$set(s.rw_worker); this.rw_pid = s.rw_pid; this.rw_crashed_at = s.rw_crashed_at; this.rw_shmem_slot = s.rw_shmem_slot; this.rw_terminate = s.rw_terminate; this.rw_lnode.$set(s.rw_lnode); }
  $clear(): void { memset(this.rw_worker, 0, BackgroundWorker.$size); this.rw_pid = 0; this.rw_crashed_at = 0n; this.rw_shmem_slot = 0; this.rw_terminate = false; this.rw_lnode.$zero(); }
  static at(p: RegisteredBgWorker, i: number): RegisteredBgWorker { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1512;
  static $layout: Layout = [["rw_worker", 0, "mem", 0, () => BackgroundWorker], ["rw_pid", 1472, "i32", 0], ["rw_crashed_at", 1480, "i64", 0], ["rw_shmem_slot", 1488, "i32", 0], ["rw_terminate", 1492, "bool", 0], ["rw_lnode", 1496, "obj", 0, () => dlist_node]];
}
