// Reading of DER, the format of certificates, and of its PEM text form.

export interface Der { tag: number; from: number; to: number; start: number }
export function der(b: Uint8Array, at: number, end = b.length): Der {
  if (at + 2 > end) throw new RangeError('short DER'); let n = b[at + 1], from = at + 2; if (n > 127) { let k = n & 127; n = 0; if (k > 4 || from + k > end) throw new RangeError('bad DER length'); while (k-- > 0) n = n * 256 + b[from++]; }
  if (from + n > end) throw new RangeError('short DER'); return { tag: b[at], from, to: from + n, start: at };
}
export function inside(b: Uint8Array, d: Der): Der[] { const out: Der[] = []; for (let at = d.from; at < d.to; ) { const x = der(b, at, d.to); out.push(x); at = x.to; } return out; }
export const fromBase64 = (s: string): Uint8Array => { const t = atob(s.replace(/\s+/g, '')); const b = new Uint8Array(t.length); for (let i = 0; i < b.length; i++) b[i] = t.charCodeAt(i); return b; };
/** The first block of the given kind in a PEM file. */
export function pemBlock(text: string, kind: string): Uint8Array | null { const m = new RegExp(`-----BEGIN (?:${kind})-----([\\s\\S]*?)-----END `).exec(text); if (!m) return null; try { return fromBase64(m[1]); } catch { return null; } }
export function oidText(b: Uint8Array): string { const out: bigint[] = []; let v = 0n; for (const x of b) { v = (v << 7n) | BigInt(x & 127); if (x < 128) { if (out.length === 0) { const a = v < 40n ? 0n : v < 80n ? 1n : 2n; out.push(a, v - a * 40n); } else out.push(v); v = 0n; } } return out.join('.'); }

/** Object identifiers of signatures, and of digests, with the digest. */
const DIGESTS: Record<string, string> = {
  '1.2.840.113549.1.1.4': 'md5', '1.2.840.113549.1.1.5': 'sha1', '1.2.840.113549.1.1.11': 'sha256', '1.2.840.113549.1.1.12': 'sha384', '1.2.840.113549.1.1.13': 'sha512', '1.2.840.113549.1.1.14': 'sha224',
  '1.2.840.10045.4.1': 'sha1', '1.2.840.10045.4.3.1': 'sha224', '1.2.840.10045.4.3.2': 'sha256', '1.2.840.10045.4.3.3': 'sha384', '1.2.840.10045.4.3.4': 'sha512', '1.2.840.10040.4.3': 'sha1', '2.16.840.1.101.3.4.3.2': 'sha256',
  '1.3.14.3.2.26': 'sha1', '2.16.840.1.101.3.4.2.1': 'sha256', '2.16.840.1.101.3.4.2.2': 'sha384', '2.16.840.1.101.3.4.2.3': 'sha512', '2.16.840.1.101.3.4.2.4': 'sha224',
};
export const PSS = '1.2.840.113549.1.1.10';
/** The digest that a signature is made of, if it has one. */
export function digestOf(b: Uint8Array, algorithm: Der): string | null {
  const [oid, params] = inside(b, algorithm); const id = oidText(b.subarray(oid.from, oid.to)); if (id !== PSS) return DIGESTS[id] ?? null;
  // RSASSA-PSS names its digest in the parameters, SHA-1 if it does not
  const h = params && inside(b, params).find((x) => x.tag === 0xa0); if (!h) return 'sha1'; const [o] = inside(b, inside(b, h)[0]); return DIGESTS[oidText(b.subarray(o.from, o.to))] ?? null;
}
