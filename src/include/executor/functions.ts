import { Arr, Layout, Ptr, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

/**
 * Data structure needed by the parser callback hooks to resolve parameter
 * references during parsing of a SQL function's body.  This is separate from
 * SQLFunctionCache since we sometimes do parsing separately from execution.
 */
export class SQLFunctionParseInfo extends Struct {
  /** function's name */
  fname: Ptr = null;
  /** number of input arguments */
  nargs: number = 0;
  /** resolved types of input arguments */
  argtypes: Arr<Oid> = null;
  /** names of input arguments; NULL if none */
  argnames$v: Arr<Ptr> = null;
  argnames$p: Arr<Arr<Ptr>> = null;
  get argnames(): Arr<Ptr> { const p = this.argnames$p; return p === null ? this.argnames$v : p[0]; }
  set argnames(v: Arr<Ptr>) { const p = this.argnames$p; if (p === null) this.argnames$v = v; else p[0] = v; }
  get argnames$(): Arr<Arr<Ptr>> { return (this.argnames$p ??= fieldBox(this.argnames$v, "ptr")); }
  /** function's input collation, if known */
  collation: Oid = 0;
  $copy(s: any): void { this.fname = s.fname; this.nargs = s.nargs; this.argtypes = s.argtypes; this.argnames = s.argnames; this.collation = s.collation; }
  $clear(): void { this.fname = null; this.nargs = 0; this.argtypes = null; this.argnames = null; this.collation = 0; }
  static at(p: SQLFunctionParseInfo, i: number): SQLFunctionParseInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["fname", 0, "ptr", 0], ["nargs", 8, "i32", 0], ["argtypes", 16, "ptr", 0], ["argnames", 24, "ptr", 0], ["collation", 32, "u32", 0]];
}
