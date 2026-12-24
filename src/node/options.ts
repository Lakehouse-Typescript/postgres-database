// Command line options, read the way getopt_long reads them.
export interface Option { type: 'string' | 'boolean'; short?: string; multiple?: boolean }
type Values<O extends Record<string, Option>> = { -readonly [K in keyof O]?: O[K]['type'] extends 'boolean' ? boolean : O[K] extends { multiple: true } ? string[] : string };

export function parseOptions<const O extends Record<string, Option>>(args: string[], options: O): { values: Values<O>; positionals: string[] } {
  const values: any = {}, positionals: string[] = [];
  const set = (name: string, v: string | true) => { if (options[name].multiple) (values[name] ??= []).push(v); else values[name] = v; };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]; if (a === '--') { positionals.push(...args.slice(i + 1)); break; } if (a === '-' || a[0] !== '-') { positionals.push(a); continue; }
    if (a[1] === '-') {
      const eq = a.indexOf('='), typed = a.slice(2, eq < 0 ? undefined : eq), like = Object.keys(options).filter((k) => k.startsWith(typed)), name = typed in options ? typed : like.length === 1 ? like[0] : null;
      if (!name) throw new Error(like.length ? `option '--${typed}' is ambiguous; possibilities: ${like.map((x) => `'--${x}'`).join(' ')}` : `unrecognized option '--${typed}'`);
      if (options[name].type === 'boolean') { if (eq >= 0) throw new Error(`option '--${name}' doesn't allow an argument`); set(name, true); } else if (eq >= 0) set(name, a.slice(eq + 1)); else if (i + 1 < args.length) set(name, args[++i]); else throw new Error(`option '--${name}' requires an argument`);
      continue;
    }
    for (let j = 1; j < a.length; j++) {
      const name = Object.keys(options).find((k) => options[k].short === a[j]); if (!name) throw new Error(`invalid option -- '${a[j]}'`); if (options[name].type === 'boolean') { set(name, true); continue; }
      const v = a.slice(j + 1) || args[++i]; if (v === undefined) throw new Error(`option requires an argument -- '${a[j]}'`); set(name, v); break;
    }
  }
  return { values, positionals };
}
