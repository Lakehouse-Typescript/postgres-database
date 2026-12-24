// Finds the locales of the operating system.
import fs from 'node:fs';
import path from 'node:path';
import type { SystemLocale } from '../runtime/host.ts';

/** Names of the files, in the order of LC_CTYPE, LC_NUMERIC and so on. Number 6 is LC_ALL. */
const FILES = ['LC_CTYPE', 'LC_NUMERIC', 'LC_TIME', 'LC_COLLATE', 'LC_MONETARY', 'LC_MESSAGES'];
/** en_US.UTF-8 and en_US.utf8 are the same locale; the second is how it is stored. */
function namesOf(name: string): string[] { const m = /^([^.@]+)\.([^@]+)(@.*)?$/.exec(name); if (!m) return [name]; const c = m[2].toLowerCase().replace(/[^a-z0-9]/g, ''); return [...new Set([name, `${m[1]}.${/^\d+$/.test(c) ? 'iso' : ''}${c}${m[3] ?? ''}`])]; }
function readAt(fd: number, at: number, n: number): Uint8Array { const b = new Uint8Array(n); let k = 0; while (k < n) { const r = fs.readSync(fd, b, k, n - k, at + k); if (r <= 0) throw new Error('the file is too short'); k += r; } return b; }

/** All locales in one file: a header, a table of names, the names, and for each locale where its categories are. */
function fromArchive(file: string, names: string[]): ((category: number) => Uint8Array | null) | null {
  let fd = -1;
  try {
    fd = fs.openSync(file, 'r'); const h = new Uint32Array(readAt(fd, 0, 56).buffer); if (h[0] !== 0xde020109) return null; const table = new Uint32Array(readAt(fd, h[2], h[4] * 12).buffer), texts = Buffer.from(readAt(fd, h[5], h[6]).buffer);
    for (const name of names) for (let i = 0; i < h[4]; i++) {
      const at = table[i * 3 + 1], record = table[i * 3 + 2]; if (record === 0 || at < h[5]) continue; const from = at - h[5]; if (texts.toString('utf8', from, texts.indexOf(0, from)) !== name) continue;
      const r = new Uint32Array(readAt(fd, record, 108).buffer); return (category) => { const n = r[2 + category * 2]; if (!n) return null; const f = fs.openSync(file, 'r'); try { return readAt(f, r[1 + category * 2], n); } finally { fs.closeSync(f); } };
    }
    return null;
  } catch { return null; } finally { if (fd >= 0) fs.closeSync(fd); }
}
function fromFolder(top: string, names: string[]): ((category: number) => Uint8Array | null) | null {
  for (const name of names) if (!name.includes('/') && fs.existsSync(path.join(top, name, 'LC_CTYPE'))) return (category) => { const at = path.join(top, name, FILES[category]), f = category === 5 ? path.join(at, 'SYS_LC_MESSAGES') : at; try { return new Uint8Array(fs.readFileSync(f)); } catch { return null; } }; return null;
}

let version: string | null | undefined;
/** Version of the GNU C library, or null with another one. */
export function libcVersion(): string | null {
  if (version === undefined) { version = null; if (process.platform === 'linux') try { const r = process.report as any, was = r.excludeNetwork; r.excludeNetwork = true; version = (r.getReport() as any).header.glibcVersionRuntime ?? null; r.excludeNetwork = was; } catch { /* not known then */ } } return version;
}

/** The locale as the C library has it. Null if it has none of that name. */
export function systemLocale(name: string, folders = process.env.LOCPATH, usual = '/usr/lib/locale'): SystemLocale | null {
  if (process.platform === 'darwin') { try { return fs.realpathSync(`/usr/share/locale/${name}/LC_COLLATE`).includes('US-ASCII') ? 'bytes' : null; } catch { return null; } }
  if (process.platform !== 'linux') return null; const names = namesOf(name);
  // the C library of Alpine takes any name and compares bytes
  if (folders === undefined && !fs.existsSync(usual) && libcVersion() === null) return 'bytes';
  if (folders) { for (const f of folders.split(':')) { const l = fromFolder(f || usual, names); if (l) return l; } return null; }
  return fromArchive(path.join(usual, 'locale-archive'), names) ?? fromFolder(usual, names);
}
