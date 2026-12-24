import { MyLogicalRepWorker } from '../../backend/replication/logical/launcher.ts';
import { WORKERTYPE_APPLY, WORKERTYPE_PARALLEL_APPLY, WORKERTYPE_SEQUENCESYNC, WORKERTYPE_TABLESYNC } from './worker_internal.ts';
import type { LogicalRepWorkerType } from './worker_internal.ts';

export function am_tablesync_worker(): boolean {
  return MyLogicalRepWorker.in_use && MyLogicalRepWorker.type === WORKERTYPE_TABLESYNC;
}

export function am_sequencesync_worker(): boolean {
  return MyLogicalRepWorker.in_use && MyLogicalRepWorker.type === WORKERTYPE_SEQUENCESYNC;
}

export function am_leader_apply_worker(): boolean {
  return MyLogicalRepWorker.type === WORKERTYPE_APPLY;
}

export function am_parallel_apply_worker(): boolean {
  return MyLogicalRepWorker.in_use && MyLogicalRepWorker.type === WORKERTYPE_PARALLEL_APPLY;
}

export function get_logical_worker_type(): LogicalRepWorkerType {
  return MyLogicalRepWorker.type;
}
