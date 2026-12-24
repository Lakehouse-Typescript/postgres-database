import { Layout, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { NodeTag } from './nodes.ts';
import type { ErrorData } from '../utils/elog.ts';
import type { Arr } from '../../runtime/c.ts';

/**
 * ErrorSaveContext -
 *   function call context node for handling of "soft" errors
 *
 * A caller wishing to trap soft errors must initialize a struct like this
 * with all fields zero/NULL except for the NodeTag.  Optionally, set
 * details_wanted = true if more than the bare knowledge that a soft error
 * occurred is required.  The struct is then passed to a SQL-callable function
 * via the FunctionCallInfo.context field; or below the level of SQL calls,
 * it could be passed to a subroutine directly.
 *
 * After calling code that might report an error this way, check
 * error_occurred to see if an error happened.  If so, and if details_wanted
 * is true, error_data has been filled with error details (stored in the
 * callee's memory context!).  The ErrorData can be modified (e.g. downgraded
 * to a WARNING) and reported with ThrowErrorData().  FreeErrorData() can be
 * called to release error_data, although that step is typically not necessary
 * if the called code was run in a short-lived context.
 */
export class ErrorSaveContext extends Struct {
  type: NodeTag = 0;
  /** set to true if we detect a soft error */
  error_occurred$v: boolean = false;
  error_occurred$p: Arr<boolean> = null;
  get error_occurred(): boolean { const p = this.error_occurred$p; return p === null ? this.error_occurred$v : p[0]; }
  set error_occurred(v: boolean) { const p = this.error_occurred$p; if (p === null) this.error_occurred$v = v; else p[0] = v; }
  get error_occurred$(): Arr<boolean> { return (this.error_occurred$p ??= fieldBox(this.error_occurred$v, "bool")); }
  /** does caller want more info than that? */
  details_wanted: boolean = false;
  /** details of error, if so */
  error_data: ErrorData = null;
  $copy(s: any): void { this.type = s.type; this.error_occurred = s.error_occurred; this.details_wanted = s.details_wanted; this.error_data = s.error_data; }
  $clear(): void { this.type = 0; this.error_occurred = false; this.details_wanted = false; this.error_data = null; }
  static at(p: ErrorSaveContext, i: number): ErrorSaveContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["error_occurred", 4, "bool", 0], ["details_wanted", 5, "bool", 0], ["error_data", 8, "ptr", 0]];
}
