// Whole-program index: every struct, enum, typedef, function, variable and
// constant macro of the server, and the module each one belongs to.
import fs from 'node:fs';
import path from 'node:path';
import { VIEW, NOT_VIEW, DUAL, BYTES, AS_NUMBER, AS_BIGINT, NUMBERS_IN, EITHER, TEMPLATE, RESERVED } from './config.ts';

export interface Ty { k: 'td' | 'ptr' | 'arr' | 'rec' | 'enum' | 'fn' | 'b'; n?: any; t?: Ty; r?: Ty; p?: Ty[]; v?: number; $k?: K }
/** How a C type is represented in TypeScript. */
export interface K {
  c: 'void' | 'bool' | 'num' | 'n64' | 'big' | 'datum' | 'cp' | 'sp' | 'obj' | 'view' | 'dual' | 'any' | 'fn' | 'robj' | 'rview' | 'rdual' | 'arr' | 'va';
  signed?: boolean; bits?: number; flt?: boolean; el?: Ty; rec?: string; n?: number; name?: string; ty: Ty; sugar?: boolean; code?: string;
}
export interface Field { n: string; t: Ty; o: number; bw?: number; anon?: number; l: number }
export interface Rec { n: string; file: string; l: number; size: number; u?: number; parent?: string; f: Field[]; opaque?: number }
export interface Fn { n: string; file: string; decl?: string; st?: number; inl?: number; nr?: number; va?: number; ret: Ty; p: { n: string; id: number; t: Ty }[]; body?: any; l: number; el: number; mod: string; t: Ty }
export interface Var { n: string; mod: string; st?: number; ex?: number; def?: number; t: Ty; file: string }

/** The patched sources, and the syntax trees made of them: the first two arguments of the program that uses this module. */
export const SRC = path.resolve(process.argv[2] ?? 'portsrc') + '/';
export const AST = path.resolve(process.argv[3] ?? 'ast');
const NOT_FOUND = 'src/missing';

export const recs = new Map<string, Rec>();
export const enums = new Map<string, { n: string; file: string; l: number; x: [string, number][] }>();
export const typedefs = new Map<string, { n: string; t: Ty; file: string; l: number }>();
export const fns = new Map<string, Fn>();
export const vars = new Map<string, Var>();
/** Tables that a header defines. */
export const headerVars: { v: any; T: Ty[]; mod: string; file: string }[] = [];
export const macros = new Map<string, { n: string; v: string; mod: string; flt: boolean; inline?: boolean; t?: Ty }>();
export const enumMod = new Map<string, string>();
export const inlineFns = new Map<string, Fn>();
/** Struct tag to class name. */
export const className = new Map<string, string>();
export const allNames = new Set<string>();
export const generatedTypes = 'src/include/lib/generated_types';

export function modOf(file: string): string {
  if (!file.startsWith(SRC)) return 'src/include/system';
  let f = file.slice(SRC.length).replace(/\.(c|h|y|l|map)$/, '');
  if (TEMPLATE.test(file)) return generatedTypes;
  // a header next to a .c file of the same name goes to the other headers
  if (file.endsWith('.h') && !f.startsWith('src/include/') && fs.existsSync(path.join(AST, f.replaceAll('/', '+') + '.c.json'))) return f.replace(/^src\/(backend\/)?/, 'src/include/');
  return f;
}
/** Edited lines and generated parsers: where a line of the patched sources stands in the original ones. */
const moved: Record<string, [number, number][]> = fs.existsSync(SRC + 'lines.json') ? JSON.parse(fs.readFileSync(SRC + 'lines.json', 'utf8')) : {};
const directives = new Map<string, [number, number, string][]>();
export function original(file: string, line: number): { file: string; line: number } {
  const name = path.basename(file); let list = directives.get(file);
  if (!list) {
    list = []; if (file.endsWith('.c') && (fs.existsSync(file.replace(/c$/, 'y')) || fs.existsSync(file.replace(/c$/, 'l')))) fs.readFileSync(file, 'latin1').split('\n').forEach((s, i) => { const m = /^#line (\d+) "(.*)"/.exec(s); if (m) list!.push([i + 2, +m[1], path.basename(m[2])]); });
    directives.set(file, list);
  }
  const d = list.findLast((x) => x[0] <= line); if (d) return { file: d[2], line: d[1] + line - d[0] };
  return { file: name, line: line + (moved[file.slice(SRC.length)]?.findLast((x) => x[0] <= line)?.[1] ?? 0) };
}
export const isSystem = (file: string) => !file.startsWith(SRC);

export function files(): string[] { return fs.readdirSync(AST).filter((f) => f.endsWith('.json')).sort(); }
export const cFile = (f: string) => f.replace(/\.json$/, '').replaceAll('+', '/');

export interface Unit { file: string; mod: string; decls: any[]; types: Ty[]; comments: [number, number, number, string][]; enumMod: Map<string, string> }
/** Type names that several files define for themselves; the key gets the file added after an @. */
const clashes = { rec: new Map<string, Set<string>>(), enum: new Map<string, Set<string>>(), td: new Map<string, Set<string>>() };
export const plain = (n: string) => { const i = n.indexOf('@'); const s = i < 0 ? n : n.slice(0, i); return s === 'symbol' ? 'symbol_' : s; };
const units = new Map<string, Unit>();
function parse(f: string): any { return JSON.parse(fs.readFileSync(path.join(AST, f), 'latin1').replaceAll(/\/conversion_procs\/\w+\/\.\.\/\.\.\/Unicode\//g, '/Unicode/')); }
export function load(f: string): Unit { let u = units.get(f); if (!u) units.set(f, (u = load0(f, parse(f)))); return u; }
function load0(f: string, j: any): Unit {
  const raw = j.types as any[];
  const ren = { rec: new Map<string, string>(), enum: new Map<string, string>(), td: new Map<string, string>() }; const em = new Map<string, string>();
  for (const d of j.decls) if (d.k === 'rec' || d.k === 'enum' || d.k === 'td') {
    if (d.k === 'enum') for (const [n] of d.x) em.set(n, modOf(d.file));
    const c = clashes[d.k as 'rec'].get(d.n); if (c && c.size > 1 && !d.opaque && [...c][0] !== d.file) { const n = `${d.n}@${modOf(d.file)}`; ren[d.k as 'rec'].set(d.n, n); d.n = n; }
  }
  for (const t of raw) if (t.k === 'rec' || t.k === 'enum' || t.k === 'td') t.n = ren[t.k as 'rec'].get(t.n) ?? t.n;
  if (ren.rec.size) { const go = (n: any): void => { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { for (const x of n) go(x); return; } if (n.k === 'm' && ren.rec.has(n.r)) n.r = ren.rec.get(n.r); for (const key in n) if (typeof n[key] === 'object') go(n[key]); }; for (const d of j.decls) { go(d.body); go(d.v?.init); if (d.parent) d.parent = ren.rec.get(d.parent) ?? d.parent; } }
  for (const t of raw) {
    if (t.t !== undefined) t.t = raw[t.t];
    if (t.r !== undefined) t.r = raw[t.r];
    if (t.p) t.p = t.p.map((i: number) => raw[i]);
  }
  return { file: cFile(f), mod: cFile(f).replace(/\.c$/, ''), decls: j.decls, types: raw, comments: j.comments, enumMod: em };
}

/** Functions of a .c file or of a template belong to the file being compiled. */
export function ownerMod(unit: Unit, file: string, st: boolean): string {
  if (TEMPLATE.test(file)) return unit.mod;
  if (file.endsWith('.c') || file.endsWith('.y') || file.endsWith('.l')) {
    const m = modOf(file);
    return st || m === unit.mod ? unit.mod : fs.existsSync(path.join(AST, m.replaceAll('/', '+') + '.c.json')) ? m : unit.mod;
  }
  return modOf(file) + '.inline';
}

export function index(): void {
  const parsed = files().map((f) => [f, parse(f)] as const);
  for (const [, j] of parsed) for (const d of j.decls) if ((d.k === 'rec' && !d.opaque) || d.k === 'enum' || d.k === 'td') { const c = clashes[d.k as 'rec']; let s = c.get(d.n); if (!s) c.set(d.n, (s = new Set())); s.add(d.file); }
  for (const [f, j] of parsed) units.set(f, load0(f, j));
  for (const f of files()) {
    const u = load(f);
    const T = u.types;
    for (const d of u.decls) {
      if (d.k === 'rec') {
        if (d.opaque) { if (!recs.has(d.n)) recs.set(d.n, { ...d, f: [], file: '', size: 0, l: 0 }); continue; }
        const have = recs.get(d.n);
        if (!have || have.opaque) recs.set(d.n, { ...d, file: d.file.startsWith(SRC) ? d.file : d.file, f: d.f.map((x: any) => ({ ...x, t: NUMBERS_IN.test(`${d.n}.${x.n}`) ? counter(T[x.t]) : T[x.t] })) });
      } else if (d.k === 'enum') { if (!enums.has(d.n)) enums.set(d.n, d); }
      else if (d.k === 'td') { if (!typedefs.has(d.n)) typedefs.set(d.n, { n: d.n, t: T[d.t], file: d.file, l: d.l }); }
      else if (d.k === 'fn') {
        if (/^(Pg_magic_func|_PG_\w+)$/.test(d.n)) d.st = 1; // every library has its own
        const mod = d.body ? ownerMod(u, d.file, !!d.st) : NOT_FOUND;
        const fn: Fn = { ...d, mod, t: T[d.t], ret: T[d.ret], p: d.p.map((x: any) => ({ ...x, t: T[x.t] })) };
        if (d.body && !mod.endsWith('.inline')) fn.body = undefined;
        const key = d.st && !mod.endsWith('.inline') ? `${mod}:${d.n}` : d.n;
        const have = fns.get(key);
        if (!have || (have.mod === NOT_FOUND && mod !== NOT_FOUND)) fns.set(key, fn);
        if (d.body && mod.endsWith('.inline') && !inlineFns.has(d.n)) {
          resolveBody(d.body, T); fn.body = d.body; inlineFns.set(d.n, fn); fns.set(key, fn);
        }
      } else if (d.k === 'var') {
        const v = d.v; const mod = d.def ? ownerMod(u, d.file, !!v.st) : NOT_FOUND; const inHeader = mod.endsWith('.inline');
        const key = v.st && !inHeader ? `${u.mod}:${v.n}` : v.n;
        const have = vars.get(key);
        if (!have || (have.mod === NOT_FOUND && d.def)) { vars.set(key, { n: v.n, mod: v.st && !inHeader ? u.mod : mod, st: v.st, t: T[v.t], file: d.file, def: d.def }); if (inHeader) headerVars.push({ v, T, mod, file: d.file }); }
      }
      scanMacros(d.body ?? d.v?.init, u, T);
    }
  }
  for (const e of enums.values()) for (const [n] of e.x) enumMod.set(n, modOf(e.file));
  for (const td of typedefs.values()) if (td.t.k === 'rec' && !className.has(td.t.n)) className.set(td.t.n, plain(td.n));
  for (const r of recs.keys()) if (!className.has(r)) className.set(r, plain(r));
  for (const k of [...fns.keys(), ...vars.keys()]) allNames.add(k.slice(k.indexOf(':') + 1));
  for (const [r, c] of className) if (RESERVED.has(c) || allNames.has(c)) className.set(r, c + '_');
  closeViews();
}

/** The number type for a 64-bit field of the structs in NUMBERS_IN. */
function counter(t: Ty): Ty { return t.k === 'td' && AS_BIGINT.has(t.n) ? { k: 'td', n: 'PgStat_Counter', t: t.t } as Ty : t; }
function resolveBody(n: any, T: Ty[]): void {
  if (!n || typeof n !== 'object') return;
  if (Array.isArray(n)) { for (const x of n) resolveBody(x, T); return; }
  if (typeof n.t === 'number') n.t = T[n.t];
  if (n.k === 'm' && NUMBERS_IN.test(`${n.r}.${n.n}`)) n.t = counter(n.t);
  for (const key of ['of', 'ct', 'clt']) if (typeof n[key] === 'number') n[key] = T[n[key]];
  for (const key in n) if (key !== 't' && key !== 'of' && key !== 'ct' && key !== 'clt' && typeof n[key] === 'object') resolveBody(n[key], T);
}
export { resolveBody };

function scanMacros(n: any, u: Unit, T: Ty[]): void {
  if (!n || typeof n !== 'object') return;
  if (Array.isArray(n)) { for (const x of n) scanMacros(x, u, T); return; }
  if (n.k === 'mc') {
    const file: string = n.mf; const mod = !file ? 'src/include/system' : TEMPLATE.test(file) ? u.mod : file.endsWith('.h') || !file.startsWith(SRC) ? modOf(file) : u.mod;
    const key = `${mod}:${n.n}`; const have = macros.get(key); const t = typeof n.t === 'number' ? T[n.t] : n.t;
    let b: Ty = t; while (b.k === 'td') b = b.t!;
    if (!have) macros.set(key, { n: n.n, v: n.v, mod, t, flt: b.k === 'b' && (b.n === 'double' || b.n === 'float') });
    else if (have.v !== n.v) have.inline = true;
    n.mod = mod; return;
  }
  for (const key in n) if (key !== 't' && key !== 'of' && key !== 'ct' && key !== 'clt' && typeof n[key] === 'object') scanMacros(n[key], u, T);
}
export { scanMacros };

// ---------------------------------------------------------------- struct kinds

const viewSet = new Set<string>();
export type RecKind = 'obj' | 'view' | 'dual' | 'bytes';
export function recKind(tag: string): RecKind {
  if (BYTES.test(tag)) return 'bytes';
  if (DUAL.test(tag)) return 'dual';
  return viewSet.has(tag) ? 'view' : 'obj';
}
function closeViews(): void {
  for (const r of recs.values()) { const c = className.get(r.n)!; if ((VIEW.test(r.n) || VIEW.test(c)) && !NOT_VIEW.has(r.n) && !NOT_VIEW.has(c)) viewSet.add(r.n); }
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of [...viewSet]) for (const f of recs.get(n)?.f ?? []) {
      let t = f.t; while (t.k === 'td' || t.k === 'arr') t = t.t!;
      if (t.k === 'rec' && !viewSet.has(t.n) && !DUAL.test(t.n) && !BYTES.test(t.n)) { viewSet.add(t.n); grew = true; }
    }
  }
  // structs that are only text
  for (const r of recs.values()) if (!r.u && !viewSet.has(r.n) && r.file.startsWith(SRC) && r.f.length && r.f.every((f) => { const t = strip(f.t); return t.k === 'arr' && strip(t.t!).k === 'b' && /char/.test(strip(t.t!).n); })) viewSet.add(r.n);
  // unions that read one member's bytes through another
  for (const r of recs.values()) if (r.u && !viewSet.has(r.n) && r.file.startsWith(SRC)) {
    const arms = r.f.map((f) => { const t = strip(f.t); if (t.k === 'arr') { let e = t; while (e.k === 'arr') e = strip(e.t!); return e.k === 'b' ? 'bytes' : 'no'; } if (t.k === 'rec') return viewSet.has(t.n) || BYTES.test(t.n) ? 'rec' : 'no'; return t.k === 'b' ? (/float|double/.test(t.n) ? 'float' : 'int') : t.k === 'enum' ? 'int' : 'no'; });
    if (!arms.includes('no') && (arms.includes('bytes') || (arms.includes('float') && arms.includes('int') && r.f.length === 2))) viewSet.add(r.n);
  }
}
export const views = viewSet;

/** The struct whose fields this one starts with: becomes the parent class. */
export function baseRec(tag: string): Rec | null {
  const r = recs.get(tag); if (!r || r.u || !r.f.length) return null;
  const f = r.f[0]; let t = f.t; while (t.k === 'td') t = t.t!;
  if (t.k !== 'rec' || f.anon || !f.n) return null;
  const b = recs.get(t.n); if (!b || b.u || b.opaque) return null;
  if (recKind(t.n) !== recKind(tag)) return null;
  return b;
}
export function strip(t: Ty): Ty { while (t.k === 'td') t = t.t!; return t; }

/** All field names that a struct's class has, its parents' included. */
export function fieldNames(tag: string): Set<string> {
  const r = recs.get(tag)!; const b = baseRec(tag); const out = b ? new Set(fieldNames(b.n)) : new Set<string>();
  for (const f of b ? r.f.slice(1) : r.f) { if (f.anon) for (const x of fieldNames(strip(f.t).n)) out.add(x); else out.add(f.n); }
  return out;
}
const renameCache = new Map<string, Map<string, string>>();
/** A field that would hide one of the parent class gets a trailing underscore. */
export function fieldName(tag: string, n: string): string {
  let m = renameCache.get(tag);
  if (!m) {
    m = new Map(); renameCache.set(tag, m); const b = baseRec(tag);
    if (b) { const up = fieldNames(b.n); for (const f of recs.get(tag)!.f.slice(1)) if (up.has(f.n)) m.set(f.n, f.n + '_'); }
  }
  return m.get(n) ?? (n === 'constructor' ? 'constructor_' : n);
}
/** Name of the function that other modules call to change a global. */
export const setterName = (n: string) => (allNames.has('set_' + n) ? `set_${n}_var` : `set_${n}`);

// ---------------------------------------------------------------- kinds

const INT: Record<string, [number, boolean]> = {
  char: [8, true], 'signed char': [8, true], 'unsigned char': [8, false], short: [16, true], 'unsigned short': [16, false], int: [32, true], 'unsigned int': [32, false],
  long: [64, true], 'unsigned long': [64, false], 'long long': [64, true], 'unsigned long long': [64, false], __int128: [128, true], 'unsigned __int128': [128, false],
};
export function kind(t: Ty): K { return t.$k ?? (t.$k = kind0(t)); }
function kind0(t: Ty): K {
  let x = t, big = false, num = false, name: string | undefined, sugar = false;
  while (x.k === 'td') {
    if (x.n === 'Datum') return { c: 'datum', ty: t, code: 'datum' };
    if (x.n === 'va_list' || x.n === '__builtin_va_list' || x.n === '__gnuc_va_list') return { c: 'va', ty: t };
    if (!num && !big) { if (AS_NUMBER.has(x.n)) num = sugar = true; else if (AS_BIGINT.has(x.n)) big = sugar = true; }
    name ??= x.n; x = x.t!;
  }
  switch (x.k) {
    case 'b': {
      if (x.n === 'void') return { c: 'void', ty: t };
      if (x.n === 'bool' || x.n === '_Bool') return { c: 'bool', ty: t, code: 'bool', name };
      if (x.n === 'float') return { c: 'num', flt: true, bits: 32, signed: true, ty: t, code: 'f32', name };
      if (x.n === 'double' || x.n === 'long double') return { c: 'num', flt: true, bits: 64, signed: true, ty: t, code: 'f64', name };
      const i = INT[x.n]; if (!i) return { c: 'any', ty: t };
      const [bits, signed] = i;
      if (bits === 128) return { c: 'big', bits, signed, ty: t, sugar: true, code: 'i128', name };
      if (bits === 64) return big ? { c: 'big', bits, signed, ty: t, sugar, code: signed ? 'i64' : 'u64', name } : { c: 'n64', bits, signed, ty: t, sugar, code: signed ? 'n64' : 'un64', name };
      return { c: 'num', bits, signed, ty: t, code: (signed ? 'i' : 'u') + bits, name };
    }
    case 'enum': return { c: 'num', bits: 32, signed: false, ty: t, code: 'e32', name: name ?? x.n };
    case 'fn': return { c: 'fn', ty: t, name, code: 'ptr' };
    case 'rec': { const r = recKind(x.n); if (x.n === '__va_list_tag') return { c: 'va', ty: t }; return r === 'bytes' ? { c: 'cp', ty: t, signed: false, code: 'ptr', rec: x.n } : { c: ('r' + r) as K['c'], rec: x.n, ty: t }; }
    case 'arr': { if (strip(x.t!).k === 'rec' && strip(x.t!).n === '__va_list_tag') return { c: 'va', ty: t }; return { c: 'arr', el: x.t!, n: x.n, ty: t }; }
    case 'ptr': {
      const p = strip(x.t!);
      if (p.k === 'b' && p.n === 'void') return { c: 'any', ty: t, code: 'ptr' };
      if (p.k === 'fn') return { c: 'fn', ty: t, name: name ?? (x.t!.k === 'td' ? x.t!.n : undefined), code: 'ptr' };
      if (p.k === 'rec' && EITHER.test(p.n)) return { c: 'any', ty: t, code: 'ptr' };
      if (p.k === 'rec') { if (p.n === '__va_list_tag') return { c: 'va', ty: t }; const r = recKind(p.n); return r === 'bytes' ? { c: 'cp', ty: t, signed: false, code: 'ptr', rec: p.n } : { c: r, rec: p.n, ty: t, code: 'ptr' }; }
      if (p.k === 'b' && INT[p.n]?.[0] === 8) return { c: 'cp', ty: t, signed: INT[p.n][1], code: 'ptr' };
      return { c: 'sp', el: x.t!, ty: t, code: 'ptr' };
    }
  }
  throw new Error('kind ' + JSON.stringify(t));
}
export const isPtr = (k: K) => k.c === 'cp' || k.c === 'sp' || k.c === 'obj' || k.c === 'view' || k.c === 'dual' || k.c === 'any' || k.c === 'fn';
export const isRec = (k: K) => k.c === 'robj' || k.c === 'rview' || k.c === 'rdual';
export function sizeOf(t: Ty): number {
  const x = strip(t);
  if (x.k === 'ptr' || x.k === 'fn') return 8;
  if (x.k === 'enum') return 4;
  if (x.k === 'arr') return Math.max(0, x.n) * sizeOf(x.t!);
  if (x.k === 'rec') return recs.get(x.n)?.size ?? 0;
  if (x.n === 'float') return 4; if (x.n === 'double') return 8; if (x.n === 'bool' || x.n === '_Bool' || x.n === 'void') return 1;
  return (INT[x.n]?.[0] ?? 64) / 8;
}
