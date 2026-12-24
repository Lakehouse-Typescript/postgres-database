// Statements and functions: C syntax tree to TypeScript text.
import { kind, isPtr, isRec, strip, recs, className, original, type K, type Fn } from './program.ts';
import { KEPT_LOCALS, RESERVED } from './config.ts';
import { isPair, checkedPlace, Ctx, P, cls, tsType, zero, sideEffects, stripCasts, type E, type Local, type Mod } from './expr.ts';

type Target = { type: 'loop' | 'switch' | 'gen'; label?: string; id: number };

export class Comments {
  list: [number, number, number, string][]; i = 0;
  constructor(list: [number, number, number, string][]) { this.list = list; }
  /** Comments that start before a line. */
  before(line: number): string[] { const out: string[] = []; while (this.i < this.list.length && this.list[this.i][0] < line) out.push(clean(this.list[this.i++][3])); return out; }
  skipTo(line: number): void { while (this.i < this.list.length && this.list[this.i][0] < line) this.i++; }
  trailing(line: number): string | null { const c = this.list[this.i]; if (c && c[0] === line && c[1] === line) { this.i++; return clean(c[3]); } return null; }
}
/** C comment to a tidy TypeScript one. */
export function clean(c: string): string {
  if (c.startsWith('//')) return c;
  let lines = c.replace(/^\/\*+/, '').replace(/\**\*\/$/, '').split('\n').map((l) => l.replace(/^\s*\*?[ \t]?/, '').replace(/\t/g, '  ').trimEnd());
  lines[0] = lines[0].trimStart();
  lines = lines.filter((l) => !/^-{4,}$/.test(l) && !/^={4,}$/.test(l));
  while (lines.length && !lines[0].trim()) lines.shift(); while (lines.length && !lines.at(-1)!.trim()) lines.pop();
  if (!lines.length) return '';
  if (lines.length === 1) return lines[0].length > 100 ? `/* ${lines[0].trim()} */` : `// ${lines[0].trim()}`;
  return lines.map((l) => ('// ' + l).trimEnd()).join('\n');
}

export class FnEmitter extends Ctx {
  out: string[] = [];
  depth = 1;
  targets: Target[] = [];
  gotoMap = new Map<string, () => string>();
  hoisted: string[] = [];
  statics: string[] = [];
  comments: Comments | null = null;
  labelNo = 0;
  usedLabels = new Set<string>();
  constructor(m: Mod) { super(m); }

  line(s: string): void { const pad = '  '.repeat(this.depth); for (const l of s.split('\n')) this.out.push(l ? pad + l : ''); }
  note(line: number): void { if (!this.comments) return; for (const c of this.comments.before(line)) if (c) this.line(c); }
  tail(line: number): void { if (!line || !this.comments || !this.out.length) return; const c = this.comments.trailing(line); if (c && !c.includes('\n')) { this.out[this.out.length - 1] += ' ' + c; } else if (c) this.line(c); }

  // ------------------------------------------------------------ functions
  never = false; file = '';
  /** What error reports tell about a line: file, line and function. */
  place(l: number): string { const o = original(this.file, l); return `${this.m.source === o.file ? this.m.named() : `'${o.file}'`}, ${o.line}, '${this.fnName}'`; }
  function(fn: Fn, exported: boolean, comments: Comments | null): string {
    this.fnName = fn.n; this.file = fn.file; this.never = !!fn.nr; this.ret = kind(fn.ret); this.comments = comments;
    const names = new Set<string>();
    const add = (n: any, param: boolean): Local => {
      const k = kind(n.t); let nm = n.n || `unused${names.size}`;
      if (RESERVED.has(nm) || classNames().has(nm) || this.m.rt.has(nm) || helperNames.has(nm)) nm += '_';
      const l: Local = { n: nm, k, box: false, split: false, param, assigned: false, id: n.id }; this.locals.set(n.id, l); names.add(nm); return l;
    };
    const params = fn.p.map((p) => add(p, true));
    walk(fn.body, (n) => { if (n.k === 'decl') for (const v of n.x) if (!v.st) add(v, false); });
    const spared = new Set<any>();
    walk(fn.body, (n) => {
      const place = checkedPlace(n); if (place) { spared.add(place); if (place.x.k === 'v') { const l = this.locals.get(place.x.id); if (l) l.assigned = true; } }
      if (n.k === 'u' && n.o === '&' && n.x.k === 'v' && !spared.has(n)) { const l = this.locals.get(n.x.id); if (l && (n.x.w === 'l' || n.x.w === 'p') && !isRec(l.k) && l.k.c !== 'arr' && l.k.c !== 'va' && !(l.k.c === 'cp' && strip(l.k.ty).k === 'rec')) l.box = true; }
      const t = n.k === 'u' && /\+\+|--/.test(n.o) ? n.x : n.k === 'ca' ? n.l : null;
      if (t && t.k === 'v' && (t.w === 'l' || t.w === 'p')) { const l = this.locals.get(t.id); if (l) { l.assigned = true; if (l.k.c === 'cp' && !(strip(l.k.ty).k === 'rec') || l.k.c === 'sp') l.split = true; } }
      if (n.k === '=' && n.l.k === 'v') { const l = this.locals.get(n.l.id); if (l) l.assigned = true; }
      if (n.k === 'call') { const f = stripCasts(n.f); if (f.k === 'v' && f.n?.startsWith?.('__builtin_va_')) { const v = stripCasts(n.a[0]); const l = this.locals.get(v.id); if (l) l.assigned = true; } }
      if (n.k === 'cast' && n.x?.k === 'u' && n.x.o === '&' && n.x.x.k === 'v' && !spared.has(n.x)) { const l = this.locals.get(n.x.x.id); if (l) l.bytes = true; }
    });
    this.placed(fn.body);
    for (const l of this.locals.values()) if (l.box) l.split = false;
    this.onlyIndexed(fn.body);
    const sig = params.map((l, i) => { if (((fn.va && i === params.length - 1) || (l.n === 'fmt' && params.some((x) => x.k.c === 'va'))) && l.k.c === 'cp' && !l.split) return `${l.n}: ${this.h('Ptr')} | string`; const renamed = l.box || l.split; return `${l.n}${renamed ? '_in' : ''}: ${tsType(this.m, isRec(l.k) ? l.k : l.k)}`; });
    if (fn.va) sig.push('...$args: any[]');
    if (exported && fn.nr) { /* never returns */ }
    for (const l of params) {
      if (l.box) this.line(`const ${l.n} = ${this.boxOf(l, l.n + '_in')};`);
      else if (l.split) { if (l.k.c === 'cp') this.line(`let ${l.n}$ = ${this.h('memOf')}(${l.n}_in), ${l.n} = ${this.h('offOf')}(${l.n}_in);`); else this.line(`let ${l.n}$ = ${l.n}_in, ${l.n} = 0;`); }
    }
    this.comments?.skipTo(fn.body.l + 1);
    const at = this.out.length;
    this.list(fn.body.x);
    this.note(fn.el);
    if (fn.nr && /^\s*[\w$.]+\(.*\);( \/\/.*)?$/.test(this.out.at(-1) ?? '')) this.line(`throw new Error('unreachable');`);
    if (this.hoisted.length) this.out.splice(at, 0, ...this.hoisted.map((s) => '  ' + s));
    for (const t of ['bigint', 'number', 'Ptr']) if (this.temps.has(t)) this.out.splice(0, 0, `  let ${this.tmp(t)}: ${t === 'Ptr' ? this.h(t) : t};`);
    const ret = fn.nr ? 'never' : tsType(this.m, this.ret);
    const nm = RESERVED.has(fn.n) ? fn.n + '_' : fn.n;
    return `${this.statics.length ? this.statics.join('\n') + '\n\n' : ''}${exported ? 'export ' : ''}function ${nm}(${sig.join(', ')}): ${ret} {\n${this.out.join('\n')}\n}`;
  }
  /** A pointer to numbers that starts somewhere inside an array and is mostly used with an index: array and place stay apart, without a view on the rest of the array. */
  placed(body: any): void {
    const other = new Map<number, number>(), seen = new Set<number>(), it = (n: any): any => { const x = stripCasts(n); return x?.k === 'v' && x.w === 'l' ? x : null; };
    const add = (x: any, n: number) => { if (x) other.set(x.id, (other.get(x.id) ?? 0) + n); };
    walk(body, (n) => {
      if (n.k === 'v' && n.w === 'l') add(n, 1);
      if (n.k === '[]') add(it(n.b), -1); if (n.k === 'u' && n.o === '*') add(it(n.x), -1);
      if (n.k === '=' && n.l.k === 'v') add(it(n.l), -1); if (n.k === '=' && isPair(n.l)) add(it(n.r), -1);
      const inside = (r: any): boolean => { const x = stripCasts(r); return isPair(x) || (x?.k === 'b' && '+-'.includes(x.o) && kind(x.t).c === 'sp'); };
      if (n.k === '=' && n.l.k === 'v' && inside(n.r)) seen.add(n.l.id);
      if (n.k === 'decl') for (const v of n.x) if (!v.st && v.init && inside(v.init)) seen.add(v.id);
    });
    for (const id of seen) { const l = this.locals.get(id); if (l && l.k.c === 'sp' && !l.param && (other.get(id) ?? 0) <= 1) l.split = true; }
  }
  /** Small arrays of which no pointer is taken need no typed array. */
  onlyIndexed(body: any): void {
    const refs = new Map<number, number>(), base = (n: any): any => { const b = n.k === '[]' ? n.b : null; return b?.k === 'cast' && b.o === 'ArrayToPointerDecay' && b.x.k === 'v' && b.x.w === 'l' ? b.x : null; };
    const add = (id: number, n: number) => refs.set(id, (refs.get(id) ?? 0) + n);
    walk(body, (n) => { if (n.k === 'v' && n.w === 'l') add(n.id, 1); const b = base(n); if (b) add(b.id, -1); if (n.k === 'u' && n.o === '&') { const c = base(n.x); if (c) add(c.id, 1); } });
    walk(body, (n) => {
      if (n.k !== 'decl') return;
      for (const v of n.x) {
        const l = this.locals.get(v.id); if (!l || v.st || l.k.c !== 'arr' || l.k.n! < 1 || l.k.n! > 16 || refs.get(v.id)) continue;
        const el = kind(l.k.el!); if ((el.c === 'num' && el.bits !== 8 || el.c === 'big') && (v.init === undefined || v.init.k === 'init')) l.plain = true;
      }
    });
  }
  boxOf(l: Local, init: string | null): string {
    const k = l.k; const v = init ?? zero(this.m, k);
    if (k.c === 'num' && k.bits === 8) return `${this.h('byteBox')}(${v})`;
    if (l.bytes && (k.c === 'num' || k.c === 'big')) return `${this.h('scalarBox')}("${k.code}", ${v})`;
    return `[${v}]${v === 'null' ? ` as ${this.h('Arr')}<${tsType(this.m, k)}>` : ''}`;
  }

  // ------------------------------------------------------------ statement lists, labels and goto
  list(xs: any[]): void {
    const at = xs.findIndex((x) => x?.k === 'if' && !x.failed && isSetjmp(x.c));
    if (at >= 0) {
      // the error handler of a main loop: errors thrown below come back here
      for (const x of xs.slice(0, at)) if (x?.k === 'decl') x.stays = 1;
      this.list(xs.slice(0, at)); const jump = xs[at], c = stripCasts(jump.c); const j = c.k === 'b' && c.o === '==' ? { ...jump, a: jump.b, b: jump.a } : jump; this.note(j.l); this.hoist(xs.slice(at + 1));
      this.line('for (let $failed = false; ; ) {'); this.depth++; this.line('try {'); this.depth++;
      this.list([{ ...j, failed: true }, ...xs.slice(at + 1)]); this.line(this.never ? `throw new Error('unreachable');` : 'return;');
      this.depth--; this.line('} catch ($e) {'); this.line(`  ${this.h('caughtInMain')}($e);`); this.line('  $failed = true;'); this.line('}'); this.depth--; this.line('}'); return;
    }
    const labels = xs.map((x, i) => (x && x.k === 'label' ? i : -1)).filter((i) => i >= 0);
    if (!labels.length) { for (const x of this.sink(xs)) this.stmt(x); return; }
    // split at the labels
    type Seg = { name: string | null; xs: any[] };
    const segs: Seg[] = [{ name: null, xs: xs.slice(0, labels[0]) }];
    labels.forEach((at, i) => {
      let s = xs[at]; const names: string[] = []; while (s.k === 'label') { names.push(s.n); s = s.x; }
      names.slice(0, -1).forEach((n) => segs.push({ name: n, xs: [] }));
      segs.push({ name: names.at(-1)!, xs: [s, ...xs.slice(at + 1, labels[i + 1] ?? xs.length)] });
    });
    const pos = new Map(segs.map((s, i) => [s.name, i] as const));
    const jumps: [number, number][] = [];
    segs.forEach((s, i) => { walk(s.xs, (n) => { if (n.k === 'goto' && pos.has(n.n)) jumps.push([i, pos.get(n.n)!]); }); });
    for (const s of segs) this.hoist(s.xs);
    const fwd = new Map<number, number>(); const back = new Map<number, number>();
    for (const [f, t] of jumps) { if (f < t) fwd.set(t, Math.min(fwd.get(t) ?? f, f)); else back.set(t, Math.max(back.get(t) ?? f, f)); }
    const outer = new Map(this.gotoMap);
    // blocks for forward jumps and loops for backward ones have to nest
    const spans: [number, number][] = [...[...fwd].map(([t, f]) => [f, t - 1] as [number, number]), ...[...back].map(([t, f]) => [t, f] as [number, number])];
    const crossing = spans.some(([a, b]) => spans.some(([c, d]) => a < c && c <= b && b < d));
    if (crossing) this.machine(segs, pos);
    else {
      const emit = (from: number, to: number, skip: Set<string>): void => {
        for (let i = from; i <= to; ) {
          // widest span starting here
          let best: { kind: 'f' | 'b'; end: number; label: number } | null = null;
          for (const [t, f] of fwd) if (f === i && !skip.has('f' + t) && t - 1 <= to && (!best || t - 1 > best.end)) best = { kind: 'f', end: t - 1, label: t };
          const e = back.get(i); if (e !== undefined && !skip.has('b' + i) && (!best || e >= best.end)) best = { kind: 'b', end: e, label: i };
          if (!best) { for (const x of segs[i].xs) this.stmt(x); i++; continue; }
          const name = segs[best.label].name!; const s2 = new Set(skip).add(best.kind + best.label);
          if (best.kind === 'f') {
            const lab = this.label(name); const prev = this.gotoMap.get(name); this.gotoMap.set(name, () => `break ${lab};`);
            this.line(`${lab}: {`); this.depth++; emit(i, best.end, s2); this.depth--; this.line('}');
            if (prev) this.gotoMap.set(name, prev); else this.gotoMap.delete(name);
          } else {
            const lab = this.label(name + '$again'); const prev = this.gotoMap.get(name); this.gotoMap.set(name, () => `continue ${lab};`);
            this.line(`${lab}: for (;;) {`); this.targets.push({ type: 'gen', id: 0 }); this.depth++; emit(i, best.end, s2);
            // a jump to the label behind the loop has to leave it
            const after = fwd.get(best.end + 1); if (!endsFlow(segs[best.end].xs.at(-1)) || (after !== undefined && after >= i && !s2.has('f' + (best.end + 1)))) this.line(`break;`); this.depth--; this.targets.pop(); this.line('}');
            if (prev) this.gotoMap.set(name, prev); else this.gotoMap.delete(name);
          }
          i = best.end + 1;
        }
      };
      emit(0, segs.length - 1, new Set());
    }
    this.gotoMap = outer;
  }
  /** Structs and arrays without a value cost nothing in C. Here they are made right before the first statement that needs them. */
  sink(xs: any[]): any[] {
    if (!xs.some((x) => x?.k === 'decl' && !x.up && x.x.some((v: any) => this.heavy(v)))) return xs;
    const out = [...xs];
    for (let i = out.length - 1; i >= 0; i--) {
      const s = out[i]; if (s?.k !== 'decl' || s.up || s.stays) continue; const stay: any[] = [], go: any[] = [];
      for (const v of s.x) (this.heavy(v) && !s.x.some((o: any) => o !== v && mentions(o, v.id)) ? go : stay).push(v);
      let moved = false;
      for (const v of go) {
        const j = out.findIndex((x, at) => at > i && mentions(x, v.id));
        if (j < 0) { stay.push(v); continue; }
        const only = !out.some((x, at) => at > j && mentions(x, v.id)), inner = only ? this.into(out[j], v) : null;
        if (inner) { out[j] = inner; moved = true; } else if (j > i + 1 || stay.length) { out.splice(j, 0, { k: 'decl', x: [v] }); moved = true; } else stay.push(v);
      }
      if (moved) { if (stay.length) out[i] = { ...s, x: stay }; else out.splice(i, 1); }
    }
    return out;
  }
  /** The block or branch of statement s that alone needs v, with the declaration in it. */
  into(s: any, v: any): any {
    const d = { k: 'decl', x: [v] };
    const put = (b: any): any => (b.k === '{' ? (b.x.some((x: any) => x?.k === 'label') ? null : { ...b, x: [d, ...b.x] }) : b.k === 'label' ? null : { k: '{', x: [d, b], l: b.l, el: b.el });
    if (s.k === '{') return put(s);
    if (s.k !== 'if' || s.failed || this.isReport(s) || isSetjmp(s.c) || mentions(s.c, v.id)) return null;
    const a = mentions(s.a, v.id), b = s.b && mentions(s.b, v.id); if (a === !!b) return null;
    const t = put(a ? s.a : s.b); return t && (a ? { ...s, a: t } : { ...s, b: t });
  }
  heavy(v: any): boolean {
    if (v.st || !this.locals.has(v.id)) return false; const l = this.locals.get(v.id)!;
    return !l.box && !l.split && (isRec(l.k) || l.k.c === 'arr') && (v.init === undefined || fixed(v.init)) && !KEPT_LOCALS.has(this.fnName + '.' + v.n);
  }
  label(n: string): string { let s = n; while (this.usedLabels.has(s)) s = `${n}$${++this.labelNo}`; this.usedLabels.add(s); return s; }
  /** Any pattern of jumps: numbered segments in a switch inside a loop. */
  machine(segs: { name: string | null; xs: any[] }[], pos: Map<string | null, number>): void {
    const lab = this.label('jump'); const pc = `$pc${this.labelNo || ''}`;
    this.line(`let ${pc} = 0;`); this.line(`${lab}: for (;;) {`); this.depth++; this.line(`switch (${pc}) {`); this.depth++;
    for (const [n, i] of pos) if (n) this.gotoMap.set(n, () => `{ ${pc} = ${i}; continue ${lab}; }`);
    this.targets.push({ type: 'gen', id: 0 });
    segs.forEach((s, i) => { this.line(`case ${i}:${s.name ? ` // ${s.name}` : ''}`); this.depth++; for (const x of s.xs) this.stmt(x); this.depth--; });
    this.targets.pop(); this.depth--; this.line('}'); if (!endsFlow(segs.at(-1)!.xs.at(-1))) this.line('break;'); this.depth--; this.line('}');
  }
  /** Declarations in a list with labels move to the top so every segment sees them. */
  hoist(xs: any[]): void { for (const x of xs) if (x?.k === 'decl' && !x.up) { x.up = 1; } }

  // ------------------------------------------------------------ statements
  text(e: E): string { return this.whole(e).s; }
  block(s: any): void {
    if (s?.k === '{') { this.depth++; this.list(s.x); this.note(s.el); this.depth--; } else { this.depth++; this.stmt(s); this.depth--; }
  }
  stmt(s: any): void {
    if (!s) return;
    if (s.l && s.k !== '{') this.note(s.l);
    switch (s.k) {
      case ';': return;
      case '{': if (!s.x.length) return; this.line('{'); this.block(s); this.line('}'); return;
      case 'e': this.exprStmt(s); if (s.el === s.l || true) this.tail(s.el); return;
      case 'decl': this.decl(s); this.tail(s.el); return;
      case 'ret': {
        if (!s.x) { this.line(this.never ? `throw new Error('unreachable');` : 'return;'); this.tail(s.el); return; }
        const k = this.ret!;
        if (k.c === 'void') { this.exprStmt({ x: s.x }); this.line(this.never ? `throw new Error('unreachable');` : 'return;'); return; }
        let e = this.to(this.ex(s.x), k); const x = s.x;
        if (isRec(k) && !(x.k === 'v' && x.w === 'l') && x.k !== 'call' && x.k !== 'clit') e = { ...e, s: this.cloned(e, k), p: 20 };
        this.line(`return ${e.p < P.asg ? `(${e.s})` : e.s};`); this.tail(s.el); return;
      }
      case 'break': { const t = this.targets; let i = t.length - 1; let gen = false; while (i >= 0 && t[i].type === 'gen') { gen = true; i--; } if (gen && i >= 0) { t[i].label ??= this.label('out'); this.line(`break ${t[i].label};`); } else this.line('break;'); return; }
      case 'continue': { const t = this.targets; let i = t.length - 1; let gen = false; while (i >= 0 && t[i].type !== 'loop') { if (t[i].type === 'gen') gen = true; i--; } if (gen && i >= 0) { t[i].label ??= this.label('loop'); this.line(`continue ${t[i].label};`); } else this.line('continue;'); return; }
      case 'goto': { const g = this.gotoMap.get(s.n); if (!g) { this.warn(`goto ${s.n} out of reach`); this.line(`throw new Error("goto ${s.n}");`); } else this.line(g()); return; }
      case 'label': this.list([s]); return;
      case 'if': this.ifStmt(s); return;
      case 'while': { const c = this.cond(s.c); this.loop(s, `while (${c.s}) {`, '}'); return; }
      case 'do': this.doStmt(s); return;
      case 'for': this.forStmt(s); return;
      case 'switch': this.switchStmt(s); return;
      case 'case': case 'default': this.warn('case outside switch'); return;
    }
    throw new Error('stmt ' + s.k);
  }
  loop(s: any, head: string, foot: string, body?: () => void): void {
    const at = this.out.length; const t: Target = { type: 'loop', id: at }; this.targets.push(t);
    this.line(head); (body ?? (() => this.block(s.x)))(); this.line(foot); this.targets.pop();
    if (t.label) { const pad = '  '.repeat(this.depth); this.out[at] = `${pad}${t.label}: ${this.out[at].slice(pad.length)}`; }
  }
  exprStmt(s: any): void {
    const x = s.x;
    // drop (void) x
    if (x.k === 'cast' && x.o === 'ToVoid' && !sideEffects(x.x)) return;
    const inner = x.k === 'cast' && x.o === 'ToVoid' ? x.x : x;
    if (!sideEffects(inner)) return;
    if (inner.k === 'call') {
      const f = stripCasts(inner.f);
      if (f.k === 'v' && f.n === '__elog') {
        const lv = this.ex(inner.a[0]); const args = inner.a.slice(1).map((a: any) => { const r = stripCasts(a); return r.k === 's' ? JSON.stringify(r.v) : this.arg(a, undefined); });
        const fatal = lv.cv !== undefined && lv.cv >= 21n; this.line(`${fatal ? 'throw ' : ''}${this.h('elog')}(${lv.s}, ${this.place(s.l)})${fatal ? '' : '?.'}(${args.join(', ')});`); return;
      }
      if (f.k === 'v' && f.n === 'pg_re_throw') { this.line(`throw ${this.h('rethrow')}();`); return; }
    }
    const e = this.drop(inner);
    this.line(`${/^[{]/.test(e.s) ? `(${e.s})` : e.s};`);
  }
  decl(s: any): void {
    for (const v of s.x) {
      if (v.st) { this.staticLocal(v); continue; }
      const l = this.locals.get(v.id)!; const k = l.k; const ty = tsType(this.m, k); const has = v.init !== undefined;
      if (l.split) {
        const r = has ? this.ex(v.init) : null; let a: string, b: string;
        if (!r || r.nul || r.cv === 0n) { a = 'null'; b = '0'; }
        else if (r.split) { a = r.split.n + '$'; b = r.s; }
        else if (k.c === 'cp') { if (/^[\w$]+$/.test(r.s)) { a = `${this.h('memOf')}(${r.s})`; b = `${this.h('offOf')}(${r.s})`; } else { a = `${this.h('memOf')}(${this.tmp()} = ${r.s})`; b = `${this.h('offOf')}(${this.tmp()})`; } }
        else if (r.at && r.k.c === k.c) { a = r.at[0]; b = r.at[1].s; }
        else { a = this.co(r, k); b = '0'; }
        const t1 = k.c === 'cp' ? this.h('Mem') : ty;
        if (s.up) { this.hoisted.push(`let ${l.n}$: ${t1} = null, ${l.n} = 0;`); if (has) this.line(`${l.n}$ = ${a}, ${l.n} = ${b};`); }
        else this.line(`let ${l.n}$: ${t1} = ${a}, ${l.n} = ${b};`);
        continue;
      }
      const sets = !s.up && has && isRec(k) && v.init.k === 'init' ? this.sets(v.init) : null;
      if (sets) { this.line(`${l.assigned ? 'let' : 'const'} ${l.n} = ${zero(this.m, k)};`); for (const [f, x] of sets) this.line(`${l.n}.${f} = ${x};`); continue; }
      let init = has ? this.initValue(v.init, k) : null;
      if (l.plain && !s.up) { this.line(`const ${l.n} = ${this.plainArray(v, k)};`); continue; }
      if (l.box) {
        if (s.up) { this.hoisted.push(`let ${l.n}${l.k.c === 'datum' ? ': ' + this.h('Datum') + '[]' : ''} = ${this.boxOf(l, null)};`); if (init !== null) this.line(k.c === 'num' && k.bits === 8 ? `${l.n} = ${this.h('byteBox')}(${init});` : `${l.n}[0] = ${init};`); }
        else this.line(`const ${l.n}${l.k.c === 'datum' ? ': ' + this.h('Datum') + '[]' : ''} = ${this.boxOf(l, init)};`);
        continue;
      }
      let z = init ?? zero(this.m, k); const plain = isRec(k) || k.c === 'arr';
      if (init === null && KEPT_LOCALS.has(this.fnName + '.' + v.n)) { const kept = this.fnName + '$' + v.n; this.statics.push(`let ${kept}: ${ty} = null;`); z = `${kept} ??= ${z}`; }
      if (s.up) { this.hoisted.push(plain ? `let ${l.n}: ${ty};` : `let ${l.n}: ${ty} = ${zero(this.m, k)};`); if (init !== null || plain) this.line(`${l.n} = ${z};`); continue; }
      const kw = l.assigned ? 'let' : 'const';
      const typed = plain || (init !== null && !/^(null|0|false|0n)$/.test(z) && !/^[-\d]/.test(z)) ? (plain && k.c === 'arr' && k.el && isPtr(kind(k.el)) ? `: ${ty}` : isPtr(k) && /\bas any$/.test(z) ? `: ${ty}` : plain ? '' : `: ${ty}`) : `: ${ty}`;
      this.line(`${kw} ${l.n}${typed} = ${z};`);
    }
  }
  plainArray(v: any, k: K): string {
    const el = kind(k.el!), xs = v.init?.k === 'init' ? v.init.x : []; return `[${Array.from({ length: k.n! }, (_, i) => (xs[i] ? this.initValue(xs[i], el) : zero(this.m, el))).join(', ')}]`;
  }
  staticLocal(v: any): void {
    const k = kind(v.t); const n = `${this.fnName}$${v.n}`; const init = v.init !== undefined ? this.initValue(v.init, k) : zero(this.m, k);
    this.statics.push(`let ${n}: ${tsType(this.m, k)} = ${init};`);
  }
  ifStmt(s: any): void {
    if (this.report(s)) return;
    const c = s.failed ? { s: '$failed' } : this.cond(s.c);
    if (c.s === 'false') { if (s.b) this.stmt(s.b); return; }
    if (c.s === 'true') { this.stmt(s.a); return; }
    this.line(`if (${c.s}) {`); this.tail(s.c.l ?? s.l); this.block(s.a);
    let e = s.b;
    while (e && e.k === 'if' && !this.isReport(e)) {
      const c2 = this.cond(e.c); this.note(e.l); this.line(`} else if (${c2.s}) {`); this.block(e.a); e = e.b;
    }
    if (e && !(e.k === ';') && !(e.k === '{' && !e.x.length)) { this.line('} else {'); this.block(e); }
    this.line('}');
  }
  isReport(s: any): boolean { const f = s.c?.k === 'call' ? stripCasts(s.c.f) : null; return !!f && f.k === 'v' && (f.n === '__errstart' || f.n === '__errsave_start'); }
  /** ereport and errsave */
  report(s: any): boolean {
    if (!this.isReport(s)) return false;
    const soft = stripCasts(s.c.f).n === '__errsave_start'; const lv = this.whole(this.ex(s.c.a[0])); const at = this.place(s.l);
    let fin = s.a; while (fin.k === '{') fin = fin.x[0]; const arg = stripCasts(fin.k === 'e' ? fin.x : fin).a.at(-1);
    const parts: string[] = []; const split = (n: any) => { if (n.k === 'b' && n.o === ',') { split(n.l); split(n.r); } else if (sideEffects(n)) { const e = this.ex(n); parts.push(e.p < P.asg ? `(${e.s})` : e.s); } }; split(arg);
    if (soft) this.line(`${this.h('errsave')}(${lv.s}, ${at})?.(${parts.join(', ')});`);
    else if (lv.cv !== undefined && lv.cv >= 21n) this.line(`throw ${this.h('ereport')}(${lv.s}, ${at})(${parts.join(', ')});`);
    else this.line(`${this.h('ereport')}(${lv.s}, ${at})?.(${parts.join(', ')});`);
    return true;
  }
  tries(s: any): boolean {
    const x = s.x; if (x.k !== '{' || x.x.length !== 1 || x.x[0].k !== 'if') return false; const i = x.x[0]; const f = i.c?.k === 'call' ? stripCasts(i.c.f) : null;
    if (!f || f.n !== '__pg_try') return false;
    const save = `$ctx${++this.labelNo}`; this.line(`const ${save} = ${this.h('tryStart')}();`); this.line('try {'); this.block(i.a);
    let e = i.b, last = ''; while (e) {
      const g = stripCasts(e.c.f).n;
      if (g === '__pg_catch') { this.line('} catch ($e) {'); this.depth++; this.line(`${this.h('catchError')}($e, ${save});`); this.depth--; this.block(e.a); }
      else { this.line('} finally {'); this.depth++; this.line(`${this.h('finallyError')}(${save});`); this.depth--; this.block(e.a); }
      last = g; e = e.b;
    }
    this.line('}'); if (last === '__pg_catch') this.line(`${this.h('tryEnd')}(${save});`); return true;
  }
  doStmt(s: any): void {
    if (this.tries(s)) return;
    const c = this.cond(s.c); const once = c.s === 'false';
    if (once && !breaksOut(s.x)) {
      const xs = s.x.k === '{' ? s.x.x : [s.x]; const live = xs.filter((x: any) => x && x.k !== ';');
      if (!live.length) return;
      if (live.length === 1 && live[0].k !== 'decl') { this.stmt(live[0]); return; }
      if (!live.some((x: any) => x.k === 'decl')) { for (const x of live) this.stmt(x); return; }
      this.line('{'); this.block(s.x); this.line('}'); return;
    }
    this.loop(s, 'do {', `} while (${c.s});`);
  }
  forStmt(s: any): void {
    let init = '';
    if (s.i) {
      if (s.i.k === 'decl') {
        const save = this.out; this.out = []; const d = this.depth; this.depth = 0; const cm = this.comments; this.comments = null; this.decl(s.i); this.comments = cm; this.depth = d; const lines = this.out; this.out = save;
        if (lines.length === 1 && lines[0].startsWith('let ')) init = lines[0].replace(/;$/, '');
        else if (lines.length === 1 && lines[0].startsWith('const ')) init = lines[0].replace(/^const/, 'let').replace(/;$/, '');
        else { this.line('{'); this.depth++; for (const l of lines) this.line(l); this.forRest(s, ''); this.depth--; this.line('}'); return; }
      } else if (sideEffects(s.i.x ?? s.i)) init = this.text(this.drop(s.i.k === 'e' ? s.i.x : s.i));
    }
    this.forRest(s, init);
  }
  forRest(s: any, init: string): void {
    const c = s.c ? this.cond(s.c).s : ''; const n = s.n ? this.text(this.drop(s.n, true)) : '';
    if (s.c && c === 'false') { if (init) this.line(init + ';'); return; }
    this.loop(s, !init && !n && c ? `while (${c}) {` : `for (${init}; ${c}; ${n}) {`.replace('for (; ; )', 'for (;;)'), '}');
  }
  switchStmt(s: any): void {
    const c = this.ex(s.c); const v = c.k.c === 'big' ? this.co(c, { ...kind(s.c.t), c: 'num' }) : c.k.c === 'bool' ? `+${c.s}` : c.s;
    const at = this.out.length; const t: Target = { type: 'switch', id: at };
    const xs: any[] = s.x.k === '{' ? s.x.x : [s.x];
    // flatten "case A: case B: statement"
    const flat: any[] = []; for (let x of xs) { while (x && (x.k === 'case' || x.k === 'default')) { flat.push({ k: x.k, v: x.v, hi: x.hi, l: x.l, head: 1 }); x = x.x; } if (x) flat.push(x); }
    const labels = flat.filter((x) => x.k === 'label').map((x) => x.n); const inSwitch = new Set(labels); let sw = '';
    const targeted = labels.length > 0; const saved = new Map(this.gotoMap);
    if (targeted) {
      const lab = this.label('again'); sw = `$sw${this.labelNo || ''}${lab.length}`; this.line(`let ${sw}: number | string = ${v};`); this.line(`${lab}: for (;;) {`); this.depth++;
      for (const n of inSwitch) this.gotoMap.set(n, () => `{ ${sw} = ${JSON.stringify(n)}; continue ${lab}; }`);
      this.targets.push({ type: 'gen', id: 0 }); this.hoist(flat);
    }
    const at2 = this.out.length; this.targets.push(t); this.line(`switch (${targeted ? sw : v}) {`); this.depth++;
    for (let x of flat) {
      if (x.head) {
        this.note(x.l);
        if (x.k === 'default') this.line('default:');
        else if (x.hi) { const a = Number(this.ex(x.v).cv), b = Number(this.ex(x.hi).cv); for (let i = a; i <= b; i++) this.line(`case ${i}:`); }
        else { const e = this.ex(x.v); this.line(`case ${c.k.c === 'big' ? String(e.cv) : e.s}:`); }
        this.tail(x.l); continue;
      }
      while (x.k === 'label') { this.line(`case ${JSON.stringify(x.n)}:`); x = x.x; }
      this.depth++; this.stmt(x); this.depth--;
    }
    this.depth--; this.line('}'); this.targets.pop();
    if (t.label) { const pad = '  '.repeat(this.depth); this.out[at2] = `${pad}${t.label}: ${this.out[at2].slice(pad.length)}`; }
    if (targeted) { this.targets.pop(); this.line('break;'); this.depth--; this.line('}'); this.gotoMap = saved; }
  }
}

export function walk(n: any, f: (n: any) => void): void {
  if (!n || typeof n !== 'object') return;
  if (Array.isArray(n)) { for (const x of n) walk(x, f); return; }
  if (n.k) f(n);
  for (const key in n) if (key !== 't' && key !== 'of' && key !== 'ct' && key !== 'clt' && typeof n[key] === 'object') walk(n[key], f);
}
function isSetjmp(c: any): boolean { let f = false; walk(c, (n) => { if (n.k === 'v' && /sigsetjmp$/.test(n.n ?? '')) f = true; }); return f; }
/** Does n name the local variable with this id? */
function mentions(n: any, id: number): boolean { let f = false; walk(n, (x) => { if (x.k === 'v' && x.id === id && (x.w === 'l' || x.w === 'p')) f = true; }); return f; }
/** An initializer made of constants alone. */
function fixed(n: any): boolean { let f = true; walk(n, (x) => { if (x.k === 'v' || x.k === 'call' || x.k === '=' || x.k === 'ca' || (x.k === 'u' && /\+\+|--/.test(x.o))) f = false; }); return f; }
function endsFlow(s: any): boolean { return !!s && (s.k === 'ret' || s.k === 'goto' || s.k === 'break' || s.k === 'continue'); }
/** Does a do { } while (0) body leave it with break or continue? */
function breaksOut(s: any): boolean {
  if (!s || typeof s !== 'object') return false; if (Array.isArray(s)) return s.some(breaksOut);
  if (s.k === 'break' || s.k === 'continue') return true;
  if (s.k === 'while' || s.k === 'for' || s.k === 'do') return false;
  if (s.k === 'switch') return hasContinue(s.x);
  if (s.k === '{' || s.k === 'label' || s.k === 'case' || s.k === 'default') return breaksOut(s.x);
  if (s.k === 'if') return breaksOut(s.a) || breaksOut(s.b);
  return false;
}
function hasContinue(s: any): boolean {
  if (!s || typeof s !== 'object') return false; if (Array.isArray(s)) return s.some(hasContinue);
  if (s.k === 'continue') return true; if (s.k === 'while' || s.k === 'for' || s.k === 'do') return false;
  if (s.k === 'if') return hasContinue(s.a) || hasContinue(s.b); return s.x ? hasContinue(s.x) : false;
}
let names: Set<string> | null = null;
function classNames(): Set<string> { return (names ??= new Set(className.values())); }
export const helperNames = new Set<string>();
