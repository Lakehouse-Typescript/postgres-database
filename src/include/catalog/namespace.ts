import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { List } from '../nodes/pg_list.ts';
import type { RangeVar } from '../nodes/primnodes.ts';
import type { Oid } from '../postgres_ext.ts';

export const FGC_SCHEMA_GIVEN = 1;
export const FGC_SCHEMA_EXISTS = 2;
export const FGC_NAME_EXISTS = 4;
export const FGC_NAME_VISIBLE = 8;
export const FGC_ARGCOUNT_MATCH = 16;
export const FGC_ARGNAMES_VALID = 256;
export const FGC_ARGNAMES_MATCH = 32;
export const FGC_ARGNAMES_NONDUP = 64;
export const FGC_ARGNAMES_ALL = 128;
export const FGC_VARIADIC_FAIL = 512;

/** Option flag bits for RangeVarGetRelidExtended(). */

export type RVROption = number;
export const RVR_MISSING_OK: number = 1;
export const RVR_NOWAIT: number = 2;
export const RVR_SKIP_LOCKED: number = 4;

/** Result of checkTempNamespaceStatus */

export const TEMP_NAMESPACE_NOT_TEMP: number = 0;
export const TEMP_NAMESPACE_IDLE: number = 1;
export const TEMP_NAMESPACE_IN_USE: number = 2;
export type RangeVarGetRelidCallback = (a0: RangeVar, a1: Oid, a2: Oid, a3: any) => void;
export type TempNamespaceStatus = number;

/**
 * This structure holds a list of possible functions or operators
 * found by namespace lookup.  Each function/operator is identified
 * by OID and by argument types; the list must be pruned by type
 * resolution rules that are embodied in the parser, not here.
 * See FuncnameGetCandidates's comments for more info.
 */
export class _FuncCandidateList extends Struct {
  next: _FuncCandidateList = null;
  /** for internal use of namespace lookup */
  pathpos: number = 0;
  /** the function or operator's OID */
  oid: Oid = 0;
  /** either pronargs or length(proallargtypes) */
  nominalnargs: number = 0;
  /** number of arg types returned */
  nargs: number = 0;
  /** number of args to become variadic array */
  nvargs: number = 0;
  /** number of defaulted args */
  ndargs: number = 0;
  /** args' positional indexes, if named call */
  argnumbers: Arr<number> = null;
  /** arg types */
  args: Arr<Oid> = null;
  $copy(s: any): void { this.next = s.next; this.pathpos = s.pathpos; this.oid = s.oid; this.nominalnargs = s.nominalnargs; this.nargs = s.nargs; this.nvargs = s.nvargs; this.ndargs = s.ndargs; this.argnumbers = s.argnumbers; }
  $clear(): void { this.next = null; this.pathpos = 0; this.oid = 0; this.nominalnargs = 0; this.nargs = 0; this.nvargs = 0; this.ndargs = 0; this.argnumbers = null; }
  static at(p: _FuncCandidateList, i: number): _FuncCandidateList { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["next", 0, "ptr", 0], ["pathpos", 8, "i32", 0], ["oid", 12, "u32", 0], ["nominalnargs", 16, "i32", 0], ["nargs", 20, "i32", 0], ["nvargs", 24, "i32", 0], ["ndargs", 28, "i32", 0], ["argnumbers", 32, "ptr", 0], ["args", 40, "u32[]", -1]];
}

/**
 * Structure for xxxSearchPathMatcher functions
 *
 * The generation counter is private to namespace.c and shouldn't be touched
 * by other code.  It can be initialized to zero if necessary (that means
 * "not known equal to the current active path").
 */
export class SearchPathMatcher extends Struct {
  /** OIDs of explicitly named schemas */
  schemas: List = null;
  /** implicitly prepend pg_catalog? */
  addCatalog: boolean = false;
  /** implicitly prepend temp schema? */
  addTemp: boolean = false;
  /** for quick detection of equality to active */
  generation: bigint = 0n;
  $copy(s: any): void { this.schemas = s.schemas; this.addCatalog = s.addCatalog; this.addTemp = s.addTemp; this.generation = s.generation; }
  $clear(): void { this.schemas = null; this.addCatalog = false; this.addTemp = false; this.generation = 0n; }
  static at(p: SearchPathMatcher, i: number): SearchPathMatcher { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["schemas", 0, "ptr", 0], ["addCatalog", 8, "bool", 0], ["addTemp", 9, "bool", 0], ["generation", 16, "u64", 0]];
}
