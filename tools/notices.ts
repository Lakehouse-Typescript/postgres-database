// Writes NOTICE: the licence of PostgreSQL and those of the parts it took from
// others, collected from its sources. node tools/notices.ts <postgres sources> <COPYING of snowball> <LICENSE of ICU>
import fs from 'node:fs';
import path from 'node:path';

const src = process.argv[2], found = new Map<string, { text: string; files: string[] }>();
const clean = (c: string): string => c.replace(/^\/\*+|\*+\/$/g, '').split('\n').map((l) => l.replace(/^\s*\*+ ?/, '').replace(/^-{10,}|-{10,}$/, '').trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
function look(dir: string): void {
  for (const e of fs.readdirSync(path.join(src, dir), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const at = path.posix.join(dir, e.name); if (e.isDirectory()) { look(at); continue; } if (!/\.[chly]$/.test(e.name)) continue;
    for (const [c] of fs.readFileSync(path.join(src, at), 'latin1').matchAll(/\/\*[\s\S]*?\*\//g)) {
      if (!/copyright/i.test(c) || !/redistribution and use|permission (is hereby|to use)|licensed under|freely available/i.test(c)) continue; const text = clean(c), key = text.slice(text.search(/copyright/i)).replace(/\W+/g, ' ').toLowerCase().replace(/copyright.*?(reserved|consortium)/, ''); const old = found.get(key); if (old) old.files.push(at); else found.set(key, { text, files: [at] });
    }
  }
}
for (const d of ['src/backend', 'src/common', 'src/port', 'src/timezone', 'src/include', 'src/pl/plpgsql', 'src/interfaces/libpq']) look(d);
const line = '-'.repeat(78), out = [`This product is a port of PostgreSQL 19 to TypeScript. PostgreSQL has this licence:\n\n${fs.readFileSync(path.join(src, 'COPYRIGHT'), 'utf8').trim()}`];
out.push(`The regular expressions (src/backend/regex) have these notices:\n\n${fs.readFileSync(path.join(src, 'src/backend/regex/COPYRIGHT'), 'utf8').trim()}`);
out.push(`The stemmers (src/backend/snowball) come from the Snowball project:\n\n${fs.readFileSync(process.argv[3], 'utf8').trim()}`);
out.push(`The collations (src/icu and share/postgresql/icu.bin) are ported from ICU 76.1 and made from its data:\n\n${fs.readFileSync(process.argv[4], 'utf8').split(/\n-{20,}\n/)[0].trim()}`);
for (const { text, files } of found.values()) if (!/src\/backend\/regex/.test(files[0])) out.push(`${files.slice(0, 6).join(', ')}${files.length > 6 ? ' and others' : ''}:\n\n${text}`);
fs.writeFileSync(path.resolve(import.meta.dirname, '../NOTICE'), `${out.join(`\n\n${line}\n\n`)}\n`); console.log(out.length, 'notices');
