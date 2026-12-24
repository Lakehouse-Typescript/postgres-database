// Encryption of connections with what Node.js has built in.
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import tls from 'node:tls';
import { der, digestOf, inside, oidText, pemBlock, PSS } from '../runtime/der.ts';
import type { Tls, TlsError, TlsOptions, TlsReport, TlsRequest } from '../runtime/host.ts';

const options = ({ crl: _, ...o }: TlsOptions): tls.SecureContextOptions => o as tls.SecureContextOptions;
function errorOf(e: any): TlsError {
  const m = /error:([0-9A-F]{8}):/i.exec(String(e?.message)); if (m) return { code: parseInt(m[1], 16), reason: e.reason ?? String(e.message).split(':').pop()! };
  return { code: 0, reason: String(e?.message ?? e) };
}
export const nodeTls: Tls = {
  check(o) { try { tls.createSecureContext(options(o)); return null; } catch (e) { return errorOf(e); } },
  digest: (name, bytes) => new Uint8Array(crypto.createHash(name).update(bytes).digest()),
  isPrime: (n) => crypto.checkPrimeSync(n),
};

/** The certificates that OpenSSL programs on this machine trust. */
function systemRoots(env: NodeJS.ProcessEnv): string[] | undefined {
  if (env.SSL_CERT_FILE) try { return [fs.readFileSync(env.SSL_CERT_FILE, 'utf8')]; } catch { return []; }
  for (const f of ['/etc/ssl/certs/ca-certificates.crt', '/etc/pki/tls/certs/ca-bundle.crt', '/etc/ssl/ca-bundle.pem', '/etc/ssl/cert.pem']) try { return [fs.readFileSync(f, 'utf8')]; } catch { /* the next one */ }
  return undefined;
}

interface Problem { code: string; depth: number; cert: string }
interface RevocationList { issuer: string; from: number; until: number; serials: Set<string>; signedBy(key: crypto.KeyObject): boolean }
const hex = (b: Uint8Array): string => Buffer.from(b).toString('hex');
const time = (b: Uint8Array): number => { let t = Buffer.from(b).toString('latin1'); if (t.length === 13) t = (Number(t.slice(0, 2)) < 50 ? '20' : '19') + t; const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)Z$/.exec(t); return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])) : NaN; };
function readList(pem: string): RevocationList {
  const b = pemBlock(pem, 'X509 CRL')!; const [list, algorithm, signature] = inside(b, der(b, 0)); const f = inside(b, list); let i = f[0].tag === 2 ? 2 : 1; const issuer = hex(b.subarray(f[i].start, f[i].to)); i++; const from = time(b.subarray(f[i].from, f[i].to)); i++;
  let until = Infinity; if (f[i] && (f[i].tag === 23 || f[i].tag === 24)) { until = time(b.subarray(f[i].from, f[i].to)); i++; }
  const serials = new Set<string>(); if (f[i]?.tag === 0x30) for (const e of inside(b, f[i])) { const n = inside(b, e)[0]; serials.add(hex(b.subarray(n.from, n.to))); } 
  const signedBy = (key: crypto.KeyObject) => { const pss = oidText(b.subarray(algorithm.from + 2, algorithm.from + 2 + b[algorithm.from + 1])) === PSS; return crypto.verify(digestOf(b, algorithm), b.subarray(list.start, list.to), pss ? { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_AUTO } : key, b.subarray(signature.from + 1, signature.to)); };
  return { issuer, from, until, serials, signedBy };
}
/** Serial number and issuer as they stand in the certificate. */
function idOf(c: crypto.X509Certificate): { serial: string; issuer: string } { const b = c.raw, f = inside(b, inside(b, der(b, 0))[0]); const i = f[0].tag === 0xa0 ? 1 : 0; return { serial: hex(b.subarray(f[i].from, f[i].to)), issuer: hex(b.subarray(f[i + 2].start, f[i + 2].to)) }; }

/** The first thing that is wrong with a certificate, in the order in which OpenSSL looks. Node.js tells the last one, without its place in the chain; '' if it found nothing.
    Revocation is checked only here: a list with a wrong signature makes Node.js drop the connection. */
function problemOf(peer: crypto.X509Certificate, r: TlsRequest, roots: string[], last: string): Problem | null {
  const chain = [peer]; const problem = (code: string, depth: number): Problem => ({ code, depth, cert: chain[depth].raw.toString('base64') });
  try {
    const trusted = roots.flatMap((t) => t.match(/-----BEGIN (?:TRUSTED |X509 )?CERTIFICATE-----[\s\S]*?-----END [A-Z0-9 ]*CERTIFICATE-----/g) ?? []).map((t) => new crypto.X509Certificate(t)); const sent: crypto.X509Certificate[] = []; for (let c = peer.issuerCertificate; c && sent.length < 100; c = c.issuerCertificate) { if (sent.some((x) => x.raw.equals(c!.raw))) break; sent.push(c); }
    const own = (c: crypto.X509Certificate) => c.checkIssued(c); let known = false;
    for (;;) {
      const c = chain.at(-1)!, end = chain.length - 1; if (own(c) && (known || trusted.some((x) => x.raw.equals(c.raw)))) break;
      const t = trusted.find((x) => c.checkIssued(x)); if (t) { known = true; chain.push(t); continue; }
      if (known) return problem('UNABLE_TO_GET_ISSUER_CERT', end); if (own(c)) return problem(end === 0 ? 'DEPTH_ZERO_SELF_SIGNED_CERT' : 'SELF_SIGNED_CERT_IN_CHAIN', end);
      const s = sent.find((x) => c.checkIssued(x)); if (!s) return problem('UNABLE_TO_GET_ISSUER_CERT_LOCALLY', end); chain.push(s);
    }
    for (let i = 1; i < chain.length; i++) if (!chain[i].ca) return problem('INVALID_CA', i);
    const uses = peer.keyUsage as string[] | undefined; if (uses?.length && !uses.includes(r.server ? '1.3.6.1.5.5.7.3.2' : '1.3.6.1.5.5.7.3.1') && !uses.includes('2.5.29.37.0')) return problem('INVALID_PURPOSE', 0);
    const now = Date.now();
    if (r.noCrl || r.options.crl) { const lists = (r.options.crl ?? []).map(readList); for (let i = 0; i < chain.length; i++) { const id = idOf(chain[i]); const l = lists.find((x) => x.issuer === id.issuer); if (!l) return problem('UNABLE_TO_GET_CRL', i); if (!l.signedBy(chain[Math.min(i + 1, chain.length - 1)].publicKey)) return problem('CRL_SIGNATURE_FAILURE', i); if (l.from > now) return problem('CRL_NOT_YET_VALID', i); if (l.until < now) return problem('CRL_HAS_EXPIRED', i); if (l.serials.has(id.serial)) return problem('CERT_REVOKED', i); } }
    for (let i = chain.length - 1; i >= 0; i--) { if (!chain[i].verify(chain[Math.min(i + 1, chain.length - 1)].publicKey)) return problem('CERT_SIGNATURE_FAILURE', i); if (Date.parse(chain[i].validFrom) > now) return problem('CERT_NOT_YET_VALID', i); if (Date.parse(chain[i].validTo) < now) return problem('CERT_HAS_EXPIRED', i); }
  } catch { return problem(last || 'UNSPECIFIED', 0); }
  return last ? problem(last, 0) : null;
}

const ALERTS: [RegExp, number][] = [[/ISSUER|SELF_SIGNED|LEAF|INVALID_CA|LENGTH|TOO_LONG|GET_CRL/, 48], [/EXPIRED/, 45], [/REVOKED/, 44], [/SIGNATURE_FAILURE/, 51], [/PURPOSE/, 43]];
/** Tell the other side what is wrong with its certificate. Node.js has no way to do this, so here is the first record of a TLS 1.3 session, made with the session's key. */
function sendAlert(raw: net.Socket, cipher: string, secret: Buffer, code: string): void {
  const hash = cipher.endsWith('384') ? 'sha384' : 'sha256', name = cipher.includes('CHACHA20') ? 'chacha20-poly1305' : cipher.includes('256_GCM') ? 'aes-256-gcm' : 'aes-128-gcm';
  const derive = (label: string, n: number) => { const l = Buffer.from(`tls13 ${label}`); return crypto.createHmac(hash, secret).update(Buffer.concat([Buffer.from([0, n, l.length]), l, Buffer.from([0, 1])])).digest().subarray(0, n); };
  const head = Buffer.from([23, 3, 3, 0, 19]); const c = crypto.createCipheriv(name as 'aes-256-gcm', derive('key', name === 'aes-128-gcm' ? 16 : 32), derive('iv', 12), { authTagLength: 16 }); c.setAAD(head, { plaintextLength: 3 });
  const body = Buffer.concat([c.update(Buffer.from([2, ALERTS.find(([re]) => re.test(code))?.[1] ?? 42, 21])), c.final()]); raw.write(Buffer.concat([head, body, c.getAuthTag()]));
}

/** Do the handshake on a socket and report how it went. The new socket takes the place of the old one, except after an alert, when only the end is left. */
export function handshake(raw: net.Socket, r: TlsRequest, done: (report: TlsReport, sock: tls.TLSSocket | null) => void): void {
  let over = false, secret: Buffer | null = null; const roots = r.system ? systemRoots(process.env) ?? [...tls.rootCertificates] : r.options.ca ? [r.options.ca] : []; const keylog: string[] = [];
  const note = (line: Buffer) => { const t = line.toString('latin1').trimEnd(); keylog.push(t); const m = (r.server ? /^SERVER_TRAFFIC_SECRET_0 \w+ (\w+)/ : /^CLIENT_TRAFFIC_SECRET_0 \w+ (\w+)/).exec(t); if (m) secret = Buffer.from(m[1], 'hex'); }; const end = (report: TlsReport, sock: tls.TLSSocket | null) => { if (over) return; over = true; if (r.keylog) report.keylog = keylog; done(report, sock); };
  const bad = (e: any) => end({ error: e && !['ECONNRESET', 'EPIPE'].includes(e.code) ? errorOf(e) : { code: 0, reason: 'end of file' } }, null);
  const secured = (t: tls.TLSSocket) => {
    const peer = t.getPeerX509Certificate(); const report: TlsReport = { version: t.getProtocol() ?? undefined, cipher: t.getCipher()?.name, protocol: t.alpnProtocol || undefined, peer: peer?.raw.toString('base64') };
    if (peer && r.verify) { const code = t.authorized ? '' : String(t.authorizationError ?? 'UNSPECIFIED'); const wrong = code || r.noCrl || r.options.crl ? problemOf(peer, r, roots, code) : null; if (wrong) { report.verify = wrong; if (secret && !raw.destroyed) { sendAlert(raw, t.getCipher().standardName ?? t.getCipher().name, secret, wrong.code); t.off('error', bad); t.on('error', () => {}); end(report, null); return; } } }
    t.off('error', bad); end(report, t);
  };
  raw.on('error', bad); raw.once('close', () => bad(null));
  try {
    if (r.server) {
      const s = tls.createServer({ ...options(r.options), requestCert: r.verify, rejectUnauthorized: false, ALPNProtocols: r.protocols.length ? r.protocols : undefined, handshakeTimeout: 2 ** 31 - 1 });
      if (r.verify) s.on('keylog', note); s.on('secureConnection', secured); s.on('tlsClientError', bad); s.emit('connection', raw);
    } else {
      const t = tls.connect({ ...options(r.options), ca: r.system || r.options.ca ? roots : undefined, socket: raw, servername: r.name || undefined, ALPNProtocols: r.protocols, rejectUnauthorized: false, checkServerIdentity: () => undefined });
      if (r.keylog || r.verify) t.on('keylog', note); t.on('error', bad); t.once('close', () => bad(null)); t.once('secureConnect', () => secured(t));
    }
  } catch (e) { bad(e); }
}
