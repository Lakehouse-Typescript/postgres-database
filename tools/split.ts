// Splits the bundled engine into parts that load when they are first needed.
// The background processes of a server need a tenth of it, and most sessions
// less than half. What goes where comes from a profile: the functions that ran.
//
//   part 0   the runtime and what the background processes use
//   part 1   what ordinary sessions use; needs part 0
//   part 2.. everything else; each needs parts 0 and 1
//
// The bundle has one scope with functions and variables at the top. Parts take
// what they use of each other from a table when they load. The table has a
// function that loads the part in the place of one that is not there yet. Data
// stays in the earliest part that mentions it. Variables that change and are
// used by more than one part live in objects that all parts share. A function
// that another part uses as a value is the same value everywhere: code compares
// such values.
//
// An engine can start again: its variables get their first values, while its
// functions and classes stay, and with them the code that is compiled by then.
// A new engine in the same thread would have classes of its own, and compiled
// code that has to deal with the classes of several engines is slow.
import { Parser, type Node } from 'acorn';

type N = Node & Record<string, any>;
/** A mention of a top-level name. */
interface Ref { name: string; start: number; end: number; write: boolean; deferred: boolean; short: boolean; call: boolean }
/** One function, or one variable with its first value, or a statement. */
export interface Unit { kind: 'function' | 'var' | 'run'; name: string; start: number; end: number; init: N | null; params: number; body: number; refs: Ref[]; file: string; part: number; /** Of a statement: the variables that it gives a value. */ about: string[] }
export interface Program { text: string; units: Unit[]; prologue: string }

/** Read the bundle, one statement at a time: its whole syntax tree would take gigabytes. */
export function read(text: string): Program {
  const units: Unit[] = []; let prologue = '';
  // esbuild puts a line with its name before the text of each file
  const files = [...text.matchAll(/^\/\/ (src\/.+\.ts)$/gm)].map((m) => ({ at: m.index, name: m[1] })); let near = 0;
  const fileAt = (at: number): string => { while (near + 1 < files.length && files[near + 1].at < at) near++; return files[near]?.name ?? ''; };
  class Statements extends Parser {
    parseTopLevel(node: any): any {
      const self = this as any, exports = Object.create(null);
      while (self.type.label !== 'eof') for (const u of unitsOf(self.parseStatement(null, true, exports))) units.push(u);
      self.next(); node.body = []; return self.finishNode(node, 'Program');
    }
  }
  const unitsOf = (s: N): Unit[] => {
    const make = (kind: Unit['kind'], name: string, n: N, init: N | null, params = 0, body = 0): Unit => ({ kind, name, start: n.start, end: n.end, init, params, body, refs: [], file: fileAt(n.start), part: -1, about: [] });
    if (s.type === 'FunctionDeclaration') { const u = make('function', s.id.name, s, null, s.params.some((x: N) => x.type === 'RestElement') ? -1 : s.params.length, s.body.start + 1); collect(s, u.refs, true); return [u]; }
    if (s.type === 'VariableDeclaration') return s.declarations.map((d: N) => { if (d.id.type !== 'Identifier') throw new Error('a pattern at the top level'); const u = make('var', d.id.name, d, d.init); if (d.init) collect(d.init, u.refs, false); return u; });
    if (s.type === 'ClassDeclaration') throw new Error('a class statement at the top level');
    if (s.type === 'ExpressionStatement' && s.directive) { prologue += `${text.slice(s.start, s.end)}`; return []; }
    if (s.type !== 'ExpressionStatement') { const u = make('run', '', s, null); collect({ type: 'BlockStatement', body: [s], start: s.start, end: s.end } as N, u.refs, false); return [u]; }
    return (s.expression.type === 'SequenceExpression' ? s.expression.expressions : [s.expression]).map((e: N) => { const u = make('run', '', e, null); collect(e, u.refs, false); u.about = subject(e, u); return u; });
  };
  Statements.parse(text, { ecmaVersion: 2022, sourceType: 'script' }); return { text, units, prologue };
}

/** What a statement at the top level is there for: `fill(x, …)` and `__export(x, …)` for x, `onLoad(() => { x = … })` for x. */
function subject(e: N, u: Unit): string[] {
  if (e.type !== 'CallExpression' || e.callee.type !== 'Identifier') return [];
  if (/^(fill|__export)\d*$/.test(e.callee.name) && e.arguments[0].type === 'Identifier') return [e.arguments[0].name];
  return /^onLoad\d*$/.test(e.callee.name) ? u.refs.filter((r) => r.write).map((r) => r.name) : [];
}

/** Find the names in a piece of code that are not declared inside it. */
function collect(root: N, out: Ref[], isFunction: boolean): void {
  let scope: Set<string>[] = [];
  const known = (n: string) => scope.some((s) => s.has(n));
  const add = (n: N, depth: number, o: Partial<Ref> = {}) => { if (!known(n.name)) out.push({ name: n.name, start: n.start, end: n.end, write: false, deferred: depth > 0, short: false, call: false, ...o }); };
  const names = (p: N | null, into: Set<string>): void => {
    if (!p) return;
    if (p.type === 'Identifier') into.add(p.name); else if (p.type === 'ObjectPattern') for (const x of p.properties) names(x.type === 'RestElement' ? x.argument : x.value, into);
    else if (p.type === 'ArrayPattern') for (const x of p.elements) names(x, into); else if (p.type === 'AssignmentPattern') names(p.left, into); else if (p.type === 'RestElement') names(p.argument, into);
  };
  // `var` belongs to the whole function, wherever it stands
  const vars = (n: any, into: Set<string>): void => {
    if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { for (const x of n) vars(x, into); return; }
    if (/Function|^Class/.test(n.type)) return; if (n.type === 'VariableDeclaration' && n.kind === 'var') for (const d of n.declarations) names(d.id, into);
    for (const k in n) if (k !== 'type' && typeof n[k] === 'object') vars(n[k], into);
  };
  const block = (body: N[]): Set<string> => { const s = new Set<string>(); for (const x of body) { if (x.type === 'VariableDeclaration' && x.kind !== 'var') for (const d of x.declarations) names(d.id, s); else if (x.type === 'FunctionDeclaration' || x.type === 'ClassDeclaration') s.add(x.id.name); } return s; };
  const within = (s: Set<string>, f: () => void) => { scope.push(s); f(); scope.pop(); };
  /** The parts of a pattern that are looked up: defaults and computed names. */
  const pattern = (p: N | null, d: number, assign: boolean): void => {
    if (!p) return;
    switch (p.type) {
      case 'Identifier': if (assign) add(p, d, { write: true }); break;
      case 'ObjectPattern': for (const x of p.properties) { if (x.type === 'RestElement') pattern(x.argument, d, assign); else { if (x.computed) walk(x.key, d); if (assign && x.shorthand && !known(x.key.name)) throw new Error('a short name in an assignment pattern'); pattern(x.value, d, assign); } } break;
      case 'ArrayPattern': for (const x of p.elements) pattern(x, d, assign); break;
      case 'AssignmentPattern': pattern(p.left, d, assign); walk(p.right, d); break;
      case 'RestElement': pattern(p.argument, d, assign); break;
      default: walk(p, d);
    }
  };
  const fn = (n: N, d: number): void => {
    const s = new Set<string>(['arguments']); if (n.type === 'ArrowFunctionExpression') s.delete('arguments'); if (n.type === 'FunctionExpression' && n.id) s.add(n.id.name); for (const p of n.params) names(p, s); vars(n.body, s); if (n.body.type === 'BlockStatement') for (const x of block(n.body.body)) s.add(x);
    within(s, () => { for (const p of n.params) pattern(p, d, false); if (n.body.type === 'BlockStatement') for (const x of n.body.body) walk(x, d); else walk(n.body, d); });
  };
  const klass = (n: N, d: number): void => within(new Set(n.id ? [n.id.name] : []), () => {
    walk(n.superClass, d);
    for (const m of n.body.body) {
      if (m.type === 'StaticBlock') { const s = block(m.body); vars(m.body, s); within(s, () => { for (const x of m.body) walk(x, d); }); continue; }
      if (m.computed) walk(m.key, d); if (m.type === 'PropertyDefinition') { if (m.value) walk(m.value, m.static ? d : d + 1); } else fn(m.value, d + 1);
    }
  });
  const walk = (n: any, d: number): void => {
    if (!n) return; if (Array.isArray(n)) { for (const x of n) walk(x, d); return; }
    switch (n.type) {
      case 'Identifier': add(n, d); return;
      case 'Literal': case 'TemplateElement': case 'ThisExpression': case 'Super': case 'BreakStatement': case 'ContinueStatement': case 'EmptyStatement': case 'DebuggerStatement': case 'PrivateIdentifier': case 'MetaProperty': return;
      case 'MemberExpression': walk(n.object, d); if (n.computed) walk(n.property, d); return;
      case 'Property': if (n.computed) walk(n.key, d); if (n.shorthand && n.value.type === 'Identifier') add(n.value, d, { short: true }); else walk(n.value, d); return;
      case 'LabeledStatement': walk(n.body, d); return;
      case 'FunctionExpression': case 'ArrowFunctionExpression': case 'FunctionDeclaration': fn(n, d + 1); return;
      case 'ClassExpression': case 'ClassDeclaration': klass(n, d); return;
      case 'VariableDeclaration': for (const v of n.declarations) { pattern(v.id, d, false); walk(v.init, d); } return;
      case 'AssignmentExpression': if (n.left.type === 'Identifier') add(n.left, d, { write: true }); else if (/Pattern$/.test(n.left.type)) pattern(n.left, d, true); else walk(n.left, d); walk(n.right, d); return;
      case 'UpdateExpression': if (n.argument.type === 'Identifier') add(n.argument, d, { write: true }); else walk(n.argument, d); return;
      case 'CallExpression': if (n.callee.type === 'Identifier') add(n.callee, d, { call: true }); else walk(n.callee, d); walk(n.arguments, d); return;
      case 'BlockStatement': within(block(n.body), () => walk(n.body, d)); return;
      case 'SwitchStatement': walk(n.discriminant, d); within(block(n.cases.flatMap((c: N) => c.consequent)), () => { for (const c of n.cases) { walk(c.test, d); walk(c.consequent, d); } }); return;
      case 'ForStatement': within(n.init?.type === 'VariableDeclaration' ? block([n.init]) : new Set(), () => { walk(n.init, d); walk(n.test, d); walk(n.update, d); walk(n.body, d); }); return;
      case 'ForInStatement': case 'ForOfStatement': within(n.left.type === 'VariableDeclaration' ? block([n.left]) : new Set(), () => { if (n.left.type === 'VariableDeclaration') walk(n.left, d); else pattern(n.left, d, true); walk(n.right, d); walk(n.body, d); }); return;
      case 'CatchClause': { const s = new Set<string>(); names(n.param, s); within(s, () => { pattern(n.param, d, false); walk(n.body, d); }); return; }
      default: for (const k in n) if (k !== 'type' && k !== 'start' && k !== 'end' && n[k] && typeof n[k] === 'object') walk(n[k], d);
    }
  };
  if (isFunction) fn(root, 1); else walk(root, 0); scope = [];
}

/** The bundle with a note at the start of every function: the first call writes its name to a file, one for each engine, in the folder PROFILE_DIR. */
export function instrument(p: Program): string {
  const names: string[] = []; let out = p.prologue, at = 0; const f = p.units.filter((u) => u.kind === 'function');
  for (const u of f) { out += `${p.text.slice(at, u.body)}$$h[${names.length}]||$$n(${names.length});`; at = u.body; names.push(u.name); }
  const note = `var $$h=new Uint8Array(${names.length}),$$f=0,$$q=[],$$n=i=>{$$h[i]=1;var fs=process.getBuiltinModule('fs'),d=process.env.PROFILE_DIR;if(!d)return;$$f||=fs.openSync(d+'/'+process.pid+'-'+process.getBuiltinModule('worker_threads').threadId+'-'+(globalThis.$engines=(globalThis.$engines||0)+1),'a',0o666);fs.writeSync($$f,$$N[i]+'\\n')},$$N=${JSON.stringify(names.join(' '))}.split(' ');`;
  return note + out + p.text.slice(at);
}

/** Variables that stay when an engine starts again: what classes write down about themselves, once. */
const LASTING = new Set(['sizedUnder']);
/** Variables per shared object; objects with more properties become slow. */
const PER_OBJECT = 200;
export interface Split { parts: string[]; /** For people: what went where. */ report: string }

/**
 * Write the parts. `place` gives the part of a function; other things follow
 * from who mentions them.
 */
export function split(p: Program, count: number, place: (name: string, file: string) => number): Split {
  let { units } = p; const { text } = p, by = new Map<string, Unit>(); for (const u of units) if (u.name) { if (by.has(u.name)) throw new Error(`${u.name} is there twice`); by.set(u.name, u); }
  const meet = (a: number, b: number): number => (a === b ? a : a > 1 && b > 1 ? 1 : Math.min(a, b)), NONE = 99, join = (a: number, b: number) => (a === NONE ? b : b === NONE ? a : meet(a, b));
  if (text.includes('$$')) throw new Error('the bundle has names of ours');

  // where everything goes; a change can move other things to an earlier part
  const written = new Set<string>(); for (const u of units) { u.part = u.kind === 'function' ? place(u.name, u.file) : NONE; for (const r of u.refs) if (r.write) written.add(r.name); }
  const todo = [...units]; const move = (u: Unit, to: number) => { const n = join(u.part, to); if (n !== u.part) { u.part = n; todo.push(u); } };
  const about = new Map<string, Unit[]>(); for (const u of units) for (const n of u.about) { const l = about.get(n); if (l) l.push(u); else about.set(n, [u]); }
  for (const u of units) if (u.kind === 'run' && !u.about.length) u.part = 0;
  for (let u; (u = todo.pop()); ) {
    if (u.part === NONE) continue; for (const s of about.get(u.name) ?? []) move(s, u.part);
    for (const r of u.refs) { const t = by.get(r.name); if (!t) continue; if (t.kind !== 'function') move(t, u.part); else if (u.kind !== 'function' && r.call && !r.deferred && t.part > u.part) move(t, u.part); }
  }
  // nobody mentions the rest
  const unused = units.filter((u) => u.part === NONE); if (unused.length) { const gone = new Set(unused); p = { ...p, units: units.filter((u) => !gone.has(u)) }; units = p.units; }

  // what crosses from one part to another
  const outside = new Set<Unit>(), values = new Set<Unit>(), shared = new Map<string, string>(), imports: Set<Unit>[] = Array.from({ length: count }, () => new Set()), asValue: Set<Unit>[] = Array.from({ length: count }, () => new Set());
  for (const u of units) for (const r of u.refs) {
    const t = by.get(r.name); if (!t) continue; if (t.kind === 'function' && r.write) throw new Error(`${r.name} is a function that gets a new value`);
    if (t.part !== u.part) { if (written.has(t.name)) shared.set(t.name, ''); else if (t.kind === 'function' && !r.call) { outside.add(t); values.add(t); } else { outside.add(t); imports[u.part].add(t); } }
  }
  for (const u of units) for (const r of u.refs) { const t = by.get(r.name); if (t && values.has(t) && !r.call) asValue[u.part].add(t); }
  const objects: string[][] = []; for (const u of units) if (shared.has(u.name)) { let o = objects.at(-1); if (!o || o.length === PER_OBJECT) objects.push((o = [])); shared.set(u.name, `$$S${objects.length - 1}.${u.name}`); o.push(`${u.name}:${plain(u.init) ? text.slice(u.init!.start, u.init!.end) : 'void 0'}`); }

  // the table: first the functions of each part, then its data
  const id = new Map<Unit, number>(), functions: Unit[][] = [], data: Unit[][] = []; let n = 0;
  for (let k = 0; k < count; k++) { functions.push([...outside].filter((u) => u.part === k && u.kind === 'function')); data.push([...outside].filter((u) => u.part === k && u.kind !== 'function')); for (const u of functions[k]) id.set(u, n++); }
  const all = n; for (let k = 0; k < count; k++) for (const u of data[k]) id.set(u, n++);
  const place2 = new Map([...values].map((u, i) => [u, i]));

  const code = (u: Unit): string => {
    let out = '', at = u.init ? u.init.start : u.start; const end = u.init ? u.init.end : u.end;
    for (const r of [...u.refs].sort((a, b) => a.start - b.start)) {
      const t = by.get(r.name); if (!t) continue; const to = shared.get(r.name) ?? (values.has(t) && !r.call ? `$$v${t.name}` : ''); if (!to) continue;
      out += `${text.slice(at, r.start)}${r.short ? `${r.name}:` : ''}${to}`; at = r.end;
    }
    return out + text.slice(at, end);
  };
  /** Functions, classes and constants stay when the engine starts again. */
  const stays = (u: Unit): boolean => u.kind === 'function' || (u.kind === 'var' && !written.has(u.name) && (plain(u.init) || /^(Class|ArrowFunction|Function)Expression$/.test(u.init?.type ?? '')))
    || LASTING.has(u.name) || /_exports$/.test(u.name) || (u.kind === 'run' && /^(__export\(|module\.exports)/.test(text.slice(u.start, u.start + 20)));
  for (const u of units) if (u.kind !== 'function' && stays(u) && u.kind !== 'run') for (const r of u.refs) { const t = by.get(r.name); if (t && !r.deferred && !stays(t)) throw new Error(`${u.name} stays when the engine starts again, and has ${r.name}, which does not`); }
  const parts: string[] = [], list = (l: string[]) => (l.length ? `var ${l.join(',')};` : '');
  for (let k = 0; k < count; k++) {
    const own = units.filter((u) => u.part === k), before = functions.slice(0, k).reduce((x, l) => x + l.length, 0), dataBefore = all + data.slice(0, k).reduce((x, l) => x + l.length, 0);
    let out = k === 0 ? runtime(p, objects, functions.map((l) => l.length), [...values].map((u) => [id.get(u)!, u.params])) : '';
    out += `$$P(${before},[${functions[k].map((u) => u.name)}]);`;
    out += list([...imports[k]].map((u) => `${u.name}=$$R[${id.get(u)}]`)) + list([...asValue[k]].map((u) => `$$v${u.name}=$$V(${place2.get(u)})`));
    for (const u of own) if (u.kind === 'function') out += code(u) + '\n';
    // what gets its first value again stands in functions between the rest, so that the order is the same both times
    const again: string[] = [], vars: string[] = []; let open = false; const close = () => { if (open) { out += `}${again.at(-1)};\n`; open = false; } };
    const taken = [...imports[k]].filter((u) => u.kind !== 'function' && !stays(u)); if (taken.length) { out += `function $$D(){${taken.map((u) => `${u.name}=$$R[${id.get(u)}]`).join(';')}}\n`; again.push('$$D()'); }
    for (const u of own) if (u.kind !== 'function') {
      if (stays(u)) { close(); out += u.kind === 'run' ? `${code(u)};\n` : `var ${u.name}=${code(u)};\n`; continue; }
      if (shared.has(u.name) && (!u.init || plain(u.init))) continue;
      if (!open) { out += `function $$I${again.length}(){`; again.push(`$$I${again.length}()`); open = true; }
      if (u.kind === 'run') out += `${code(u)};\n`; else if (shared.has(u.name)) out += `${shared.get(u.name)}=${code(u)};\n`; else { vars.push(u.name); out += `${u.name}=${u.init ? code(u) : 'void 0'};\n`; }
    }
    close(); out += list(vars); out += `$$P(${dataBefore},[${data[k].map((u) => u.name)}]);$$A[${k}]=()=>{${again.join(';')};$$P(${dataBefore},[${data[k].map((u) => u.name)}])};`;
    const later = new Map<number, string[]>(); for (const u of imports[k]) if (u.kind === 'function' && u.part > 0 && (u.part > k || (k > 1 && u.part > 1))) { const l = later.get(u.part); const x = `${u.name}=$$R[${id.get(u)}]`; if (l) l.push(x); else later.set(u.part, [x]); }
    if (later.size) out += `$$L.push($$k=>{switch($$k){${[...later].map(([q, l]) => `case ${q}:${l.join(';')};break;`).join('')}}});`;
    parts.push(`function(${k === 0 ? 'module,$$load' : ['$$R', '$$V', '$$P', '$$L', '$$A', ...objects.map((_o, i) => `$$S${i}`)].join(',')}){${out}}`);
  }
  const report = parts.map((t, k) => { const own = units.filter((u) => u.part === k), size = (l: Unit[]) => Math.round(l.reduce((x, u) => x + u.end - u.start, 0) / 1024); return `part ${k}: ${own.filter((u) => u.kind === 'function').length} functions ${size(own.filter((u) => u.kind === 'function'))} kB, data ${size(own.filter((u) => u.kind !== 'function'))} kB, takes ${imports[k].size}, as values ${asValue[k].size}, gives ${functions[k].length} functions and ${data[k].length} others, ${Math.round(t.length / 1024)} kB`; }).join('\n') + `\n${shared.size} shared variables, ${values.size} functions as values, ${unused.length} variables that nobody uses`;
  return { parts, report };
}
/** A first value that needs nothing else. */
const plain = (n: N | null): boolean => n !== null && (n.type === 'Literal' && !n.regex || (n.type === 'UnaryExpression' && n.argument.type === 'Literal'));

/** What the parts have in common; the start of part 0. `$$load(k)` of the program around the engine gives the function of a part. */
function runtime(p: Program, objects: string[][], functions: number[], values: number[][]): string {
  const finish = p.units.find((u) => u.kind === 'function' && u.name === 'finishLoading'); if (!finish) throw new Error('there is no finishLoading');
  return `var ${objects.map((o, i) => `$$S${i}={${o.join(',')}}`).join(',')},$$R=[],$$there=[1],$$busy=0,$$L=[],$$W=[],$$A=[],
$$sizes=${JSON.stringify(functions)},$$ids=${JSON.stringify(values.map((v) => v[0]))},$$takes=${JSON.stringify(values.map((v) => (v[1] < 0 || v[1] > 6 ? 'n' : v[1])).join(''))},
$$P=(at,l)=>{for(var i=0;i<l.length;i++)$$R[at+i]=l[i]},
$$need=k=>{if($$there[k])return;if($$busy)throw new Error('part '+k+' is needed while part '+$$busy+' loads');if(k>1)$$need(1);$$busy=k;$$load(k)(${['$$R', '$$V', '$$P', '$$L', '$$A', ...objects.map((_o, i) => `$$S${i}`)]});$$there[k]=1;for(var f of $$L)f(k);$$busy=0;finishLoading()},
$$later=(k,i)=>(...a)=>{$$need(k);return $$R[i](...a)},
$$pass={0:i=>()=>$$R[i](),1:i=>a=>$$R[i](a),2:i=>(a,b)=>$$R[i](a,b),3:i=>(a,b,c)=>$$R[i](a,b,c),4:i=>(a,b,c,d)=>$$R[i](a,b,c,d),5:i=>(a,b,c,d,e)=>$$R[i](a,b,c,d,e),6:i=>(a,b,c,d,e,f)=>$$R[i](a,b,c,d,e,f),n:i=>(...a)=>$$R[i](...a)},
$$home=i=>{for(var k=0;;k++){if(i<$$sizes[k])return k;i-=$$sizes[k]}},
$$V=j=>$$W[j]??=(i=>{var k=$$home(i);return $$there[k]||$$busy===k?$$R[i]:$$pass[$$takes[j]](i)})($$ids[j]);
for(var $$k=0,$$i=0;$$k<$$sizes.length;$$k++)for(var $$j=0;$$j<$$sizes[$$k];$$j++,$$i++)$$R[$$i]=$$k?$$later($$k,$$i):null;
module.load=$$need;module.reset=()=>{${objects.map((o, i) => o.map((x) => { const c = x.indexOf(':'); return `$$S${i}.${x.slice(0, c)}=${x.slice(c + 1)}`; }).join(';')).join(';')};for(var a of $$A)a?.()};`;
}
