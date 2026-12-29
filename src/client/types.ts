// How values of the database become values of JavaScript and back.

/** Type numbers of the built-in types that get special care. */
export const types = {
  bool: 16, bytea: 17, char: 18, name: 19, int8: 20, int2: 21, int4: 23, text: 25, oid: 26, json: 114, xml: 142, point: 600, float4: 700, float8: 701, money: 790, bpchar: 1042, varchar: 1043, date: 1082, time: 1083, timestamp: 1114, timestamptz: 1184, interval: 1186, timetz: 1266, numeric: 1700, uuid: 2950, jsonb: 3802,
} as const;
/** Array types of these, and what they hold. */
const elementOf: Record<number, number> = {
  143: 142, 199: 114, 210: 71, 270: 75, 271: 5069, 272: 81, 273: 83, 629: 628, 651: 650, 719: 718, 775: 774, 791: 790,
  1000: 16, 1001: 17, 1002: 18, 1003: 19, 1005: 21, 1006: 22, 1007: 23, 1008: 24, 1009: 25, 1010: 27, 1011: 28, 1012: 29, 1013: 30,
  1014: 1042, 1015: 1043, 1016: 20, 1017: 600, 1018: 601, 1019: 602, 1020: 603, 1021: 700, 1022: 701, 1027: 604, 1028: 26, 1034: 1033,
  1040: 829, 1041: 869, 1115: 1114, 1182: 1082, 1183: 1083, 1185: 1184, 1187: 1186, 1231: 1700, 1263: 2275, 1270: 1266, 1561: 1560, 1563: 1562,
  2201: 1790, 2207: 2202, 2208: 2203, 2209: 2204, 2210: 2205, 2211: 2206, 2287: 2249, 2949: 2970, 2951: 2950, 3221: 3220, 3643: 3614, 3644: 3642,
  3645: 3615, 3735: 3734, 3770: 3769, 3807: 3802, 3905: 3904, 3907: 3906, 3909: 3908, 3911: 3910, 3913: 3912, 3927: 3926, 4073: 4072, 4090: 4089,
  4097: 4096, 4192: 4191, 5039: 5038, 6150: 4451, 6151: 4532, 6152: 4533, 6153: 4534, 6155: 4535, 6157: 4536, 6442: 6437, 6491: 6490,
};

export type Parser = (text: string) => any;
export type Serializer = (value: any) => string | Uint8Array | null;

const bytesOf = (t: string): Uint8Array => {
  if (t[0] === '\\' && t[1] === 'x') { const b = new Uint8Array((t.length - 2) / 2); for (let i = 0; i < b.length; i++) b[i] = (hex(t.charCodeAt(2 + i * 2)) << 4) | hex(t.charCodeAt(3 + i * 2)); return b; }
  const out: number[] = []; for (let i = 0; i < t.length; i++) if (t[i] !== '\\') out.push(t.charCodeAt(i)); else if (t[i + 1] === '\\') { out.push(92); i++; } else { out.push(Number.parseInt(t.slice(i + 1, i + 4), 8)); i += 3; } return Uint8Array.from(out);
};
const hex = (c: number): number => (c < 58 ? c - 48 : (c | 32) - 87);
/** A point in time, or the text itself when a Date cannot hold it, such as infinity or a year BC. */
const instant = (t: string): Date | string => { const m = /^(\d{4,6})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)(?:\.(\d+))?([+-]\d\d)(?::?(\d\d))?(?::?(\d\d))?$/.exec(t); if (!m) return t; const zone = (Number(m[8].slice(1)) * 3600 + Number(m[9] ?? 0) * 60 + Number(m[10] ?? 0)) * (m[8][0] === '-' ? -1 : 1); const d = new Date(0); d.setUTCFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3])); d.setUTCHours(Number(m[4]), Number(m[5]), Number(m[6]), Number((m[7] ?? '').padEnd(3, '0').slice(0, 3))); const value = new Date(d.getTime() - zone * 1000); return Number.isNaN(value.getTime()) ? t : value; };
const whole = (t: string): number | bigint => { const n = Number(t); return Number.isSafeInteger(n) ? n : BigInt(t); };
/** How each type is read. Types that are not here, such as numeric, date and uuid, stay texts, so nothing is lost. */
export const defaultParsers: Record<number, Parser> = {
  [types.bool]: (t) => t === 't', [types.bytea]: bytesOf, [types.int2]: Number, [types.int4]: Number, [types.oid]: Number, [types.int8]: whole, [types.float4]: Number, [types.float8]: Number, [types.json]: (t) => JSON.parse(t), [types.jsonb]: (t) => JSON.parse(t), [types.timestamptz]: instant,
};

/** Read an array such as {1,"a b",{…}}. */
export function parseArray(t: string, item: Parser, comma = ','): any[] {
  let i = t[0] === '[' ? t.indexOf('=') + 1 : 0;
  const invalid = () => new SyntaxError('invalid PostgreSQL array');
  const list = (): any[] => {
    if (t[i++] !== '{') throw invalid();
    const out: any[] = [];
    if (t[i] === '}') { i++; return out; }
    for (;;) {
      if (t[i] === '{') out.push(list());
      else if (t[i] === '"') {
        let s = '';
        for (i++; i < t.length && t[i] !== '"'; i++) {
          if (t[i] === '\\') i++;
          s += t[i];
        }
        if (t[i++] !== '"') throw invalid();
        out.push(item(s));
      } else {
        const from = i;
        while (i < t.length && t[i] !== comma && t[i] !== '}') i++;
        if (i === from) throw invalid();
        const s = t.slice(from, i);
        out.push(s === 'NULL' ? null : item(s));
      }
      const end = t[i++];
      if (end === '}') return out;
      if (end !== comma) throw invalid();
    }
  };
  const values = list();
  if (i !== t.length) throw invalid();
  return values;
}
/** The parser for a type, or null for one that stays text. */
export function parserFor(type: number, own: Record<number, Parser>): Parser | null {
  const p = own[type] ?? defaultParsers[type]; if (p) return p; const e = elementOf[type]; if (e === undefined) return null; const item = own[e] ?? defaultParsers[e] ?? ((t: string) => t); return (t) => parseArray(t, item, delimiter(type));
}

// box values contain commas, so PostgreSQL separates them with semicolons.
const delimiter = (type: number) => type === 1020 ? ';' : ',';
const quoted = (s: string): string => `"${s.replace(/["\\]/g, '\\$&')}"`;
const plain = (v: any): string => { if (v instanceof Date) { if (Number.isNaN(v.getTime())) throw new TypeError('this date is not valid'); const y = v.getUTCFullYear(); return y > 0 && y < 10000 ? v.toISOString() : v.toISOString().replace(/^[+-]?\d+/, String(y > 0 ? y : 1 - y).padStart(4, '0')) + (y > 0 ? '' : ' BC'); } if (v instanceof Uint8Array) { let s = '\\x'; for (const b of v) s += (b < 16 ? '0' : '') + b.toString(16); return s; } return typeof v === 'object' ? JSON.stringify(v) : String(v); };
function arrayText(values: readonly any[], item: Serializer, separator: string): string {
  const parts = Array.from(values, (x) => {
    if (Array.isArray(x)) return arrayText(x, item, separator);
    const t = x == null ? null : item(x);
    return t === null ? 'NULL' : quoted(t instanceof Uint8Array ? plain(t) : t);
  });
  return `{${parts.join(separator)}}`;
}
/** A value as the database reads it for a parameter of this type. */
export function serialize(v: any, type: number, own: Record<number, Serializer>): string | Uint8Array | null {
  if (v === null || v === undefined) return null; if (own[type]) return own[type](v); if (typeof v === 'string') return v; if (type === types.json || type === types.jsonb) return JSON.stringify(v) ?? null;
  if ((type === types.float4 || type === types.float8) && Object.is(v, -0)) return '-0';
  if (v instanceof ArrayBuffer) v = new Uint8Array(v); if (v instanceof Uint8Array) return type === types.bytea ? v : plain(v); if (typeof v === 'function' || typeof v === 'symbol') throw new TypeError(`a ${typeof v} cannot be a value in the database`);
  if (Array.isArray(v)) {
    const e = elementOf[type];
    // Array elements use the same type-specific conversion as scalar parameters.
    const item = e === undefined ? plain : (x: any) => serialize(x, e, own);
    return arrayText(v, item, delimiter(type));
  }
  return plain(v);
}
