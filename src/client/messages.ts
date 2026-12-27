// The messages of the frontend/backend protocol, version 3, as far as a client
// needs them.
const text = new TextEncoder(), decoder = new TextDecoder('utf-8', { ignoreBOM: true });

/** Collects messages to send. */
export class Writer {
  #b = new Uint8Array(1024); #v = new DataView(this.#b.buffer); #at = 0; #start = 0;
  #room(n: number): void { if (this.#at + n <= this.#b.length) return; const b = new Uint8Array(Math.max(this.#b.length * 2, this.#at + n)); b.set(this.#b.subarray(0, this.#at)); this.#b = b; this.#v = new DataView(b.buffer); }
  /** Save pending messages while building a request that can fail locally. */
  get position(): number { return this.#at; }
  rewind(position: number): void { this.#at = position; }
  begin(kind: string): this { this.#room(5); this.#b[this.#at] = kind.charCodeAt(0); this.#start = this.#at + 1; this.#at += 5; return this; }
  end(): this { this.#v.setInt32(this.#start, this.#at - this.#start); return this; }
  int16(n: number): this { this.#room(2); this.#v.setInt16(this.#at, n); this.#at += 2; return this; }
  int32(n: number): this { this.#room(4); this.#v.setInt32(this.#at, n); this.#at += 4; return this; }
  byte(n: number): this { this.#room(1); this.#b[this.#at++] = n; return this; }
  bytes(b: Uint8Array): this { this.#room(b.length); this.#b.set(b, this.#at); this.#at += b.length; return this; }
  /** A text that ends with a zero. */
  string(s: string): this {
    if (typeof s !== 'string' || s.includes('\0')) {
      this.#at = Math.max(0, this.#start - 1); // Keep earlier messages, discard the incomplete one.
      if (typeof s !== 'string') throw new TypeError('expected a string');
      throw new TypeError('a text for the database cannot contain the character with code zero');
    }
    return this.#text(s).byte(0);
  }
  /** A text after its length. */
  value(s: string): this { this.#room(4); const at = this.#at; this.#at += 4; this.#text(s); this.#v.setInt32(at, this.#at - at - 4); return this; }
  #text(s: string): this { this.#room(s.length * 3); this.#at += text.encodeInto(s, this.#b.subarray(this.#at)).written; return this; }

  query(sql: string): this { return this.begin('Q').string(sql).end(); }
  parse(name: string, sql: string, types: number[] = []): this { this.begin('P').string(name).string(sql).int16(types.length); for (const t of types) this.int32(t); return this.end(); }
  describe(what: 'S' | 'P', name: string): this { return this.begin('D').byte(what.charCodeAt(0)).string(name).end(); }
  /** Values are texts, bytes for the binary format, or null. */
  bind(portal: string, statement: string, values: (string | Uint8Array | null)[]): this {
    this.begin('B').string(portal).string(statement).int16(values.length); for (const v of values) this.int16(v instanceof Uint8Array ? 1 : 0); this.int16(values.length);
    for (const v of values) if (v === null) this.int32(-1); else if (typeof v === 'string') { if (v.includes('\0')) throw new TypeError('a text for the database cannot contain the character with code zero'); this.value(v); } else this.int32(v.length).bytes(v);
    return this.int16(0).end();
  }
  execute(portal: string, rows = 0): this { return this.begin('E').string(portal).int32(rows).end(); }
  closeStatement(name: string): this { return this.begin('C').byte(83).string(name).end(); }
  flush(): this { return this.begin('H').end(); }
  sync(): this { return this.begin('S').end(); }
  copyData(b: Uint8Array): this { return this.begin('d').bytes(b).end(); }
  copyDone(): this { return this.begin('c').end(); }
  terminate(): this { return this.begin('X').end(); }
  /** What was written since the last call. */
  take(): Uint8Array { const b = this.#b.slice(0, this.#at); this.#at = 0; if (this.#b.length > 1 << 20) { this.#b = new Uint8Array(1024); this.#v = new DataView(this.#b.buffer); } return b; }
}

/** Reads the messages in some bytes, one after the other. */
export class Reader {
  /** Kind of the message, a letter. */
  kind = ''; at = 0; end = 0; readonly #b: Uint8Array; readonly #v: DataView;
  constructor(b: Uint8Array) { this.#b = b; this.#v = new DataView(b.buffer, b.byteOffset, b.length); }
  next(): boolean { this.at = this.end; if (this.at >= this.#b.length) return false; this.kind = String.fromCharCode(this.#b[this.at]); this.end = this.at + 1 + this.#v.getInt32(this.at + 1); this.at += 5; return true; }
  byte(): number { return this.#b[this.at++]; }
  int16(): number { const n = this.#v.getInt16(this.at); this.at += 2; return n; }
  uint16(): number { const n = this.#v.getUint16(this.at); this.at += 2; return n; }
  int32(): number { const n = this.#v.getInt32(this.at); this.at += 4; return n; }
  uint32(): number { return this.int32() >>> 0; }
  string(): string { const e = this.#b.indexOf(0, this.at), s = decoder.decode(this.#b.subarray(this.at, e)); this.at = e + 1; return s; }
  bytes(n: number): Uint8Array { const b = this.#b.subarray(this.at, this.at + n); this.at += n; return b; }
  text(n: number): string {
    const b = this.#b, end = this.at + n; if (n < 24) { let s = ''; for (let i = this.at; i < end; i++) { if (b[i] > 127) { s = ''; break; } s += String.fromCharCode(b[i]); } if (s.length === n) { this.at = end; return s; } } return decoder.decode(this.bytes(n));
  }
  rest(): Uint8Array { return this.bytes(this.end - this.at); }
  /** The fields of an error or a notice, by their letters. */
  fields(): Record<string, string> { const f: Record<string, string> = {}; for (let k = this.byte(); k !== 0; k = this.byte()) f[String.fromCharCode(k)] = this.string(); return f; }
}
