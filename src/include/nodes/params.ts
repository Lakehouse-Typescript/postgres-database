import { Arr, Datum, Layout, Ptr, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { ExprState } from './execnodes.ts';
import type { Param } from './primnodes.ts';
import type { ParseState } from '../parser/parse_node.ts';
import type { Oid } from '../postgres_ext.ts';

export const PARAM_FLAG_CONST = 1;
export type ParamFetchHook = (a0: ParamListInfoData, a1: number, a2: boolean, a3: ParamExternData) => ParamExternData;
export type ParamCompileHook = (a0: ParamListInfoData, a1: Param, a2: ExprState, a3: Arr<Datum>, a4: Arr<boolean>) => void;
export type ParserSetupHook = (a0: ParseState, a1: any) => void;

export class ParamExternData extends Struct {
  /** parameter value */
  value$v: Datum = 0;
  value$p: Arr<Datum> = null;
  get value(): Datum { const p = this.value$p; return p === null ? this.value$v : p[0]; }
  set value(v: Datum) { const p = this.value$p; if (p === null) this.value$v = v; else p[0] = v; }
  get value$(): Arr<Datum> { return (this.value$p ??= fieldBox(this.value$v, "datum")); }
  /** is it NULL? */
  isnull$v: boolean = false;
  isnull$p: Arr<boolean> = null;
  get isnull(): boolean { const p = this.isnull$p; return p === null ? this.isnull$v : p[0]; }
  set isnull(v: boolean) { const p = this.isnull$p; if (p === null) this.isnull$v = v; else p[0] = v; }
  get isnull$(): Arr<boolean> { return (this.isnull$p ??= fieldBox(this.isnull$v, "bool")); }
  /** flag bits, see above */
  pflags$v: number = 0;
  pflags$p: Arr<number> = null;
  get pflags(): number { const p = this.pflags$p; return p === null ? this.pflags$v : p[0]; }
  set pflags(v: number) { const p = this.pflags$p; if (p === null) this.pflags$v = v; else p[0] = v; }
  get pflags$(): Arr<number> { return (this.pflags$p ??= fieldBox(this.pflags$v, "u16")); }
  /** parameter's datatype, or 0 */
  ptype$v: Oid = 0;
  ptype$p: Arr<Oid> = null;
  get ptype(): Oid { const p = this.ptype$p; return p === null ? this.ptype$v : p[0]; }
  set ptype(v: Oid) { const p = this.ptype$p; if (p === null) this.ptype$v = v; else p[0] = v; }
  get ptype$(): Arr<Oid> { return (this.ptype$p ??= fieldBox(this.ptype$v, "u32")); }
  $copy(s: any): void { this.value = s.value; this.isnull = s.isnull; this.pflags = s.pflags; this.ptype = s.ptype; }
  $clear(): void { this.value = 0; this.isnull = false; this.pflags = 0; this.ptype = 0; }
  static at(p: ParamExternData, i: number): ParamExternData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["value", 0, "datum", 0], ["isnull", 8, "bool", 0], ["pflags", 10, "u16", 0], ["ptype", 12, "u32", 0]];
}

export class ParamListInfoData extends Struct {
  /** parameter fetch hook */
  paramFetch: ParamFetchHook = null;
  paramFetchArg: any = null;
  /** parameter compile hook */
  paramCompile: ParamCompileHook = null;
  paramCompileArg: any = null;
  /** parser setup hook */
  parserSetup: ParserSetupHook = null;
  parserSetupArg: any = null;
  /** params as a single string for errors */
  paramValuesStr: Ptr = null;
  /** nominal/maximum # of Params represented */
  numParams: number = 0;
  params: ParamExternData[] = null;
  $copy(s: any): void { this.paramFetch = s.paramFetch; this.paramFetchArg = s.paramFetchArg; this.paramCompile = s.paramCompile; this.paramCompileArg = s.paramCompileArg; this.parserSetup = s.parserSetup; this.parserSetupArg = s.parserSetupArg; this.paramValuesStr = s.paramValuesStr; this.numParams = s.numParams; }
  $clear(): void { this.paramFetch = null; this.paramFetchArg = null; this.paramCompile = null; this.paramCompileArg = null; this.parserSetup = null; this.parserSetupArg = null; this.paramValuesStr = null; this.numParams = 0; }
  static at(p: ParamListInfoData, i: number): ParamListInfoData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["paramFetch", 0, "ptr", 0], ["paramFetchArg", 8, "ptr", 0], ["paramCompile", 16, "ptr", 0], ["paramCompileArg", 24, "ptr", 0], ["parserSetup", 32, "ptr", 0], ["parserSetupArg", 40, "ptr", 0], ["paramValuesStr", 48, "ptr", 0], ["numParams", 56, "i32", 0], ["params", 64, "obj[]", -1, () => ParamExternData]];
}

export class ParamExecData extends Struct {
  /** should be "SubPlanState *" */
  execPlan: any = null;
  value: Datum = 0;
  isnull$v: boolean = false;
  isnull$p: Arr<boolean> = null;
  get isnull(): boolean { const p = this.isnull$p; return p === null ? this.isnull$v : p[0]; }
  set isnull(v: boolean) { const p = this.isnull$p; if (p === null) this.isnull$v = v; else p[0] = v; }
  get isnull$(): Arr<boolean> { return (this.isnull$p ??= fieldBox(this.isnull$v, "bool")); }
  $copy(s: any): void { this.execPlan = s.execPlan; this.value = s.value; this.isnull = s.isnull; }
  $clear(): void { this.execPlan = null; this.value = 0; this.isnull = false; }
  static at(p: ParamExecData, i: number): ParamExecData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["execPlan", 0, "ptr", 0], ["value", 8, "datum", 0], ["isnull", 16, "bool", 0]];
}

/** type of argument for ParamsErrorCallback */
export class ParamsErrorCbData extends Struct {
  portalName: Ptr = null;
  params: ParamListInfoData = null;
  $copy(s: any): void { this.portalName = s.portalName; this.params = s.params; }
  $clear(): void { this.portalName = null; this.params = null; }
  static at(p: ParamsErrorCbData, i: number): ParamsErrorCbData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["portalName", 0, "ptr", 0], ["params", 8, "ptr", 0]];
}
