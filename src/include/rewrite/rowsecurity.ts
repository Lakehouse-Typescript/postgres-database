import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { CmdType } from '../nodes/nodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Expr } from '../nodes/primnodes.ts';
import type { ArrayType } from '../utils/array.ts';
import type { RelationData } from '../utils/rel.ts';

export type row_security_policy_hook_type = (a0: CmdType, a1: RelationData) => List;

export class RowSecurityPolicy extends Struct {
  /** Name of the policy */
  policy_name: Ptr = null;
  /** Type of command policy is for */
  polcmd: number = 0;
  /** Array of roles policy is for */
  roles: ArrayType = null;
  /** restrictive or permissive policy */
  permissive: boolean = false;
  /** Expression to filter rows */
  qual: Expr = null;
  /** Expression to limit rows allowed */
  with_check_qual: Expr = null;
  /** If either expression has sublinks */
  hassublinks: boolean = false;
  $copy(s: any): void { this.policy_name = s.policy_name; this.polcmd = s.polcmd; this.roles = s.roles; this.permissive = s.permissive; this.qual = s.qual; this.with_check_qual = s.with_check_qual; this.hassublinks = s.hassublinks; }
  $clear(): void { this.policy_name = null; this.polcmd = 0; this.roles = null; this.permissive = false; this.qual = null; this.with_check_qual = null; this.hassublinks = false; }
  static at(p: RowSecurityPolicy, i: number): RowSecurityPolicy { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["policy_name", 0, "ptr", 0], ["polcmd", 8, "i8", 0], ["roles", 16, "ptr", 0], ["permissive", 24, "bool", 0], ["qual", 32, "ptr", 0], ["with_check_qual", 40, "ptr", 0], ["hassublinks", 48, "bool", 0]];
}

export class RowSecurityDesc extends Struct {
  /** row security memory context */
  rscxt: MemoryContextData = null;
  /** list of row security policies */
  policies: List = null;
  $copy(s: any): void { this.rscxt = s.rscxt; this.policies = s.policies; }
  $clear(): void { this.rscxt = null; this.policies = null; }
  static at(p: RowSecurityDesc, i: number): RowSecurityDesc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["rscxt", 0, "ptr", 0], ["policies", 8, "ptr", 0]];
}
