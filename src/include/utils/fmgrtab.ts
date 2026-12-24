import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { PGFunction } from '../fmgr.ts';
import type { Oid } from '../postgres_ext.ts';

export const InvalidOidBuiltinMapping = 65535;

export class FmgrBuiltin extends Struct {
  /** OID of the function */
  foid: Oid = 0;
  /** 0..FUNC_MAX_ARGS, or -1 if variable count */
  nargs: number = 0;
  /** T if function is "strict" */
  strict: boolean = false;
  /** T if function returns a set */
  retset: boolean = false;
  /** C name of the function */
  funcName: Ptr = null;
  /** pointer to compiled function */
  func: PGFunction = null;
  $copy(s: any): void { this.foid = s.foid; this.nargs = s.nargs; this.strict = s.strict; this.retset = s.retset; this.funcName = s.funcName; this.func = s.func; }
  $clear(): void { this.foid = 0; this.nargs = 0; this.strict = false; this.retset = false; this.funcName = null; this.func = null; }
  static at(p: FmgrBuiltin, i: number): FmgrBuiltin { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["foid", 0, "u32", 0], ["nargs", 4, "i16", 0], ["strict", 6, "bool", 0], ["retset", 7, "bool", 0], ["funcName", 8, "ptr", 0], ["func", 16, "ptr", 0]];
}
