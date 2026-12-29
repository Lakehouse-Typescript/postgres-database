// Expressions as JavaScript. An expression that has run often enough is written out as one
// function, with the common operators as plain JavaScript operators. PostgreSQL does the same
// with LLVM (src/backend/jit/llvm/llvmjit_expr.c). Expressions of the same shape share one
// source text, and with it the code that V8 has already optimized.
import type { ExprState, ExprContext, AggState } from '../include/nodes/execnodes.ts';
import { ExprEvalStep } from '../include/executor/execExpr.ts';
import { AggStatePerGroupData } from '../include/executor/nodeAgg.ts';
import * as E from '../include/executor/execExpr.ts';
import * as X from '../backend/executor/execExprInterp.ts';
import { slot_getsomeattrs_int, TTSOpsBufferHeapTuple } from '../backend/executor/execTuples.ts';
import { HEAP_HASNULL, HEAP_NATTS_MASK } from '../include/access/htup_details.ts';
import { inlineReader } from './reader.ts';
import { NullableDatum } from '../include/postgres.ts';
import { MakeExpandedObjectReadOnlyInternal } from '../backend/utils/adt/expandeddatum.ts';
import { DatumGetFloat8, DatumGetInt16, DatumGetInt32, DatumGetInt64, DatumGetPointer, VARATT_IS_EXTENDED } from './datum.ts';
import { arrAt } from './c.ts';
import { INT2OID, INT4OID, INT8OID, TYPALIGN_SHORT, TYPALIGN_INT, TYPALIGN_DOUBLE } from '../include/catalog/pg_type_d.ts';
import { T_Const, T_ScalarArrayOpExpr } from '../include/nodes/nodes.ts';
import { list_nth_cell } from '../include/nodes/pg_list.inline.ts';
import type { Const, ScalarArrayOpExpr } from '../include/nodes/primnodes.ts';
import { ArrayType } from '../include/utils/array.ts';
import { array_iter } from '../include/utils/arrayaccess.ts';
import { array_iter_next, array_iter_setup } from '../include/utils/arrayaccess.inline.ts';
import { ArrayGetNItems } from '../backend/utils/adt/arrayutils.ts';

type Compiled = (state: ExprState, econtext: ExprContext, isnull: any) => any;

// ---------------------------------------------------------------- operators
// The kinds of values, see datum.ts: `int` up to 4 bytes, `oid` the same without a sign, `big` a bigint, `real` a double.
type Kind = 'int' | 'oid' | 'big' | 'real';
interface Operator {
  args: Kind[];
  result: Kind;
  /** Sets `v` from arguments that are not null. `again` calls the function itself. */
  write: (a: string, b: string, v: string, again: string) => string;
}
/** Operators by the OID of their function. */
const OPERATORS = new Map<number, Operator>();
const add = (oids: number[], args: Kind[], result: Kind, write: Operator['write']): void => { for (const oid of oids) OPERATORS.set(oid, { args, result, write }); };
const COMPARE = ['===', '!==', '<', '<=', '>', '>='];
/** Comparisons; one list of OIDs for each of the six. */
const compare = (args: Kind[], oids: number[][]): void => COMPARE.forEach((op, i) => add(oids[i], args, 'int', (a, b, v) => `${v} = ${a} ${op} ${b} ? 1 : 0;`));
// int2, int4, both ways between them, date
compare(['int', 'int'], [[63, 65, 158, 159, 1086], [145, 144, 164, 165, 1091], [64, 66, 160, 161, 1087], [148, 149, 166, 167, 1088], [146, 147, 162, 163, 1089], [151, 150, 168, 169, 1090]]);
compare(['oid', 'oid'], [[184], [185], [716], [717], [1638], [1639]]);
// int8, timestamp, timestamptz
compare(['big', 'big'], [[467, 2052, 1152], [468, 2053, 1153], [469, 2054, 1154], [471, 2055, 1155], [470, 2057, 1157], [472, 2056, 1156]]);
const wide = (x: string): string => `BigInt(${x})`;
COMPARE.forEach((op, i) => {
  add([[474, 475, 476, 478, 477, 479][i]], ['big', 'int'], 'int', (a, b, v) => `${v} = ${a} ${op} ${wide(b)} ? 1 : 0;`);
  add([[852, 853, 854, 856, 855, 857][i]], ['int', 'big'], 'int', (a, b, v) => `${v} = ${wide(a)} ${op} ${b} ? 1 : 0;`);
});
for (const [op, small, big, bigInt, intBig] of [['+', [177, 178, 179], 463, 1274, 1278], ['-', [181, 182, 183], 464, 1275, 1279], ['*', [141, 170, 171], 465, 1276, 1280]] as [string, number[], number, number, number][]) {
  add(small, ['int', 'int'], 'int', (a, b, v, again) => `${v} = ${a} ${op} ${b}; if (${v} !== (${v} | 0)) ${v} = ${again}; else ${v} |= 0;`);
  const checked = (a: string, b: string, v: string, again: string): string => `${v} = ${a} ${op} ${b}; if (${v} !== BigInt.asIntN(64, ${v})) ${v} = ${again};`;
  add([big], ['big', 'big'], 'big', checked);
  add([bigInt], ['big', 'int'], 'big', (a, b, v, again) => checked(a, wide(b), v, again));
  add([intBig], ['int', 'big'], 'big', (a, b, v, again) => checked(wide(a), b, v, again));
}
add([154, 172, 173], ['int', 'int'], 'int', (a, b, v, again) => `if (${b} === 0 || ${b} === -1) ${v} = ${again}; else ${v} = ${a} / ${b} | 0;`);
add([156], ['int', 'int'], 'int', (a, b, v, again) => `if (${b} === 0) ${v} = ${again}; else ${v} = ${a} % ${b} | 0;`);
add([212], ['int'], 'int', (a, _b, v, again) => `if (${a} === -2147483648) ${v} = ${again}; else ${v} = 0 - ${a};`);
add([313], ['int'], 'int', (a, _b, v) => `${v} = ${a};`); // int4(int2)
add([481, 754], ['int'], 'big', (a, _b, v) => `${v} = ${wide(a)};`); // int8(int4), int8(int2)
add([316], ['int'], 'real', (a, _b, v) => `${v} = ${a};`); // float8(int4)
add([482], ['big'], 'real', (a, _b, v) => `${v} = Number(${a});`); // float8(int8)
// NaN equals NaN and is larger than everything else
([[293, '=== B || (A !== A && B !== B) ? 1 : 0'], [294, '=== B || (A !== A && B !== B) ? 0 : 1'], [295, '< B || (B !== B && A === A) ? 1 : 0'], [296, '<= B || B !== B ? 1 : 0'], [297, '> B || (A !== A && B === B) ? 1 : 0'], [298, '>= B || A !== A ? 1 : 0']] as [number, string][])
  .forEach(([oid, text]) => add([oid], ['real', 'real'], 'int', (a, b, v) => `${v} = ${a} ${text.replaceAll('A', a).replaceAll('B', b)};`));
// a result that is infinite, NaN or zero goes to the function, which knows whether that is an error
add([218], ['real', 'real'], 'real', (a, b, v, again) => `${v} = ${a} + ${b}; if (${v} - ${v} !== 0) ${v} = ${again};`);
add([219], ['real', 'real'], 'real', (a, b, v, again) => `${v} = ${a} - ${b}; if (${v} - ${v} !== 0) ${v} = ${again};`);
add([216], ['real', 'real'], 'real', (a, b, v, again) => `${v} = ${a} * ${b}; if (${v} - ${v} !== 0 || ${v} === 0) ${v} = ${again};`);
add([217], ['real', 'real'], 'real', (a, b, v, again) => `${v} = ${a} / ${b}; if (${v} - ${v} !== 0 || ${v} === 0) ${v} = ${again};`);

const TYPES = { int: '', oid: '', big: 'bigint', real: 'number' };
/** Turns a value into its kind; the text for it, or null if the value will do. */
const convert = (kind: Kind, x: string): string | null => (kind === 'oid' ? `${x} >>> 0` : kind === 'int' ? null : `typeof ${x} === '${TYPES[kind]}' ? ${x} : ${kind}(${x})`);
const convertNow = (kind: Kind, x: any): any => (kind === 'oid' ? x >>> 0 : kind === 'big' ? DatumGetInt64(x) : kind === 'real' ? DatumGetFloat8(x) : x);

/** Transition functions of aggregates that take the larger or smaller value. */
const EXTREMES = new Map<number, [Kind, string]>([[768, ['int', '>']], [769, ['int', '<']], [1138, ['int', '>']], [1139, ['int', '<']], [1236, ['big', '>']], [1237, ['big', '<']]]);

// ---------------------------------------------------------------- steps that are calls
/** Steps that call one function and go on with the next. */
const CALLS = new Map<number, (s: ExprState, o: ExprEvalStep, c: ExprContext) => void>([
  [E.EEOP_WHOLEROW, X.ExecEvalWholeRowVar], [E.EEOP_PARAM_EXEC, X.ExecEvalParamExec], [E.EEOP_PARAM_EXTERN, X.ExecEvalParamExtern], [E.EEOP_PARAM_SET, X.ExecEvalParamSet],
  [E.EEOP_PARAM_CALLBACK, (s, o, c) => o.d.cparam.paramfunc(s, o, c)], [E.EEOP_FUNCEXPR_FUSAGE, X.ExecEvalFuncExprFusage], [E.EEOP_FUNCEXPR_STRICT_FUSAGE, X.ExecEvalFuncExprStrictFusage],
  [E.EEOP_NULLTEST_ROWISNULL, X.ExecEvalRowNull], [E.EEOP_NULLTEST_ROWISNOTNULL, X.ExecEvalRowNotNull], [E.EEOP_IOCOERCE_SAFE, X.ExecEvalCoerceViaIOSafe], [E.EEOP_SQLVALUEFUNCTION, X.ExecEvalSQLValueFunction],
  [E.EEOP_ARRAYEXPR, X.ExecEvalArrayExpr], [E.EEOP_ARRAYCOERCE, X.ExecEvalArrayCoerce], [E.EEOP_ROW, X.ExecEvalRow], [E.EEOP_MINMAX, X.ExecEvalMinMax], [E.EEOP_FIELDSELECT, X.ExecEvalFieldSelect],
  [E.EEOP_CONVERT_ROWTYPE, X.ExecEvalConvertRowtype], [E.EEOP_SCALARARRAYOP, X.ExecEvalScalarArrayOp], [E.EEOP_HASHED_SCALARARRAYOP, X.ExecEvalHashedScalarArrayOp], [E.EEOP_DOMAIN_NOTNULL, X.ExecEvalConstraintNotNull],
  [E.EEOP_DOMAIN_CHECK, X.ExecEvalConstraintCheck], [E.EEOP_GROUPING_FUNC, X.ExecEvalGroupingFunc], [E.EEOP_SUBPLAN, X.ExecEvalSubPlan], [E.EEOP_IS_JSON, X.ExecEvalJsonIsPredicate], [E.EEOP_JSON_CONSTRUCTOR, X.ExecEvalJsonConstructor],
  [E.EEOP_AGG_ORDERED_TRANS_DATUM, X.ExecEvalAggOrderedTransDatum], [E.EEOP_AGG_ORDERED_TRANS_TUPLE, X.ExecEvalAggOrderedTransTuple],
  [E.EEOP_SBSREF_OLD, (s, o, c) => o.d.sbsref.subscriptfunc(s, o, c)], [E.EEOP_SBSREF_ASSIGN, (s, o, c) => o.d.sbsref.subscriptfunc(s, o, c)], [E.EEOP_SBSREF_FETCH, (s, o, c) => o.d.sbsref.subscriptfunc(s, o, c)],
] as any);

const SYSTEM: Record<number, string> = { [E.EEOP_INNER_SYSVAR]: 'INNER', [E.EEOP_OUTER_SYSVAR]: 'OUTER', [E.EEOP_SCAN_SYSVAR]: 'SCAN', [E.EEOP_OLD_SYSVAR]: 'OLD', [E.EEOP_NEW_SYSVAR]: 'NEW' };

// ---------------------------------------------------------------- the writer
interface Argument { v: string; n: string; /** what to run before the value is used */ prepare: string }
const enum Place { Memory, Both, Local }
/** Where a step leaves a value, or its null flag. */
interface Cell { name: string; at: string; place: Place; kind: Kind | null }

const LONGEST = 400;

class Writer {
  /** What the function refers to: parameters of the text, so that expressions of one shape have the same text. */
  names: string[] = [];
  values: any[] = [];
  known = new Map<any, string>();
  cells = new Map<any, Cell>();
  locals: string[] = [];
  out: string[] = [];
  count = 0;

  use(value: any): string {
    let name = this.known.get(value);
    if (name === undefined) {
      name = `k${this.names.length}`;
      this.known.set(value, name);
      this.names.push(name);
      this.values.push(value);
    }
    return name;
  }
  /** A new constant, equal ones apart: whether two are equal does not belong to the shape. */
  constant(value: any): string {
    const name = `k${this.names.length}`;
    this.names.push(name);
    this.values.push(value);
    return name;
  }
  local(first: string): string {
    const name = `v${this.count++}`;
    this.locals.push(`${name} = ${first}`);
    return name;
  }
  get(cell: Cell): string { return cell.place === Place.Memory ? cell.at : cell.name; }
  set(cell: Cell, value: string): string { return cell.place === Place.Memory ? `${cell.at} = ${value};` : cell.place === Place.Both ? `${cell.at} = ${cell.name} = ${value};` : `${cell.name} = ${value};`; }
}

const isBox = (a: any): boolean => Array.isArray(a) && a.length === 1 && (a as any).$code !== undefined;

/** The function for an expression, or null if it has a step that is not written out. */
export function writeExpr(state: ExprState): { text: string; values: any[] } | null {
  const n = state.steps_len, w = new Writer(), steps: ExprEvalStep[] = [], targets = new Set<number>();
  if (n > LONGEST) return null;
  // who may see a cell: its owner, and the steps that are calls
  const inner = new Set<any>(), args = new Set<any>(), written = new Map<any, number>(), open = new Set<any>();
  const own = (set: Set<any>, a: NullableDatum): void => { if (a.value$p !== null) set.add(a.value$p); if (a.isnull$p !== null) set.add(a.isnull$p); };
  if ((state as any).resvalue$p !== null) inner.add((state as any).resvalue$p);
  if ((state as any).resnull$p !== null) inner.add((state as any).resnull$p);
  for (let i = 0; i < n; i++) {
    const op = ExprEvalStep.at(state.steps, i), code = op.opcode;
    steps.push(op);
    if (CALLS.has(code) || code === E.EEOP_SBSREF_SUBSCRIPTS || code in SYSTEM) { open.add(op.resvalue); open.add(op.resnull); continue; }
    written.set(op.resvalue, (written.get(op.resvalue) ?? 0) + 1);
    written.set(op.resnull, 1);
    switch (code) {
      case E.EEOP_FUNCEXPR: case E.EEOP_FUNCEXPR_STRICT: case E.EEOP_FUNCEXPR_STRICT_1: case E.EEOP_FUNCEXPR_STRICT_2: {
        const f = op.d.func, set = code !== E.EEOP_FUNCEXPR && OPERATORS.has(f.finfo.fn_oid) ? inner : args;
        for (let k = 0; k < f.nargs; k++) own(set, f.fcinfo_data.args[k]);
        break;
      }
      case E.EEOP_DISTINCT: case E.EEOP_NOT_DISTINCT: case E.EEOP_NULLIF:
        own(args, op.d.func.fcinfo_data.args[0]);
        own(args, op.d.func.fcinfo_data.args[1]);
        break;
      case E.EEOP_HASHDATUM_FIRST: case E.EEOP_HASHDATUM_FIRST_STRICT: case E.EEOP_HASHDATUM_NEXT32: case E.EEOP_HASHDATUM_NEXT32_STRICT:
        own(args, op.d.hashdatum.fcinfo_data.args[0]);
        break;
    }
  }
  const cellOf = (box: any, first: string): Cell => {
    let cell = w.cells.get(box);
    if (cell !== undefined) return cell;
    const place = !isBox(box) || open.has(box) || !written.has(box) ? Place.Memory : inner.has(box) ? Place.Local : args.has(box) ? Place.Both : Place.Memory;
    const slice = box !== null && !Array.isArray(box) && box.$a !== undefined && Array.isArray(box.$a) ? box : null; // a place in a longer array
    cell = { kind: null, place, name: place === Place.Memory ? '' : w.local(first), at: place === Place.Local ? '' : slice !== null ? `${w.use(slice.$a)}[${slice.$i}]` : `${w.use(box)}[0]` };
    w.cells.set(box, cell);
    return cell;
  };
  const V = (box: any): Cell => cellOf(box, '0'), N = (box: any): Cell => cellOf(box, 'false');
  /** An argument of a function: its value, and whether it is null. One that no step sets is a constant. */
  const argument = (a: NullableDatum, kind: Kind | null = null): Argument => {
    let v: string, prepare = '';
    if (a.value$p !== null && (written.has(a.value$p) || open.has(a.value$p))) {
      const cell = V(a.value$p);
      v = w.get(cell);
      const text = kind === null || kind === cell.kind ? null : convert(kind, v);
      if (text !== null) { const to = w.local('0'); prepare = `${to} = ${text}; `; v = to; }
    } else v = w.constant(kind === null || a.isnull ? a.value : convertNow(kind, a.value));
    return { v, prepare, n: a.isnull$p !== null && (written.has(a.isnull$p) || open.has(a.isnull$p)) ? w.get(N(a.isnull$p)) : String(a.isnull) };
  };
  const jump = (to: number): string => { if (to <= at) back = true; targets.add(to); return `break L${to};`; };
  let at = 0, back = false;
  const SLOTS: Record<string, string> = { INNER: 'inner', OUTER: 'outer', SCAN: 'scan', OLD: 'old', NEW: 'new_' };
  const slots = new Set<string>(), fetched = new Set<string>();
  const slot = (name: string): string => { slots.add(name); return SLOTS[name]; };
  const values = (name: string): string => (fetched.has(name) ? `${SLOTS[name]}$v` : `${slot(name)}.tts_values`), nulls = (name: string): string => (fetched.has(name) ? `${SLOTS[name]}$n` : `${slot(name)}.tts_isnull`);
  let result = false;
  const lines: string[][] = [];
  const line = (s: string): void => { w.out.push(s); };

  const fetch = (name: string, op: ExprEvalStep): void => {
    const s = slot(name), { last_var: last, fixed, kind, known_desc: desc } = op.d.fetch;
    // A scan starts each row with an empty slot. Parent nodes often reuse
    // columns the scan already fetched, so keep their fetch step small.
    const read = name === 'SCAN' && fixed && kind === TTSOpsBufferHeapTuple ? inlineReader(desc, last, (value) => w.use(value)) : null;
    const slow = `${w.use(slot_getsomeattrs_int)}(${s}, ${last});`;
    if (read === null) line(`if (${s}.tts_nvalid < ${last}) ${slow}`);
    else line(`if (${s}.tts_nvalid < ${last}) {
      const slot = ${s};
      const t = slot.tts_nvalid === 0 && slot.tts_ops === ${w.use(kind)} && slot.tts_tupleDescriptor === ${w.use(desc)} && slot.tuple?.t_data;
      if (t && !(t.t_infomask & ${HEAP_HASNULL}) && (t.t_infomask2 & ${HEAP_NATTS_MASK}) >= ${last}) {
        ${read}
      } else ${slow}
    }`);
    if (targets.size === 0 && !fetched.has(name) && name !== 'OLD' && name !== 'NEW') { fetched.add(name); line(`const ${s}$v = ${s}.tts_values, ${s}$n = ${s}.tts_isnull;`); }
  };
  const variable = (name: string, op: ExprEvalStep): void => { const k = op.d.var.attnum; const v = values(name), nn = nulls(name); line(`${w.set(V(op.resvalue), `${v}[${k}]`)} ${w.set(N(op.resnull), `${nn}[${k}]`)}`); };
  const assign = (name: string, op: ExprEvalStep): void => { const a = op.d.assign_var; result = true; const v = values(name), nn = nulls(name); line(`result$v[${a.resultnum}] = ${v}[${a.attnum}]; result$n[${a.resultnum}] = ${nn}[${a.attnum}];`); };
  const setNull = (op: ExprEvalStep): string => w.set(N(op.resnull), 'true');
  /** The call of a function with its arguments in place. */
  const call = (op: ExprEvalStep, fcinfo: any, fn: any): string => { const f = w.use(fcinfo); return `${f}.isnull = false; ${w.set(V(op.resvalue), `${w.use(fn)}(${f})`)} ${w.set(N(op.resnull), `${f}.isnull`)}`; };

  for (; at < n; at++) {
    const op = steps[at], code = op.opcode;
    w.out = [];
    lines.push(w.out);
    let helper = CALLS.get(code);
    if (code === E.EEOP_SCALARARRAYOP || code === E.EEOP_HASHED_SCALARARRAYOP) {
      helper = integerMembership(op) ?? helper;
    }
    if (helper !== undefined) {
      V(op.resvalue); N(op.resnull);
      line(`${w.use(helper)}(state, ${w.constant(op)}, econtext);`);
      continue;
    }
    switch (code) {
      case E.EEOP_DONE_RETURN: line(`isnull[0] = ${w.get(N((state as any).resnull$))}; return ${w.get(V((state as any).resvalue$))};`); break;
      case E.EEOP_DONE_NO_RETURN: line('return 0;'); break;
      case E.EEOP_INNER_FETCHSOME: fetch('INNER', op); break;
      case E.EEOP_OUTER_FETCHSOME: fetch('OUTER', op); break;
      case E.EEOP_SCAN_FETCHSOME: fetch('SCAN', op); break;
      case E.EEOP_OLD_FETCHSOME: fetch('OLD', op); break;
      case E.EEOP_NEW_FETCHSOME: fetch('NEW', op); break;
      case E.EEOP_INNER_VAR: variable('INNER', op); break;
      case E.EEOP_OUTER_VAR: variable('OUTER', op); break;
      case E.EEOP_SCAN_VAR: variable('SCAN', op); break;
      case E.EEOP_OLD_VAR: variable('OLD', op); break;
      case E.EEOP_NEW_VAR: variable('NEW', op); break;
      case E.EEOP_INNER_SYSVAR: case E.EEOP_OUTER_SYSVAR: case E.EEOP_SCAN_SYSVAR: case E.EEOP_OLD_SYSVAR: case E.EEOP_NEW_SYSVAR:
        line(`${w.use(X.ExecEvalSysVar)}(state, ${w.constant(op)}, econtext, ${slot(SYSTEM[code])});`);
        break;
      case E.EEOP_SBSREF_SUBSCRIPTS: line(`if (!${w.use(op.d.sbsref_subscript.subscriptfunc)}(state, ${w.constant(op)}, econtext)) ${jump(op.d.sbsref_subscript.jumpdone)}`); break;
      case E.EEOP_ASSIGN_INNER_VAR: assign('INNER', op); break;
      case E.EEOP_ASSIGN_OUTER_VAR: assign('OUTER', op); break;
      case E.EEOP_ASSIGN_SCAN_VAR: assign('SCAN', op); break;
      case E.EEOP_ASSIGN_OLD_VAR: assign('OLD', op); break;
      case E.EEOP_ASSIGN_NEW_VAR: assign('NEW', op); break;
      case E.EEOP_ASSIGN_TMP: case E.EEOP_ASSIGN_TMP_MAKE_RO: {
        const k = op.d.assign_tmp.resultnum, v = w.get(V((state as any).resvalue$)), nn = w.get(N((state as any).resnull$));
        result = true;
        line(`result$n[${k}] = ${nn}; result$v[${k}] = ${code === E.EEOP_ASSIGN_TMP ? v : `${nn} ? ${v} : ${w.use(MakeExpandedObjectReadOnlyInternal)}(${v})`};`);
        break;
      }
      case E.EEOP_CONST: {
        const c = op.d.constval;
        line(`${w.set(N(op.resnull), String(c.isnull))} ${w.set(V(op.resvalue), w.constant(c.value))}`);
        break;
      }
      case E.EEOP_FUNCEXPR: line(call(op, op.d.func.fcinfo_data, op.d.func.fn_addr)); break;
      case E.EEOP_FUNCEXPR_STRICT: case E.EEOP_FUNCEXPR_STRICT_1: case E.EEOP_FUNCEXPR_STRICT_2: {
        const f = op.d.func, operator = OPERATORS.get(f.finfo.fn_oid), list = Array.from({ length: f.nargs }, (_, k) => argument(f.fcinfo_data.args[k], operator?.args[k]));
        const any = list.map((a) => a.n).filter((x) => x !== 'false');
        let body: string;
        if (operator !== undefined) {
          const cell = V(op.resvalue), v = cell.place === Place.Memory ? w.local('0') : cell.name, b = list[1]?.v ?? '';
          body = list.map((a) => a.prepare).join('') + operator.write(list[0].v, b, v, `${w.use(again)}(${w.use(f.fcinfo_data)}, ${list[0].v}, ${b === '' ? '0' : b})`);
          if (cell.place !== Place.Local) body += ` ${cell.at} = ${v};`;
          if (written.get(op.resvalue) === 1 && cell.place !== Place.Memory) cell.kind = operator.result;
          body += ` ${w.set(N(op.resnull), 'false')}`;
          line(`/* ${f.finfo.fn_oid} */`);
        } else body = call(op, f.fcinfo_data, f.fn_addr);
        line(any.length === 0 ? body : `if (${any.join(' || ')}) ${setNull(op)} else { ${body} }`);
        break;
      }
      case E.EEOP_BOOL_AND_STEP_FIRST: case E.EEOP_BOOL_AND_STEP: case E.EEOP_BOOL_OR_STEP_FIRST: case E.EEOP_BOOL_OR_STEP: {
        const and = code === E.EEOP_BOOL_AND_STEP_FIRST || code === E.EEOP_BOOL_AND_STEP, flag = w.use(op.d.boolexpr.anynull);
        if (code === E.EEOP_BOOL_AND_STEP_FIRST || code === E.EEOP_BOOL_OR_STEP_FIRST) line(`${flag}[0] = false;`);
        line(`if (${w.get(N(op.resnull))}) ${flag}[0] = true; else if (${w.get(V(op.resvalue))} ${and ? '===' : '!=='} 0) ${jump(op.d.boolexpr.jumpdone)}`);
        break;
      }
      case E.EEOP_BOOL_AND_STEP_LAST: case E.EEOP_BOOL_OR_STEP_LAST:
        line(`if (!${w.get(N(op.resnull))} && ${w.get(V(op.resvalue))} ${code === E.EEOP_BOOL_AND_STEP_LAST ? '!==' : '==='} 0 && ${w.use(op.d.boolexpr.anynull)}[0]) { ${w.set(V(op.resvalue), '0')} ${setNull(op)} }`);
        break;
      case E.EEOP_BOOL_NOT_STEP: line(w.set(V(op.resvalue), `${w.get(V(op.resvalue))} === 0 ? 1 : 0`)); break;
      case E.EEOP_QUAL: line(`if (${w.get(N(op.resnull))} || ${w.get(V(op.resvalue))} === 0) { ${w.set(N(op.resnull), 'false')} ${w.set(V(op.resvalue), '0')} ${jump(op.d.qualexpr.jumpdone)} }`); break;
      case E.EEOP_JUMP: line(jump(op.d.jump.jumpdone)); break;
      case E.EEOP_JUMP_IF_NULL: line(`if (${w.get(N(op.resnull))}) ${jump(op.d.jump.jumpdone)}`); break;
      case E.EEOP_JUMP_IF_NOT_NULL: line(`if (!${w.get(N(op.resnull))}) ${jump(op.d.jump.jumpdone)}`); break;
      case E.EEOP_JUMP_IF_NOT_TRUE: line(`if (${w.get(N(op.resnull))} || ${w.get(V(op.resvalue))} === 0) ${jump(op.d.jump.jumpdone)}`); break;
      case E.EEOP_NULLTEST_ISNULL: line(`${w.set(V(op.resvalue), `${w.get(N(op.resnull))} ? 1 : 0`)} ${w.set(N(op.resnull), 'false')}`); break;
      case E.EEOP_NULLTEST_ISNOTNULL: line(`${w.set(V(op.resvalue), `${w.get(N(op.resnull))} ? 0 : 1`)} ${w.set(N(op.resnull), 'false')}`); break;
      case E.EEOP_BOOLTEST_IS_TRUE: case E.EEOP_BOOLTEST_IS_NOT_FALSE: line(`if (${w.get(N(op.resnull))}) { ${w.set(V(op.resvalue), code === E.EEOP_BOOLTEST_IS_TRUE ? '0' : '1')} ${w.set(N(op.resnull), 'false')} }`); break;
      case E.EEOP_BOOLTEST_IS_NOT_TRUE: case E.EEOP_BOOLTEST_IS_FALSE:
        line(`if (${w.get(N(op.resnull))}) { ${w.set(V(op.resvalue), code === E.EEOP_BOOLTEST_IS_FALSE ? '0' : '1')} ${w.set(N(op.resnull), 'false')} } else ${w.set(V(op.resvalue), `${w.get(V(op.resvalue))} === 0 ? 1 : 0`)}`);
        break;
      case E.EEOP_CASE_TESTVAL: case E.EEOP_DOMAIN_TESTVAL: line(`${w.set(V(op.resvalue), w.get(V(op.d.casetest.value)))} ${w.set(N(op.resnull), w.get(N(op.d.casetest.isnull)))}`); break;
      case E.EEOP_CASE_TESTVAL_EXT: line(`${w.set(V(op.resvalue), 'econtext.caseValue_datum')} ${w.set(N(op.resnull), 'econtext.caseValue_isNull')}`); break;
      case E.EEOP_DOMAIN_TESTVAL_EXT: line(`${w.set(V(op.resvalue), 'econtext.domainValue_datum')} ${w.set(N(op.resnull), 'econtext.domainValue_isNull')}`); break;
      case E.EEOP_MAKE_READONLY: {
        const m = op.d.make_readonly, isnull = w.get(N(m.isnull));
        line(`if (!${isnull}) ${w.set(V(op.resvalue), `${w.use(MakeExpandedObjectReadOnlyInternal)}(${w.get(V(m.value))})`)} ${w.set(N(op.resnull), isnull)}`);
        break;
      }
      case E.EEOP_IOCOERCE: line(`${op.d.iocoerce.finfo_in.fn_strict ? `if (!${w.get(N(op.resnull))}) ` : ''}${w.set(V(op.resvalue), `${w.use(throughText)}(${w.use(op.d.iocoerce.fcinfo_data_out)}, ${w.use(op.d.iocoerce.fcinfo_data_in)}, ${w.get(V(op.resvalue))}, ${w.get(N(op.resnull))})`)}`); break;
      case E.EEOP_DISTINCT: case E.EEOP_NOT_DISTINCT: {
        const f = op.d.func, a = argument(f.fcinfo_data.args[0]), b = argument(f.fcinfo_data.args[1]), k = w.use(f.fcinfo_data), yes = code === E.EEOP_DISTINCT, v = V(op.resvalue), nn = N(op.resnull);
        line(`if (${a.n} && ${b.n}) { ${w.set(v, yes ? '0' : '1')} ${w.set(nn, 'false')} } else if (${a.n} || ${b.n}) { ${w.set(v, yes ? '1' : '0')} ${w.set(nn, 'false')} }`);
        line(`else { ${k}.isnull = false; ${w.set(v, yes ? `${w.use(f.fn_addr)}(${k}) === 0 ? 1 : 0` : `${w.use(f.fn_addr)}(${k})`)} ${w.set(nn, `${k}.isnull`)} }`);
        break;
      }
      case E.EEOP_NULLIF: {
        const f = op.d.func, a = argument(f.fcinfo_data.args[0]), b = argument(f.fcinfo_data.args[1]), k = w.use(f.fcinfo_data), v = V(op.resvalue), nn = N(op.resnull), x = w.local('0');
        if (f.make_ro) return null;
        line(`${x} = ${a.v}; ${w.set(nn, a.n)} if (!${a.n} && !${b.n}) { ${k}.isnull = false; if (${w.use(f.fn_addr)}(${k}) !== 0 && !${k}.isnull) { ${x} = 0; ${setNull(op)} } } ${w.set(v, x)}`);
        break;
      }
      case E.EEOP_AGGREF: { const k = op.d.aggref.aggno; line(`${w.set(V(op.resvalue), `econtext.ecxt_aggvalues[${k}]`)} ${w.set(N(op.resnull), `econtext.ecxt_aggnulls[${k}]`)}`); break; }
      case E.EEOP_WINDOW_FUNC: { const f = w.use(op.d.window_func.wfstate); line(`${w.set(V(op.resvalue), `econtext.ecxt_aggvalues[${f}.wfuncno]`)} ${w.set(N(op.resnull), `econtext.ecxt_aggnulls[${f}.wfuncno]`)}`); break; }
      case E.EEOP_HASHDATUM_SET_INITVAL: line(`${w.set(V(op.resvalue), w.constant(op.d.hashdatum_initvalue.init_value))} ${w.set(N(op.resnull), 'false')}`); break;
      case E.EEOP_HASHDATUM_FIRST: case E.EEOP_HASHDATUM_FIRST_STRICT: case E.EEOP_HASHDATUM_NEXT32: case E.EEOP_HASHDATUM_NEXT32_STRICT: {
        const h = op.d.hashdatum, a = argument(h.fcinfo_data.args[0]), k = w.use(h.fcinfo_data), strict = code === E.EEOP_HASHDATUM_FIRST_STRICT || code === E.EEOP_HASHDATUM_NEXT32_STRICT, v = V(op.resvalue), nn = N(op.resnull), value = `${w.use(h.fn_addr)}(${k})`;
        if (strict) line(`if (${a.n}) { ${w.set(N((state as any).resnull$), 'true')} ${w.set(V((state as any).resvalue$), '0')} ${jump(h.jumpdone)} }`);
        if (code === E.EEOP_HASHDATUM_FIRST || code === E.EEOP_HASHDATUM_FIRST_STRICT) line(`${w.set(v, strict ? value : `${a.n} ? 0 : ${value}`)} ${w.set(nn, 'false')}`);
        else {
          if (h.iresult.value$p === null) return null;
          const x = w.local('0');
          line(`${x} = ${w.get(V(h.iresult.value$p))} | 0; ${x} = ${x} << 1 | ${x} >>> 31; ${strict ? '' : `if (!${a.n}) `}${x} ^= ${value}; ${w.set(v, x)} ${w.set(nn, 'false')}`);
        }
        break;
      }
      case E.EEOP_AGG_STRICT_INPUT_CHECK_ARGS: case E.EEOP_AGG_STRICT_INPUT_CHECK_ARGS_1: {
        const c = op.d.agg_strict_input_check;
        for (let k = 0; k < c.nargs; k++) { const a = NullableDatum.at(c.args, k); if (a.isnull$p === null) return null; line(`if (${w.get(N(a.isnull$p))}) ${jump(c.jumpnull)}`); }
        break;
      }
      case E.EEOP_AGG_STRICT_INPUT_CHECK_NULLS: { const c = op.d.agg_strict_input_check, a = w.use(c.nulls); for (let k = 0; k < c.nargs; k++) line(`if (${a}[${k}]) ${jump(c.jumpnull)}`); break; }
      case E.EEOP_AGG_PLAIN_PERGROUP_NULLCHECK: { const c = op.d.agg_plain_pergroup_nullcheck; line(`if (${w.use(state.parent)}.all_pergroups[${c.setoff}] === null) ${jump(c.jumpnull)}`); break; }
      case E.EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYVAL: case E.EEOP_AGG_PLAIN_TRANS_STRICT_BYVAL: case E.EEOP_AGG_PLAIN_TRANS_BYVAL:
      case E.EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYREF: case E.EEOP_AGG_PLAIN_TRANS_STRICT_BYREF: case E.EEOP_AGG_PLAIN_TRANS_BYREF:
        transition(w, state.parent as any, op, line, argument);
        break;
      default: return null;
    }
  }
  if (back || targets.has(n)) return null;
  const heads = [...targets].sort((a, b) => b - a), top: string[] = [];
  for (const s of slots) top.push(`const ${SLOTS[s]} = econtext.ecxt_${s.toLowerCase()}tuple;`);
  if (result) top.push('const result$v = state.resultslot.tts_values, result$n = state.resultslot.tts_isnull;');
  if (w.locals.length > 0) top.push(`let ${w.locals.join(', ')};`);
  // the values of a slot are looked up in front of the first jump
  let from = 0;
  const body: string[] = [];
  if (heads.length > 0) { while (from < n && !lines[from].some((l) => /\bbreak L\d/.test(l))) from++; }
  for (let i = 0; i < from; i++) body.push(...lines[i]);
  if (heads.length > 0) body.push(heads.map((t) => `L${t}: {`).join(' '));
  for (let i = from; i < n; i++) { if (targets.has(i)) body.push('}'); body.push(...lines[i]); }
  return { text: `return function (state, econtext, isnull) {\n${top.join('\n')}\n${body.join('\n')}\n};\n//${w.names.join(',')}`, values: w.values };
}

// Only a constant RHS can be shared across rows. Bind its values to this
// expression, never to the cache of compiled functions with the same shape.
function integerMembership(op: ExprEvalStep): (() => void) | null {
  const hashed = op.opcode === E.EEOP_HASHED_SCALARARRAYOP;
  const step = hashed ? op.d.hashedscalararrayop : op.d.scalararrayop;
  const expr = step.finfo.fn_expr as ScalarArrayOpExpr;
  if (expr?.type !== T_ScalarArrayOpExpr || !step.finfo.fn_strict) return null;
  const rhs: Const = list_nth_cell(expr.args, 1).ptr_value;
  if (rhs.type !== T_Const || rhs.constisnull) return null;

  // Hashed NOT IN uses the equality function and negates the lookup.
  const oid = step.finfo.fn_oid, include = expr.useOr;
  const equality = include || hashed;
  let type: number, width: number, align: number, key: (value: any) => number | bigint;
  if (oid === (equality ? 63 : 145)) {
    type = INT2OID; width = 2; align = TYPALIGN_SHORT; key = DatumGetInt16;
  } else if (oid === (equality ? 65 : 144)) {
    type = INT4OID; width = 4; align = TYPALIGN_INT; key = DatumGetInt32;
  } else if (oid === (equality ? 467 : 468)) {
    type = INT8OID; width = 8; align = TYPALIGN_DOUBLE; key = DatumGetInt64;
  } else return null;

  const ptr = DatumGetPointer(rhs.constvalue);
  if (VARATT_IS_EXTENDED(ptr)) return null;
  const arr = ArrayType.of(ptr);
  if (arr.elemtype !== type) return null;
  const n = ArrayGetNItems(arr.ndim, arrAt(arr.$add(ArrayType.$size), 'i32'));
  // Bound the extra memory alongside an existing executor hash table.
  if (n === 0 || n > 4096) return null;
  const values = new Set<number | bigint>(), it = new array_iter(), isnull = [false];
  array_iter_setup(it, arr, width, true, align);
  let hasNull = false;
  for (let i = 0; i < n; i++) {
    const value = array_iter_next(it, isnull, i);
    if (isnull[0]) hasNull = true;
    else values.add(value);
  }
  const scalar = step.fcinfo_data.args[0];
  return () => {
    const found = !scalar.isnull && values.has(key(scalar.value));
    // A match decides the result even when another array element is NULL.
    op.resnull[0] = scalar.isnull || (!found && hasNull);
    op.resvalue[0] = found === include ? 1 : 0;
  };
}

/** One step of an aggregate. */
function transition(w: Writer, agg: AggState, op: ExprEvalStep, line: (s: string) => void, argument: (a: NullableDatum, kind?: Kind) => Argument): void {
  const t = op.d.agg_trans, code = op.opcode, trans = t.pertrans, byval = code === E.EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYVAL || code === E.EEOP_AGG_PLAIN_TRANS_STRICT_BYVAL || code === E.EEOP_AGG_PLAIN_TRANS_BYVAL;
  const init = code === E.EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYVAL || code === E.EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYREF, strict = init || code === E.EEOP_AGG_PLAIN_TRANS_STRICT_BYVAL || code === E.EEOP_AGG_PLAIN_TRANS_STRICT_BYREF;
  const a = w.use(agg), p = w.local('null'), k = w.use(trans), c = w.constant(t.aggcontext), oid = trans.transfn_oid, slow = `${w.use(byval ? X.ExecAggPlainTransByVal : X.ExecAggPlainTransByRef)}(${a}, ${k}, ${p}, ${c}, ${t.setno});`;
  line(`/* ${oid} */ ${p} = ${w.use(AggStatePerGroupData)}.at(${a}.all_pergroups[${t.setoff}], ${t.transno});`);
  let step = slow;
  if (byval) {
    const tv = `${p}.transValue`, input = trans.numTransInputs === 1 ? trans.transfn_fcinfo.args[1] : null;
    if (oid === 1219 || oid === 2804) { // count(*), count(x)
      const v = w.local('0n');
      step = `${v} = ${tv}; if (typeof ${v} === 'bigint' && ${v} !== 9223372036854775807n) ${tv} = ${v} + 1n; else ${slow}`;
    } else if ((oid === 1841 || oid === 1840) && input !== null) { // sum(int4), sum(int2)
      const arg = argument(input, 'int');
      line(`if (!${arg.n}) { if (${p}.transValueIsNull) { ${tv} = BigInt(${arg.v}); ${p}.transValueIsNull = false; } else ${tv} = big(${tv}) + BigInt(${arg.v}); }`);
      return;
    } else if (oid === 218 && input !== null) { // sum(float8)
      const arg = argument(input, 'real'), v = w.local('0');
      step = `${arg.prepare}${v} = ${tv}; ${v} = (${convert('real', v)}) + ${arg.v}; if (${v} - ${v} === 0) ${tv} = ${v}; else ${slow}`;
    } else if (EXTREMES.has(oid) && input !== null) {
      const [kind, op] = EXTREMES.get(oid)!, arg = argument(input, kind), v = w.local('0'), old = convert(kind, v);
      step = `${arg.prepare}${v} = ${tv}; if (${arg.v} ${op} ${old === null ? v : `(${old})`}) ${tv} = ${arg.v};`;
    }
  }
  if (!strict) { line(step); return; }
  const first = init ? `if (${p}.noTransValue) ${w.use(X.ExecAggInitGroup)}(${a}, ${k}, ${p}, ${c}); else ` : '';
  line(`${first}if (!${p}.transValueIsNull) { ${step} }`);
}

/** The function behind an operator, for the cases that raise an error or need care. */
function again(fcinfo: any, a: any, b: any): any {
  fcinfo.args[0].value = a;
  if (fcinfo.nargs > 1) fcinfo.args[1].value = b;
  fcinfo.isnull = false;
  return fcinfo.flinfo.fn_addr(fcinfo);
}
/** A value written as text and read as another type. */
function throughText(out: any, into: any, value: any, isnull: boolean): any {
  let text: any = 0;
  if (!isnull) {
    out.args[0].value = value;
    out.args[0].isnull = false;
    out.isnull = false;
    text = out.flinfo.fn_addr(out);
  }
  into.args[0].value = text ?? 0;
  into.args[0].isnull = isnull;
  into.isnull = false;
  return into.flinfo.fn_addr(into);
}

// ---------------------------------------------------------------- the cache
/** Functions by source text. The names of the parameters follow from it. */
const made = new Map<string, (...values: any[]) => any>();
const MANY = 1000;
// Optional Node instrumentation. Publish only cache outcomes, never query text.
const compileChannel = (globalThis as any).process?.getBuiltinModule?.('node:diagnostics_channel')?.channel('postgres-database.compile');
let allowed = true;
/** An expression is compiled when it runs for this time. */
export let compileAfter = Number((globalThis as any).process?.env?.POSTGRES_COMPILE_AFTER ?? 1000);

/** A function from its text, or null where a page forbids that. The text comes from plans and descriptors and has numbers only, no names or strings of users. */
export function compileText(names: string[], values: any[], text: string): any {
  if (!allowed) return null;
  let make = made.get(text);
  const hit = make !== undefined;
  if (make === undefined) {
    try {
      make = new Function(...names, text) as any;
    } catch (error) {
      if (error instanceof SyntaxError) throw error;
      allowed = false;
      return null;
    }
    if (made.size >= MANY) made.delete(made.keys().next().value!);
    made.set(text, make!);
  }
  if (compileChannel?.hasSubscribers) compileChannel.publish({ hit });
  return make!(...values);
}

export function compileExpr(state: ExprState): Compiled | null {
  if (!allowed) return null;
  const e = writeExpr(state);
  return e && compileText(['big', 'real', ...e.values.map((_, i) => `k${i}`)], [DatumGetInt64, DatumGetFloat8, ...e.values], e.text);
}
