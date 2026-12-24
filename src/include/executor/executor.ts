import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { ScanDirection } from '../access/sdir.ts';
import type { QueryDesc } from './execdesc.ts';
import type { TupleTableSlot } from './tuptable.ts';
import type { ScanState } from '../nodes/execnodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { DestReceiver } from '../tcop/dest.ts';

export const EXEC_FLAG_WITH_NO_DATA = 64;
export const EXEC_FLAG_EXPLAIN_ONLY = 1;
export const EXEC_FLAG_EXPLAIN_GENERIC = 2;
export const EIIT_IS_UPDATE = 1;
export const EIIT_ONLY_SUMMARIZING = 4;
export const EIIT_NO_DUPE_ERROR = 2;
export const EXEC_FLAG_SKIP_TRIGGERS = 32;
export const EXEC_FLAG_REWIND = 4;
export const EXEC_FLAG_BACKWARD = 8;
export const EXEC_FLAG_MARK = 16;
export type ExecutorStart_hook_type = (a0: QueryDesc, a1: number) => void;
export type ExecutorRun_hook_type = (a0: QueryDesc, a1: ScanDirection, a2: bigint) => void;
export type ExecutorFinish_hook_type = (a0: QueryDesc) => void;
export type ExecutorEnd_hook_type = (a0: QueryDesc) => void;
export type ExecutorCheckPerms_hook_type = (a0: List, a1: List, a2: boolean) => boolean;
export type ExecScanAccessMtd = (a0: ScanState) => TupleTableSlot;
export type ExecScanRecheckMtd = (a0: ScanState, a1: TupleTableSlot) => boolean;

export class TupOutputState extends Struct {
  slot: TupleTableSlot = null;
  dest: DestReceiver = null;
  $copy(s: any): void { this.slot = s.slot; this.dest = s.dest; }
  $clear(): void { this.slot = null; this.dest = null; }
  static at(p: TupOutputState, i: number): TupOutputState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["slot", 0, "ptr", 0], ["dest", 8, "ptr", 0]];
}
