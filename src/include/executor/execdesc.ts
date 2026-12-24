import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { QueryEnvironment } from '../../backend/utils/misc/queryenvironment.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { Instrumentation } from './instrument.ts';
import type { EState, PlanState } from '../nodes/execnodes.ts';
import type { CmdType } from '../nodes/nodes.ts';
import type { ParamListInfoData } from '../nodes/params.ts';
import type { PlannedStmt } from '../nodes/plannodes.ts';
import type { DestReceiver } from '../tcop/dest.ts';
import type { SnapshotData } from '../utils/snapshot.ts';

/**
 *   query descriptor:
 *
 * a QueryDesc encapsulates everything that the executor
 * needs to execute the query.
 *
 * For the convenience of SQL-language functions, we also support QueryDescs
 * containing utility statements; these must not be passed to the executor
 * however.
 */
export class QueryDesc extends Struct {
  /** CMD_SELECT, CMD_UPDATE, etc. */
  operation: CmdType = 0;
  /** planner's output (could be utility, too) */
  plannedstmt: PlannedStmt = null;
  /** source text of the query */
  sourceText: Ptr = null;
  /** snapshot to use for query */
  snapshot: SnapshotData = null;
  /** crosscheck for RI update/delete */
  crosscheck_snapshot: SnapshotData = null;
  /** the destination for tuple output */
  dest: DestReceiver = null;
  /** param values being passed in */
  params: ParamListInfoData = null;
  /** query environment passed in */
  queryEnv: QueryEnvironment = null;
  /** OR of InstrumentOption flags */
  instrument_options: number = 0;
  query_instr_options: number = 0;
  /** descriptor for result tuples */
  tupDesc: TupleDescData = null;
  /** executor's query-wide state */
  estate: EState = null;
  /** tree of per-plan-node state */
  planstate: PlanState = null;
  /** true if previously executed */
  already_executed: boolean = false;
  /** query level instrumentation */
  query_instr: Instrumentation = null;
  $copy(s: any): void { this.operation = s.operation; this.plannedstmt = s.plannedstmt; this.sourceText = s.sourceText; this.snapshot = s.snapshot; this.crosscheck_snapshot = s.crosscheck_snapshot; this.dest = s.dest; this.params = s.params; this.queryEnv = s.queryEnv; this.instrument_options = s.instrument_options; this.query_instr_options = s.query_instr_options; this.tupDesc = s.tupDesc; this.estate = s.estate; this.planstate = s.planstate; this.already_executed = s.already_executed; this.query_instr = s.query_instr; }
  $clear(): void { this.operation = 0; this.plannedstmt = null; this.sourceText = null; this.snapshot = null; this.crosscheck_snapshot = null; this.dest = null; this.params = null; this.queryEnv = null; this.instrument_options = 0; this.query_instr_options = 0; this.tupDesc = null; this.estate = null; this.planstate = null; this.already_executed = false; this.query_instr = null; }
  static at(p: QueryDesc, i: number): QueryDesc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["operation", 0, "e32", 0], ["plannedstmt", 8, "ptr", 0], ["sourceText", 16, "ptr", 0], ["snapshot", 24, "ptr", 0], ["crosscheck_snapshot", 32, "ptr", 0], ["dest", 40, "ptr", 0], ["params", 48, "ptr", 0], ["queryEnv", 56, "ptr", 0], ["instrument_options", 64, "i32", 0], ["query_instr_options", 68, "i32", 0], ["tupDesc", 72, "ptr", 0], ["estate", 80, "ptr", 0], ["planstate", 88, "ptr", 0], ["already_executed", 96, "bool", 0], ["query_instr", 104, "ptr", 0]];
}
