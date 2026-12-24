// Expressions: C syntax tree to TypeScript text.
import { setterName, plain, kind, isPtr, isRec, strip, sizeOf, recs, className, recKind, baseRec, fieldName, fns, vars, enumMod, macros, modOf, typedefs, SRC, type K, type Ty, type Unit, type Fn } from './program.ts';
import { ALLOC, REALLOC, RESERVED, MERGED, TEMPLATE, MOVED , EITHER, SHORT_POINTERS, PAIRS } from './config.ts';

/** An emitted expression: text, precedence, kind and what is known about its value. */
export interface E { s: string; p: number; k: K; put?: [string, string, string?]; cv?: bigint | number; nul?: boolean; str?: string; split?: Local; /** array and index, for a place inside an array */ at?: [string, E]; /** what a void * was before the cast */ was?: E; /** a Datum made from a pointer */ dp?: boolean }
export interface Local { n: string; k: K; box: boolean; split: boolean; param: boolean; assigned: boolean; id: number; bytes?: boolean; plain?: boolean }

export const P = { prim: 20, post: 16, un: 15, mul: 13, add: 12, sh: 11, rel: 10, eq: 9, and: 8, xor: 7, or: 6, land: 5, lor: 4, cond: 3, asg: 2, comma: 1 };
const BOOL: K = { c: 'bool', ty: { k: 'b', n: 'bool' } };
const INTK: K = { c: 'num', bits: 32, signed: true, ty: { k: 'b', n: 'int' }, code: 'i32' };
const N64K: K = { c: 'n64', bits: 64, signed: false, ty: { k: 'b', n: 'unsigned long' }, code: 'un64' };
const BIGK: K = { c: 'big', bits: 64, signed: true, ty: { k: 'b', n: 'long' }, code: 'i64' };
const ANYK: K = { c: 'any', ty: { k: 'ptr', t: { k: 'b', n: 'void' } }, code: 'ptr' };
const w = (e: E, p: number) => (e.p < p ? `(${e.s})` : e.s);
const ident = /^[A-Za-z_$][\w$]*$/;
/** Sizes of the plain numbers that are copied as one value. */
const SCALARS: Record<string, number> = { i16: 2, u16: 2, i32: 4, u32: 4, i64: 8, u64: 8, n64: 8, un64: 8, f32: 4, f64: 8 };
/** Whether this is a field that holds an array and an index, see PAIRS. */
/** What a BigInt was made of, if that can be compared as it is. */
function asNumber(s: string): string | null {
  if (/^-?\d{1,15}n$/.test(s)) return s.slice(0, -1);
  if (!s.startsWith('BigInt(') || !s.endsWith(')')) return null;
  const inner = s.slice(7, -1); let depth = 0;
  for (const c of inner) { if (c === '(') depth++; else if (c === ')' && --depth < 0) return null; }
  return /^[\w$.]+$/.test(inner) ? inner : `(${inner})`;
}
export const isPair = (x: any): boolean => x?.k === 'm' && PAIRS.has(`${className.get(x.r)}.${recs.get(x.r)?.f[x.i]?.n}`);
/** How bytes give a number of each kind. */
export const GETTERS: Record<string, string> = Object.fromEntries(['i8', 'u8', 'i16', 'u16', 'i32', 'u32', 'f32', 'f64', 'i64', 'u64', 'n64', 'un64', 'bool'].map((x) => [x, x[0].toUpperCase() + x.slice(1)]).concat([['e32', 'I32']]));
const intMax = 1n << 53n, T31 = 1n << 31n;
/** Whether a text without strings is one operand: no spaces outside parentheses. */
const single = (s: string): boolean => { let d = 0; for (const c of s) if (c === '(' || c === '[') d++; else if (c === ')' || c === ']') d--; else if (c === ' ' && d === 0) return false; return true; };

/** A pointer rounded to a multiple of something: the arithmetic on its address becomes one call. */
function aligned(s: string): string | null {
  const c = /^(.*) \? addrOf\((.*?)\) : (alignDown\(.*\))$/.exec(s); if (c) { const r = aligned(c[3]); return r && `(${c[1]} ? ${c[2]} : ${r})`; }
  let m = /^alignDown\(addrOf\((.*)\) \+ (\d+), (\d+)\)$/.exec(s); if (m && +m[2] === +m[3] - 1) return `alignPtr(${m[1]}, ${m[3]})`;
  m = /^alignDown\(addrOf\((.*)\) \+ \((.*) - 1\), \2\)$/.exec(s); if (m) return `alignPtr(${m[1]}, ${m[2]})`;
  m = /^alignDown\(addrOf\((.*)\), (\w+)\)$/.exec(s); if (m) return `alignPtrDown(${m[1]}, ${m[2]})`;
  return null;
}

/** Structs that others start with: an object of such a type may be larger than the type says. */
let parentSet: Set<string> | null = null;
function parents(): Set<string> { if (!parentSet) { parentSet = new Set(); for (const r of recs.keys()) { const b = baseRec(r); if (b) parentSet.add(b.n); } } return parentSet; }

/** Imports and helpers of the module being written. */
export class Mod {
  mod: string;
  unit: Unit | null;
  uses = new Map<string, Set<string>>();
  types = new Map<string, Set<string>>();
  rt = new Set<string>();
  head: string[] = [];
  /** Classes of pointers to fields, by name. */
  refs = new Map<string, string>();
  ref(prop: string, code: string): string {
    const name = [...this.refs.keys()].find((n) => this.refs.get(n)!.includes(`return this.$s.${prop};`) && this.refs.get(n)!.includes(`return '${code}';`)); if (name) return name;
    let n = `${prop}$ref`; while (this.refs.has(n)) n += '$';
    this.refs.set(n, `class ${n} extends ${this.h('bare')}(${this.h('FieldRef')}) { constructor(s: any) { super(); this.$s = s; } get $code(): string { return '${code}'; } get 0(): any { return this.$s.${prop}; } set 0(v: any) { this.$s.${prop} = v; } }`); return n;
  }
  warnings: string[] = [];
  local = new Set<string>();
  constructor(mod: string, unit: Unit | null) { this.mod = mod; this.unit = unit; }
  use(mod: string, n: string): string { if (!mod) { this.warnings.push(`no module for ${n}`); return n; } if (mod !== this.mod) { let s = this.uses.get(mod); if (!s) this.uses.set(mod, (s = new Set())); s.add(n); } return n; }
  type(mod: string, n: string): string { if (mod !== this.mod && !this.uses.get(mod)?.has(n)) { let s = this.types.get(mod); if (!s) this.types.set(mod, (s = new Set())); s.add(n); } return n; }
  h(n: string): string { this.rt.add(n); return n; }
  /** The C file, for error reports. */
  source = ''; reports = false;
  named(): string { this.reports = true; return '$c'; }
}
export const runtime = { names: new Map<string, string>() };
export const missing = new Map<string, Set<string>>();

/** Fields whose address is taken somewhere, as struct|field. Their class has x.f$, a pointer to x.f. */
const addressed = new Set<string>(), spared = new Set<any>();
/** The place that takes the result of a checked sum or product: such a call becomes a comparison and needs no pointer. */
export function checkedPlace(n: any, typed = true): any {
  if (n.k !== 'call' || n.a.length !== 3) return null; const f = stripCasts(n.f), m = f.k === 'v' ? /^pg_(add|sub|mul)_([su])(16|32|64)_overflow$/.exec(f.n) : null, at = m && stripCasts(n.a[2]);
  if (!m || at.k !== 'u' || at.o !== '&' || sideEffects(at.x) || !/^(v|m|\[\]|u)$/.test(at.x.k)) return null;
  if (!typed) return at; const k = kind(at.x.t); return k.c === (m[3] === '64' ? 'big' : 'num') && !k.flt && k.bits === Number(m[3]) && k.signed === (m[2] === 's') ? at : null;
}
export const hasPointer = (tag: string, prop: string): boolean => addressed.has(`${tag}|${prop}`) && !SHORT_POINTERS.test(`${className.get(tag)}.${prop}`);
/** Numbers in an array of a view, see Ctx.cell(). */
export const isCell = (k: K): boolean => (k.c === 'num' || k.c === 'n64' || k.c === 'big' || k.c === 'bool') && !!k.code && k.code !== 'i128' && k.code !== 'u128';
export function findAddressed(n: any): void {
  if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { for (const x of n) findAddressed(x); return; }
  const place = checkedPlace(n, false); if (place) spared.add(place);
  if (n.k === 'u' && n.o === '&' && !spared.has(n)) { const x = stripParens(n.x); if (x.k === 'm') { const f = recs.get(x.r)?.f[x.i]; if (f) addressed.add(`${x.r}|${fieldName(x.r, f.n)}`); } }
  for (const key in n) if (typeof n[key] === 'object') findAddressed(n[key]);
}

export function recMod(tag: string): string { const r = recs.get(tag)!; if (r.opaque || !r.file) return 'src/include/system'; const moved = MOVED.find(([re]) => re.test(`${r.file}#${className.get(tag)}`)); return moved ? moved[1] : modOf(r.file); }
export function cls(m: Mod, tag: string): string { const c = className.get(tag)!; const h = runtime.names.get(c); return m.use(h ?? recMod(tag), c); }
function clsType(m: Mod, tag: string): string { const c = className.get(tag)!; const h = runtime.names.get(c); return m.type(h ?? recMod(tag), c); }

const plainInts = /^(u?int(8|16|32|64|128)(_t)?|bits(8|16|32)|Size|size_t|ssize_t|bool|uint|uchar|char|float4|float8|pid_t|uid_t|gid_t|mode_t|off_t|pgoff_t|sig_atomic_t|time_t|yytype_\w+|yy_\w+|__\w+|Vector8)$/;
export function tsType(m: Mod, k: K): string {
  switch (k.c) {
    case 'void': return 'void';
    case 'bool': return 'boolean';
    case 'num': case 'n64': case 'big': {
      const base = k.c === 'big' ? 'bigint' : 'number';
      if (k.name && !plainInts.test(k.name)) { const td = typedefs.get(k.name); if (td && td.file.startsWith(SRC) && !td.file.endsWith('.c') && !TEMPLATE.test(td.file)) return m.type(modOf(td.file), plain(k.name)); }
      return base;
    }
    case 'datum': return m.h('Datum');
    case 'cp': return m.h('Ptr');
    case 'sp': { const el = kind(k.el!); return `${m.h('Arr')}<${tsType(m, el)}>`; }
    case 'obj': case 'view': case 'dual': case 'robj': case 'rview': case 'rdual': return clsType(m, k.rec!);
    case 'any': return 'any';
    case 'va': return m.h('VaList');
    case 'arr': { const el = kind(k.el!); if (el.bits === 8 && el.c === 'num') return m.h('Ptr'); if (el.c === 'robj' || el.c === 'rdual') return tsType(m, el) + '[]'; if (el.c === 'rview') return tsType(m, el); return `${m.h('Arr')}<${tsType(m, el)}>`; }
    case 'fn': {
      const f = strip(k.ty).k === 'ptr' ? strip(strip(k.ty).t!) : strip(k.ty);
      if (k.name) { const td = typedefs.get(k.name); if (td && td.file.startsWith(SRC) && !td.file.endsWith('.c')) return m.type(modOf(td.file), plain(k.name)); }
      return fnType(m, f);
    }
  }
}
export function fnType(m: Mod, f: Ty): string {
  return `(${(f.p ?? []).map((p, i, a) => `a${i}: ${tsType(m, kind(p))}${f.v && i === a.length - 1 && kind(p).c === 'cp' ? ' | string' : ''}`).concat(f.v ? ['...args: any[]'] : []).join(', ')}) => ${tsType(m, kind(f.r!))}`;
}

/** Text for the zero value of a kind, as C static storage would have it. */
export function zero(m: Mod, k: K): string {
  switch (k.c) {
    case 'bool': return 'false';
    case 'big': return '0n';
    case 'num': case 'n64': case 'datum': return '0';
    case 'robj': case 'rdual': return `new ${cls(m, k.rec!)}()`;
    case 'rview': return `${cls(m, k.rec!)}.alloc()`;
    case 'cp': return k.rec && strip(k.ty).k === 'rec' ? `${m.h('newBytes')}(${sizeOf(k.ty)})` : 'null';
    case 'arr': return newArr(m, kind(k.el!), Math.max(0, k.n!));
    default: return 'null';
  }
}
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** Runs of equal steps, each number in digits of five bits. */
function packNumbers(xs: number[], len: number): string {
  let out = ''; const put = (v: number) => { do { const d = v % 32; v = Math.floor(v / 32); out += DIGITS[v ? d + 32 : d]; } while (v); };
  const at = (i: number) => (i < 0 ? 0 : xs[i] ?? 0);
  for (let i = 0; i < len;) { const d = at(i) - at(i - 1); let n = 1; while (i + n < len && at(i + n) - at(i + n - 1) === d) n++; put((d < 0 ? -d * 2 - 1 : d * 2) * 2 + (n > 1 ? 1 : 0)); if (n > 1) put(n - 2); i += n; }
  return out;
}
const typedArray: Record<string, string> = { i8: 'Int8Array', u8: 'Uint8Array', i16: 'Int16Array', u16: 'Uint16Array', i32: 'Int32Array', u32: 'Uint32Array', e32: 'Int32Array', i64: 'BigInt64Array', u64: 'BigUint64Array', f32: 'Float32Array', f64: 'Float64Array' };
export function newArr(m: Mod, el: K, n: number | string): string {
  if (el.c === 'num' && el.bits === 8) return `${m.h('newBytes')}(${n})`;
  if (typedArray[el.code!]) return typeof n === 'number' && n * (el.bits ?? 64) <= 512 ? `new ${typedArray[el.code!]}(${n})` : `${m.h('numbers')}(${typedArray[el.code!]}, ${n})`;
  if (el.c === 'robj' || el.c === 'rdual') return `${m.h('allocArray')}(${cls(m, el.rec!)}, ${n})`;
  if (el.c === 'rview') return `${cls(m, el.rec!)}.array(${n})`;
  if (el.c === 'arr') return `${m.h('newArrays')}(${n}, () => ${zero(m, el)})`;
  return `${m.h('newArray')}${el.c === 'datum' ? `<${m.h('Datum')}>` : ''}(${n}, ${zero(m, el)})`;
}

export function num(v: bigint | number, k: K): string {
  if (k.c === 'big') return `${v}n`;
  return allOnes(BigInt(v), k) ? '18446744073709551615' : String(v);
}
/** The largest unsigned 64-bit value, which stands for "none" or "no limit". As a number it is 2^64, and is stored as all ones. */
export const allOnes = (v: bigint, k: K): boolean => k.c === 'n64' && !k.signed && v >= (1n << 64n) - 1024n;
function normConst(v: bigint, k: K): bigint {
  if (!k.bits || k.flt) return v;
  if (k.c === 'n64' && !k.signed && v < 0n) return v;
  return k.signed ? BigInt.asIntN(k.bits, v) : BigInt.asUintN(k.bits, v);
}

export class Ctx {
  m: Mod;
  locals = new Map<number, Local>();
  fnName = '';
  ret: K | null = null;
  rest = false;
  constructor(m: Mod) { this.m = m; }
  warn(s: string): void { this.m.warnings.push(`${this.fnName}: ${s}`); }
  h(n: string): string { return this.m.h(n); }

  // -------------------------------------------------------------- conversion
  /** Convert to the representation of another kind (not a C cast: values stay equal). */
  co(e: E, k: K): string { return this.to(e, k).s; }
  coP(e: E, k: K, p: number): string { return w(this.to(e, k), p); }
  to(e: E, k: K): E {
    const f = e.k;
    if (e.split && isPtr(k)) return { ...this.whole(e), k };
    if (k.c === 'bool') return f.c === 'bool' ? e : this.bool(e);
    if (f.c === 'bool') { if (k.c === 'big') return { s: `BigInt(${e.s})`, p: P.prim, k }; if (k.c === 'num' || k.c === 'n64' || k.c === 'datum') return e.s === 'true' ? { s: '1', p: 20, k, cv: 1n } : e.s === 'false' ? { s: '0', p: 20, k, cv: 0n } : { s: `+${w(e, P.un)}`, p: P.un, k }; return e; }
    if (k.c === 'big' && f.c !== 'big' && f.c !== 'datum' && !isPtr(f)) {
      if (e.cv !== undefined && typeof e.cv === 'bigint') return { s: `${normConst(e.cv, k)}n`, p: e.cv < 0n ? P.un : P.prim, k, cv: e.cv };
      if (/^strtou?l\(/.test(e.s) && e.p >= 20) return { s: e.s.replace(/^strtou?l/, (x) => this.h(x + 'l')), p: 20, k };
      // a mask of n bits has to be exact beyond 53 of them
      const mask = /^shl64\(1, (.*)\) - 1$/.exec(e.s); if (mask) return { s: `(1n << BigInt(${mask[1]})) - 1n`, p: P.add, k };
      return { s: !k.signed && f.signed && k.bits === 64 ? `BigInt.asUintN(64, BigInt(${e.s}))` : `BigInt(${e.s})`, p: P.prim, k };
    }
    if (f.c === 'big' && (k.c === 'num' || k.c === 'n64')) { if (e.cv !== undefined) return { s: String(e.cv), p: e.cv < 0 ? P.un : P.prim, k, cv: e.cv }; return { s: k.name === 'XLogRecPtr' && f.signed ? `Number(BigInt.asUintN(64, ${e.s}))` : `Number(${e.s})`, p: P.prim, k }; }
    if (e.nul && (k.c === 'num' || k.c === 'n64' || k.c === 'datum')) return { s: '0', p: 20, k };
    if (isPtr(k) && e.cv === 0n && !isPtr(f)) return { s: 'null', p: 20, k, nul: true };
    if (k.c === 'sp' && f.c === 'sp') { const a = kind(f.el!).c, b = kind(k.el!).c; if (a === 'n64' && b === 'big') return { s: `${this.h('asBigs')}(${e.s})`, p: 20, k }; if (a === 'big' && b === 'n64') return { s: `${this.h('asNumbers')}(${e.s})`, p: 20, k }; }
    return e;
  }
  /** A proper true/false. */
  bool(e: E): E {
    const k = e.k;
    if (k.c === 'bool') return e;
    if (e.split) return { s: `${e.split.n}$ !== null`, p: P.eq, k: BOOL };
    if (e.nul) return { s: 'false', p: 20, k: BOOL };
    if (e.cv !== undefined) return { s: e.cv ? 'true' : 'false', p: 20, k: BOOL };
    if (k.c === 'big') return { s: `${w(e, P.eq)} !== 0n`, p: P.eq, k: BOOL };
    if (e.s.endsWith(', 1)') && e.p === 20 && e.s[0] === '(') return { s: `${e.s.slice(0, -2)}true)`, p: 20, k: BOOL };
    if (k.c === 'num' || k.c === 'n64') return { s: `${w(e, P.eq)} !== 0`, p: P.eq, k: BOOL };
    if (k.c === 'datum') return { s: `!!${w(e, P.un)}`, p: P.un, k: BOOL };
    return { s: `${w(e, P.eq)} !== null`, p: P.eq, k: BOOL };
  }
  /** Good enough for if, while and ?: conditions. */
  cond(n: any): E {
    const c = stripCasts(n); if (c.k === 'b' && c.o === ',') { const e = this.ex(c); if (e.s.endsWith(', 1)')) return { s: `${e.s.slice(0, -2)}true)`, p: 20, k: BOOL }; }
    const e = this.ex(n);
    if (e.k.c === 'bool') return e;
    if (e.split || e.k.flt || e.cv !== undefined) return this.bool(e);
    return e;
  }
  /** C integer conversion to a type that may not hold the value. */
  narrow(e: E, k: K): E {
    const f = e.k;
    if (e.cv !== undefined && typeof e.cv === 'bigint' && (k.c === 'num' || k.c === 'n64' || k.c === 'big')) {
      const v = normConst(e.cv, k);
      if (v === e.cv && f.c !== 'big' && k.c !== 'big') return { ...e, k: k.sugar || k.c === 'num' ? k : f.c === 'num' ? k : e.k };
      if (allOnes(v, k)) return { s: e.k.c === 'n64' && !e.k.signed ? e.s : num(v, k), p: 20, k, cv: v };
      if (k.c === 'n64' && (v > intMax || v < -intMax)) return { s: `${v}n`, p: v < 0n ? P.un : P.prim, k: { ...BIGK, signed: k.signed, code: k.signed ? 'i64' : 'u64' }, cv: v };
      return { s: num(v, k), p: v < 0n ? P.un : P.prim, k, cv: v };
    }
    if (f.c === 'bool') return e;
    if (f.c === 'datum' && e.dp) return this.narrow({ s: `${this.h('addrOf')}(${e.s})`, p: 20, k: { ...N64K } }, k);
    if (f.c === 'datum') return k.c === 'big' ? { ...e, k } : k.bits! < 64 ? this.narrow({ ...e, k: { ...N64K } }, k) : { ...e, k };
    if (isPtr(f)) return { s: `${this.h('addrOf')}(${this.whole(e).s})`, p: P.prim, k };
    if (k.c === 'big') {
      if (f.c === 'big') { if (f.bits! < k.bits! || (f.signed === k.signed && f.bits === k.bits)) return { ...e, k }; return { s: `BigInt.${k.signed ? 'asIntN' : 'asUintN'}(${k.bits}, ${e.s})`, p: P.prim, k }; }
      return this.to(e, k);
    }
    if (k.c === 'n64') { if (f.c === 'big') return k.sugar ? this.to(e, k) : e; if (f.c === 'n64' && !f.signed && k.signed && e.cv === undefined && /^[\w$.]+$/.test(e.s)) return { s: `${this.h('signed64')}(${e.s})`, p: P.prim, k }; return { ...e, k }; }
    const b = k.bits!;
    if (f.c === 'big') return { s: b === 32 ? `Number(BigInt.${k.signed ? 'asIntN' : 'asUintN'}(32, ${e.s}))` : `Number(BigInt.${k.signed ? 'asIntN' : 'asUintN'}(${b}, ${e.s}))`, p: P.prim, k };
    const fits = f.c === 'num' && !f.flt && (k.signed ? f.bits! < b || (f.bits === b && f.signed) : !f.signed && f.bits! <= b);
    if (fits) return { ...e, k };
    if (b === 32) return k.signed ? { s: `${w(e, P.or + 1)} | 0`, p: P.or, k } : { s: `${w(e, P.sh)} >>> 0`, p: P.sh, k };
    if (!k.signed) return { s: `${w(e, P.and + 1)} & ${b === 8 ? '0xff' : '0xffff'}`, p: P.and, k };
    return { s: `${this.h(b === 8 ? 'toInt8' : 'toInt16')}(${e.s})`, p: P.prim, k };
  }

  // -------------------------------------------------------------- pointers
  /** A split pointer variable as one value again. */
  whole(e: E): E {
    if (!e.split) return e;
    const l = e.split;
    if (l.k.c === 'cp') return { s: `${this.h('ptrTo')}(${l.n}$, ${e.s})`, p: P.prim, k: e.k };
    return { s: e.s === '0' ? `${l.n}$` : `${this.h('subArr')}(${l.n}$, ${e.s})`, p: P.prim, k: e.k };
  }
  elKind(k: K): K {
    if (k.c === 'cp') return { ...INTK, bits: 8, signed: k.signed, code: k.signed ? 'i8' : 'u8' };
    if (k.c === 'sp') return kind(k.el!);
    if (k.c === 'obj' || k.c === 'view' || k.c === 'dual') return { c: ('r' + k.c) as any, rec: k.rec, ty: strip(k.ty).t! };
    return ANYK;
  }
  /** pointer + offset */
  ptrAdd(b: E, i: E, neg = false): E {
    if (i.cv === 0n) return b;
    const idx = this.to(i, i.k.c === 'big' ? N64K : i.k);
    const sg = neg ? '-' : '+';
    if (b.split) return { s: b.s === '0' && !neg ? idx.s : `${w(b, P.add)} ${sg} ${w(idx, P.add + 1)}`, p: b.s === '0' && !neg ? idx.p : P.add, k: b.k, split: b.split };
    const off = neg ? `-${w(idx, P.un + 1)}` : idx.k.c === 'bool' ? `+${w(idx, P.un)}` : idx.s;
    switch (b.k.c) {
      case 'cp': case 'any': { const a = this.added(b.s); if (a) return { s: `${a[0]}.$add(${single(a[1]) ? a[1] : `(${a[1]})`} + ${single(off) ? off : `(${off})`})`, p: 20, k: b.k }; return { s: `${w(b, 20)}.$add(${off})`, p: 20, k: b.k }; }
      case 'sp': { const o: E = neg ? { s: off, p: P.un, k: INTK } : idx.k.c === 'bool' ? { s: off, p: P.un, k: INTK } : idx; return { s: `${this.h('subArr')}(${b.s}, ${off})`, p: 20, k: b.k, at: b.at ? [b.at[0], { s: `${w(b.at[1], P.add)} + ${w(o, P.add + 1)}`, p: P.add, k: INTK }] : [b.s, o] }; }
      case 'view': case 'obj': case 'dual': return { s: this.nth(b, off), p: 20, k: b.k };
      default: return { s: `${this.h('elemAt')}(${b.s}, ${off})`, p: 20, k: b.k };
    }
  }
  /** The i-th struct counted from a pointer to structs. */
  nth(b: E, i: string): string { return `${cls(this.m, b.k.rec!)}.at(${b.s}, ${i})`; }
  /** The view of class C that starts at the place s. */
  viewOf(C: string, s: string): string { const a = this.added(s); return a ? `${C}.from(${a[0]}, ${a[1]})` : `${C}.of(${s})`; }
  /** The parts of x.$add(n). */
  added(s: string): [string, string] | null {
    if (!s.endsWith(')') || /["'`]/.test(s)) return null; let d = 0, i = s.length - 1; for (; i >= 0; i--) { const c = s[i]; if (c === ')') d++; else if (c === '(' && --d === 0) break; }
    return i > 5 && s.slice(i - 5, i) === '.$add' && single(s.slice(0, i - 5)) ? [s.slice(0, i - 5), s.slice(i + 1, -1)] : null;
  }
  /** pointer[index] as an lvalue-capable expression */
  indexed(b: E, i: E): E {
    const el = this.elKind(b.k);
    const idx = this.to(i, i.k.c === 'big' ? N64K : i.k.c === 'bool' ? INTK : i.k);
    if (b.split) {
      const l = b.split; const at = i.cv === 0n ? b.s : b.s === '0' ? idx.s : `${w(b, P.add)} + ${w(idx, P.add + 1)}`;
      return b.k.c === 'cp' ? { s: `${l.n}$.${el.code}[${at}]`, p: 20, k: el } : { s: `${l.n}$[${at}]`, p: 20, k: el };
    }
    switch (b.k.c) {
      case 'cp': return { s: ident.test(b.s) ? `${b.s}.$m.${el.code}[${b.s}.$o${i.cv === 0n ? '' : ` + ${w(idx, P.add + 1)}`}]` : `${w(b, 20)}.$${el.code}(${idx.s})`, p: 20, k: el, put: ident.test(b.s) ? undefined : [w(b, 20), idx.s] };
      case 'sp': {
        // fields that follow each other used as an array
        const f = i.cv === 0n ? null : /^refAt\((\w+), (\d+), ("\w+")\)$/.exec(b.s); if (f) return { s: `${this.h('arrAt')}(${f[1]}.$add(${f[2]}), ${f[3]})[${idx.s}]`, p: 20, k: el };
        return { s: `${w(b, 20)}[${idx.s}]`, p: 20, k: el };
      }
      case 'obj': case 'dual': case 'view': return i.cv === 0n ? { ...b, k: el } : { s: this.nth(b, idx.s), p: 20, k: el };
      case 'fn': return { ...b };
    }
    this.warn('index of ' + b.k.c); return { s: `${b.s}[${idx.s}]`, p: 20, k: el };
  }
  offs(e: E): string { return e.split ? w(e, P.rel + 1) : `${w(e, 20)}.$o`; }

  deref(n: any): E {
    // *p++ on a split pointer reads straight from the buffer
    const e = this.ex(n);
    if (e.k.c === 'fn') return e;
    if (e.k.c === 'va' ) return e;
    return this.indexed(e, { s: '0', p: 20, k: INTK, cv: 0n });
  }

  castPtr(n: any, e: E, k: K): E {
    if (e.k.c === 'any' && e.was && k.c !== 'any') return this.castPtr(n, e.was, k);
    const f = e.k; const m = this.m;
    if (e.nul) return { s: 'null', p: 20, k, nul: true };
    if (k.c === 'any') { const x = this.whole(e); const was = isRec(f) || isPtr(f) ? e.was ?? { ...x, k: f } : undefined; const c = f.c === 'sp' ? kind(f.el!) : null; return c && c.code && c.code !== 'ptr' && c.code !== 'datum' && /^[\w$.]+$/.test(x.s) ? { s: `${this.h('typed')}(${x.s}, "${c.code}")`, p: 20, k, was } : { ...x, k, was }; }
    const x = this.whole(e);
    if (f.c === 'fn' && k.c === 'fn') return { s: `${w(x, P.rel)} as any`, p: P.rel, k };
    if (k.c === f.c && k.rec === f.rec && k.c !== 'sp') return { ...e, k };
    const T = () => cls(m, k.rec!);
    const as = (): E => ({ s: `${w(x, P.rel)} as ${tsType(m, k)}`, p: P.rel, k });
    const conv = (s: string): E => ({ s, p: 20, k });
    if (f.c === 'fn' && k.c === 'fn') return { s: `${w(x, P.rel)} as any`, p: P.rel, k };
    if (f.c === 'fn' || k.c === 'fn') return { ...x, k };
    switch (k.c) {
      case 'cp':
        if (f.c === 'cp') return { ...e, k };
        if (f.c === 'any') return { ...x, k };
        if (f.c === 'view') return { ...x, k };
        if (f.c === 'obj' || f.c === 'dual') return conv(this.raw(x.s));
        if (f.c === 'sp') return conv(`${this.h('bytesOf')}(${x.s}, "${kind(f.el!).code}")`);
        break;
      case 'view': if (f.c === 'view' && this.derives(f.rec!, k.rec!)) return { ...x, k }; return conv(this.viewOf(T(), f.c === 'obj' ? this.raw(x.s) : f.c === 'sp' ? `${this.h('bytesOf')}(${x.s}, "${kind(f.el!).code}")` : x.s));
      case 'dual': case 'obj':
        if (f.c === 'cp' || f.c === 'view') return conv(`${this.h('asObj')}(${T()}, ${x.s})`);
        if (f.c === 'any') return { ...x, k };
        if (f.c === 'sp') { this.warn(`cast ${tsType(m, f)} to ${k.rec}`); return { ...x, k }; }
        if (f.c === 'dual' && !this.derives(f.rec!, k.rec!)) { const first = recs.get(k.rec!)?.f?.[0]; if (first && strip(first.t).k === 'rec' && (strip(first.t) as any).n === f.rec) return { s: `${this.h('containerOf')}(${x.s}, ${T()}, 0)`, p: 20, k }; }
        return this.derives(f.rec!, k.rec!) ? { ...x, k } : { s: `${w(x, P.rel)} as any as ${tsType(m, k)}`, p: P.rel, k };
      case 'sp': {
        const el = kind(k.el!);
        if (f.c === 'any') return el.c === 'num' || el.c === 'big' || el.c === 'n64' || el.c === 'bool' ? conv(`${this.h('asArr')}(${x.s}, "${el.code}")`) : { ...x, k };
        if (f.c === 'cp' || f.c === 'view') return conv(`${this.h('arrAt')}(${x.s}, "${el.code ?? 'ptr'}")`);
        if (f.c === 'sp' && el.c === 'any') { const fe = kind(f.el!); if (fe.c === 'view' || fe.c === 'dual') { const C = cls(m, fe.rec!); if (fe.c === 'dual') m.use(recMod(fe.rec!), C + '$V'); return conv(`${this.h('viewRef')}(${x.s}, ${C}${fe.c === 'dual' ? '$V' : ''})`); } if (fe.c === 'sp') return conv(`${this.h('arrRef')}(${x.s}, "${kind(fe.el!).code ?? 'ptr'}")`); }
        if (f.c === 'sp' && kind(f.el!).c !== el.c && (el.c === 'big' || el.c === 'n64') && ['big', 'n64'].includes(kind(f.el!).c)) return conv(`${this.h(el.c === 'big' ? 'asBigs' : 'asNumbers')}(${x.s})`);
        if (f.c === 'sp') { const fe = kind(f.el!); return fe.code === el.code || (fe.bits === el.bits && fe.c === 'num' && el.c === 'num' && fe.code !== 'f32' && el.code !== 'f32' && (fe.code === 'e32' || el.code === 'e32')) ? { ...e, k } : typedArray[el.code!] && typedArray[fe.code!] ? conv(`${this.h('recast')}(${x.s}, "${el.code}")`) : { ...x, k }; }
        return conv(`${this.h('arrAt')}(${this.raw(x.s)}, "${el.code ?? 'ptr'}")`);
      }
    }
    return as();
  }
  derives(from: string, to: string): boolean { let r: string | undefined = from; while (r) { if (r === to) return true; r = baseRec(r)?.n; } return false; }

  /** The bytes of a struct, or those behind it. */
  raw(s: string): string { const m = /^(?:elemAt|\w+\.at)\((\w+), (\w+)\)$/.exec(s); return m ? `${this.h('rawAt')}(${m[1]}, ${m[2]})` : `${this.h('rawOf')}(${s})`; }
  /** The allocation function of a hash table made from the template. */
  tableAlloc(name: string): boolean { return name.endsWith('_allocate') && !!(fns.get(`${this.m.mod}:${name}`) ?? fns.get(name))?.file.endsWith('/simplehash.h'); }
  /** (T *) palloc(...) and friends */
  alloc(call: any, k: K): E | null {
    const f = stripCasts(call.f); if (f.k !== 'v' || f.w !== 'f') return null;
    const name: string = f.n; const m = this.m;
    if (name === '__make_node') { const tag = this.ex(call.a[1]); return { s: `${this.h('makeNode')}(${cls(m, k.rec!)}, ${tag.s})`, p: 20, k }; }
    if (name === '__container_of') {
      const off = stripCasts(call.a[1]); const p = this.whole(this.ex(stripCasts(call.a[0])));
      if (off.k === 'offsetof') { if (off.v === 0 && this.derives(k.rec!, p.k.rec ?? '')) return { ...p, k }; return { s: `${this.h('containerOf')}(${p.s}, ${cls(m, k.rec!)}, ${off.v})`, p: 20, k }; }
    }
    if (name in ALLOC || this.tableAlloc(name)) {
      if (k.c === 'cp' || k.c === 'any') return null;
      let size: E, factor: { n: E } | null;
      if (ALLOC[name] === -2) { size = this.arith('*', this.ex(call.a[0]), this.ex(call.a[1]), N64K); factor = this.countOf(call.a[1], k) ? { n: this.ex(call.a[0]) } : this.countOf(call.a[0], k) ? { n: this.ex(call.a[1]) } : null; } else { const at = ALLOC[name] ?? 1; size = this.ex(call.a[at]); factor = this.countOf(call.a[at], k); }
      // bytes asked from a memory context stay in it
      const how = /^palloc/.test(name) && name !== 'palloc_aligned' ? 'palloc(' : /^MemoryContextAlloc/.test(name) && name !== 'MemoryContextAllocAligned' ? `allocIn(${this.ex(call.a[0]).s}, ` : 'alloc(';
      return this.allocate(k, size, factor, how, call.a[ALLOC[name] ?? 1]);
    }
    if (name in REALLOC) {
      if (k.c === 'cp' || k.c === 'any') return null;
      const p = this.whole(this.ex(stripCasts(call.a[name.startsWith('guc') ? 1 : 0]))); const size = REALLOC[name] === -2 ? this.arith('*', this.ex(call.a[1]), this.ex(call.a[2]), N64K).s : this.co(this.ex(call.a[REALLOC[name]]), N64K);
      if (k.c === 'sp') return { s: `${this.h('reallocArr')}(${p.s}, "${kind(k.el!).code ?? 'ptr'}", ${size})`, p: 20, k };
      return { s: `${this.h('reallocOf')}(${p.s}, ${cls(m, k.rec!)}, ${size})`, p: 20, k };
    }
    return null;
  }
  /** The object struct a size in bytes was computed for. */
  sizedAs(n: any): Ty | null {
    n = stripCasts(n); if (n.k === 'b' && n.o === '*') return this.sizedAs(n.l) ?? this.sizedAs(n.r); if (n.k === 'b' && n.o === '+') return this.sizedAs(n.l);
    if (n.k !== 'sizeof' && n.k !== 'offsetof') return null; const t = strip(n.of); return t.k === 'rec' && kind(t).c === 'robj' ? n.of : null;
  }
  /** Element count when a size is written as sizeof(T) * n. */
  countOf(n: any, k: K): { n: E } | null {
    n = stripCasts(n); const T = strip(k.ty).t!; const same = (x: any) => { x = stripCasts(x); return x.k === 'sizeof' && x.v === sizeOf(T) && sizeOf(T) > 0; };
    if (same(n)) return { n: { s: '1', p: 20, k: INTK, cv: 1n } };
    if (n.k === 'b' && n.o === '*') { if (same(n.l)) return { n: this.ex(n.r) }; if (same(n.r)) return { n: this.ex(n.l) }; }
    return null;
  }
  allocate(k: K, size: E, factor: { n: E } | null, how = 'alloc(', sizeNode: any = null): E {
    const m = this.m;
    if (k.c === 'sp') { const el = kind(k.el!); if (el.c === 'arr' && !factor) return { s: newArr(m, el, `(${this.co(size, N64K)}) / ${sizeOf(k.el!)}`), p: 20, k }; return { s: factor ? newArr(m, el, this.co(factor.n, N64K)) : `${this.h('allocArr')}("${el.code ?? 'ptr'}", ${this.co(size, N64K)})`, p: 20, k }; }
    const T = cls(m, k.rec!);
    if (factor?.n.cv === 1n) return k.c === 'view' ? { s: `${T}.${how.replace(/, $/, '')})`, p: 20, k } : { s: `new ${T}()`, p: 20, k };
    if (k.c === 'view') return { s: `${T}.${how}${this.co(size, N64K)})`, p: 20, k };
    if (factor) return { s: `${this.h('allocObjs')}(${T}, ${this.co(factor.n, N64K)})`, p: 20, k };
    if (T === 'FunctionCallInfoBaseData' && size.cv !== undefined) return { s: `${this.h('callInfo')}(${(Number(size.cv) - 32) / 16})`, p: 20, k };
    return { s: `${this.h(sizeNode && stripCasts(sizeNode).k === 'v' ? 'allocSome' : 'allocOf')}(${T}, ${this.co(size, N64K)})`, p: 20, k };
  }

  // -------------------------------------------------------------- names
  local(n: any): Local | undefined { return this.locals.get(n.id); }
  /** A variable, or a field that keeps its array and its index apart like split variables do. */
  spot(x: any): Local | undefined {
    if (x.k === 'v') return this.local(x); if (!isPair(x)) return undefined;
    return { n: `${w(this.whole(this.ex(x.b)), 20)}.${recs.get(x.r)!.f[x.i].n}`, k: kind(x.t), box: false, split: true, param: false, assigned: true, id: -1 };
  }
  name(n: any): E {
    const k = kind(n.t); const m = this.m;
    if (n.w === 'e') return { s: m.use(m.unit?.enumMod.get(n.n) ?? enumMod.get(n.n) ?? runtime.names.get(n.n)!, n.n), p: 20, k: k.c === 'num' ? k : INTK, cv: BigInt(n.v) };
    if (n.w === 'f') {
      const own = fns.get(`${m.mod}:${n.n}`) ?? fns.get(`${m.unit?.mod}:${n.n}`); const f = own ?? fns.get(n.n); const nm = RESERVED.has(n.n) ? n.n + '_' : n.n;
      const rt = runtime.names.get(nm); if (rt && !own) return { s: m.use(rt, nm), p: 20, k };
      if (!f || f.mod === 'src/missing') { let s = missing.get(nm); if (!s) missing.set(nm, (s = new Set())); s.add(m.mod); return { s: m.use('src/missing', nm), p: 20, k }; }
      return { s: m.use(f.mod, nm), p: 20, k };
    }
    if (n.w === 'g' || n.w === 's') {
      const nm = n.w === 's' ? `${this.fnName}$${n.n}` : RESERVED.has(n.n) ? n.n + '_' : n.n;
      if (n.w === 's') return { s: nm, p: 20, k };
      const v = vars.get(`${m.unit?.mod}:${n.n}`) ?? vars.get(n.n); const rt = runtime.names.get(nm);
      if (rt && !v?.st) return { s: m.use(rt, nm), p: 20, k };
      if (!v || v.mod === 'src/missing') { let s = missing.get('$' + nm); if (!s) missing.set('$' + nm, (s = new Set())); s.add(m.mod); return { s: m.use('src/missing', nm), p: 20, k }; }
      return { s: m.use(v.mod, nm), p: 20, k };
    }
    const l = this.local(n);
    if (!l) { this.warn(`unknown local ${n.n}`); return { s: n.n, p: 20, k }; }
    if (l.split) return { s: l.n, p: 20, k, split: l };
    if (l.box) return k.c === 'num' && k.bits === 8 ? { s: `${l.n}.$m.${k.code}[${l.n}.$o]`, p: 20, k } : { s: `${l.n}[0]`, p: 20, k };
    return { s: l.n, p: 20, k };
  }
  /** Module that owns a global variable, when it is not this one. */
  foreign(n: any): string | null {
    if (n.k !== 'v' || n.w !== 'g') return null; const m = this.m;
    const v = vars.get(`${m.unit?.mod}:${n.n}`) ?? vars.get(n.n); const nm = RESERVED.has(n.n) ? n.n + '_' : n.n; const rt = v?.st ? undefined : runtime.names.get(nm);
    const mod = rt ?? v?.mod ?? 'src/missing'; return mod === m.mod ? null : mod;
  }

  // -------------------------------------------------------------- assignment
  /** Text that stores a value; `v` is already in the target's representation. */
  store(l: any, v: string, vp: number): E {
    l = stripParens(l); const k = kind(l.t); const f = this.foreign(l);
    if (f && !isRec(k) && k.c !== 'arr') { const n = RESERVED.has(l.n) ? l.n + '_' : l.n; return { s: `${this.m.use(f, setterName(n))}(${v})`, p: 20, k }; }
    const t = this.ex(l);
    if (t.put) return { s: `${t.put[0]}.${t.put[2] ?? '$put'}(${t.put[1]}, ${v})`, p: 20, k };
    return { s: `${t.s} = ${vp < P.asg ? `(${v})` : v}`, p: P.asg, k };
  }
  elCode(k: K): string { return k.signed ? 'i8' : 'u8'; }
  assign(n: any, stmt = false): E {
    const lk = kind(n.l.t); const L = stripParens(n.l);
    if (isRec(lk) || (lk.c === 'cp' && lk.rec && strip(lk.ty).k === 'rec')) {
      const t = this.ex(L), r = this.ex(n.r);
      if (lk.rec && recKind(lk.rec) === 'view' && pointerFree(lk.rec)) return { s: `${this.h('setPlain')}(${t.s}, ${r.s}, ${recs.get(lk.rec)!.size})`, p: 20, k: lk };
      if (lk.rec && /^(obj|view)$/.test(recKind(lk.rec)) && parents().has(lk.rec)) return { s: `${this.h('assignAs')}(${cls(this.m, lk.rec)}, ${t.s}, ${r.s})`, p: 20, k: lk };
      return { s: `${w(t, 20)}.$set(${r.s})`, p: 20, k: lk };
    }
    if (lk.c === 'va') return { s: `${this.ex(L).s} = ${this.ex(n.r).s}`, p: P.asg, k: lk };
    // split pointer variables hold buffer and offset separately
    if (L.k === 'v' || L.k === 'm') {
      const l = this.spot(L);
      if (l?.split) {
        const r = this.ex(n.r);
        const done = (x: string, v: string): E => (stmt ? { s: x, p: P.comma, k: lk } : { s: `(${x}, ${v})`, p: 20, k: lk }); const now = l.k.c === 'cp' ? `${l.n}$ === null ? null : ${this.h('ptrTo')}(${l.n}$, ${l.n})` : `${l.n}$`;
        if (r.nul || r.cv === 0n) return done(`${l.n}$ = null, ${l.n} = 0`, 'null');
        if (r.split) return r.split.n === l.n ? { s: `${l.n} = ${r.s}`, p: P.asg, k: lk, split: l } : l.k.c === 'cp' ? done(`${l.n}$ = ${r.split.n}$, ${l.n} = ${r.s}`, now) : done(`${l.n}$ = ${r.split.n}$, ${l.n} = ${r.s}`, `${this.h('subArr')}(${l.n}$, ${l.n})`);
        if (l.k.c === 'cp') return ident.test(r.s) ? done(`${l.n}$ = ${this.h('memOf')}(${r.s}), ${l.n} = ${this.h('offOf')}(${r.s})`, r.s) : done(`${l.n}$ = ${this.h('memOf')}(${this.tmp()} = ${r.s}), ${l.n} = ${this.h('offOf')}(${this.tmp()})`, this.tmp());
        if (r.at && (l.k.c as string) === r.k.c) return done(`${l.n}$ = ${r.at[0]}, ${l.n} = ${r.at[1].s}`, `${this.h('subArr')}(${l.n}$, ${l.n})`);
        return done(`${l.n}$ = ${this.co(r, lk)}, ${l.n} = 0`, `${l.n}$`);
      }
    }
    const r = this.ex(n.r); const v = this.to(r, lk);
    const out = this.store(n.l, v.s, v.p);
    // a hash table needs to know what its entries are, not only their size
    const e = stmt && /^(.*)\.entrysize = (?:sizeof\()?([$\w]+)(?:\)|\.\$size)$/.exec(out.s); if (e) return { s: `${out.s}, ${e[1]}.$entry = ${e[2]}`, p: P.comma, k: lk };
    return out;
  }
  /** Variables for a value that an expression needs twice, by their types. */
  temps = new Set<string>();
  tmp(type = 'Ptr'): string { this.temps.add(type); return { Ptr: '$tmp', number: '$n', bigint: '$b' }[type]!; }

  // -------------------------------------------------------------- arithmetic
  arith(o: string, a: E, b: E, k: K): E {
    // x & ~(align - 1) on sizes and positions
    if (o === '&' && k.c === 'n64' && a.k.c !== 'big' && a.cv === undefined && typeof b.cv === 'bigint') { const c = BigInt.asIntN(64, b.cv); if (c < 0n && (-c & (-c - 1n)) === 0n) return { s: `${this.h('alignDown')}(${this.co(a, N64K)}, ${-c})`, p: 20, k }; }
    if (a.cv !== undefined && b.cv !== undefined && typeof a.cv === 'bigint' && typeof b.cv === 'bigint' && !k.flt && (a.k.c === 'num' || a.k.c === 'n64' || a.k.c === 'big')) {
      const v = constOp(o, a.cv, b.cv);
      if (v !== undefined) { const nv = normConst(v, k); if (!(ident.test(a.s) || ident.test(b.s)) || nv > intMax || nv < -intMax) { const kk = nv > intMax || nv < -intMax ? { ...BIGK, signed: k.signed, code: k.signed ? 'i64' : 'u64' } : k; return { s: num(nv, kk), p: nv < 0n ? P.un : 20, k: kk, cv: nv }; } }
    }
    const cv = a.cv !== undefined && b.cv !== undefined && typeof a.cv === 'bigint' && typeof b.cv === 'bigint' && !k.flt ? constOp(o, a.cv, b.cv) : undefined;
    const big = k.c === 'big' || a.k.c === 'big' || (b.k.c === 'big' && o !== '<<' && o !== '>>');
    const pr: Record<string, number> = { '+': P.add, '-': P.add, '*': P.mul, '/': P.mul, '%': P.mul, '&': P.and, '|': P.or, '^': P.xor, '<<': P.sh, '>>': P.sh };
    const p = pr[o]; const assoc = o === '+' || o === '*' || o === '&' || o === '|' || o === '^';
    const bin = (x: E, y: E, op = o, pp = p) => `${w(x, pp)} ${op} ${w(y, assoc && op === o ? pp + (x.k.flt || op === '+' || (op === '*' && / [%/] /.test(y.s)) ? 1 : 0) : pp + 1)}`;
    if (big && !k.flt) {
      const kk: K = k.c === 'big' ? k : { ...BIGK, bits: k.bits === 128 ? 128 : 64, signed: k.signed, code: k.signed ? 'i64' : 'u64' };
      // the processor looks at the lowest 6 bits of a count
      const count = (o === '<<' || o === '>>') && kk.bits === 64 && b.cv === undefined && b.k.c !== 'big';
      const x = this.to(a, kk), y = count ? { s: `BigInt(${w(this.to(b, INTK), P.and)} & 63)`, p: 20, k: kk } : this.to(b, kk); const s = bin(x, y);
      if (o === '+' || o === '-' || o === '*' || o === '<<') return { s: `BigInt.${kk.signed ? 'asIntN' : 'asUintN'}(${kk.bits}, ${s})`, p: 20, k: kk };
      return { s, p, k: kk };
    }
    const x = this.to(a, k.flt ? k : a.k.c === 'bool' ? INTK : a.k), y = this.to(b, k.flt ? k : b.k.c === 'bool' ? INTK : b.k);
    if (k.flt) { const s = bin(x, y); return k.bits === 32 ? { s: `Math.fround(${s})`, p: 20, k } : { s, p, k }; }
    if (k.c === 'n64') {
      switch (o) {
        case '+': case '-': case '*': case '%': return { s: bin(x, y), p, k, cv };
        case '/': return { s: `Math.trunc(${bin(x, y)})`, p: 20, k, cv };
        case '&': {
          if (y.cv !== undefined && typeof y.cv === 'bigint') { const c = BigInt.asIntN(64, y.cv); if (c < 0n && (-c & (-c - 1n)) === 0n) return { s: `${this.h('alignDown')}(${x.s}, ${-c})`, p: 20, k }; if (y.cv >= 0n && y.cv < 0x80000000n) return { s: bin(x, y), p, k }; }
          return { s: `${this.h('and64')}(${this.co(x, N64K)}, ${this.co(y, N64K)})`, p: 20, k };
        }
        case '|': return { s: `${this.h('or64')}(${this.co(x, N64K)}, ${this.co(y, N64K)})`, p: 20, k, cv };
        case '^': return { s: `${this.h('xor64')}(${this.co(x, N64K)}, ${this.co(y, N64K)})`, p: 20, k, cv };
        case '<<': return { s: `${this.h('shl64')}(${x.s}, ${this.co(y, INTK)})`, p: 20, k, cv };
        case '>>': return { s: `${this.h('shr64')}(${x.s}, ${this.co(y, INTK)})`, p: 20, k, cv };
      }
    }
    const yi = o === '<<' || o === '>>' ? this.to(y, INTK) : y;
    if (o === '/') return k.signed ? { s: `Math.trunc(${bin(x, y)})`, p: 20, k, cv } : { s: `(${bin(x, y)}) >>> 0`, p: P.sh, k, cv };
    if (!k.signed && k.bits === 32) {
      if (o === '*') return { s: `Math.imul(${x.s}, ${y.s}) >>> 0`, p: P.sh, k, cv };
      if (o === '>>') return { s: bin(x, yi, '>>>'), p: P.sh, k, cv };
      if (o === '%') return { s: bin(x, y), p, k, cv };
      if (o === '&' && ((y.cv !== undefined && y.cv >= 0n && (y.cv as bigint) < 0x80000000n) || (x.cv !== undefined && x.cv >= 0n && (x.cv as bigint) < 0x80000000n))) return { s: bin(x, y), p, k, cv };
      return { s: `(${bin(x, yi)}) >>> 0`, p: P.sh, k, cv };
    }
    return { s: bin(x, yi), p, k, cv };
  }

  compare(o: string, n: any): E {
    let a = this.ex(n.l), b = this.ex(n.r);
    const js = o === '==' ? '===' : o === '!=' ? '!==' : o; const p = o === '==' || o === '!=' ? P.eq : P.rel; const eq = p === P.eq;
    const res = (s: string, pp = p): E => ({ s, p: pp, k: BOOL });
    if (isPtr(a.k) || isPtr(b.k) || a.k.c === 'arr' || b.k.c === 'arr') {
      const isNull = (e: E) => e.nul || e.cv === 0n;
      if (eq && (isNull(b) || isNull(a))) { const x = isNull(b) ? a : b; return res(`${x.split ? x.split.n + '$' : w(x, P.eq)} ${js} null`); }
      if (eq) {
        if (a.split && b.split && a.k.c === 'cp') return res(`${w(a, p)} ${js} ${w(b, p + 1)}`);
        if (a.k.c === 'obj' || b.k.c === 'obj' || a.k.c === 'fn' || b.k.c === 'fn') return res(`${w(this.whole(a), p)} ${js} ${w(this.whole(b), p + 1)}`);
        const s = `${this.h('samePtr')}(${this.whole(a).s}, ${this.whole(b).s})`; return res(o === '==' ? s : `!${s}`, o === '==' ? 20 : P.un);
      }
      const byte = (k: K) => k.c === 'cp' || k.c === 'view';
      if (byte(a.k) || byte(b.k)) return res(`${this.offs(a)} ${js} ${this.offs(b)}`);
      if (a.k.c === 'sp') return res(`${this.diff(a, b).s} ${js} 0`);
      return res(`${this.h('ptrOrder')}(${this.whole(a).s}, ${this.whole(b).s}) ${js} 0`);
    }
    if (typeof a.cv === 'bigint' && typeof b.cv === 'bigint') { const x = a.cv, y = b.cv; const v = o === '==' ? x === y : o === '!=' ? x !== y : o === '<' ? x < y : o === '>' ? x > y : o === '<=' ? x <= y : x >= y; return { s: String(v), p: 20, k: BOOL }; }
    if (!eq && a.k.c === 'datum' && b.k.c === 'datum') return res(`${this.h('datumOrder')}(${a.s}, ${b.s}) ${js} 0`);
    if (a.k.c === 'bool' && b.k.c === 'bool') return res(`${w(a, p)} ${js} ${w(b, p + 1)}`);
    if (eq && a.k.c === 'bool' && (b.cv === 0n || b.cv === 1n)) return res(`${w(a, p)} ${js} ${b.cv === 1n}`);
    // A 64-bit value kept as a number, against a constant beyond 2^53: both sides rounded the same way.
    const huge = (e: E, other: E): boolean => e.k.c === 'big' && other.k.c === 'n64' && typeof e.cv === 'bigint' && (e.cv > intMax || e.cv < -intMax);
    if (huge(b, a)) return res(`${w(a, p)} ${js} ${b.cv}`);
    if (huge(a, b)) return res(`${a.cv} ${js} ${w(b, p + 1)}`);
    if (a.k.c === 'big' || b.k.c === 'big') { const kk = a.k.c === 'big' ? a.k : b.k; if (!(a.k.flt || b.k.flt)) { const bool = a.k.c === 'bool' || b.k.c === 'bool'; a = this.to(a, kk); b = this.to(b, kk); const x = asNumber(a.s), y = asNumber(b.s); if (!bool && x !== null && y !== null && !(/^-?\d+$/.test(x) && /^-?\d+$/.test(y))) return res(`${x} ${js} ${y}`); } }
    else { a = this.to(a, a.k.c === 'bool' ? INTK : a.k); b = this.to(b, b.k.c === 'bool' ? INTK : b.k); }
    return res(`${w(a, p)} ${js} ${w(b, p + 1)}`);
  }
  diff(a: E, b: E): E {
    const k: K = { ...N64K, signed: true, code: 'n64' };
    const byte = (x: K) => x.c === 'cp' || x.c === 'any';
    if (byte(a.k) || byte(b.k)) { if (a.split && b.split || a.split || b.split) return { s: `${a.split ? w(a, P.add) : this.offs(a)} - ${b.split ? w(b, P.add + 1) : this.offs(b)}`, p: P.add, k }; return { s: `${this.offs(a)} - ${this.offs(b)}`, p: P.add, k }; }
    if (a.k.c === 'view') return { s: `(${this.offs(a)} - ${this.offs(b)}) / ${sizeOf(strip(a.k.ty).t!)}`, p: P.mul, k };
    if (a.k.c === 'sp') { const f = (e: E) => (e.split ? `${e.split.n}$, ${e.s}` : `${e.s}, 0`); return { s: `${this.h('arrDiff')}(${f(a)}, ${f(b)})`, p: 20, k }; }
    return { s: `${this.h('indexOf')}(${a.s}) - ${this.h('indexOf')}(${b.s})`, p: P.add, k };
  }

  // -------------------------------------------------------------- expressions
  ex(n: any): E {
    const m = this.m;
    switch (n.k) {
      case 'i': { const v = BigInt(n.v); const k = kind(n.t); if (v > intMax && k.c === 'n64') return { s: `${n.x ? '0x' + v.toString(16) : v}n`, p: 20, k: { ...BIGK, signed: k.signed, code: k.signed ? 'i64' : 'u64' }, cv: v }; return { s: (n.x && v >= 0n ? '0x' + v.toString(16) : v.toString()) + (k.c === 'big' ? 'n' : ''), p: v < 0n ? P.un : 20, k, cv: v }; }
      case 'c': { const c = n.v; return { s: `${c} /* ${c >= 32 && c < 127 && c !== 42 && c !== 47 ? `'${String.fromCharCode(c)}'` : '\\x' + (c & 255).toString(16)} */`, p: 20, k: kind(n.t), cv: BigInt(c) }; }
      case 'f': return { s: floatText(n.v), p: Number(n.v) < 0 ? P.un : 20, k: kind(n.t) };
      case 's': return { s: `${this.h('$')}(${JSON.stringify(n.v)})`, p: 20, k: { c: 'cp', signed: true, ty: n.t }, str: JSON.stringify(n.v) };
      case 'mc': return this.macro(n);
      case 'v': return this.name(n);
      case 'u': return this.unary(n);
      case 'b': return this.binary(n);
      case '=': return this.assign(n);
      case 'ca': return this.compound(n);
      case '?': return this.ternary(n);
      case '?:': { const a = this.ex(n.c), b = this.ex(n.b); return { s: `${w(a, P.lor)} || ${w(b, P.lor + 1)}`, p: P.lor, k: a.k }; }
      case 'call': return this.call(n);
      case 'm': return this.member(n);
      case '[]': {
        const cell = this.cell(n); if (cell) return cell;
        const base = stripParens(n.b); let idx = this.ex(n.x);
        if (base.k === 'cast' && base.o === 'ArrayToPointerDecay') {
          const a = this.ex(base.x); const ak = kind(base.x.t);
          if (ak.c === 'arr') { const el = kind(ak.el!); if (el.c === 'robj' || el.c === 'rdual') { idx = this.to(idx, idx.k.c === 'big' ? N64K : idx.k.c === 'bool' ? INTK : idx.k); const one = el.c === 'rdual' && base.x.k === 'm' && recKind(base.x.r) === 'view' && a.s.endsWith(`.${fieldName(base.x.r, recs.get(base.x.r)!.f[base.x.i].n)}`); if (one) return { s: `${a.s}$at(${idx.s})`, p: 20, k: el }; return { s: `${w(a, 20)}[${idx.s}]`, p: 20, k: el }; } }
        }
        const b = this.ex(base);
        if (!isPtr(b.k)) { this.warn('index base ' + b.k.c); }
        return this.indexed(b, idx);
      }
      case 'cast': return this.cast(n);
      case 'sizeof': { const t = strip(n.of); const k = kind(n.t); if (t.k === 'rec' && recKind(t.n) !== 'bytes' && !recs.get(t.n)!.opaque && recs.get(t.n)!.file.startsWith(SRC)) return { s: baseRec(t.n) ? `${this.h('sizeof')}(${cls(m, t.n)})` : `${cls(m, t.n)}.$size`, p: 20, k, cv: BigInt(n.v) }; return { s: String(n.v), p: 20, k, cv: BigInt(n.v) }; }
      case 'offsetof': { if (n.v < 0) { const t = strip(n.of); const r = recs.get(t.n)!; const f = r.f.find((x) => x.n === n.path[0])!; const ix = this.ex(n.path[1]); return this.arith('+', { s: String(f.o / 8), p: 20, k: N64K, cv: BigInt(f.o / 8) }, this.arith('*', ix, { s: String(sizeOf(strip(f.t).t!)), p: 20, k: N64K, cv: BigInt(sizeOf(strip(f.t).t!)) }, N64K), N64K); } return { s: `${n.v} /* ${n.path.filter((x: any) => typeof x === 'string').join('.')} */`, p: 20, k: kind(n.t), cv: BigInt(n.v) }; }
      case 'init': return { s: this.init(n), p: 20, k: kind(n.t) };
      case 'zero': return { s: zero(m, kind(n.t)), p: 20, k: kind(n.t) };
      case 'clit': return { s: this.initValue(n.x, kind(n.t)), p: 20, k: kind(n.t) };
      case 'va_arg': { const k = kind(n.t); return { s: `${w(this.ex(n.x), 20)}.next()`, p: 20, k }; }
      case 'stmtexpr': this.warn('statement expression'); return { s: 'null', p: 20, k: kind(n.t) };
      case 'unk': this.warn('unknown ' + n.n); return { s: 'null', p: 20, k: kind(n.t) };
    }
    throw new Error('expr ' + n.k);
  }

  /** view.array[i], also with more than one index: read and written in place. The class of the view has the methods. */
  cell(n: any): E | null {
    const at: any[] = []; let x = n;
    while (x.k === '[]') { const b = stripParens(x.b); if (b.k !== 'cast' || b.o !== 'ArrayToPointerDecay' || kind(b.x.t).c !== 'arr') return null; at.unshift(x.x); x = stripParens(b.x); }
    if (x.k !== 'm' || recKind(x.r) !== 'view') return null;
    let el = kind(x.t); for (const _ of at) el = kind(el.el!); if (!isCell(el)) return null;
    const { obj, prop } = this.memberParts(x); const i = at.map((y) => { const e = this.ex(y); return this.to(e, e.k.c === 'big' ? N64K : e.k.c === 'bool' ? INTK : e.k).s; }).join(', ');
    return { s: `${obj}.${prop}$at(${i})`, p: 20, k: el, put: [obj, i, `${prop}$put`] };
  }

  macro(n: any): E {
    if (n.n === 'true' || n.n === 'false') return { s: n.n, p: 20, k: BOOL };
    const k = kind(n.t); const v = BigInt.asIntN(200, k.flt ? 0n : BigInt(n.v)); const m = this.m;
    const file: string = n.mf; const mod = !file ? 'src/include/system' : TEMPLATE.test(file) ? m.mod : file.endsWith('.h') || !file.startsWith(SRC) ? modOf(file) : m.unit?.mod ?? m.mod;
    const e = macros.get(`${mod}:${n.n}`);
    if (k.c === 'bool') return { s: v ? 'true' : 'false', p: 20, k: BOOL };
    if (e && !e.inline && e.t && allOnes(v, kind(e.t))) { const nm = RESERVED.has(n.n) ? n.n + '_' : n.n; m.use(mod, nm); m.local.add(nm); return { s: nm, p: 20, k: kind(e.t), cv: v }; }
    if (allOnes(v, k)) return { s: num(v, k), p: 20, k, cv: v };
    if (!e || e.inline || /^(__|EOF$)/.test(n.n)) { if (k.flt) return { s: floatText(n.v), p: 20, k }; const big = k.c === 'big' || v > intMax || v < -intMax; return { s: `${v}${big ? 'n' : ''}`, p: v < 0n ? P.un : 20, k: big && k.c !== 'big' ? { ...BIGK, signed: k.signed, code: k.signed ? 'i64' : 'u64' } : k, cv: v }; }
    const nm = RESERVED.has(n.n) ? n.n + '_' : n.n; m.use(mod, nm); m.local.add(nm);
    if (k.flt) return { s: nm, p: 20, k };
    if (v > intMax || v < -intMax) return { s: nm, p: 20, k: k.c === 'big' ? k : { ...BIGK, signed: k.signed, code: k.signed ? 'i64' : 'u64' }, cv: v };
    // the constant itself is a plain number, whatever type it has here
    return { s: nm, p: 20, k: k.c === 'big' ? { ...N64K, signed: k.signed } : k, cv: v };
  }

  unary(n: any): E {
    const k = kind(n.t); const o: string = n.o;
    if (o === '&') return this.address(stripParens(n.x), k);
    if (o === '*') return this.deref(n.x);
    if (o === '!') { const e = this.ex(n.x); if (e.k.c === 'bool') return e.s === 'true' ? { s: 'false', p: 20, k: BOOL } : e.s === 'false' ? { s: 'true', p: 20, k: BOOL } : negate(e); if (e.split) return { s: `${e.split.n}$ === null`, p: P.eq, k: BOOL }; if (isPtr(e.k)) return { s: `${w(e, P.eq)} === null`, p: P.eq, k: BOOL }; if (e.k.c === 'num' || e.k.c === 'n64') return { s: `${w(e, P.eq)} === 0`, p: P.eq, k: BOOL }; return { s: `!${w(e, P.un)}`, p: P.un, k: BOOL }; }
    if (o === '-' || o === '~' || o === '+') {
      const e = this.ex(n.x); if (o === '+') return e;
      const kk = e.k.c === 'big' ? e.k : k; const x = this.to(e, kk);
      if (e.cv !== undefined && typeof e.cv === 'bigint' && !k.flt) { const v = o === '-' ? -e.cv : ~e.cv; if (o === '-' || k.c !== 'num' || !ident.test(e.s)) { const nv = normConst(v, k.c === 'n64' ? { ...k, c: 'big' } : k); const isBig = nv > intMax || nv < -intMax; return { s: isBig ? `${nv}n` : k.c === 'big' ? `${nv}n` : ident.test(e.s) && o === '-' && nv === -e.cv ? `-${e.s}` : String(nv), p: nv < 0n ? P.un : 20, k: isBig && k.c !== 'big' ? { ...BIGK, signed: k.signed, code: k.signed ? 'i64' : 'u64' } : k, cv: nv }; } }
      if (kk.c === 'big') return { s: `BigInt.${kk.signed ? 'asIntN' : 'asUintN'}(${kk.bits}, ${o}${w(x, P.un)})`, p: 20, k: kk };
      if (kk.c === 'n64' && o === '~') return { s: `-1 - ${w(x, P.add + 1)}`, p: P.add, k: { ...kk, signed: true } };
      const s = `${o}${x.s.startsWith('-') ? `(${x.s})` : w(x, P.un)}`; const cv = e.cv !== undefined && typeof e.cv === 'bigint' && !k.flt ? normConst(o === '-' ? -e.cv : ~e.cv, k) : undefined;
      if (kk.c === 'num' && !kk.signed) return { s: `${s} >>> 0`, p: P.sh, k: kk, cv };
      return { s, p: P.un, k: kk, cv };
    }
    // ++ and --
    const post = o[0] === 'p'; const op = post ? o.slice(1) : o; const x = stripParens(n.x); const xk = kind(x.t); const d = op === '++' ? 1 : -1;
    if (isPtr(xk)) {
      const l = this.spot(x);
      if (l?.split) return { s: post ? `${l.n}${op}` : `${op}${l.n}`, p: post ? P.post : P.un, k: xk, split: l };
      const cur = this.ex(x); const next = this.ptrAdd(cur, { s: String(d), p: 20, k: INTK, cv: BigInt(d) }); const st = this.store(x, next.s, next.p);
      if (!post) return st;
      if (sideEffects(x)) this.warn('pointer step with side effects');
      return { s: `(${st.s}, ${this.ptrAdd(cur, { s: String(-d), p: 20, k: INTK, cv: BigInt(-d) }).s})`, p: 20, k: xk };
    }
    const one: E = { s: '1', p: 20, k: INTK, cv: 1n };
    const e = this.ex(x);
    // stored by a call that returns the new value; x++ is the one before
    if (e.put || this.foreign(x)) { const v = this.arith(d > 0 ? '+' : '-', e, one, xk), st = this.store(x, v.s, v.p); return post ? this.arith(d > 0 ? '-' : '+', { ...st, k: xk }, one, xk) : st; }
    if (xk.c === 'datum') return { s: `${e.s} = ${e.s} ${d > 0 ? '+' : '-'} 1`, p: P.asg, k: xk };
    return { s: post ? `${w(e, P.post)}${op}` : `${op}${w(e, P.un)}`, p: post ? P.post : P.un, k: xk };
  }

  /** &x */
  address(x: any, k: K): E {
    const xk = kind(x.t);
    if (x.k === 'u' && x.o === '*') return { ...this.ex(x.x), k };
    if ((xk.c === 'robj' || xk.c === 'rdual') && x.k === '[]') {
      // the end of an array, just past its last struct
      const base = stripCasts(x.b), a = kind(base.t), i = this.ex(x.x);
      if (a.c === 'arr' && a.n! > 0 && i.cv !== undefined && Number(i.cv) >= a.n!) return { s: `${this.h('elemAt')}(${this.h('firstOf')}(${this.ex(base).s}), ${i.s})`, p: 20, k };
    }
    if (isRec(xk) || (xk.c === 'cp' && strip(xk.ty).k === 'rec')) { const e = this.ex(x); return { ...e, k }; }
    if (xk.c === 'fn' && x.k === 'v' && x.w === 'f') return { ...this.ex(x), k };
    if (xk.c === 'arr') { const e = this.ex(x); const el = kind(xk.el!); if (el.c === 'robj' || el.c === 'rdual') return { s: `${this.h('firstOf')}(${e.s})`, p: 20, k }; return { ...e, k }; }
    if (xk.c === 'va') return { ...this.ex(x), k: xk };
    if (x.k === 'v') {
      const l = this.local(x);
      if (l && (x.w === 'l' || x.w === 'p')) { if (!l.box) this.warn(`address of unboxed ${x.n}`); return { s: l.n, p: 20, k }; }
      const e = this.ex(x); const st = this.store(x, 'v', 20);
      return { s: `${this.h('globalRef')}(() => ${e.s}, (v) => { ${st.s}; }${xk.code ? `, "${xk.code}"` : ''})`, p: 20, k };
    }
    if (x.k === '[]') {
      const base = stripParens(x.b); const i = this.ex(x.x); let b = this.ex(base);
      return this.ptrAdd(b, i);
    }
    if (x.k === 'm') {
      const { obj, prop, rk, off } = this.memberParts(x);
      if (rk === 'view') { if (k.c === 'cp') return { s: off === 0 ? obj : `${obj}.$add(${off})`, p: 20, k }; return { s: `${this.h('refAt')}(${obj}, ${off}, "${xk.code ?? 'ptr'}")`, p: 20, k }; }
      if (xk.code === 'i8' || xk.code === 'u8') return { s: `${this.h('fieldRef')}(${obj}, "${prop}", "${xk.code}")`, p: 20, k };
      if (hasPointer(x.r, prop) && !runtime.names.has(className.get(x.r)!)) return { s: `${obj}.${prop}$`, p: 20, k };
      return { s: `new ${this.m.ref(prop, xk.code ?? 'ptr')}(${obj})`, p: 20, k };
    }
    if (x.k === 'cast') { this.warn('address of a cast'); return { ...this.ex(x), k }; }
    if (x.k === 'clit') return { ...this.ex(x), k };
    this.warn('address of ' + x.k); return { ...this.ex(x), k };
  }

  memberParts(n: any): { obj: string; prop: string; rk: string; off: number } {
    const b = this.ex(n.b); const r = recs.get(n.r)!; const f = r.f[n.i];
    const rk = recKind(n.r); const o = this.whole(b);
    let obj = w(o, 20);
    return { obj, prop: fieldName(n.r, f?.n ?? n.n), rk: rk === 'bytes' ? 'view' : rk, off: (f?.o ?? 0) / 8 };
  }
  member(n: any): E {
    const r = recs.get(n.r)!; const f = r.f[n.i]; const k = kind(n.t);
    const b = this.ex(n.b);
    if (!f) { this.warn(`field ${n.r}.${n.n}`); return { s: `${b.s}.${n.n}`, p: 20, k }; }
    if (f.anon) return { ...this.whole(b), k };
    if (EITHER.test(className.get(n.r)!)) return k.c === 'rview' ? { s: this.viewOf(cls(this.m, k.rec!), this.whole(b).s), p: 20, k } : { ...this.whole(b), k };
    if (n.i === 0 && baseRec(n.r)) return { ...this.whole(b), k };
    if (r.u && MERGED.test(className.get(n.r)!) && isRec(k)) return { ...this.whole(b), k };
    if (recKind(n.r) === 'bytes') {
      const o = this.whole(b); const off = f.o / 8;
      if (k.c === 'arr' || isRec(k)) return { s: off ? `${w(o, 20)}.$add(${off})` : o.s, p: off ? 20 : o.p, k };
      if (k.c === 'cp') return { s: off ? `${w(o, 20)}.$add(${off})` : o.s, p: 20, k };
      return { s: `${this.h('refAt')}(${o.s}, ${off}, "${k.code}")[0]`, p: 20, k };
    }
    if (isPair(n)) { const l = this.spot(n)!; return { s: l.n, p: 20, k, split: l }; }
    return this.inside(n, f, k) ?? { s: `${w(this.whole(b), 20)}.${fieldName(n.r, f.n)}`, p: 20, k };
  }
  /** A number in a struct that is itself a field of a struct over bytes: read in one step, without a view for each level. */
  inside(n: any, f: any, k: K): E | null {
    const get = GETTERS[k.code ?? '']; if (!get || f.bw !== undefined || !/^(num|n64|big|bool)$/.test(k.c) || recKind(n.r) !== 'view') return null;
    let off = f.o / 8, x = stripParens(n.b); const path = [fieldName(n.r, f.n)];
    while (x.k === 'm' && kind(x.t).c === 'rview') { const g = recs.get(x.r)?.f[x.i]; if (!g || recKind(x.r) !== 'view' || EITHER.test(className.get(x.r)!)) return null; off += g.o / 8; if (!g.anon) path.unshift(fieldName(x.r, g.n)); x = stripParens(x.b); }
    if (path.length < 2) return null;
    const b = this.whole(this.ex(x)).s; if (!ident.test(b)) return null;
    const at = `${b}.$o${off ? ` + ${off}` : ''} /* ${path.join('.')} */`;
    return { s: `${b}.$m.get${get}(${at})`, p: 20, k, put: [`${b}.$m`, at, `set${get}`] };
  }

  binary(n: any): E {
    const o: string = n.o;
    if (o === ',') { const a = this.drop(n.l), b = this.whole(this.ex(n.r)); if (isPure(n.l)) return b; return { s: `(${a.s}, ${b.p < P.asg ? `(${b.s})` : b.s})`, p: 20, k: b.k, cv: undefined }; }
    if (o === '&&' || o === '||') { const a = this.bool(this.ex(n.l)), b = this.bool(this.ex(n.r)); const p = o === '&&' ? P.land : P.lor; if (o === '&&') { if (a.s === 'true') return b; if (a.s === 'false') return a; } else { if (a.s === 'false') return b; if (a.s === 'true') return a; } return { s: `${w(a, p)} ${o} ${w(b, p + 1)}`, p, k: BOOL }; }
    if (['==', '!=', '<', '>', '<=', '>='].includes(o)) return this.compare(o, n);
    const lk = kind(n.l.t), rk = kind(n.r.t), k = kind(n.t);
    if (isPtr(lk) || isPtr(rk)) {
      const a = this.ex(n.l), b = this.ex(n.r);
      if (o === '-' && isPtr(rk) && isPtr(lk)) return this.diff(a, b);
      return isPtr(a.k) ? this.ptrAdd(a, b, o === '-') : this.ptrAdd(b, a);
    }
    if (o === '&' && k.c === 'n64') {
      // x & ~(align - 1), with an align that is known only when it runs
      const r = stripCasts(n.r), m = r.k === 'u' && r.o === '~' ? stripCasts(r.x) : null, one = m?.k === 'b' && m.o === '-' ? stripCasts(m.r) : null;
      if (one?.k === 'i' && String(one.v) === '1' && this.ex(m.l).cv === undefined) { const a = this.ex(n.l); if (a.k.c !== 'big') return { s: `${this.h('alignDown')}(${this.co(a, N64K)}, ${this.co(this.ex(m.l), N64K)})`, p: 20, k }; }
    }
    return this.arith(o, this.ex(n.l), this.ex(n.r), k);
  }

  compound(n: any): E {
    const L = stripParens(n.l); const lk = kind(L.t); const r = this.ex(n.r);
    if (isPtr(lk)) {
      const cur = this.ex(L); const l = this.spot(L);
      if (l?.split) return { s: `${l.n} ${n.o}= ${this.to(r, r.k.c === 'big' ? N64K : r.k).s}`, p: P.asg, k: lk, split: l };
      const v = this.ptrAdd(cur, r, n.o === '-'); return this.store(L, v.s, v.p);
    }
    const cur = this.ex(L); const ck = kind(n.ct);
    const simple = !this.foreign(L) && !cur.put && lk.c !== 'bool';
    if (simple && r.k.c !== 'bool') {
      if (lk.flt && lk.bits === 64 && r.k.c !== 'big') return { s: `${cur.s} ${n.o}= ${r.s}`, p: P.asg, k: lk };
      if (lk.c === 'n64' && '+-'.includes(n.o) && typeof r.cv === 'bigint' && r.cv > -T31 && r.cv < T31) return { s: `${cur.s} ${n.o}= ${r.cv}`, p: P.asg, k: lk };
      if (lk.c === 'n64' && '+-'.includes(n.o) && r.k.c === 'big' && r.cv === undefined) {
        let y = n.r; while (y.k === 'cast' && y.o === 'IntegralCast' && /^(num|n64|big)$/.test(kind(y.x.t).c) && kind(y.t).c === 'big') y = y.x;
        const v = this.ex(y); if ((v.k.c === 'num' && !v.k.flt) || v.k.c === 'n64') return { s: `${cur.s} ${n.o}= ${v.s}`, p: P.asg, k: lk };
        return { s: `${cur.s} ${n.o}= Number(${this.whole(r).s})`, p: P.asg, k: lk };
      }
      if (lk.c === 'n64' && '+-*'.includes(n.o) && r.k.c !== 'big' && !r.k.flt) return { s: `${cur.s} ${n.o}= ${r.s}`, p: P.asg, k: lk };
      if (lk.c === 'num' && lk.signed && lk.bits === 32 && !lk.flt && '+-|&^<<>>'.includes(n.o) && (r.k.c === 'num' && !r.k.flt && r.k.signed)) return { s: `${cur.s} ${n.o}= ${r.s}`, p: P.asg, k: lk };
      if (lk.c === 'num' && !lk.flt && lk.bits! < 32 && '|&^'.includes(n.o) && r.k.c === 'num' && !r.k.flt) return { s: `${cur.s} ${n.o}= ${r.s}`, p: P.asg, k: lk };
    }
    if (sideEffects(L)) this.warn(`compound assignment repeats side effects: ${cur.s}`);
    const v = this.arith(n.o, ck.flt ? this.numCast(cur, ck) : cur.k.c === 'num' && ck.c === 'num' ? this.narrow(cur, ck) : cur, r, ck);
    const nv = lk.flt ? this.numCast(v, lk) : v.k.flt ? this.numCast(v, lk) : lk.c === 'bool' ? this.bool(v) : this.narrow(v, lk);
    const x = this.to(nv, lk);
    return this.store(L, x.s, x.p);
  }
  numCast(e: E, k: K): E {
    if (k.flt) { const x = this.to(e, { ...k, c: 'num' }); if (k.bits === 32 && !(e.k.flt && e.k.bits === 32)) return { s: `Math.fround(${x.s})`, p: 20, k }; return { ...x, k, cv: undefined }; }
    if (e.k.flt) { if (k.c === 'big') return { s: `BigInt(Math.trunc(${e.s}))`, p: 20, k }; if (k.c === 'n64') return { s: `Math.trunc(${e.s})`, p: 20, k }; return this.narrow({ s: `Math.trunc(${e.s})`, p: 20, k: { ...INTK } }, k); }
    return this.narrow(e, k);
  }

  ternary(n: any): E {
    const c = this.cond(n.c); const k = kind(n.t); let a = this.whole(this.ex(n.a)), b = this.whole(this.ex(n.b));
    if (c.s === 'true') return a; if (c.s === 'false') return b;
    if (k.c !== 'void') {
      if (a.k.c === 'bool' && b.k.c === 'bool') return { s: `${w(c, P.cond + 1)} ? ${a.s} : ${b.s}`, p: P.cond, k: BOOL };
      const kk = a.k.c === 'big' ? a.k : b.k.c === 'big' ? b.k : k; a = this.to(a, kk); b = this.to(b, kk);
      return { s: `${w(c, P.cond + 1)} ? ${w(a, P.asg)} : ${w(b, P.asg)}`, p: P.cond, k: kk };
    }
    return { s: `${w(c, P.cond + 1)} ? ${w(a, P.asg)} : ${w(b, P.asg)}`, p: P.cond, k };
  }

  cast(n: any): E {
    const k = kind(n.t); const o: string = n.o;
    if (k.c === 'datum' && o === 'NoOp') { let x = n.x; while (x.k === 'cast' && (x.o === 'IntegralCast' || x.o === 'NoOp')) x = x.x; if (x.k === 'cast' && x.o === 'PointerToIntegral') return this.toDatum(x.x, k); }
    // a void * argument read as bytes: callers may have passed numbers or a struct
    if (k.c === 'cp' && (o === 'BitCast' || o === 'NoOp')) { const x = stripCasts(n.x); if (x.k === 'v') { const l = this.local(x); if (l?.param && l.k.c === 'any' && !l.assigned) return { s: `${this.h('toBytes')}(${l.n})`, p: 20, k }; } }
    switch (o) {
      case 'IntegralCast': { if (k.c === 'datum') { let x = n.x; while (x.k === 'cast' && x.o === 'IntegralCast') x = x.x; if (x.k === 'cast' && x.o === 'PointerToIntegral') return this.toDatum(x.x, k); } const e = this.ex(n.x); return k.c === 'datum' ? { ...e, k } : this.narrow(e, k); }
      case 'IntegralToBoolean': case 'FloatingToBoolean': case 'PointerToBoolean': return this.bool(this.ex(n.x));
      case 'IntegralToFloating': case 'FloatingCast': case 'FloatingToIntegral': return this.numCast(this.ex(n.x), k);
      case 'NullToPointer': return { s: 'null', p: 20, k, nul: true };
      case 'IntegralToPointer': { const e = this.ex(n.x); if (e.cv === 0n) return { s: 'null', p: 20, k, nul: true }; if (e.k.c === 'datum') return { s: `${this.h('datumPtr')}(${e.s})`, p: 20, k }; if (e.k.c === 'any') return { s: e.s, p: e.p, k }; { const al = aligned(e.s); if (al) { this.h('alignPtr'); if (al.includes('alignPtrDown(')) this.h('alignPtrDown'); const e2: E = { s: al, p: 20, k: { c: 'cp' } as K }; return k.c === 'cp' || !isPtr(k) ? { ...e2, k } : this.castPtr({ k: 'x' }, e2, k); } } return { s: `${this.h('intPtr')}(${e.s})`, p: 20, k }; }
      case 'PointerToIntegral': { if (k.c === 'datum') return this.toDatum(n.x, k); const e = this.whole(this.ex(n.x)); return { s: `${this.h('addrOf')}(${e.s})`, p: 20, k: k.c === 'big' ? N64K : k }; }
      case 'BitCast': case 'LValueBitCast': case 'AddressSpaceConversion': {
        // the innermost cast says what was allocated
        if (this.isAlloc(n.x) && !(n.x.k === 'cast' && kind(n.x.t).c !== 'any')) { const a = this.alloc(stripCasts(n.x), k); if (a) return a; return this.castPtr({ k: 'x' }, this.ex(n.x), k); }
        return this.castPtr({ k: 'x' }, this.ex(n.x), k);
      }
      case 'ArrayToPointerDecay': {
        const e = this.ex(n.x); const ak = kind(n.x.t);
        if (ak.c === 'arr') { const el = kind(ak.el!); if (el.c === 'robj' || el.c === 'rdual') return { s: `${this.h('firstOf')}(${e.s})`, p: 20, k }; }
        return { ...e, k: e.str !== undefined ? { ...k, signed: true } : k };
      }
      case 'FunctionToPointerDecay': case 'BuiltinFnToFnPtr': case 'NoOp': case 'LValueToRValue': { const e = this.ex(n.x); if ((k.c === 'big' || k.c === 'n64') && (e.k.c === 'big' || e.k.c === 'n64')) return e.k.c === k.c ? { ...e, k } : this.narrow(e, k); return isPtr(k) && isPtr(e.k) && k.c !== e.k.c ? this.castPtr(n.x, e, k) : { ...e, k: e.k.c === 'big' || e.k.c === 'bool' ? e.k : k }; }
      case 'ToVoid': { const e = this.ex(n.x); return { ...e, k }; }
    }
    this.warn('cast ' + o); return { ...this.ex(n.x), k };
  }
  /** A pointer as a Datum: the pointer itself, with 0 for null. */
  toDatum(x: any, k: K): E {
    while (x.k === '?' && x.b && stripCasts(x.c).k === 'mc' && stripCasts(x.c).v === '1') x = x.a;
    const e = this.whole(this.ex(x)); if (e.nul) return { s: '0', p: 20, k, cv: 0n };
    const sure = /^(new |\$\()/.test(e.s) || /\.\$add\([^()]*\)$/.test(e.s); return sure ? { ...e, k, dp: true } : { s: `${w(e, P.lor + 1)} ?? 0`, p: P.cond, k, dp: true };
  }
  isAlloc(x: any): boolean { x = stripCasts(x); if (x.k !== 'call') return false; const f = stripCasts(x.f); return f.k === 'v' && (f.n in ALLOC || this.tableAlloc(f.n) || f.n in REALLOC || f.n === '__make_node' || f.n === '__container_of'); }

  /** An expression whose value nobody uses. */
  drop(n: any, loop = false): E {
    while (n.k === 'cast' && n.o === 'ToVoid') n = n.x;
    // counting an unsigned number past either end wraps around
    if (n.k === 'u' && /^p?(\+\+|--)$/.test(n.o)) {
      const x = stripParens(n.x), k = kind(x.t), down = n.o.endsWith('--');
      if (k.c === 'num' && !k.signed && !k.flt && k.bits && k.bits <= 32 && !this.foreign(x) && !sideEffects(x) && (down || (!loop && this.wraps(x, k)))) {
        const e = this.ex(x); if (!e.put) return { s: `${e.s} = ${this.arith(down ? '-' : '+', e, { s: '1', p: 20, k: INTK, cv: 1n }, k).s}`, p: P.asg, k };
      }
    }
    if (n.k === 'u' && (n.o === 'p++' || n.o === 'p--')) {
      const x = stripParens(n.x);
      if (isPtr(kind(x.t)) ? !this.spot(x)?.split : this.foreign(x) || this.ex(x).put) return this.unary({ ...n, o: n.o.slice(1) });
    }
    if (n.k === 'b' && n.o === ',') { if (isPure(n.l)) return this.drop(n.r); const a = this.drop(n.l), b = this.drop(n.r); return { s: `${a.s}, ${b.s}`, p: P.comma, k: b.k }; }
    if (n.k === '=') return this.assign(n, true);
    return this.ex(n);
  }

  /** Counters that may start from all ones or run through their whole range. */
  wraps(x: any, _k: K): boolean {
    let t: any = x.t; while (t && t.k === 'qual') t = t.t; const name = t?.k === 'td' ? t.n : '';
    return !/^(OffsetNumber|AttrNumber|Size)$/.test(name);
  }

  /** A copy of a struct. The value may be the first part of a bigger one, so parents name their class. */
  cloned(e: E, k: K): string { return k.rec && recKind(k.rec) === 'view' && pointerFree(k.rec) ? `${this.h('setPlain')}(${cls(this.m, k.rec)}.alloc(), ${e.s}, ${recs.get(k.rec)!.size})` : k.rec && /^(obj|view)$/.test(recKind(k.rec)) && parents().has(k.rec) ? `${this.h('cloneAs')}(${cls(this.m, k.rec)}, ${e.s})` : `${w(e, 20)}.$clone()`; }
  // -------------------------------------------------------------- calls
  arg(n: any, k: K | undefined): string {
    if (!k) { const e = this.whole(this.ex(n)); return e.p < P.asg ? `(${e.s})` : e.s; }
    const e = this.to(this.ex(n), k); let s = e.p < P.asg ? `(${e.s})` : e.s;
    if ((k.c === 'robj' || k.c === 'rview' || k.c === 'rdual') && n.k !== 'call' && n.k !== 'clit') s = this.cloned(e, k);
    return s;
  }
  code(n: any): string {
    // element type behind a void pointer argument
    const x = stripVoid(n); const k = kind(x.t);
    const elem = (a: K): string => { let el = kind(a.el!); while (el.c === 'arr') el = kind(el.el!); return el.c === 'robj' || el.c === 'rdual' ? 'obj' : el.c === 'rview' || (el.c === 'num' && el.bits === 8) ? 'mem' : el.code ?? 'ptr'; };
    if (x.k === 'cast' && x.o === 'ArrayToPointerDecay') { const a = kind(x.x.t); if (a.c === 'arr') return elem(a); }
    if (k.c === 'sp' && kind(k.el!).c === 'arr') return elem(kind(k.el!)); // &array
    if (k.c === 'cp' || k.c === 'view') return 'mem'; if (k.c === 'obj' || k.c === 'dual') return 'obj';
    if (k.c === 'sp') { const el = kind(k.el!); return el.code ?? 'ptr'; }
    return 'any';
  }
  /** The object struct behind a void * argument, when the size is that of exactly one. */
  pointee(n: any, size: any): string | null {
    const k = kind(stripVoid(n).t); if (k.c !== 'obj' || EITHER.test(className.get(k.rec!) ?? '')) return null; const s = stripCasts(size);
    return s.k === 'sizeof' && Number(s.v) === recs.get(k.rec!)!.size ? k.rec! : null;
  }
  call(n: any): E {
    const f = stripCasts(n.f); const k = kind(n.t); const h = (s: string) => this.h(s);
    if (f.k === 'v' && f.w === 'f') {
      let name: string = f.n; const a = n.a;
      // an allocation nobody casts: its size names the struct
      if (k.c === 'any' && name in ALLOC && ALLOC[name] >= 0 && a[ALLOC[name]]) { const t = this.sizedAs(a[ALLOC[name]]); if (t) { const e = this.alloc(n, kind({ k: 'ptr', t } as Ty)); if (e) return { ...e, k }; } }
      const place = checkedPlace(n);
      if (place) {
        const o = { add: '+', sub: '-', mul: '*' }[name.slice(3, 6)]!, p = o === '*' ? P.mul : P.add, big = name.includes('64'), t = this.tmp(big ? 'bigint' : 'number'), ps = strip(f.t).k === 'ptr' ? strip(strip(f.t).t!).p : strip(f.t).p;
        const [l, r] = [0, 1].map((i) => this.to(this.whole(this.ex(a[i])), kind(ps![i]))), bits = name.slice(7, 10);
        const fit = big ? `BigInt.as${bits === 's64' ? 'Int' : 'Uint'}N(64, ${t})` : bits === 's32' ? `${t} | 0` : bits === 'u32' ? `${t} >>> 0` : bits === 'u16' ? `${t} & 0xffff` : `${h('toInt16')}(${t})`;
        return { s: `(${t} = ${w(l, p)} ${o} ${w(r, p + 1)}) !== (${this.store(place.x, fit, big || bits === 's16' ? 20 : bits === 's32' ? P.or : bits === 'u32' ? P.sh : P.and).s})`, p: P.eq, k: BOOL };
      }
      if (name === 'SpinLockAcquire' || name === 'SpinLockRelease') {
        const at = this.ex(a[0]).s.match(/^refAt\((\w+), (\d+), "i32"\)$/);
        if (at) return { s: `${h(name === 'SpinLockAcquire' ? 'spinOn' : 'spinOff')}(${at[1]}.$m, ${at[1]}.$o${at[2] === '0' ? '' : ` + ${at[2]}`})`, p: 20, k };
      }
      switch (name) {
        case 'labs': { const e = this.ex(stripCasts(a[0])); if (e.k.c === 'big') return { s: `${h('llabs')}(${e.s})`, p: 20, k: BIGK }; break; }
        case '__builtin_memcpy': name = 'memcpy'; // falls through
        case 'memcpy': case 'memmove': case 'memcmp': {
          const c1 = this.code(a[0]), c2 = this.code(a[1]);
          const x = this.whole(this.ex(stripVoid(a[0]))).s, y = this.whole(this.ex(stripVoid(a[1]))).s, z = this.co(this.ex(a[2]), N64K);
          if (c1 === 'mem' && c2 === 'mem') return { s: `${this.m.use(runtime.names.get(name)!, name)}(${x}, ${y}, ${z})`, p: 20, k };
          const n = this.ex(a[2]).cv, near = (p: any, c: string): any => { const u = stripVoid(p); return u.k === 'u' && u.o === '&' && SCALARS[c] !== undefined && BigInt(SCALARS[c]) === n && kind(u.x.t).code === c ? u.x : null; };
          if (name !== 'memcmp' && c1 === 'mem') { const v = near(a[1], c2); if (v) return { s: `${h('poke')}(${x}, "${c2}", ${this.ex(v).s})`, p: 20, k }; }
          if (name !== 'memcmp' && c2 === 'mem') { const v = near(a[0], c1); if (v) { const st = this.store(v, `${h('peek')}(${y}, "${c1}")`, 20); return { ...st, k }; } }
          const T = this.pointee(a[0], a[2]); if (T && name !== 'memcmp' && T === this.pointee(a[1], a[2])) return { s: `${/^[\w$.()]+$/.test(x) ? x : `(${x})`}.$set(${y})`, p: 20, k };
          // numbers of one kind: arrays and places in them
          if (name !== 'memcmp' && c1 === c2 && SCALARS[c1] !== undefined && !/^u?n64$/.test(c1)) {
            const spot = (p: any): string => { const e = this.ex(stripVoid(p)); return e.split ? `${e.split.n}$, ${e.s}` : e.at ? `${e.at[0]}, ${e.at[1].s}` : `${this.whole(e).s}, 0`; };
            return { s: `${h('copyNumbers')}(${spot(a[0])}, ${spot(a[1])}, "${c1}", ${z})`, p: 20, k };
          }
          return { s: `${h(name === 'memcmp' ? 'compareAs' : 'copyAs')}(${x}, "${c1}", ${y}, "${c2}", ${z})`, p: 20, k };
        }
        case 'memset': case 'explicit_bzero': {
          const c = this.code(a[0]); const e0 = this.ex(stripVoid(a[0])); const x = this.whole(e0).s + (c === 'mem' && e0.k.c === 'sp' && e0.k.el && kind(e0.k.el).c === 'arr' && kind(kind(e0.k.el).el!).c === 'num' ? '[0]' : ''); const v = name === 'memset' ? this.co(this.ex(a[1]), INTK) : '0'; const z = this.co(this.ex(a[a.length - 1]), N64K);
          if (c === 'mem') return { s: `${this.m.use(runtime.names.get('memset')!, 'memset')}(${x}, ${v}, ${z})`, p: 20, k };
          if (v === '0' && this.pointee(a[0], a[a.length - 1])) return { s: `${/^[\w$.()]+$/.test(x) ? x : `(${x})`}.$zero()`, p: 20, k };
          return { s: `${h('fillAs')}(${x}, "${c}", ${v}, ${z})`, p: 20, k };
        }
        case 'hash_bytes': case 'hash_bytes_extended': case 'hash_any': case 'hash_any_extended':
          // the key is an object: hash the bytes its fields stand for
          if (kind(stripCasts(a[0]).t).c === 'obj') return { s: `${this.whole(this.ex(n.f)).s}(${[`${h('objBytes')}(${this.whole(this.ex(stripCasts(a[0]))).s}, ${this.co(this.ex(a[1]), N64K)})`, ...a.slice(1).map((x: any) => this.whole(this.ex(x)).s)].join(', ')})`, p: 20, k };
          break;
        case '__builtin_va_start': return { s: `${this.ex(a[0]).s} = new ${h('VaList')}($args)`, p: P.asg, k };
        case '__builtin_expect': { let x = a[0]; while (x.k === 'cast' && x.o === 'IntegralCast') x = x.x; if (x.k === 'b' && x.o === '!=' && stripCasts(x.r).k === 'i' && stripCasts(x.r).v === '0') return this.bool(this.ex(x.l)); return this.ex(x); }
        case '__builtin_va_end': return { s: 'void 0', p: P.un, k };
        case '__builtin_va_copy': return { s: `${this.ex(a[0]).s} = ${this.ex(a[1]).s}.copy()`, p: P.asg, k };
        case '__builtin_inff': case '__builtin_inf': case '__builtin_huge_val': return { s: 'Infinity', p: 20, k };
        case '__builtin_nanf': case '__builtin_nan': return { s: 'NaN', p: 20, k };
        case '__builtin_isnan': case '__builtin_isnanf': return { s: `Number.isNaN(${this.ex(a[0]).s})`, p: 20, k: BOOL };
        case '__builtin_isinf_sign': case '__builtin_isinf': return { s: `${h('isinf')}(${this.ex(a[0]).s})`, p: 20, k };
        case '__builtin_isfinite': return { s: `Number.isFinite(${this.ex(a[0]).s})`, p: 20, k: BOOL };
        case '__builtin_signbit': return { s: `${h('signbit')}(${this.ex(a[0]).s})`, p: 20, k };
      }
    }
    let ft = strip(f.t); if (ft.k === 'ptr') ft = strip(ft.t!);
    const callee = this.ex(n.f); const ps = ft.p ?? [];
    const args = n.a.map((x: any, i: number) => {
      const pk = ps[i] ? kind(ps[i]) : undefined; const raw = stripCasts(x);
      if (raw.k === 's' && ft.v && i === ps.length - 1) return JSON.stringify(raw.v);
      if (raw.k === 's' && ft.v && i >= ps.length - 1) return JSON.stringify(raw.v);
      if (ft.v && i === ps.length - 1 && raw.k === '?' && stripCasts(raw.a).k === 's' && stripCasts(raw.b).k === 's') return `${this.cond(raw.c).s} ? ${JSON.stringify(stripCasts(raw.a).v)} : ${JSON.stringify(stripCasts(raw.b).v)}`;
      return this.arg(x, pk);
    });
    return { s: `${w(callee, 20)}(${args.join(', ')})`, p: 20, k };
  }

  // -------------------------------------------------------------- initializers
  initValue(x: any, k: K): string {
    if (x.k === 'zero') return zero(this.m, k);
    if (x.k === 'init') { if (!isRec(k) && k.c !== 'arr' && !(k.c === 'cp' && strip(k.ty).k === 'rec')) return x.x.length ? this.initValue(x.x[0], k) : zero(this.m, k); return this.init(x); }
    const s = stripParens(x);
    if (k.c === 'arr') { const str = stripCasts(s); if (str.k === 's') return `${this.h('charArray')}(${JSON.stringify(str.v)}, ${k.n})`; if (s.k === 'clit') return this.initValue(s.x, k); }
    if (isRec(k)) { const e = this.ex(s); return s.k === 'call' || s.k === 'clit' ? e.s : this.cloned(e, k); }
    const e = this.to(this.ex(x), k); return e.p < P.asg ? `(${e.s})` : e.s;
  }
  init(n: any): string {
    const k = kind(n.t); const m = this.m;
    if (k.c === 'arr') {
      const el = kind(k.el!); const len = Math.max(k.n!, 0); let xs = n.x; if (xs.length === 1 && stripCasts(xs[0]).k === 's' && el.bits === 8) return this.initValue(xs[0], k);
      let last = xs.length; while (last > 0 && xs[last - 1].k === 'zero') last--; xs = xs.slice(0, last);
      if (xs.length === 0) return newArr(m, el, len);
      if (el.c === 'rview' && len > 100) { const t = this.table(el.rec!, xs, len); if (t) return `${this.h('structTable')}(${cls(m, el.rec!)}, ${len}, { ${t} })`; }
      if (el.c === 'robj' || el.c === 'rdual' || el.c === 'rview') return `${this.h('structArray')}(${cls(m, el.rec!)}, ${len}, [${xs.map((x: any) => (x.k === 'init' ? this.fields(x) : x.k === 'zero' ? '{}' : this.initValue(x, el))).join(', ')}])`;
      if (len > 256 && el.c === 'num' && !el.flt && el.bits !== 8 && typedArray[el.code!] && !m.mod.includes('/mb/Unicode/')) { const v = xs.map((x: any) => this.constant(x)); if (!v.includes(undefined)) return `${this.h('numberTable')}("${el.code}", ${len}, "${packNumbers(v, len)}")`; }
      const items = xs.map((x: any) => this.initValue(x, el));
      if (el.c === 'num' && el.bits === 8) return `${this.h('byteArray')}([${items.join(', ')}], ${len})`;
      if (m.mod.includes('/mb/Unicode/') && typedArray[el.code!] && len > 64) return `${this.h('packed')}("${el.code}", ${len}, "${packNumbers(xs.map((x: any) => { while (x.k === 'cast') x = x.x; if (x.k === 'zero') return 0; if (x.k !== 'i') throw new Error('packed array of ' + x.k); return Number(x.v); }), len)}")`;
      if (typedArray[el.code!]) return xs.length === len ? `new ${typedArray[el.code!]}([${items.join(', ')}])` : `${this.h('padArray')}(new ${typedArray[el.code!]}(${len}), [${items.join(', ')}])`;
      return xs.length === len ? `[${items.join(', ')}]` : `${this.h('padArray')}(${newArr(m, el, len)}, [${items.join(', ')}])`;
    }
    if (k.c === 'cp') return zero(m, k);
    if (/^For\w*State$/.test(className.get(k.rec!)!)) return `${this.fields(n)} as ${tsType(m, k)}`;
    return `${this.h('struct')}(${cls(m, k.rec!)}, ${this.fields(n)})`;
  }
  /** The value of a constant initializer. */
  constant(x: any): number | undefined { if (x.k === 'zero') return 0; const v = this.ex(x).cv; return v === undefined ? undefined : Number(v); }
  /** The columns of an array of structs that hold only constant numbers. */
  table(rec: string, xs: any[], len: number): string | null {
    const r = recs.get(rec)!; if (r.u || baseRec(rec) || r.f.some((f) => f.anon || !['num', 'bool'].includes(kind(f.t).c) || kind(f.t).flt) || xs.some((x) => x.k !== 'init' && x.k !== 'zero')) return null; const out: string[] = [];
    for (const [i, f] of r.f.entries()) { const v = xs.map((x) => (x.k === 'zero' || !x.x[i] ? 0 : this.constant(x.x[i]))); if (v.includes(undefined)) return null; out.push(`${fieldName(rec, f.n)}: "${packNumbers(v as number[], len)}"`); }
    return out.join(', ');
  }
  /** Fields and values of a struct initializer that has only plain ones. */
  sets(n: any): [string, string][] | null {
    const tag = strip(n.t).n, r = recs.get(tag)!; if (r.u || /^For\w*State$/.test(className.get(tag)!)) return null; const out: [string, string][] = [];
    for (const [i, x] of n.x.entries()) {
      const f = r.f[i]; if (!f || x.k === 'zero') continue; const fk = kind(f.t);
      if (f.anon || (i === 0 && baseRec(tag)) || isRec(fk) || fk.c === 'arr' || (fk.c === 'cp' && strip(fk.ty).k === 'rec')) return null;
      const v = this.initValue(x, fk); if (!/^(0|0n|null|false)$/.test(v)) out.push([fieldName(tag, f.n) + (PAIRS.has(`${className.get(tag)}.${f.n}`) ? '$' : ''), v]);
    }
    return out;
  }
  /** Field values of a struct initializer, as an object literal. */
  fields(n: any): string { const out: string[] = []; this.collect(n, out); return out.length ? `{ ${out.join(', ')} }` : '{}'; }
  collect(n: any, out: string[]): void {
    const tag = strip(n.t).n; const r = recs.get(tag)!;
    const put = (f: any, x: any, i: number) => {
      if (x.k === 'zero') return; const fk = kind(f.t);
      if (f.anon || (i === 0 && baseRec(tag))) { if (x.k === 'init') this.collect(x, out); else out.push(`...${this.ex(x).s}`); return; }
      if (isRec(fk) && x.k === 'init') { const s = this.fields(x); if (s !== '{}') { if (r.u && MERGED.test(className.get(tag)!)) out.push(s.slice(2, -2)); else out.push(`${fieldName(tag, f.n)}: ${s}`); } return; }
      out.push(`${fieldName(tag, f.n)}${PAIRS.has(`${className.get(tag)}.${f.n}`) ? '$' : ''}: ${this.initValue(x, fk)}`);
    };
    if (r.u) { if (n.uf !== null && n.uf !== undefined && n.x[0]) put(r.f[n.ui ?? r.f.findIndex((f) => f.n === n.uf)], n.x[0], -1); return; }
    n.x.forEach((x: any, i: number) => { if (r.f[i]) put(r.f[i], x, i); });
  }
}

const free = new Map<string, boolean>();
/** A struct whose bytes hold no pointers. */
export function pointerFree(rec: string): boolean {
  let f = free.get(rec); if (f !== undefined) return f; const r = recs.get(rec);
  const ok = (k: K): boolean => k.c === 'num' || k.c === 'big' || k.c === 'n64' || k.c === 'bool' || (k.c === 'arr' && ok(kind(k.el!))) || (k.c === 'rview' && pointerFree(k.rec!));
  f = !!r && r.size > 0 && r.f.length > 0 && r.f.every((x) => ok(kind(x.t))); free.set(rec, f); return f;
}
export function floatText(v: string): string { return v === 'inf' ? 'Infinity' : v === '-inf' ? '-Infinity' : /nan/.test(v) ? 'NaN' : String(Number(v)); }
function negate(e: E): E {
  const m = /^([^&|?,]*) (===|!==) ([^&|?,]*)$/.exec(e.s);
  if (m && e.p === P.eq) return { ...e, s: `${m[1]} ${m[2] === '===' ? '!==' : '==='} ${m[3]}` };
  if (e.p === P.un && e.s[0] === '!') return { s: e.s.slice(1), p: P.un, k: e.k };
  return { s: `!${w(e, P.un)}`, p: P.un, k: e.k };
}
function constOp(o: string, a: bigint, b: bigint): bigint | undefined {
  switch (o) { case '+': return a + b; case '-': return a - b; case '*': return a * b; case '/': return b ? a / b : undefined; case '%': return b ? a % b : undefined; case '&': return a & b; case '|': return a | b; case '^': return a ^ b; case '<<': return a << b; case '>>': return a >> b; }
}
export function stripParens(n: any): any { return n; }
/** Look through every cast. */
export function stripCasts(n: any): any { while (n && n.k === 'cast') n = n.x; return n; }
/** Look through casts to void pointers only. */
export function stripVoid(n: any): any { while (n.k === 'cast' && (n.o === 'BitCast' || n.o === 'NoOp') && (kind(n.t).c === 'any' || (n.o === 'NoOp'))) n = n.x; return n; }
export function sideEffects(n: any): boolean {
  if (!n || typeof n !== 'object') return false; if (Array.isArray(n)) return n.some(sideEffects);
  if (n.k === 'call' || n.k === '=' || n.k === 'ca' || (n.k === 'u' && /\+\+|--/.test(n.o))) return true;
  return ['x', 'l', 'r', 'b', 'c', 'a'].some((f) => typeof n[f] === 'object' && sideEffects(n[f]));
}
function isPure(n: any): boolean { return !sideEffects(n); }
