import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { QueryEnvironment } from '../../backend/utils/misc/queryenvironment.ts';
import type { ParamListInfoData } from '../nodes/params.ts';
import type { PlannedStmt } from '../nodes/plannodes.ts';
import type { Oid } from '../postgres_ext.ts';
import type { QueryCompletion } from './cmdtag.ts';
import type { DestReceiver } from './dest.ts';

export const COMMAND_IS_NOT_READ_ONLY = 0;
export const COMMAND_IS_STRICTLY_READ_ONLY = 7;
export const COMMAND_OK_IN_RECOVERY = 4;
export const COMMAND_OK_IN_READ_ONLY_TXN = 1;
export const COMMAND_OK_IN_PARALLEL_MODE = 2;
export const PROCESS_UTILITY_TOPLEVEL: number = 0;
export const PROCESS_UTILITY_QUERY: number = 1;
export const PROCESS_UTILITY_QUERY_NONATOMIC: number = 2;
export const PROCESS_UTILITY_SUBCOMMAND: number = 3;
export type ProcessUtilityContext = number;
export type ProcessUtility_hook_type = (a0: PlannedStmt, a1: Ptr, a2: boolean, a3: ProcessUtilityContext, a4: ParamListInfoData, a5: QueryEnvironment, a6: DestReceiver, a7: QueryCompletion) => void;

/** Info needed when recursing from ALTER TABLE */
export class AlterTableUtilityContext extends Struct {
  /** PlannedStmt for outer ALTER TABLE command */
  pstmt: PlannedStmt = null;
  /** its query string */
  queryString: Ptr = null;
  /** OID of ALTER's target table */
  relid: Oid = 0;
  /** any parameters available to ALTER TABLE */
  params: ParamListInfoData = null;
  /** execution environment for ALTER TABLE */
  queryEnv: QueryEnvironment = null;
  $copy(s: any): void { this.pstmt = s.pstmt; this.queryString = s.queryString; this.relid = s.relid; this.params = s.params; this.queryEnv = s.queryEnv; }
  $clear(): void { this.pstmt = null; this.queryString = null; this.relid = 0; this.params = null; this.queryEnv = null; }
  static at(p: AlterTableUtilityContext, i: number): AlterTableUtilityContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["pstmt", 0, "ptr", 0], ["queryString", 8, "ptr", 0], ["relid", 16, "u32", 0], ["params", 24, "ptr", 0], ["queryEnv", 32, "ptr", 0]];
}
