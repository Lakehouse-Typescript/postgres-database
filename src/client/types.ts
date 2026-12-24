// How values of the database become values of JavaScript and back.

/** Type numbers of the built-in types that get special care. */
export const types = {
  bool: 16, bytea: 17, char: 18, name: 19, int8: 20, int2: 21, int4: 23, text: 25, oid: 26, json: 114, xml: 142, point: 600, float4: 700, float8: 701, money: 790, bpchar: 1042, varchar: 1043, date: 1082, time: 1083, timestamp: 1114, timestamptz: 1184, interval: 1186, timetz: 1266, numeric: 1700, uuid: 2950, jsonb: 3802,
} as const;
/** Array types of these, and what they hold. */
const elementOf: Record<number, number> = {
  1000: 16, 1001: 17, 1002: 18, 1003: 19, 1016: 20, 1005: 21, 1007: 23, 1009: 25, 1028: 26, 199: 114, 143: 142, 1017: 600, 1021: 700, 1022: 701, 791: 790, 1014: 1042, 1015: 1043, 1182: 1082, 1183: 1083, 1115: 1114, 1185: 1184, 1187: 1186, 1270: 1266, 1231: 1700, 2951: 2950, 3807: 3802,
  1013: 25, 1008: 25, 1012: 25, 1041: 25, 651: 25, 1040: 25, 3643: 25, 3645: 25, 3905: 25, 3907: 25, 3909: 25, 3911: 25, 3913: 25, 3927: 25, 6150: 25, 6151: 25, 6152: 25, 6153: 25, 6155: 25, 6157: 25, 2949: 25, 2207: 25, 2208: 25, 2209: 25, 2210: 25, 2211: 25, 1561: 25, 1563: 25, 1263: 25, 271: 25, 5039: 25, 3221: 25, 4073: 25, 629: 25, 719: 25, 1018: 25, 1019: 25, 1027: 25, 1020: 25, 1010: 25, 1011: 25, 2201: 25, 4090: 25, 4097: 25, 3735: 25, 3770: 25,
};

export type Parser = (text: string) => any;
export type Serializer = (value: any) => string | Uint8Array | null;

const bytesOf = (t: string): Uint8Array => {
  if (t[0] === '\\' && t[1] === 'x') { const b = new Uint8Array((t.length - 2) / 2); for (let i = 0; i < b.length; i++) b[i] = (hex(t.charCodeAt(2 + i * 2)) << 4) | hex(t.charCodeAt(3 + i * 2)); return b; }
  const out: number[] = []; for (let i = 0; i < t.length; i++) if (t[i] !== '\\') out.push(t.charCodeAt(i)); else if (t[i + 1] === '\\') { out.push(92); i++; } else { out.push(Number.parseInt(t.slice(i + 1, i + 4), 8)); i += 3; } return Uint8Array.from(out);
};
const hex = (c: number): number => (c < 58 ? c - 48 : (c | 32) - 87);
/** A point in time, or the text itself when a Date cannot hold it, such as infinity or a year BC. */
const instant = (t: string): Date | string => { const m = /^(\d{4,6})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)(?:\.(\d+))?([+-]\d\d)(?::?(\d\d))?(?::?(\d\d))?$/.exec(t); if (!m) return t; const zone = (Number(m[8].slice(1)) * 3600 + Number(m[9] ?? 0) * 60 + Number(m[10] ?? 0)) * (m[8][0] === '-' ? -1 : 1); const d = new Date(0); d.setUTCFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3])); d.setUTCHours(Number(m[4]), Number(m[5]), Number(m[6]), Number((m[7] ?? '').padEnd(3, '0').slice(0, 3))); return new Date(d.getTime() - zone * 1000); };
const whole = (t: string): number | bigint => { const n = Number(t); return Number.isSafeInteger(n) ? n : BigInt(t); };
/** How each type is read. Types that are not here, such as numeric, date and uuid, stay texts, so nothing is lost. */
export const defaultParsers: Record<number, Parser> = {
  [types.bool]: (t) => t === 't', [types.bytea]: bytesOf, [types.int2]: Number, [types.int4]: Number, [types.oid]: Number, [types.int8]: whole, [types.float4]: Number, [types.float8]: Number, [types.json]: (t) => JSON.parse(t), [types.jsonb]: (t) => JSON.parse(t), [types.timestamptz]: instant,
};

/** Read an array such as {1,"a b",{…}}. */
export function parseArray(t: string, item: Parser, comma = ','): any[] {
  let i = t[0] === '[' ? t.indexOf('=') + 1 : 0; const list = (): any[] => { const out: any[] = []; i++; if (t[i] === '}') { i++; return out; } for (;;) { if (t[i] === '{') out.push(list()); else if (t[i] === '"') { let s = ''; for (i++; t[i] !== '"'; i++) { if (t[i] === '\\') i++; s += t[i]; } i++; out.push(item(s)); } else { const from = i; while (t[i] !== comma && t[i] !== '}') i++; const s = t.slice(from, i); out.push(s === 'NULL' ? null : item(s)); } if (t[i++] === '}') return out; } }; return list();
}
/** The parser for a type, or null for one that stays text. */
export function parserFor(type: number, own: Record<number, Parser>): Parser | null {
  const p = own[type] ?? defaultParsers[type]; if (p) return p; const e = elementOf[type]; if (e === undefined) return null; const item = own[e] ?? defaultParsers[e] ?? ((t: string) => t); const comma = type === 1020 ? ';' : ','; return (t) => parseArray(t, item, comma);
}

const quoted = (s: string): string => `"${s.replace(/["\\]/g, '\\$&')}"`;
const plain = (v: any): string => { if (v instanceof Date) { if (Number.isNaN(v.getTime())) throw new TypeError('this date is not valid'); const y = v.getUTCFullYear(); return y > 0 && y < 10000 ? v.toISOString() : v.toISOString().replace(/^[+-]?\d+/, String(y > 0 ? y : 1 - y).padStart(4, '0')) + (y > 0 ? '' : ' BC'); } if (v instanceof Uint8Array) { let s = '\\x'; for (const b of v) s += (b < 16 ? '0' : '') + b.toString(16); return s; } return typeof v === 'object' ? JSON.stringify(v) : String(v); };
const arrayText = (v: readonly any[], item: (x: any) => string | Uint8Array | null): string => `{${v.map((x) => { if (Array.isArray(x)) return arrayText(x, item); const t = x === null || x === undefined ? null : item(x); return t === null ? 'NULL' : quoted(t instanceof Uint8Array ? plain(t) : t); }).join(',')}}`;
/** A value as the database reads it for a parameter of this type. */
export function serialize(v: any, type: number, own: Record<number, Serializer>): string | Uint8Array | null {
  if (v === null || v === undefined) return null; if (own[type]) return own[type](v); if (typeof v === 'string') return v; if (type === types.json || type === types.jsonb) return JSON.stringify(v) ?? null;
  if (v instanceof ArrayBuffer) v = new Uint8Array(v); if (v instanceof Uint8Array) return type === types.bytea ? v : plain(v); if (typeof v === 'function' || typeof v === 'symbol') throw new TypeError(`a ${typeof v} cannot be a value in the database`);
  if (Array.isArray(v)) { const e = elementOf[type]; return arrayText(v, e === types.json || e === types.jsonb ? (x) => (typeof x === 'string' ? x : JSON.stringify(x)) : e !== undefined && own[e] ? own[e] : plain); } return plain(v);
}
