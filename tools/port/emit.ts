// Writes the TypeScript modules.
//   node emit.ts <patched sources> <syntax trees> <output folder> [only files containing this text]
import { MODULES } from './contrib.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { AST, headerVars, setterName, plain, index, files, load, recs, enums, typedefs, fns, vars, macros, inlineFns, className, kind, isPtr, isRec, strip, baseRec, recKind, fieldName, modOf, SRC, cFile, resolveBody, generatedTypes, isSystem, type Rec, type Unit, type Fn } from './program.ts';
import { hasPointer, findAddressed, isCell, allOnes, Mod, Ctx, tsType, fnType, zero, cls, runtime, missing, recMod, floatText, newArr, stripCasts } from './expr.ts';
import { FnEmitter, Comments, clean, helperNames } from './stmt.ts';
import { LAST_MEMBER, RESERVED, MERGED, TEMPLATE, SKIP, DROP, PATCHES, FUNCTIONS, PAIRS, LINKS, ONE_VALUE, ACTIONS } from './config.ts';

const [, , outDir, only] = process.argv.slice(2);
const misfits: string[] = [];
const root = path.resolve(import.meta.dirname, '../..');
const RT = path.join(root, 'src/runtime');
const t0 = Date.now(); const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`);

// names the hand-written runtime provides win over ported ones
const helperMod = 'src/runtime/c';
for (const f of fs.readdirSync(RT).filter((f) => f.endsWith('.ts'))) {
  const text = fs.readFileSync(path.join(RT, f), 'utf8'); const mod = 'src/runtime/' + f.replace(/\.ts$/, '');
  const several = [...text.matchAll(/^export const (\w+ = [\w.]+(?:, \w+ = [\w.]+)+);/gm)].flatMap((m) => [...m[1].matchAll(/(\w+) = /g)]);
  for (const m of [...several, ...text.matchAll(/^export (?:declare )?(?:abstract )?(?:const|let|function\*?|class|type|interface) ([\w$]+)/gm)]) { runtime.names.set(m[1], mod); if (f === 'c.ts' || f === 'error.ts') helperNames.add(m[1]); }
}
index(); for (const f of files()) for (const d of load(f).decls) { findAddressed(d.body); findAddressed(d.v?.init); }
log(`indexed: ${recs.size} structs, ${fns.size} functions, ${vars.size} variables, ${macros.size} constants`);

const outputs = new Map<string, string>();
const warnings: string[] = [];
const sources = new Map<string, string[]>();
const srcLines = (file: string) => { let s = sources.get(file); if (!s) { try { s = fs.readFileSync(file, 'latin1').split('\n'); } catch { s = []; } sources.set(file, s); } return s; };
/** The comment right above a line of a header. */
function commentAbove(file: string, line: number): string {
  const s = srcLines(file); let i = line - 2; while (i >= 0 && /^\s*(static|extern|typedef|pg_\w+|inline)?.*$/.test(s[i]) && s[i].trim() && !s[i].includes('*/') && line - i < 4) i--;
  if (i < 0 || !s[i]?.trimEnd().endsWith('*/')) return ''; const e = i; while (i >= 0 && !s[i].includes('/*')) i--; if (i < 0 || !s[i].trimStart().startsWith('/*')) return '';
  return clean(s.slice(i, e + 1).join('\n').trim());
}
const doc = (c: string) => { const l = c.split('\n').map((x) => x.replace(/^\/\/ ?/, '').replace(/^\/\* ?| ?\*\/$/g, '')).filter((x, i, a) => x || (i > 0 && i < a.length - 1)); return !c ? '' : l.length === 1 ? `/** ${l[0].replaceAll('*/', '* /')} */` : `/**\n${l.map((x) => (' * ' + x).trimEnd().replaceAll('*/', '* /')).join('\n')}\n */`; };
const indent = (s: string, n: string) => s.split('\n').map((l) => (l ? n + l : l)).join('\n');

function header(m: Mod): string {
  const rel = (to: string) => { let r = path.relative(path.dirname(m.mod), to); if (!r.startsWith('.')) r = './' + r; return r + '.ts'; };
  const out: string[] = [];
  if (m.rt.size) for (const n of m.rt) m.use(runtime.names.get(n) ?? helperMod, n);
  for (const [mod, names] of [...m.uses].sort()) out.push(`import { ${[...names].sort().join(', ')} } from '${rel(mod)}';`);
  for (const [mod, names] of [...m.types].sort()) { const n = [...names].filter((x) => !m.uses.get(mod)?.has(x)).sort(); if (n.length) out.push(`import type { ${n.join(', ')} } from '${rel(mod)}';`); }
  return out.join('\n');
}
/** The offset of a field, or the size of the struct. */
function placeIn(struct: string, field?: string): number {
  const r = recs.get(struct) ?? recs.get([...className].find(([, c]) => c === struct)?.[0] ?? ''); const at = field ? r?.f.find((f) => f.n === field)?.o : (r?.size ?? NaN) * 8;
  if (at === undefined || Number.isNaN(at)) throw new Error(`no ${struct}.${field}`); return at / 8;
}
/** Moves the actions of a parser out of its loop. */
function splitActions(body: string, fn: string): string {
  const open = '\n        switch (yyn) {\n', close = '\n          default:\n            break;\n        }\n'; const start = body.indexOf(`export function ${fn}(`), at = body.indexOf(open, start), end = body.indexOf(close, at);
  if (start < 0 || at < 0 || end < 0) throw new Error(`no actions in ${fn}`);
  const parts = new Map<number, string[]>(); let part: string[] = [];
  for (const line of body.slice(at + open.length, end).split('\n')) {
    const rule = /^          case (\d+):/.exec(line); if (rule) { const k = Number(rule[1]) >> 6; part = parts.get(k) ?? []; parts.set(k, part); } part.push(line.replace(/^        /, ''));
  }
  const given = 'yyn: number, yyval: YYSTYPE, yyvsp: YYSTYPE, yylsp$: Arr<number>, yylsp: number, yyscanner: any', passed = 'yyn, yyval, yyvsp, yylsp$, yylsp, yyscanner', last = Math.max(...parts.keys());
  const made = [...parts].sort((a, b) => a[0] - b[0]).map(([k, lines]) => `/** The actions of the rules ${k * 64} to ${k * 64 + 63}. */\nfunction ${fn}$rules${k}(${given}): void {\n  switch (yyn) {\n${lines.join('\n')}\n  }\n}\n`);
  const table = `const ${fn}$rules: ((${given}) => void)[] = [${Array.from({ length: last + 1 }, (_, k) => parts.has(k) ? `${fn}$rules${k}` : '() => {}').join(', ')}];\n`;
  const doc = body.lastIndexOf('\n/**', start), from = doc >= 0 && body.slice(doc, start).trimEnd().endsWith('*/') && !body.slice(doc + 4, start).includes('\n}') ? doc + 1 : start;
  return `${body.slice(0, from)}${made.join('\n')}\n${table}\n${body.slice(from, at)}\n        ${fn}$rules[yyn >> 6]?.(${passed});\n${body.slice(end + close.length)}`;
}
/** Reads a number behind a pointer without making an array of it. */
function reads(m: Mod, body: string): string {
  // numbers before the pointer
  body = body.replace(/arrAt\(((?:[\w$.]|\[0\]|ptrTo\([\w$]+, [\w$]+\))+), "(i32|u32)"\)\[-(\d+)\]/g, (_, p, code, n) => `arrAt(${p}.$add(-${4 * n}), "${code}")[0]`); if (/arrAt\([^;]*\)\[-/.test(body)) warnings.push(`${m.mod} number before a pointer`);
  // what has just been made is empty
  body = body.replace(/^( *(?:const |let )?([\w$.]+) = new \w+\(\);\n(?: *\/\/.*\n)*) *\2\.\$zero\(\);\n/gm, (_, made) => made).replace(/^( *(?:const |let )?([\w$.]+) = allocOf\(\w+, [^;\n]*\);\n(?: *\/\/.*\n)*) *\2\.\$zero\(\);\n/gm, (_, made) => made);
  const names: Record<string, string> = { i16: 'readI16', u16: 'readU16', i32: 'readI32', u32: 'readU32', un64: 'readUn64' };
  for (let at = body.indexOf('arrAt('); at >= 0; at = body.indexOf('arrAt(', at + 1)) {
    let depth = 0, end = at + 5; for (; end < body.length; end++) { const c = body[end]; if (c === '(') depth++; else if (c === ')' && --depth === 0) break; }
    const all = body.slice(at, end + 1), code = /, "(\w+)"\)$/.exec(all); if (code === null || !(code[1] in names) || !/^\[0\](?! ([-+*/|&^]|<<|>>>?)?= |\+\+|--)/.test(body.slice(end + 1, end + 12)) || /(\+\+|--)$/.test(body.slice(0, at))) continue;
    const name = names[code[1]]; m.use(runtime.names.get(name)!, name); body = `${body.slice(0, at)}${name}(${all.slice(6, -code[0].length)})${body.slice(end + 4)}`;
  }
  return body;
}
function finish(m: Mod, body: string, top = ''): void {
  body = reads(m, body);
  if (m.refs.size) body = '/** Pointers to fields. */\n' + [...m.refs.values()].join('\n') + '\n\n' + body;
  for (const p of FUNCTIONS) if (p.mod === m.mod) {
    const at = body.indexOf(`export function ${p.fn}(`), end = (body + '\n').indexOf('\n}\n', at); if (at < 0 || end < 0) { misfits.push(`${p.mod}: function ${p.fn}`); continue; }
    const open = body.indexOf(' {\n', at); body = body.slice(0, open) + ' {\n' + (p.body ?? p.first!).replace(/^\n/, '').replace(/\{\{(\w+)(?:\.(\w+))?\}\}/g, (_, r, f) => String(placeIn(r, f))) + (p.body === undefined ? body.slice(open + 3) : body.slice(end + 1));
    for (const u of p.use ?? []) { const [n, from] = typeof u === 'string' ? [u, runtime.names.get(u) ?? helperMod] : u; m.use(from, n); }
  }
  for (const a of ACTIONS) if (a.mod === m.mod) body = splitActions(body, a.fn);
  for (const p of PATCHES) if (p.mod === m.mod) { if (!body.includes(p.from)) { misfits.push(`${p.mod}: ${p.from}`); continue; } body = body.replaceAll(p.from, () => p.to); for (const u of p.use ?? []) { const [n, from] = typeof u === 'string' ? [u, runtime.names.get(u) ?? helperMod] : u; m.use(from, n); } }
  outputs.set(m.mod, `${top ? top + '\n' : ''}${header(m)}\n\n${body}\n`); for (const w of m.warnings) warnings.push(`${m.mod} ${w}`); }

// ---------------------------------------------------------------- classes
const code2get: Record<string, string> = { i8: 'i8', u8: 'u8', i16: 'i16', u16: 'u16', i32: 'i32', u32: 'u32', e32: 'i32', f32: 'f32', f64: 'f64', i64: 'i64', u64: 'u64', n64: 'n64', un64: 'un64', bool: 'bool' };
function fieldComment(r: Rec, l: number): string { const s = srcLines(r.file)[l - 1] ?? ''; const m = /\/\*(.*?)\*\/\s*$/.exec(s); return m ? m[1].trim() : ''; }

function classOf(m: Mod, r: Rec): string {
  const name = className.get(r.n)!; const rk = recKind(r.n); if (rk === 'bytes') return '';
  const out: string[] = []; const above = doc(commentAbove(r.file, r.l)); if (above) out.push(above);
  if (rk === 'view') out.push(viewClass(m, r, name)); else { out.push(objClass(m, r, name)); if (rk === 'dual') out.push(viewClass(m, r, name + '$V')); }
  return out.join('\n');
}
const scratch = new Mod('', null);
/** Fields of an object struct: declarations, layout, and first values for classes that extend it. */
function objFields(m: Mod, r: Rec, full: boolean): { lines: string[]; layout: string[]; inits: string[]; first: Map<string, string> } {
  const lines: string[] = [], layout: string[] = [], inits: string[] = [], first = new Map<string, string>();
  const members = (rr: Rec, at: number, skip: boolean, union: boolean): void => {
    rr.f.forEach((f, i) => {
      if (skip && i === 0) return; const k = kind(f.t); const off = at + f.o / 8;
      if (f.anon) { const inner = recs.get(strip(f.t).n)!; members(inner, off, false, !!inner.u); return; }
      const n = fieldName(r.n, f.n); const c = fieldComment(rr, f.l); if (c) lines.push(`  /** ${c.replaceAll('*/', '* /')} */`);
      if ((rr.u || union) && isRec(k)) {
        if (MERGED.test(className.get(rr.n)!)) { // same storage: fields join this class
          const inner = recs.get(k.rec!)!; if (c) lines.pop(); members(inner, off, false, false); return; }
        if (!full) return; if (LAST_MEMBER.test(className.get(r.n)!)) { if (layout.length === 0) lines.push('  /** The member in use, and its number. */', '  $it: any = null;', '  $last: number = 0;'); lines.push(`  get ${n}(): ${tsType(m, k)} { if (this.$last !== ${layout.length + 1}) { this.$last = ${layout.length + 1}; this.$it = ${zero(m, k)}; } return this.$it; }`, `  set ${n}(v: ${tsType(m, k)}) { this.${n}.$set(v); }`); layout.push(`["${n}", ${off}, "${k.c === 'rview' ? 'mem' : 'lazy'}", ${f.bw ?? 0}]`); return; }
        lines.push(`  $${n}: ${tsType(m, k)} = undefined;`, `  get ${n}(): ${tsType(m, k)} { return (this.$${n} ??= ${zero(m, k)}); }`, `  set ${n}(v: ${tsType(m, k)}) { this.${n}.$set(v); }`); layout.push(`["${n}", ${off}, "${k.c === 'rview' ? 'mem' : 'lazy'}", ${f.bw ?? 0}]`); return;
      }
      if (seen.has(n)) { if (c) lines.pop(); return; } seen.add(n);
      if (ONE_VALUE.has(`${recMod(r.n)}.${className.get(r.n)}`)) {
        if (!full) return; if (layout.length === 0) { lines.unshift('  /** Every member is the same storage. */', '  $v: any = null;'); layout.push('["$v", 0, "ptr", 0]'); first.set('$v', 'null'); }
        const T = tsType(m, k), z = zero(m, k); lines.push(`  get ${n}(): ${T} { return ${z === 'null' ? 'this.$v' : `this.$v ?? ${z}`}; }`, `  set ${n}(v: ${T}) { this.$v = v; }`);
        if (hasPointer(rr.n, n)) lines.push(`  get ${n}$(): any { return ${m.h('fieldRef')}(this, "$v", "${k.code ?? 'ptr'}"); }`); return;
      }
      if ((rr.u || union) && !isRec(k) && k.c !== 'arr' && k.code) { // members of one type are one field
        const T = k.code === 'ptr' ? tsType(full ? m : scratch, k) : k.code; const same = twins.get(`${off} ${T}`);
        if (same && !full) return; if (same) { if (hasPointer(rr.n, n)) lines.push(`  get ${n}$(): any { return this.${same}$; }`); lines.push(`  get ${n}(): ${tsType(m, k)} { return this.${same}; }`, `  set ${n}(v: ${tsType(m, k)}) { this.${same} = v; }`); return; }
        twins.set(`${off} ${T}`, n);
      }
      if (PAIRS.has(`${className.get(rr.n)}.${n}`)) {
        if (!full) { inits.push(`this.${n}$ = null; this.${n} = 0;`); return; } first.set(`${n}$`, 'null'); first.set(n, '0');
        lines.push(`  ${n}$: ${tsType(m, k)} = null;`, `  ${n}: number = 0;`); layout.push(`["${n}$", ${off}, "ptr", 0]`, `["${n}", ${off}, "i32", 0]`); return;
      }
      const v = k.c === 'arr' && k.n! < 0 ? 'null' : k.c === 'rdual' && /_node$/.test(k.rec!) ? `${m.h('owned')}(${zero(m, k)}, this)` : zero(m, k);
      const scalar = !isRec(k) && k.c !== 'arr' && k.code !== 'i8' && k.code !== 'u8' && !(k.c === 'cp' && k.rec && strip(f.t).k === 'rec');
      if (scalar && (rr.u || union ? rr.f.some((g) => g.o === f.o && hasPointer(rr.n, fieldName(rr.n, g.n))) : hasPointer(rr.n, n))) {
        if (!full) { inits.push(`this.${n}$v = ${v}; this.${n}$p = null;`); return; } const T = tsType(m, k), A = `${m.type('src/runtime/c', 'Arr')}<${T}>`; first.set(n, v);
        lines.push(`  ${n}$v: ${T} = ${v};`, `  ${n}$p: ${A} = null;`, `  get ${n}(): ${T} { const p = this.${n}$p; return p === null ? this.${n}$v : p[0]; }`, `  set ${n}(v: ${T}) { const p = this.${n}$p; if (p === null) this.${n}$v = v; else p[0] = v; }`, `  get ${n}$(): ${A} { return (this.${n}$p ??= ${m.h('fieldBox')}(this.${n}$v, "${k.code ?? 'ptr'}")); }`);
      } else {
        if (!full) { inits.push(`this.${n} = ${v};`); return; } first.set(n, v); lines.push(`  ${n}: ${tsType(m, k)} = ${v};`);
      }
      const el = k.c === 'arr' ? kind(k.el!) : null;
      const code = isRec(k) ? (k.c === 'rview' ? 'mem' : 'obj') : k.c === 'arr' ? (el!.c === 'robj' || el!.c === 'rdual' ? 'obj[]' : el!.c === 'rview' || (el!.c === 'num' && el!.bits === 8) ? `mem[]` : `${el!.code ?? 'ptr'}[]`) : k.c === 'cp' && k.rec && strip(f.t).k === 'rec' ? 'mem[]' : k.code ?? 'ptr';
      const cl = (el ?? k); const extra = cl.c === 'robj' || cl.c === 'rdual' || cl.c === 'rview' ? `, () => ${cls(m, cl.rec!)}` : '';
      if (el?.c === 'arr') { const [dims, leaf] = nested(m, k); layout.push(`["${n}", ${off}, "arr[]", ${k.n}, () => [[${dims}], ${leaf}]]`); return; }
      layout.push(`["${n}", ${off}, "${code}", ${k.c === 'arr' ? k.n : 0}${extra}]`);
    });
  };
  const seen = new Set<string>(), twins = new Map<string, string>();
  members(r, 0, !!baseRec(r.n), !!r.u); return { lines, layout, inits, first };
}
function objClass(m: Mod, r: Rec, name: string): string {
  const base = baseRec(r.n); const parent = base ? `${m.h('bare')}(${cls(m, base.n)})` : m.h('Struct'); const { lines, layout, first } = objFields(m, r, true);
  // the fields of the parents come from the constructor, see bare()
  const inherited: string[] = []; for (let b = base; b; b = baseRec(b.n)) inherited.unshift(...objFields(m, b, false).inits);
  if (inherited.length) lines.push(`  constructor() { super(); ${inherited.join(' ')} }`);
  const copy = layout.map((l) => { const [, n, , code, len] = /^\["([^"]+)", (\S+), "([^"]+)", (-?\d+)/.exec(l)!; return code === 'mem' || code === 'obj' ? `this.${n}.$set(s.${n});` : code === 'lazy' ? `if (s.$${n} !== undefined) this.${n}.$set(s.$${n});` : code === 'arr[]' ? `${m.h('copyNested')}(this.${n}, s.${n});` : code.endsWith('[]') ? (Number(len) >= 0 ? `${m.h('setArr')}(this.${n}, s.${n}, ${len});` : '') : `this.${n} = s.${n};`; }).filter(Boolean);
  if (LAST_MEMBER.test(name)) copy.splice(0, copy.length, `switch (s.$last) { case 0: this.$last = 0; this.$it = null; break; ${layout.map((l, i) => { const n = /^\["([^"]+)"/.exec(l)![1]; return `case ${i + 1}: this.${n}.$set(s.$it); break;`; }).join(' ')} }`);
  if (copy.length || base) lines.push(`  $copy(s: any): void { ${base ? 'super.$copy(s); ' : ''}${copy.join(' ')} }`);
  const clear = layout.map((l) => { const [, n, , code, len] = /^\["([^"]+)", (\S+), "([^"]+)", (-?\d+)/.exec(l)!; const v = first.get(n); return code === 'obj' ? `this.${n}.$zero();` : code === 'mem' && v === undefined ? `this.$${n} = undefined;` : code === 'mem' ? `${m.use(runtime.names.get('memset')!, 'memset')}(this.${n}, 0, ${v!.replace(/\.alloc\(\)$/, '')}.$size);` : code === 'lazy' ? `this.$${n} = undefined;` : code === 'arr[]' ? `${m.h('zeroArr')}(this.${n}, "arr", ${len}, null);` : code === 'mem[]' && Number(len) === 0 ? `${m.use(runtime.names.get('memset')!, 'memset')}(this.${n}, 0, ${/\((\d+)\)$/.exec(v!)?.[1] ?? 0});` : code.endsWith('[]') ? (Number(len) > 0 ? `${m.h('zeroArr')}(this.${n}, "${code.slice(0, -2)}", ${len}, null);` : '') : `this.${n} = ${v};`; }).filter(Boolean);
  if (LAST_MEMBER.test(name)) clear.splice(0, clear.length, 'this.$last = 0; this.$it = null;');
  if (clear.length || base) lines.push(`  $clear(): void { ${base ? 'super.$clear(); ' : ''}${clear.join(' ')} }`);
  lines.push(`  static at(p: ${name}, i: number): ${name} { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return ${m.h('elemAt')}(p, i); }`);
  return `export class ${name} extends ${parent} {\n${lines.join('\n')}\n  static $size = ${r.size};\n  static $layout: ${m.h('Layout')} = [${layout.join(', ')}];\n}`;
}
/** Lengths and element type of an array of arrays. */
function nested(m: Mod, k: any): [number[], string] { const dims: number[] = []; while (k.c === 'arr') { dims.push(k.n); k = kind(k.el); } return [dims, isRec(k) ? cls(m, k.rec) : `"${k.code ?? 'ptr'}"`]; }
function viewClass(m: Mod, r: Rec, name: string): string {
  const base = baseRec(r.n); const lines: string[] = []; const parent = base ? cls(m, base.n) + (name.endsWith('$V') ? '$V' : '') : m.h('View'); const seen = new Set<string>();
  const members = (rr: Rec, at: number, skip: boolean): void => {
    rr.f.forEach((f, i) => {
      if (skip && i === 0) return; const k = kind(f.t); const off = at + Math.floor(f.o / 8); const T = tsType(m, k);
      if (f.anon) { members(recs.get(strip(f.t).n)!, off, false); return; }
      const n = fieldName(r.n, f.n); if (seen.has(n)) return; seen.add(n); const c = fieldComment(rr, f.l); if (c) lines.push(`  /** ${c.replaceAll('*/', '* /')} */`);
      const at0 = off ? `this.$o + ${off}` : 'this.$o';
      if (name.endsWith('$V') && f.bw === undefined && !isRec(k) && k.c !== 'arr' && hasPointer(rr.n, n)) lines.push(`  get ${n}$(): any { return ${m.h('refAt')}(this, ${off}, "${k.code ?? 'ptr'}"); }`);
      if (f.bw !== undefined) {
        const word = Math.floor(f.o / 32) * 4 + at; const sh = f.o % 32; const mask = 2 ** f.bw - 1; const wa = word ? `this.$o + ${word}` : 'this.$o'; if (sh + f.bw > 32) m.warnings.push(`${name}.${n}: bit field crosses a word`);
        lines.push(`  get ${n}(): ${T} { return ${k.c === 'bool' ? `((this.$m.getU32(${wa}) >>> ${sh}) & ${mask}) !== 0` : k.c === 'num' && k.signed ? `(this.$m.getU32(${wa}) << ${32 - sh - f.bw}) >> ${32 - f.bw}` : `(this.$m.getU32(${wa}) >>> ${sh}) & ${mask}`}; }`, `  set ${n}(v: ${T}) { this.$m.setU32(${wa}, (this.$m.getU32(${wa}) & ${(~(mask * 2 ** sh)) >>> 0}) | ((${k.c === 'bool' ? '+v' : 'v'} & ${mask}) << ${sh})); }`); return;
      }
      const g = code2get[k.code ?? ''];
      if ((k.c === 'num' || k.c === 'n64' || k.c === 'big' || k.c === 'bool') && g) { const G = g[0].toUpperCase() + g.slice(1); lines.push(`  get ${n}(): ${T} { return this.$m.get${G}(${at0}); }`, `  set ${n}(v: ${T}) { this.$m.set${G}(${at0}, v); }`); return; }
      if (k.c === 'datum') { lines.push(`  get ${n}(): ${T} { return this.$m.getI64(${at0}); }`, `  set ${n}(v: ${T}) { this.$m.setI64(${at0}, BigInt(v)); }`); return; }
      if (isRec(k)) { const C = cls(m, k.rec!); const CC = k.c === 'rdual' ? C + '$V' : C; if (k.c === 'rdual') m.use(recMod(k.rec!), CC); lines.push(`  get ${n}(): ${T} { return new ${CC}(this.$m, ${at0})${k.c === 'rdual' ? ` as any as ${T}` : ''}; }`, `  set ${n}(v: ${T}) { this.${n}.$set(v); }`); return; }
      if (k.c === 'cp' && strip(f.t).k === 'rec') { lines.push(`  get ${n}(): ${T} { return new ${m.h('Ptr')}(this.$m, ${at0}); }`); return; }
      if (k.c === 'arr') {
        const el = kind(k.el!); let leaf = el; const dims: number[] = []; while (leaf.c === 'arr') { dims.push(leaf.n!); leaf = kind(leaf.el!); }
        if (isCell(leaf)) {
          const names = ['i', 'j', 'k', 'l'].slice(0, dims.length + 1), g = code2get[leaf.code!], G = g[0].toUpperCase() + g.slice(1), size = ({ i8: 1, u8: 1, bool: 1, i16: 2, u16: 2, i32: 4, u32: 4, f32: 4 } as any)[g] ?? 8, L = tsType(m, leaf);
          const cell = names.slice(1).reduce((s, x, j) => `(${s} * ${dims[j]} + ${x})`, 'i'), where = `${at0} + ${size === 1 ? cell : `${cell} * ${size}`}`, args = names.map((x) => `${x}: number`).join(', ');
          lines.push(`  ${n}$at(${args}): ${L} { return this.$m.get${G}(${where}); }`, `  ${n}$put(${args}, v: ${L}): ${L} { this.$m.set${G}(${where}, v); return v; }`);
        }
        if (el.c === 'num' && el.bits === 8) lines.push(`  get ${n}(): ${T} { return new ${m.h('Ptr')}(this.$m, ${at0}); }`);
        else if (el.c === 'rview') lines.push(`  get ${n}(): ${T} { return new ${cls(m, el.rec!)}(this.$m, ${at0}); }`);
        else if (el.c === 'rdual' || el.c === 'robj') { if (el.c === 'rdual') { const C = cls(m, el.rec!) + '$V'; m.use(recMod(el.rec!), C); lines.push(`  get ${n}(): ${T} { return ${m.h('viewArray')}(${C}, this.$m, ${at0}, ${k.n}) as any; }`, `  /** One of them. */\n  ${n}$at(i: number): ${cls(m, el.rec!)} { return new ${C}(this.$m, ${at0} + i * ${C}.$size) as any; }`); } else { m.warnings.push(`${name}.${n}: object array in bytes`); lines.push(`  get ${n}(): any { return null; }`); } }
        else if (el.c === 'arr') { const [dims, leaf] = nested(m, k); lines.push(`  get ${n}(): ${T} { return ${m.h('arrOfArr')}(this, ${off}, [${dims}], ${leaf}) as any; }`); }
        else lines.push(`  get ${n}(): ${T} { return ${m.h('arrIn')}(this.$m, ${at0}, "${el.code ?? 'ptr'}", ${k.n}${el.c === 'view' ? ', ' + cls(m, el.rec!) : ''}) as any; }`);
        lines.push(`  set ${n}(v: ${T}) { ${m.h('setArr')}(this.${n}, v, ${k.n}); }`); return;
      }
      // pointers
      if (LINKS.has(`${r.n}.${f.n}`) || LINKS.has(`${name}.${n}`)) { lines.push(`  get ${n}(): ${T} { return ${m.h('linkAt')}(this.$m, ${at0}); }`, `  set ${n}(v: ${T}) { ${m.h('setLink')}(this.$m, ${at0}, v); }`); return; }
      const C = k.c === 'view' || k.c === 'obj' ? cls(m, k.rec!) : k.c === 'dual' ? (cls(m, k.rec!), m.use(recMod(k.rec!), className.get(k.rec!)! + '$V')) : k.c === 'sp' ? `"${kind(k.el!).code ?? 'ptr'}"` : k.c === 'cp' ? m.h('Ptr') : 'null';
      lines.push(`  get ${n}(): ${T} { return ${m.h('getPtr')}(this.$m, ${at0}, ${C}) as any; }`, `  set ${n}(v: ${T}) { ${m.h('setPtr')}(this.$m, ${at0}, v); }`);
    });
  };
  members(r, 0, !!base);
  return `export class ${name} extends ${base ? `${m.h('bare')}(${parent})` : parent} {\n  constructor(m: ${m.h('Mem')}, o: number) { super(); this.$m = m; this.$o = o; }\n${lines.join('\n')}
  static of(p: any): ${name} { return p === null || p.constructor === ${name} ? p : p.$m !== undefined ? new ${name}(p.$m, p.$o) : ${m.h('asView')}(${name}, p); }
  static at(p: ${m.h('Ptr')}, i: number): ${name} { return new ${name}(p.$m, p.$o + i * ${r.size}); }
  static from(p: ${m.h('Ptr')}, n: number): ${name} { return new ${name}(p.$m, p.$o + n); }
  static alloc(n: number = ${r.size}): ${name} { const o = ${m.h('reserve')}(n); return new ${name}(${m.h('reserved')}, o); }
  static palloc(n: number = ${r.size}): ${name} { const o = ${m.h('allocator')}.take(${m.h('allocator')}.current(), n); return new ${name}(${m.h('reserved')}, o); }
  static $size = ${r.size};\n}`;
}

// ---------------------------------------------------------------- header modules
const headerMods = new Map<string, Mod>(); const bodies = new Map<string, string[]>();
const mod = (n: string) => { let m = headerMods.get(n); if (!m) { headerMods.set(n, (m = new Mod(n, null))); bodies.set(n, []); } return m; };
const cMods = new Set(files().map((f) => cFile(f).replace(/\.c$/, '')));
const pendingLocal = new Map<string, { recs: Rec[]; enums: any[]; macros: any[]; tds: any[] }>();
const localOf = (n: string) => { let p = pendingLocal.get(n); if (!p) pendingLocal.set(n, (p = { recs: [], enums: [], macros: [], tds: [] })); return p; };

function declText(m: Mod, d: { recs: Rec[]; enums: any[]; macros: any[]; tds: any[] }): string[] {
  const out: string[] = []; const enumNames = new Set(d.enums.flatMap((e) => e.x.map((x: any) => x[0])));
  for (const c of d.macros) { if (enumNames.has(c.n)) continue; if (c.inline || /^(true|false|__\w*|EOF)$/.test(c.n)) continue; const nm = RESERVED.has(c.n) ? c.n + '_' : c.n; if (runtime.names.has(nm)) continue; const v = c.flt ? floatText(c.v) : c.v; out.push(`export const ${nm} = ${v}${!c.flt && !(c.t && allOnes(BigInt(v), kind(c.t))) && (BigInt(v) > 9007199254740992n || BigInt(v) < -9007199254740992n) ? 'n' : ''};`); }
  for (const e of d.enums) { if (e.n && !e.n.startsWith('Anon_')) { const a = commentAbove(e.file, e.l); if (a) out.push(doc(a)); if (!typedefs.has(e.n)) out.push(`export type ${plain(e.n)} = number;`); } for (const [n, v] of e.x) out.push(`export const ${n}: number = ${v};`); }
  const seenTd = new Set<string>();
  for (const t of d.tds) {
    if (seenTd.has(plain(t.n))) continue; seenTd.add(plain(t.n));
    const k = kind({ k: 'td', n: t.n, t: t.t }); const s = strip(t.t);
    if (runtime.names.has(t.n)) continue;
    if (s.k === 'fn' || (s.k === 'ptr' && strip(s.t!).k === 'fn')) out.push(`export type ${plain(t.n)} = ${fnType(m, s.k === 'fn' ? s : strip(s.t!))};`);
    else if (k.c === 'num' || k.c === 'n64') out.push(`export type ${plain(t.n)} = number;`); else if (k.c === 'big') out.push(`export type ${plain(t.n)} = bigint;`);
  }
  // a parent class has to come before the classes that extend it
  const done = new Set<string>(); const here = new Map(d.recs.map((r) => [r.n, r]));
  const put = (r: Rec) => { if (done.has(r.n)) return; done.add(r.n); const b = baseRec(r.n); if (b && here.has(b.n)) put(here.get(b.n)!); if (!runtime.names.has(className.get(r.n)!)) out.push(classOf(m, r)); };
  for (const r of [...d.recs].sort((a, b) => a.l - b.l)) put(r);
  return out;
}

for (const r of recs.values()) { if (r.opaque || !r.file) { continue; } const n = recMod(r.n); localOf(n).recs.push(r); }
for (const e of enums.values()) localOf(modOf(e.file)).enums.push(e);
for (const t of typedefs.values()) localOf(modOf(t.file)).tds.push(t);
for (const c of macros.values()) localOf(c.mod).macros.push(c);
// opaque structs
for (const r of recs.values()) if ((r.opaque || !r.file) && !runtime.names.has(className.get(r.n)!)) mod('src/include/system'), bodies.get('src/include/system')!.push(`export type ${className.get(r.n)} = any;`);
for (const [n, d] of pendingLocal) { if (cMods.has(n)) continue; const m = mod(n); bodies.get(n)!.push(...declText(m, d)); }
for (const [n, m] of headerMods) finish(m, bodies.get(n)!.join('\n\n').replace(/;\n\nexport const/g, ';\nexport const').replace(/;\n\nexport type/g, ';\nexport type'));
log('header modules');

// ---------------------------------------------------------------- variables
const setters = (n: string, ty: string) => `export function ${setterName(n)}(v: ${ty}): ${ty} { return (${n} = v); }`;
function varText(m: Mod, v: any, T: any[]): string {
  if (v.init) resolveBody(v.init, T); const c = new Ctx(m); c.fnName = v.n; const k = kind(T[v.t]); const ty = tsType(m, k); const n = RESERVED.has(v.n) ? v.n + '_' : v.n;
  const init = v.init ? c.initValue(v.init, k) : zero(m, k); const fixed = isRec(k) || k.c === 'arr';
  // a struct that points at itself, such as an empty list
  if (isRec(k) && new RegExp(`\\b${n}\\b`).test(init)) { const mm = /^struct\((\w+), ([^]*)\)$/.exec(init)!; return `export const ${n}: ${ty} = ${zero(m, k)};\n${m.h('fill')}(${n}, ${mm[2]});`; }
  // a first value taken from another module has to wait until that one has run
  if (borrows(m, init)) late.add(`${m.mod}:${n}`);
  if (late.has(`${m.mod}:${n}`)) return `export let ${n}: ${ty} = null;\n${m.h('onLoad')}(() => { ${n} = ${init}; });${fixed ? '' : '\n' + setters(n, ty)}`;
  return `export ${fixed ? 'const' : 'let'} ${n}: ${ty} = ${init};${fixed ? '' : '\n' + setters(n, ty)}`;
}
const late = new Set<string>();
function borrows(m: Mod, init: string): boolean {
  const text = init.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\(\) => [\w$.]+|\(v\) => \{[^}]*\}|\/\*.*?\*\//g, '');
  for (const id of new Set(text.match(/(?<![.\w$])[A-Za-z_][\w$]*(?![\w$]|\s*:)/g) ?? [])) { if (late.has(`${m.mod}:${id}`)) return true; const v = vars.get(id); if (v && !v.mod.endsWith('.inline') && v.mod !== m.mod && !vars.has(`${m.mod}:${id}`)) return true; const r = runtime.names.get(id); if (r && r !== 'src/runtime/c') return true; }
  return false;
}
/** Variables whose first value uses another variable of the file come after it. */
function ordered(parts: { name?: string; text: string }[]): string[] {
  const at = new Map(parts.filter((p) => p.name).map((p) => [p.name!, p])); const out: string[] = []; const done = new Set<any>();
  const visit = (p: any): void => { if (done.has(p)) return; done.add(p); if (p.name) for (const id of new Set<string>(p.text.slice(p.text.indexOf(' = ')).match(/(?<![.\w$"])[A-Za-z_][\w$]*/g) ?? [])) { const q = at.get(id); if (q && q !== p) visit(q); } out.push(p.text); };
  for (const p of parts) visit(p); return out;
}

// inline functions and tables of headers
{
  const byMod = new Map<string, Fn[]>(); for (const f of inlineFns.values()) { if (runtime.names.has(f.n) || !f.file.startsWith(SRC)) continue; let a = byMod.get(f.mod); if (!a) byMod.set(f.mod, (a = [])); a.push(f); }
  for (const h of headerVars) if (!byMod.has(h.mod)) byMod.set(h.mod, []);
  for (const [n, list] of byMod) {
    const m = new Mod(n, null); const parts: string[] = ordered(headerVars.filter((h) => h.mod === n && !runtime.names.has(h.v.n)).map((h) => ({ name: h.v.n, text: varText(m, h.v, h.T) })));
    for (const f of list.sort((a, b) => a.l - b.l)) { const e = new FnEmitter(m); const c = doc(commentAbove(f.file, f.l)); parts.push((c ? c + '\n' : '') + e.function(f, true, null)); }
    finish(m, parts.join('\n\n'));
  }
}
log('inline functions');

// ---------------------------------------------------------------- .c files
let count = 0;
for (const f of files()) {
  const name = cFile(f).replace(/\.c$/, ''); if ((only && !name.includes(only)) || SKIP.test('/' + name)) continue;
  const u = load(f); const m = new Mod(name, u); m.source = path.basename(cFile(f)); const T = u.types; const comments = new Comments(u.comments);
  const top = u.comments[0] && u.comments[0][0] === 1 ? clean(u.comments[0][3]) : ''; comments.i = top ? 1 : 0;
  const d = pendingLocal.get(name); const head = d ? declText(m, d) : [];
  const items: { l: number; el: number; main: boolean; name?: string; run: () => string }[] = []; const main = SRC + cFile(f);
  for (const x of u.decls) {
    if (x.k === 'fn' && x.body) {
      if (DROP.has(x.n)) continue;
      const g = fns.get(`${name}:${x.n}`) ?? fns.get(x.n); if (!g || (g.mod !== name)) continue; if (runtime.names.has(x.n) && !x.st) continue; if (runtime.names.has(`${path.basename(name)}__${x.n}`)) { continue; }
      resolveBody(x.body, T); const fn: Fn = { ...g, body: x.body, l: x.l, el: x.el, st: x.st, p: x.p.map((p: any) => ({ ...p, t: T[p.t] })), ret: T[x.ret], nr: x.nr, va: x.va, n: x.n }; const isMain = x.file === main;
      items.push({ l: x.l, el: x.el, main: isMain, run: () => { const e = new FnEmitter(m); const above = isMain ? comments.before(x.l) : []; const last = above.pop(); for (const c of above) if (c) pre.push(c); const t = e.function(fn, !x.st || true, isMain ? comments : null); if (isMain) comments.skipTo(x.el + 1); return `${last ? doc(last) + '\n' : ''}${t}`; } });
    } else if (x.k === 'var' && x.def) {
      const v = x.v; const g = vars.get(`${name}:${v.n}`) ?? vars.get(v.n); if (!g || g.mod !== name) continue; if (runtime.names.has(v.n) && !v.st) continue;
      const isMain = x.file === main;
      items.push({ l: v.l, el: v.l, main: isMain, name: RESERVED.has(v.n) ? v.n + '_' : v.n, run: () => {
        const above = (isMain ? comments.before(v.l) : []).filter(Boolean).join('\n'); const text = varText(m, v, T); const tail = isMain ? comments.trailing(v.l) : null;
        return (above ? above + '\n' : '') + (tail ? text.replace(/\n|$/, ` ${tail.replaceAll('$', '$$$$')}$&`) : text);
      } });
    }
  }
  const pre: string[] = []; const parts: { name?: string; text: string }[] = [];
  const order = (a: any, b: any) => (a.main === b.main ? a.l - b.l : a.main ? 1 : -1);
  for (const it of items.sort(order)) { try { const t = it.run(); if (pre.length) parts.push({ text: pre.splice(0).join('\n\n') }); parts.push({ name: it.name, text: t }); } catch (e: any) { warnings.push(`${name}:${it.l} FAILED ${e.stack.split('\n').slice(0, 7).join(' ')}`); } }
  const code = parts.map((p) => p.text).join('\n'); for (let i = head.length - 1; i >= 0; i--) { const a = /export class (Anon_\w+)/.exec(head[i]); if (a && !new RegExp(`\\b${a[1]}\\b`).test(code) && !head.some((h, j) => j !== i && h.includes(a[1]))) head.splice(i, 1); }
  finish(m, [...head, ...(m.reports ? [`/** For error reports. */\nconst $c = '${m.source}';`] : []), ...ordered(parts)].join('\n\n').replace(/;\n\nexport const/g, ';\nexport const'), top); count++;
}
log(`${count} source files`);

// classes first, then the runtime, so that no module runs before what it extends exists
if (!only) {
  const heads = [...headerMods.keys()].filter((n) => !n.endsWith('.inline')).sort(); const rt = fs.readdirSync(RT).filter((f) => f.endsWith('.ts') && f !== 'c.ts').sort();
  outputs.set('src/order', ['// The order in which modules load: structs, then the runtime. Import this before anything else.', "import './runtime/c.ts';", ...heads.map((n) => `import './${n.slice(4)}.ts';`), ...rt.map((f) => `import './runtime/${f}';`)].join('\n') + '\n');
}

// things C code calls that nobody provides yet
if (!only) {
  const m = ['// Functions and variables that still need a hand-written version.', "import { notPorted } from '../src/runtime/c.ts';".replace('../src', '.'), ''];
  for (const [n, users] of [...missing].sort()) { if (n[0] === '$') { const v = n.slice(1); m.push(`export let ${v}: any = null; // ${[...users].slice(0, 3).join(', ')}`, `export function ${setterName(v)}(v: any): any { return (${v} = v); }`); } else m.push(`export function ${n}(...args: any[]): any { return notPorted('${n}'); } // ${[...users].slice(0, 3).map((x) => path.basename(x)).join(', ')}`); }
  outputs.set('src/missing', m.join('\n') + '\n');
  const used = MODULES.filter((x) => x.files.every((f) => outputs.has(`src/test/contrib/${f}`)));
  outputs.set('src/test/modules', ['// The modules of the tests, as the server finds them in its library folder.', "import { modules } from '../runtime/io.ts';", ...used.flatMap((x) => x.files).map((f) => `import * as ${f} from './contrib/${f}.ts';`), "import * as regress from './regress/regress.ts';", "modules.set('regress', [regress]);", ...used.map((x) => `modules.set('${x.name}', [${x.files.join(', ')}]);`)].join('\n') + '\n');
}
/** Sources are read byte by byte; comments with UTF-8 text become readable again. */
const decodeComments = (t: string) => t.replace(/^(.*\/\/|\s*\*|\s*\/\*).*[\x80-\xff].*$/gm, (l) => { const s = Buffer.from(l, 'latin1').toString('utf8'); return s.includes('\ufffd') ? l : s; });
let lines = 0;
if (!only) for (const d of ['backend', 'common', 'include', 'port', 'timezone', 'pl']) fs.rmSync(path.join(outDir, 'src', d), { recursive: true, force: true });
for (const [n, text] of outputs) { const f = path.join(outDir, n + '.ts'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, decodeComments(text).replaceAll(SRC, '')); lines += text.split('\n').length; }
fs.writeFileSync(path.join(AST, 'warnings.txt'), warnings.join('\n'));
for (const x of misfits) console.log(`Error: patch does not fit ${JSON.stringify(x)}`);
if (misfits.length) process.exit(1);
log(`${outputs.size} modules, ${lines} lines, ${warnings.length} warnings, ${missing.size} missing names`);
