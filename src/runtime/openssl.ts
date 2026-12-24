// The OpenSSL functions that Postgres calls. The thread that owns the sockets
// does the handshake and the encryption. Here are the settings it gets, what
// Postgres asks afterwards, and the reading of certificates.
import { Ptr, VaList, newBytes, cstr, cstring, fromUtf8, utf8, type Arr } from './c.ts';
import { host, ERRNO, type TlsError, type TlsOptions, type TlsReport, type TlsRequest } from './host.ts';
import { pathOf, startTls } from './io.ts';
import { set_errno } from './libc.ts';
import { format } from './printf.ts';
import { fread, type FILE } from './stdio.ts';
import { der, digestOf, fromBase64, inside, oidText, pemBlock, type Der } from './der.ts';
import { BUF_MEM, GENERAL_NAME } from '../include/openssl/ssl.ts';

const NONE = 0, SSL_FAILED = 1, WANT_READ = 2, WANT_WRITE = 3, SYSCALL = 5, ZERO_RETURN = 6;

// ---------------------------------------------------------------- error queue

const SYSTEM = 0x80000000;
let queue: number[] = [];
const reasons = new Map<number, string>();
function raise(code: number, reason: string): 0 { queue.push(code >>> 0); reasons.set(code >>> 0, reason); return 0; }
const raised = (e: TlsError | null): 0 | 1 => (e === null ? 1 : e.code === 0 ? 0 : raise(e.code, e.reason));
export function ERR_get_error(): number { return queue.shift() ?? 0; }
export function ERR_clear_error(): void { queue = []; }
/** Text of an error; null for one of the operating system. */
export function ERR_reason_error_string(e: number): Ptr { const s = reasons.get(e); return s === undefined || (e & SYSTEM) !== 0 ? null as any : cstr(s); }

function readFile(name: Ptr): Uint8Array | null {
  const h = host.fs.open(pathOf(name), 0, 0); if (h < 0) { raise(SYSTEM | -h, 'system'); return null; }
  const size = host.fs.size(h); if (size < 0) { host.fs.close(h); raise(SYSTEM | -size, 'system'); return null; }
  const b = new Uint8Array(size), n = host.fs.read(h, b, 0); host.fs.close(h); if (n < 0) { raise(SYSTEM | -n, 'system'); return null; } return b.subarray(0, n);
}
const readText = (name: Ptr): string | null => { const b = readFile(name); return b === null ? null : textOf(b); };
function textOf(b: Uint8Array): string { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; }
const noStartLine = (): 0 => raise(0x0480006c, 'no start line');

// ---------------------------------------------------------------- certificates in text and bytes

const toPem = (kind: string, b: Uint8Array): string => `-----BEGIN ${kind}-----\n${btoa(textOf(b)).replace(/.{64}/g, '$&\n')}\n-----END ${kind}-----\n`;

// ---------------------------------------------------------------- names and numbers

/** NID, short name, long name, object identifier. */
const OBJECTS: [number, string, string, string][] = [
  [0, 'UNDEF', 'undefined', ''], [4, 'MD5', 'md5', ''], [64, 'SHA1', 'sha1', ''], [672, 'SHA256', 'sha256', ''], [673, 'SHA384', 'sha384', ''], [674, 'SHA512', 'sha512', ''], [675, 'SHA224', 'sha224', ''],
  [13, 'CN', 'commonName', '2.5.4.3'], [14, 'C', 'countryName', '2.5.4.6'], [15, 'L', 'localityName', '2.5.4.7'], [16, 'ST', 'stateOrProvinceName', '2.5.4.8'], [17, 'O', 'organizationName', '2.5.4.10'], [18, 'OU', 'organizationalUnitName', '2.5.4.11'],
  [48, 'emailAddress', 'emailAddress', '1.2.840.113549.1.9.1'], [49, 'unstructuredName', 'unstructuredName', '1.2.840.113549.1.9.2'], [55, 'unstructuredAddress', 'unstructuredAddress', '1.2.840.113549.1.9.8'],
  [99, 'GN', 'givenName', '2.5.4.42'], [100, 'SN', 'surname', '2.5.4.4'], [101, 'initials', 'initials', '2.5.4.43'], [105, 'serialNumber', 'serialNumber', '2.5.4.5'], [106, 'title', 'title', '2.5.4.12'], [107, 'description', 'description', '2.5.4.13'],
  [173, 'name', 'name', '2.5.4.41'], [174, 'dnQualifier', 'dnQualifier', '2.5.4.46'], [391, 'DC', 'domainComponent', '0.9.2342.19200300.100.1.25'], [458, 'UID', 'userId', '0.9.2342.19200300.100.1.1'],
  [509, 'generationQualifier', 'generationQualifier', '2.5.4.44'], [510, 'pseudonym', 'pseudonym', '2.5.4.65'], [660, 'street', 'streetAddress', '2.5.4.9'], [661, 'postalCode', 'postalCode', '2.5.4.17'], [860, 'businessCategory', 'businessCategory', '2.5.4.15'],
  [955, 'jurisdictionL', 'jurisdictionLocalityName', '1.3.6.1.4.1.311.60.2.1.1'], [956, 'jurisdictionST', 'jurisdictionStateOrProvinceName', '1.3.6.1.4.1.311.60.2.1.2'], [957, 'jurisdictionC', 'jurisdictionCountryName', '1.3.6.1.4.1.311.60.2.1.3'],
  [1089, 'organizationIdentifier', 'organizationIdentifier', '2.5.4.97'],
];
export class ASN1_OBJECT { oid: string; constructor(oid: string) { this.oid = oid; } get nid(): number { return OBJECTS.find((o) => o[3] === this.oid)?.[0] ?? 0; } }
export function OBJ_obj2nid(o: ASN1_OBJECT): number { return o.nid; }
export function OBJ_nid2sn(n: number): Ptr { const o = OBJECTS.find((x) => x[0] === n); return o ? cstr(o[1]) : null as any; }
export function OBJ_nid2ln(n: number): Ptr { const o = OBJECTS.find((x) => x[0] === n); return o ? cstr(o[2]) : null as any; }

/** A string or number of a certificate. raw is the whole element. */
export class ASN1_STRING {
  tag: number; bytes: Uint8Array; raw: Uint8Array;
  constructor(b: Uint8Array, d: Der) { this.tag = d.tag; this.bytes = b.subarray(d.from, d.to); this.raw = b.subarray(d.start, d.to); }
  /** null for something that is not text. */
  get text(): string | null {
    const b = this.bytes; switch (this.tag) {
      case 12: return new TextDecoder().decode(b); case 18: case 19: case 20: case 22: case 26: return textOf(b);
      case 28: { let s = ''; for (let i = 0; i + 3 < b.length; i += 4) s += String.fromCodePoint(Math.min(0x10ffff, ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0)); return s; }
      case 30: { let s = ''; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]); return s; }
    }
    return null;
  }
}
const pointerTo = (b: Uint8Array): Ptr => { const p = newBytes(b.length + 1); p.$m.u8.set(b, p.$o); p.$m.u8[p.$o + b.length] = 0; return p; };
export function ASN1_STRING_get0_data(s: ASN1_STRING): Ptr { return pointerTo(s.bytes); }
export function ASN1_STRING_length(s: ASN1_STRING): number { return s.bytes.length; }
const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');
/** Bytes of a value as RFC 2253 writes it, one character each. */
function printed(s: ASN1_STRING, flags: number, dump = false): string {
  const text = dump ? null : s.text; if (text === null) return `#${Array.from(s.raw, hex2).join('')}`; const chars = [...text]; let out = '';
  chars.forEach((c, i) => {
    if ((flags & 1) !== 0 && (',+"\\<>;'.includes(c) || (c === ' ' && (i === 0 || i === chars.length - 1)) || (c === '#' && i === 0))) { out += `\\${c}`; return; }
    for (const b of new TextEncoder().encode(c)) out += b > 127 ? ((flags & 4) !== 0 ? `\\${hex2(b)}` : String.fromCharCode(b)) : (b < 32 || b === 127) && (flags & 2) !== 0 ? `\\${hex2(b)}` : String.fromCharCode(b);
  });
  return out;
}
export function ASN1_STRING_print_ex(out: BIO, s: ASN1_STRING, flags: number): number { return out.put(printed(s, flags)); }
export function ASN1_INTEGER_to_BN(a: ASN1_STRING, _bn: any): bigint { let v = 0n; for (const x of a.bytes) v = (v << 8n) | BigInt(x); return a.bytes.length && a.bytes[0] > 127 ? v - (1n << BigInt(a.bytes.length * 8)) : v; }
export function BN_bn2dec(a: bigint): Ptr { return cstr(a.toString()); }
export function BN_free(_a: any): void {}
export function OPENSSL_free(_p: any): void {}

// ---------------------------------------------------------------- certificates

export class X509_NAME_ENTRY { object: ASN1_OBJECT; value: ASN1_STRING; set: number; constructor(object: ASN1_OBJECT, value: ASN1_STRING, set: number) { this.object = object; this.value = value; this.set = set; } }
export class X509_NAME {
  entries: X509_NAME_ENTRY[] = [];
  constructor(b: Uint8Array, d: Der) { inside(b, d).forEach((set, i) => { for (const e of inside(b, set)) { const [o, v] = inside(b, e); this.entries.push(new X509_NAME_ENTRY(new ASN1_OBJECT(oidText(b.subarray(o.from, o.to))), new ASN1_STRING(b, v), i)); } }); }
}
export class X509 {
  raw: Uint8Array; serial: ASN1_STRING; issuer: X509_NAME; subject: X509_NAME; digest: number; names: GENERAL_NAME[] | null = null;
  /** The file it came from, with the rest of its chain. */
  pem = '';
  constructor(b: Uint8Array) {
    this.raw = b; const [tbs, alg] = inside(b, der(b, 0)); const f = inside(b, tbs); let i = f[0].tag === 0xa0 ? 1 : 0;
    this.serial = new ASN1_STRING(b, f[i]); this.issuer = new X509_NAME(b, f[i + 2]); this.subject = new X509_NAME(b, f[i + 4]); const d = digestOf(b, alg); this.digest = d ? OBJECTS.find((o) => o[2] === d)![0] : 0;
    const ext = f.find((x) => x.tag === 0xa3); if (!ext) return;
    for (const e of inside(b, inside(b, ext)[0])) {
      const p = inside(b, e); if (oidText(b.subarray(p[0].from, p[0].to)) !== '2.5.29.17') continue; const v = p[p.length - 1]; this.names = [];
      for (const n of inside(b, der(b, v.from, v.to))) { const g = new GENERAL_NAME(); g.type = n.tag & 31; const s = new ASN1_STRING(b, n); if (g.type === 2) g.d.dNSName = s; else if (g.type === 7) g.d.iPAddress = s; this.names.push(g); }
    }
  }
  static fromPem(text: string): X509 | null { const b = pemBlock(text, 'CERTIFICATE|TRUSTED CERTIFICATE|X509 CERTIFICATE'); if (!b) return null; try { const c = new X509(b); c.pem = text; return c; } catch { return null; } }
}
export function X509_free(_c: any): void {}
export function X509_get_subject_name(c: X509): X509_NAME { return c.subject; }
export function X509_get_issuer_name(c: X509): X509_NAME { return c.issuer; }
export function X509_get_serialNumber(c: X509): ASN1_STRING { return c.serial; }
export function X509_get_signature_info(c: X509, digest: Arr<number>, _pk: any, _bits: any, _flags: any): number { digest[0] = c.digest; return 1; }
export class EVP_MD { name: string; constructor(name: string) { this.name = name; } }
export function EVP_sha256(): EVP_MD { return new EVP_MD('sha256'); }
export function EVP_get_digestbynid(nid: number): EVP_MD { const o = [4, 64, 672, 673, 674, 675].includes(nid) ? OBJECTS.find((x) => x[0] === nid) : undefined; return o ? new EVP_MD(o[2]) : null as any; }
export function X509_digest(c: X509, type: EVP_MD, out: any, len: Arr<number>): number { const d = host.tls!.digest(type.name, c.raw); if (out instanceof Ptr) out.$m.u8.set(d, out.$o); else for (let i = 0; i < d.length; i++) out[i] = d[i]; len[0] = d.length; return 1; }
export function X509_get_ext_d2i(c: X509, _nid: number, _crit: any, _idx: any): any { return c.names; }
export function sk_GENERAL_NAME_num(l: GENERAL_NAME[]): number { return l.length; }
export function sk_GENERAL_NAME_value(l: GENERAL_NAME[], i: number): GENERAL_NAME { return l[i]; }
export function GENERAL_NAME_free(_n: any): void {}
export function sk_GENERAL_NAME_pop_free(_l: any, _f: any): void {}
export function X509_NAME_entry_count(n: X509_NAME): number { return n.entries.length; }
export function X509_NAME_get_entry(n: X509_NAME, i: number): X509_NAME_ENTRY { return n.entries[i]; }
export function X509_NAME_get_index_by_NID(n: X509_NAME, nid: number, last: number): number { return n.entries.findIndex((e, i) => i > last && e.object.nid === nid); }
export function X509_NAME_get_text_by_NID(n: X509_NAME, nid: number, buf: Ptr, len: number): number { const i = X509_NAME_get_index_by_NID(n, nid, -1); if (i < 0) return -1; const b = n.entries[i].value.bytes; if (buf === null) return b.length; const k = Math.min(b.length, len - 1); buf.$m.u8.set(b.subarray(0, k), buf.$o); buf.$m.u8[buf.$o + k] = 0; return k; }
export function X509_NAME_ENTRY_get_object(e: X509_NAME_ENTRY): ASN1_OBJECT { return e.object; }
export function X509_NAME_ENTRY_get_data(e: X509_NAME_ENTRY): ASN1_STRING { return e.value; }
/** RFC 2253: last part first, commas between them, and a plus inside a part that has several values. */
export function X509_NAME_print_ex(out: BIO, n: X509_NAME, _indent: number, flags: number): number {
  let s = '', set = -1; for (const e of [...n.entries].reverse()) { if (set >= 0) s += e.set === set ? '+' : ','; set = e.set; const nid = e.object.nid; s += `${nid ? OBJECTS.find((o) => o[0] === nid)![1] : e.object.oid}=${printed(e.value, flags, nid === 0)}`; } return out.put(s);
}

// ---------------------------------------------------------------- streams

type Method = { name: string; read: any; write: any };
export class BIO {
  method: Method; data: any = null; retry = 0; bytes = '';
  constructor(method: Method) { this.method = method; }
  /** Add text whose characters are bytes. */
  put(s: string): number { this.bytes += s; return s.length; }
}
export type BIO_METHOD = Method;
const memory: Method = { name: 'memory', read: null, write: null };
export function BIO_s_mem(): Method { return memory; }
export function BIO_new(m: Method): BIO { return new BIO(m); }
export function BIO_new_mem_buf(buf: any, len: number): BIO { const b = new BIO(memory); b.put(cstring(buf).slice(0, len)); return b; }
export function BIO_free(_b: BIO): number { return 1; }
export function BIO_get_new_index(): number { return 128; }
export function BIO_meth_new(_type: number, name: Ptr): Method { return { name: cstring(name), read: null, write: null }; }
export function BIO_meth_free(_m: Method): void {}
export function BIO_meth_set_write(m: Method, f: any): number { m.write = f; return 1; }
export function BIO_meth_set_read(m: Method, f: any): number { m.read = f; return 1; }
export function BIO_meth_set_ctrl(_m: Method, _f: any): number { return 1; }
export function BIO_set_data(b: BIO, x: any): void { b.data = x; }
export function BIO_get_data(b: BIO): any { return b.data; }
export function BIO_set_init(_b: BIO, _n: number): void {}
export function BIO_clear_retry_flags(b: BIO): void { b.retry = 0; }
export function BIO_set_retry_read(b: BIO): void { b.retry = WANT_READ; }
export function BIO_set_retry_write(b: BIO): void { b.retry = WANT_WRITE; }
export function BIO_set_close(_b: BIO, _f: number): number { return 1; }
export function BIO_write(b: BIO, data: any, len: number): number { let s = ''; for (let i = 0; i < len; i++) s += String.fromCharCode(data instanceof Ptr ? data.$u8(i) : data[i] & 255); return b.put(s); }
export function BIO_printf(b: BIO, fmt: any, ...args: any[]): number { return b.put(format(fmt, new VaList(args))); }
export function BIO_get_mem_data(b: BIO, out: Arr<Ptr>): number { out[0] = cstr(b.bytes); return b.bytes.length; }
export function BIO_get_mem_ptr(b: BIO, out: Arr<BUF_MEM>): number { const m = new BUF_MEM(); m.length = b.bytes.length; m.data = cstr(b.bytes); out[0] = m; return 1; }

// ---------------------------------------------------------------- Diffie-Hellman

export class DH { pem: string; p: Uint8Array; g: bigint; constructor(pem: string, p: Uint8Array, g: bigint) { this.pem = pem; this.p = p; this.g = g; } }
function dhFrom(text: string): DH { const b = pemBlock(text, 'DH PARAMETERS'); if (!b) { noStartLine(); return null as any; } try { const [p, g] = inside(b, der(b, 0)); return new DH(text, b.subarray(p.from, p.to), ASN1_INTEGER_to_BN(new ASN1_STRING(b, g), null)); } catch { raise(0x0680009b, 'nested asn1 error'); return null as any; } }
export function PEM_read_bio_DHparams(b: BIO, _x: any, _cb: any, _u: any): DH { return dhFrom(b.bytes); }
export function PEM_read_DHparams(f: FILE, _x: any, _cb: any, _u: any): DH { let s = ''; const b = newBytes(8192); for (;;) { const n = fread(b, 1, 8192, f); if (n <= 0) break; s += textOf(b.$bytes(n)); } return dhFrom(s); }
export function DH_check(dh: DH, codes: Arr<number>): number {
  let v = 0n; for (const x of dh.p) v = (v << 8n) | BigInt(x); let c = 0; if (dh.g <= 1n || dh.g >= v - 1n) c |= 8; if (!host.tls!.isPrime(v)) c |= 1; else if (!host.tls!.isPrime((v - 1n) / 2n)) c |= 2; codes[0] = c; return 1;
}
export function DH_free(_d: any): void {}

// ---------------------------------------------------------------- contexts

/** Trusted certificates and revocation lists. */
export class X509_STORE { ca = ''; crl = ''; crlDir = ''; flags = 0; system = false; }
export class EVP_PKEY { pem: string; passphrase: string; constructor(pem: string, passphrase: string) { this.pem = pem; this.passphrase = passphrase; } }
/** What of a context another server process needs. */
interface Settings { cert: string; key: string; passphrase: string; store: X509_STORE; min: number; max: number; ciphers: string; suites: string; groups: string; options: number; dh: string }
export class SSL_CTX {
  cert: X509 | null = null; key: EVP_PKEY | null = null; store = new X509_STORE(); min = 0; max = 0; ciphers = ''; suites = ''; groups = ''; options = 0; dh = '';
  passwd: any = null; passwdData: any = null; hello: any = null; helloData: any = null; info: any = null; keylog: any = null; alpn = false;
  settings(): Settings { return { cert: this.cert?.pem ?? '', key: this.key?.pem ?? '', passphrase: this.key?.passphrase ?? '', store: { ...this.store }, min: this.min, max: this.max, ciphers: this.ciphers, suites: this.suites, groups: this.groups, options: this.options, dh: this.dh }; }
  static from(s: Settings): SSL_CTX { const c = new SSL_CTX(); c.cert = s.cert ? X509.fromPem(s.cert) : null; c.key = s.key ? new EVP_PKEY(s.key, s.passphrase) : null; Object.assign(c.store, s.store); c.min = s.min; c.max = s.max; c.ciphers = s.ciphers; c.suites = s.suites; c.groups = s.groups; c.options = s.options; c.dh = s.dh; return c; }
}
export type SSL_METHOD = null;
export function SSLv23_method(): any { return null; }
export function SSL_CTX_new(_m: any): SSL_CTX { if (!host.tls) { raise(0x0a0000a1, 'encryption is not available here'); return null as any; } return new SSL_CTX(); }
export function SSL_CTX_free(_c: any): void {}
export function SSL_CTX_set_default_passwd_cb(c: SSL_CTX, f: any): void { c.passwd = f; }
export function SSL_CTX_set_default_passwd_cb_userdata(c: SSL_CTX, x: any): void { c.passwdData = x; }
export function SSL_CTX_use_certificate_chain_file(c: SSL_CTX, file: Ptr): number {
  const text = readText(file); if (text === null) return 0; const cert = X509.fromPem(text); if (!raised(host.tls!.check({ cert: text }))) return 0; if (!cert) return noStartLine(); c.cert = cert; return 1;
}
/** Read a key; the callback gives the passphrase of an encrypted one. */
function readKey(c: SSL_CTX, file: Ptr, type: number): EVP_PKEY | null {
  const b = readFile(file); if (b === null) return null; let pem = textOf(b);
  if (type === 2) {
    // the kind of a key without PEM header shows in its first elements
    try { const f = inside(b, der(b, 0)); pem = toPem(f[0].tag === 0x30 ? 'ENCRYPTED PRIVATE KEY' : f[1].tag === 0x30 ? 'PRIVATE KEY' : f[1].tag === 4 ? 'EC PRIVATE KEY' : f.length > 6 ? 'RSA PRIVATE KEY' : 'DSA PRIVATE KEY', b); } catch { raise(0x068000a8, 'wrong tag'); return null; }
  } else if (!/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(pem)) { noStartLine(); return null; }
  let pass = ''; if (/-----BEGIN ENCRYPTED |^Proc-Type:.*ENCRYPTED/m.test(pem)) { if (c.passwd) { const p = newBytes(1024); const n = c.passwd(p, 1024, 0, c.passwdData); pass = n > 0 ? cstring(p).slice(0, n) : ''; } if (pass === '') { raise(0x04800068, 'bad password read'); return null; } }
  return raised(host.tls!.check({ key: pem, passphrase: pass || undefined })) ? new EVP_PKEY(pem, pass) : null;
}
export function SSL_CTX_use_PrivateKey_file(c: SSL_CTX, file: Ptr, type: number): number { const k = readKey(c, file, type); if (!k) return 0; c.key = k; return 1; }
const belong = (cert: X509 | null, key: EVP_PKEY | null): number => { if (!cert) return raise(0x0a0000b1, 'no certificate assigned'); if (!key) return raise(0x0a0000be, 'no private key assigned'); return raised(host.tls!.check({ cert: cert.pem, key: key.pem, passphrase: key.passphrase || undefined })); };
export function SSL_CTX_check_private_key(c: SSL_CTX): number { return belong(c.cert, c.key); }
const nothingFound = (): 0 => raise(0x05800088, 'no certificate or crl found');
export function SSL_CTX_load_verify_locations(c: SSL_CTX, file: Ptr, _dir: Ptr): number { const text = readText(file); if (text === null) return 0; if (!X509.fromPem(text)) return nothingFound(); c.store.ca += `${text}\n`; return 1; }
export function SSL_CTX_set_default_verify_paths(c: SSL_CTX): number { c.store.system = true; return 1; }
export function SSL_load_client_CA_file(file: Ptr): any { const text = readText(file); return text === null || !X509.fromPem(text) ? null : [text]; }
export function SSL_CTX_set_client_CA_list(_c: SSL_CTX, _l: any): void {}
export function SSL_CTX_get_client_CA_list(c: SSL_CTX): any { return [c.store.ca]; }
export function SSL_dup_CA_list(l: any): any { return l; }
export function SSL_set_client_CA_list(_s: SSL, _l: any): void {}
export function SSL_CTX_get_cert_store(c: SSL_CTX): X509_STORE { return c.store; }
export function SSL_CTX_set1_cert_store(c: SSL_CTX, s: X509_STORE): void { c.store = s; }
export function X509_STORE_load_locations(s: X509_STORE, file: Ptr, dir: Ptr): number { if (file) { const text = readText(file); if (text === null) return 0; if (!/-----BEGIN X509 CRL-----/.test(text)) return nothingFound(); s.crl += `${text}\n`; } if (dir) s.crlDir = pathOf(dir); return 1; }
export function X509_STORE_set_flags(s: X509_STORE, flags: number): number { s.flags |= flags; return 1; }
/** The lists of a folder are in files named after a hash of their issuer. */
function crlsOf(s: X509_STORE): string[] { let out = s.crl; if (s.crlDir) { const list = host.fs.readdir(s.crlDir); if (Array.isArray(list)) for (const e of list) if (/^[0-9a-f]{8}\.r\d+$/i.test(e.name)) out += `${readText(utf8(`${s.crlDir}/${e.name}`)) ?? ''}\n`; } return out.match(/-----BEGIN X509 CRL-----[\s\S]*?-----END X509 CRL-----/g) ?? []; }
export function SSL_CTX_set_mode(_c: SSL_CTX, _m: number): void {}
export function SSL_CTX_set_min_proto_version(c: SSL_CTX, v: number): number { c.min = v; return 1; }
export function SSL_CTX_set_max_proto_version(c: SSL_CTX, v: number): number { c.max = v; return 1; }
export function SSL_CTX_set_num_tickets(_c: SSL_CTX, _n: number): number { return 1; }
export function SSL_CTX_set_options(c: SSL_CTX, o: number): void { c.options |= o; }
export function SSL_CTX_set_session_cache_mode(_c: SSL_CTX, _m: number): void {}
export function SSL_CTX_set_tmp_dh(c: SSL_CTX, dh: DH): number { if (!raised(host.tls!.check({ dhparam: dh.pem }))) return 0; c.dh = dh.pem; return 1; }
export function SSL_CTX_set1_groups_list(c: SSL_CTX, list: Ptr): number { const s = cstring(list); if (!raised(host.tls!.check({ ecdhCurve: s }))) return 0; c.groups = s; return 1; }
export function SSL_CTX_set_cipher_list(c: SSL_CTX, list: Ptr): number { const s = cstring(list); if (!raised(host.tls!.check({ ciphers: s, maxVersion: 'TLSv1.2' }))) return 0; c.ciphers = s; return 1; }
const SUITES = 'TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256:TLS_AES_128_GCM_SHA256';
export function SSL_CTX_set_ciphersuites(c: SSL_CTX, list: Ptr): number { const s = cstring(list); if (s.split(':').some((x) => !/^TLS_/.test(x))) return raise(0x0a0000b9, 'no cipher match'); if (!raised(host.tls!.check({ ciphers: s }))) return 0; c.suites = s; return 1; }
export function SSL_CTX_set_info_callback(c: SSL_CTX, f: any): void { c.info = f; }
export function SSL_CTX_set_alpn_select_cb(c: SSL_CTX, _f: any, _x: any): void { c.alpn = true; }
export function SSL_CTX_set_client_hello_cb(c: SSL_CTX, f: any, x: any): void { c.hello = f; c.helloData = x; }
export function SSL_CTX_set_keylog_callback(c: SSL_CTX, f: any): void { c.keylog = f; }
export function SSL_CTX_get0_certificate(c: SSL_CTX): X509 { return c.cert as any; }
export function SSL_CTX_get0_privatekey(c: SSL_CTX): EVP_PKEY { return c.key as any; }
export function SSL_CTX_get0_chain_certs(_c: SSL_CTX, out: Arr<any>): number { out[0] = null; return 1; }

// ---------------------------------------------------------------- connections

export class SSL {
  ctx: SSL_CTX; cert: X509 | null; key: EVP_PKEY | null; bio: BIO = null as any; extra: any[] = []; verify = 0; verifyCall: any = null; options: number; name = ''; protocols: string[] = [];
  err = NONE; /** What the client has sent so far. */ early = new Uint8Array(0); extensions: Map<number, Uint8Array> | null = null; answer: (() => TlsReport | null) | null = null; report: TlsReport | null = null; peer: X509 | null = null;
  constructor(ctx: SSL_CTX) { this.ctx = ctx; this.cert = ctx.cert; this.key = ctx.key; this.options = ctx.options; }
  fail(err: number): -1 { this.err = err; return -1; }
}
export function SSL_new(c: SSL_CTX): SSL { return new SSL(c); }
export function SSL_free(_s: any): void {}
export function SSL_set_bio(s: SSL, r: BIO, _w: BIO): void { s.bio = r; }
export function SSL_set_ex_data(s: SSL, i: number, x: any): number { s.extra[i] = x; return 1; }
export function SSL_get_ex_data(s: SSL, i: number): any { return s.extra[i] ?? null; }
export function SSL_get_ex_data_X509_STORE_CTX_idx(): number { return 0; }
export function SSL_set_verify(s: SSL, mode: number, f: any): void { s.verify = mode; s.verifyCall = f; }
export function SSL_use_cert_and_key(s: SSL, cert: X509, key: EVP_PKEY, _chain: any, _override: number): number { s.cert = cert; s.key = key; return 1; }
export function SSL_use_PrivateKey_file(s: SSL, file: Ptr, type: number): number { const k = readKey(s.ctx, file, type); if (!k) return 0; s.key = k; return 1; }
export function SSL_check_private_key(s: SSL): number { return belong(s.cert, s.key); }
export function SSL_get_SSL_CTX(s: SSL): SSL_CTX { return s.ctx; }
export function SSL_set_tlsext_host_name(s: SSL, name: Ptr): number { s.name = cstring(name); return 1; }
export function SSL_set_alpn_protos(s: SSL, list: any, len: number): number { const b = Array.from({ length: len }, (_, i) => (list instanceof Ptr ? list.$u8(i) : list[i])); s.protocols = []; for (let i = 0; i < len; i += b[i] + 1) s.protocols.push(String.fromCharCode(...b.slice(i + 1, i + 1 + b[i]))); return 0; }
export function SSL_set_options(s: SSL, o: number): void { s.options |= o; }
export function SSL_clear_options(s: SSL, o: number): void { s.options &= ~o; }

/** Extensions of a client's first message, undefined while part of it is missing, null if it is something else. */
function helloIn(b: Uint8Array): Map<number, Uint8Array> | null | undefined {
  // the message can be split over records
  let msg = new Uint8Array(0); for (let at = 0; ; ) { if (msg.length >= 4 && msg.length >= 4 + ((msg[1] << 16) | (msg[2] << 8) | msg[3])) break; if (at < b.length && b[at] !== 22) return null; if (at + 5 > b.length) return undefined; const n = (b[at + 3] << 8) | b[at + 4]; if (b[at + 1] !== 3 || n === 0 || n > 18432) return null; if (at + 5 + n > b.length) return undefined; const m = new Uint8Array(msg.length + n); m.set(msg); m.set(b.subarray(at + 5, at + 5 + n), msg.length); msg = m; at += 5 + n; if (msg[0] !== 1) return null; }
  const end = 4 + ((msg[1] << 16) | (msg[2] << 8) | msg[3]), two = (i: number) => (msg[i] << 8) | msg[i + 1]; const out = new Map<number, Uint8Array>();
  let at = 38; at += 1 + msg[at]; at += 2 + two(at); at += 1 + msg[at]; if (at + 2 > end) return out; const stop = Math.min(end, at + 2 + two(at)); at += 2; while (at + 4 <= stop) { const n = two(at + 2); if (at + 4 + n > stop) return null; out.set(two(at), msg.slice(at + 4, at + 4 + n)); at += 4 + n; } return out;
}
export function SSL_client_hello_get0_ext(s: SSL, type: number, out: Arr<Ptr>, len: Arr<number>): number { const e = s.extensions?.get(type); if (!e) return 0; out[0] = pointerTo(e); len[0] = e.length; return 1; }

const VERSIONS: Record<number, string> = { 0x301: 'TLSv1', 0x302: 'TLSv1.1', 0x303: 'TLSv1.2', 0x304: 'TLSv1.3' };
/** Hand the connection over for the handshake. */
function begin(s: SSL, server: boolean): number {
  const c = s.ctx, crl = c.store.flags ? crlsOf(c.store) : []; const list = [c.ciphers, c.suites || SUITES].filter((x) => x).join(':');
  const options: TlsOptions = {
    cert: s.cert?.pem || undefined, key: s.key?.pem || undefined, passphrase: s.key?.passphrase || undefined, ca: c.store.ca || undefined, crl: crl.length ? crl : undefined, minVersion: VERSIONS[c.min] ?? 'TLSv1', maxVersion: VERSIONS[c.max] ?? 'TLSv1.3',
    ciphers: c.ciphers ? list : undefined, ecdhCurve: c.groups || undefined, dhparam: c.dh || undefined, secureOptions: s.options,
  };
  const request: TlsRequest = { server, options, verify: s.verify !== 0, noCrl: c.store.flags !== 0 && !crl.length, name: s.name, protocols: server ? (c.alpn ? ['postgresql'] : []) : s.protocols, keylog: c.keylog !== null, system: c.store.system };
  s.answer = startTls(s.bio.data.sock, request, s.early); return s.answer ? 1 : 0;
}
const VERIFY_FAILED = 0x0a000086;
/** The result of the handshake, if it is over. */
function finish(s: SSL): number {
  const r = s.answer!(); if (r === null) return s.fail(WANT_READ); s.report = r;
  if (r.keylog && s.ctx.keylog) for (const line of r.keylog) s.ctx.keylog(s, cstr(line));
  if (r.error) { if (r.error.code === 0) { set_errno(0); return s.fail(SYSCALL); } raise(r.error.code, r.error.reason); return s.fail(SSL_FAILED); }
  if (r.peer) try { s.peer = new X509(fromBase64(r.peer)); } catch { raise(VERIFY_FAILED, 'certificate verify failed'); return s.fail(SSL_FAILED); }
  if (s.verify !== 0 && s.peer && r.verify) { if (s.verifyCall) { const c = new X509_STORE_CTX(s, r.verify.code, r.verify.depth); try { c.cert = new X509(fromBase64(r.verify.cert)); } catch { c.cert = s.peer; } s.verifyCall(0, c); } raise(VERIFY_FAILED, 'certificate verify failed'); return s.fail(SSL_FAILED); }
  s.err = NONE; return 1;
}
export function SSL_accept(s: SSL): number {
  if (s.answer === null) {
    let e = helloIn(s.early);
    while (e === undefined) {
      const b = newBytes(16384); const n = s.bio.method.read(s.bio, b, 16384); if (n <= 0) { if (n === 0) set_errno(0); return s.fail(n < 0 && s.bio.retry ? s.bio.retry : SYSCALL); }
      const all = new Uint8Array(s.early.length + n); all.set(s.early); all.set(b.$bytes(n), s.early.length); s.early = all; e = helloIn(all);
    }
    s.extensions = e;
    if (e && s.ctx.hello) { const alert = [80]; if (s.ctx.hello(s, alert, s.ctx.helloData) !== 1) { /* a missing extension has no number of its own before TLS 1.3 */ s.bio.method.write(s.bio, pointerTo(new Uint8Array([21, 3, 1, 0, 2, 2, alert[0] === 109 ? 40 : alert[0]])), 7); raise(0x0a0000ea, 'callback failed'); return s.fail(SSL_FAILED); } }
    if (!begin(s, true)) { set_errno(ERRNO.EBADF); return s.fail(SYSCALL); }
  }
  return finish(s);
}
export function SSL_connect(s: SSL): number { if (s.answer === null && !begin(s, false)) { set_errno(ERRNO.EBADF); return s.fail(SYSCALL); } return finish(s); }
/** Once the handshake is done, the socket carries plain text on this side. */
export function SSL_read(s: SSL, buf: any, n: number): number { const r = s.bio.method.read(s.bio, buf, n); if (r > 0) { s.err = NONE; return r; } if (r === 0) { s.err = ZERO_RETURN; return 0; } return s.fail(s.bio.retry || SYSCALL); }
export function SSL_write(s: SSL, buf: any, n: number): number { const r = s.bio.method.write(s.bio, buf, n); if (r > 0) { s.err = NONE; return r; } return s.fail(s.bio.retry || SYSCALL); }
export function SSL_pending(_s: SSL): number { return 0; }
export function SSL_get_read_ahead(_s: SSL): number { return 0; }
export function SSL_shutdown(_s: SSL): number { return 1; }
export function SSL_get_error(s: SSL, r: number): number { return r > 0 ? NONE : s.err; }
export function SSL_state_string_long(_s: SSL): Ptr { return cstr('SSL negotiation'); }
export function SSL_select_next_proto(_out: any, _outlen: any, _a: any, _an: number, _b: any, _bn: number): number { return 1; }
export function SSL_get0_alpn_selected(s: SSL, out: Arr<Ptr>, len: Arr<number>): void { const p = s.report?.protocol; out[0] = p ? cstr(p) : null as any; len[0] = p?.length ?? 0; }
export function SSL_get_peer_certificate(s: SSL): X509 { return s.peer as any; }
export function SSL_get_certificate(s: SSL): X509 { return s.cert as any; }
export function SSL_get_version(s: SSL): Ptr { return cstr(s.report?.version ?? 'unknown'); }
export function SSL_get_cipher(s: SSL): Ptr { return cstr(s.report?.cipher ?? '(NONE)'); }
export function SSL_get_cipher_bits(s: SSL, bits: Arr<number>): number { const c = s.report?.cipher ?? ''; const n = /256|CHACHA20/.test(c.replace(/SHA256$/, '')) ? 256 : /DES-CBC3/.test(c) ? 168 : /NULL/.test(c) ? 0 : 128; bits[0] = n; return n; }
export function SSL_get_current_compression(_s: SSL): any { return null; }

/** Error of a certificate check, for the function that reports it. */
export class X509_STORE_CTX { ssl: SSL; error: number; depth: number; cert: X509 | null = null; constructor(ssl: SSL, code: string, depth: number) { this.ssl = ssl; this.error = VERIFY[code]?.[0] ?? 1; this.depth = depth; } }
export function X509_STORE_CTX_get_error(c: X509_STORE_CTX): number { return c.error; }
export function X509_STORE_CTX_get_error_depth(c: X509_STORE_CTX): number { return c.depth; }
export function X509_STORE_CTX_get_current_cert(c: X509_STORE_CTX): X509 { return c.cert as any; }
export function X509_STORE_CTX_get_ex_data(c: X509_STORE_CTX, _i: number): any { return c.ssl; }
const VERIFY: Record<string, [number, string]> = {
  UNSPECIFIED: [1, 'unspecified certificate verification error'], UNABLE_TO_GET_ISSUER_CERT: [2, 'unable to get issuer certificate'], UNABLE_TO_GET_CRL: [3, 'unable to get certificate CRL'], UNABLE_TO_DECRYPT_CERT_SIGNATURE: [4, "unable to decrypt certificate's signature"], UNABLE_TO_DECRYPT_CRL_SIGNATURE: [5, "unable to decrypt CRL's signature"],
  UNABLE_TO_DECODE_ISSUER_PUBLIC_KEY: [6, 'unable to decode issuer public key'], CERT_SIGNATURE_FAILURE: [7, 'certificate signature failure'], CRL_SIGNATURE_FAILURE: [8, 'CRL signature failure'], CERT_NOT_YET_VALID: [9, 'certificate is not yet valid'], CERT_HAS_EXPIRED: [10, 'certificate has expired'],
  CRL_NOT_YET_VALID: [11, 'CRL is not yet valid'], CRL_HAS_EXPIRED: [12, 'CRL has expired'], ERROR_IN_CERT_NOT_BEFORE_FIELD: [13, "format error in certificate's notBefore field"], ERROR_IN_CERT_NOT_AFTER_FIELD: [14, "format error in certificate's notAfter field"], ERROR_IN_CRL_LAST_UPDATE_FIELD: [15, "format error in CRL's lastUpdate field"],
  ERROR_IN_CRL_NEXT_UPDATE_FIELD: [16, "format error in CRL's nextUpdate field"], OUT_OF_MEM: [17, 'out of memory'], DEPTH_ZERO_SELF_SIGNED_CERT: [18, 'self-signed certificate'], SELF_SIGNED_CERT_IN_CHAIN: [19, 'self-signed certificate in certificate chain'], UNABLE_TO_GET_ISSUER_CERT_LOCALLY: [20, 'unable to get local issuer certificate'],
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: [21, 'unable to verify the first certificate'], CERT_CHAIN_TOO_LONG: [22, 'certificate chain too long'], CERT_REVOKED: [23, 'certificate revoked'], PATH_LENGTH_EXCEEDED: [25, 'path length constraint exceeded'], INVALID_PURPOSE: [26, 'unsuitable certificate purpose'], CERT_UNTRUSTED: [27, 'certificate not trusted'],
  CERT_REJECTED: [28, 'certificate rejected'], INVALID_CA: [79, 'invalid CA certificate'],
};
export function X509_verify_cert_error_string(n: number): Ptr { return cstr(Object.values(VERIFY).find((x) => x[0] === n)?.[1] ?? (n === 0 ? 'ok' : 'unknown certificate verification error')); }
export function SSL_get_verify_result(s: SSL): number { return s.report?.verify ? VERIFY[s.report.verify.code]?.[0] ?? 1 : 0; }

// ---------------------------------------------------------------- handing over

/** The configuration that the postmaster has loaded, for a new server process. */
export interface TlsParcel { ctx: Settings; sni: boolean; hosts: { kind: number; ctx: Settings | null; file: string; line: number; ca: string; names: string[] }[] }
let parcel: TlsParcel | null = null;
export function takeParcel(): TlsParcel | null { const p = parcel; parcel = null; return p; }
export function setParcel(p: TlsParcel | null): void { parcel = p; }
const text = (p: Ptr | null): string => (p === null ? '' : fromUtf8(p));
export function ssl_send_context(c: SSL_CTX, sni: boolean): void { parcel = { ctx: c.settings(), sni, hosts: [] }; }
export function ssl_send_host(kind: number, c: SSL_CTX, file: Ptr, line: number, ca: Ptr): void { parcel!.hosts.push({ kind, ctx: c ? c.settings() : null, file: text(file), line, ca: text(ca), names: [] }); }
export function ssl_send_name(name: Ptr): void { parcel!.hosts.at(-1)!.names.push(text(name)); }
let names: string[] = [];
export function ssl_receive_context(sni: Arr<boolean>): SSL_CTX { if (!parcel || !host.tls) return null as any; sni[0] = parcel.sni; return SSL_CTX.from(parcel.ctx); }
export function ssl_receive_host(kind: Arr<number>, c: Arr<SSL_CTX>, file: Arr<Ptr>, line: Arr<number>, ca: Arr<Ptr>): boolean { const h = parcel!.hosts.shift(); if (!h) { parcel = null; return false; } kind[0] = h.kind; c[0] = h.ctx ? SSL_CTX.from(h.ctx) : null as any; file[0] = utf8(h.file); line[0] = h.line; ca[0] = utf8(h.ca); names = h.names; return true; }
export function ssl_receive_name(): Ptr { const n = names.shift(); return n === undefined ? null as any : utf8(n); }
