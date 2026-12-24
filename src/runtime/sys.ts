// Time, environment, users, randomness, names of hosts, and modules.
import { Ptr, utf8, fromUtf8, cstring, bytesOf, copyAs, memcpy, newBytes, type Arr } from './c.ts';
import { host, ERRNO } from './host.ts';
import { strlcpy, strlen } from './libc.ts';
import { putAddress, addressText, ask, modules, moduleAt, pathOf, parseIp6 } from './io.ts';
import { pg_strerror } from './printf.ts';
import { max_stack_depth_bytes } from '../backend/utils/misc/stack_depth.ts';
import { addrinfo, passwd, group, sockaddr, type rusage, type rlimit, type timespec, type timeval, type tm_ } from '../include/system.ts';
import { instr_time } from '../include/portability/instr_time.ts';

// ---------------------------------------------------------------- time

let base = performance.timeOrigin;
/** Milliseconds since 1970 with a fraction. */
export function wallClock(): number { const now = base + performance.now(), coarse = Date.now(); if (Math.abs(now - coarse) > 50) { base = coarse - performance.now(); return coarse; } return now; }
export function time(out: Arr<number>): number { const t = Math.floor(wallClock() / 1000); if (out) out[0] = t; return t; }
export function localtime_r(t: Arr<number>, tm: tm_): tm_ { const d = new Date(t[0] * 1000); tm.tm_year = d.getFullYear() - 1900; tm.tm_mon = d.getMonth(); tm.tm_mday = d.getDate(); tm.tm_hour = d.getHours(); tm.tm_min = d.getMinutes(); tm.tm_sec = d.getSeconds(); tm.tm_wday = d.getDay(); return tm; }
/** Only what the protocol trace of the client library asks for. */
export function strftime(out: Ptr, size: number, format: Ptr | string, tm: tm_): number {
  const two = (n: number) => String(n).padStart(2, '0'); const part: Record<string, string> = { Y: String(tm.tm_year + 1900), m: two(tm.tm_mon + 1), d: two(tm.tm_mday), H: two(tm.tm_hour), M: two(tm.tm_min), S: two(tm.tm_sec) };
  const s = utf8((typeof format === 'string' ? format : fromUtf8(format)).replace(/%([YmdHMS])/g, (_, k) => part[k])); const n = strlen(s); if (n + 1 > size) return 0; memcpy(out, s, n + 1); return n;
}
export function gettimeofday(tv: timeval, _zone: any): number { const t = wallClock(); tv.tv_sec = Math.floor(t / 1000); tv.tv_usec = Math.floor((t - tv.tv_sec * 1000) * 1000); return 0; }
export function clock_gettime(clock: number, ts: timespec): number { const t = clock === 0 ? wallClock() : performance.now(); ts.tv_sec = Math.floor(t / 1000); ts.tv_nsec = Math.floor((t - ts.tv_sec * 1000) * 1e6); return 0; }
export function gmtime_r(t: Arr<number>, tm: tm_): tm_ {
  const d = new Date(t[0] * 1000); tm.tm_sec = d.getUTCSeconds(); tm.tm_min = d.getUTCMinutes(); tm.tm_hour = d.getUTCHours(); tm.tm_mday = d.getUTCDate(); tm.tm_mon = d.getUTCMonth(); tm.tm_year = d.getUTCFullYear() - 1900; tm.tm_wday = d.getUTCDay(); tm.tm_yday = Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000); tm.tm_isdst = 0; return tm;
}
export function getrusage(_who: number, r: rusage): number { const u = host.cpu ? host.cpu() : { user: performance.now() * 1000, system: 0 }; r.tv_sec = Math.floor(u.user / 1e6); r.tv_usec = Math.floor(u.user % 1e6); r.ru_stime.tv_sec = Math.floor(u.system / 1e6); r.ru_stime.tv_usec = Math.floor(u.system % 1e6); return 0; }
export function getrlimit(which: number, r: rlimit): number { r.rlim_cur = r.rlim_max = which === 3 ? 100 * 1024 * 1024 : 65536; return 0; }

const ticksNow = (): bigint => BigInt(Math.floor(performance.now() * 1e6));
export function pg_get_ticks_system(): instr_time { const t = new instr_time(); t.ticks = ticksNow(); return t; }
export function pg_get_ticks(): instr_time { return pg_get_ticks_system(); }
export function pg_get_ticks_fast(): instr_time { return pg_get_ticks_system(); }
export function pg_ticks_to_ns(ticks: bigint): bigint { return ticks; }
export let ticks_per_ns_scaled = 0n;
export function set_ticks_per_ns_scaled(v: bigint): bigint { return (ticks_per_ns_scaled = v); }
export let max_ticks_no_overflow = 0n;
export function set_max_ticks_no_overflow(v: bigint): bigint { return (max_ticks_no_overflow = v); }
export let timing_initialized = false;
export function set_timing_initialized(v: boolean): boolean { return (timing_initialized = v); }
export let timing_clock_source = 0;
export function set_timing_clock_source(v: number): number { return (timing_clock_source = v); }
export let timing_tsc_enabled = false;
export function set_timing_tsc_enabled(v: boolean): boolean { return (timing_tsc_enabled = v); }
export let timing_tsc_frequency_khz = 0;
export function set_timing_tsc_frequency_khz(v: number): number { return (timing_tsc_frequency_khz = v); }
export function pg_initialize_timing(): void { timing_initialized = true; }
export function pg_initialize_timing_tsc(): void {}
/** The clock of the system is the only one; asking for the processor's counter is refused. */
export function pg_set_timing_clock_source(source: number): boolean { timing_initialized = true; return source !== 2; }

// ---------------------------------------------------------------- environment and users

const known = new Map<string, Ptr>();
export function getenv(name: Ptr): Ptr { const k = cstring(name); const v = host.env.get(k); if (v === undefined) return null as any; const p = known.get(k); if (p && fromUtf8(p) === v) return p; const q = utf8(v); known.set(k, q); return q; }
export function setenv(name: Ptr, value: Ptr, overwrite: number): number { const k = cstring(name); if (overwrite || !host.env.has(k)) host.env.set(k, fromUtf8(value)); return 0; }
export function unsetenv(name: Ptr): number { host.env.delete(cstring(name)); return 0; }
export let environ: Arr<Ptr> = [null as any];
export function set_environ(v: Arr<Ptr>): Arr<Ptr> { return (environ = v); }
export function getuid(): number { return host.uid; }
export const geteuid = getuid;
export const getgid = getuid;
export const getegid = getuid;
export function getpwuid(uid: number): passwd { if (uid !== host.uid) return null as any; const p = new passwd(); p.pw_name = utf8(host.user); p.pw_uid = p.pw_gid = uid; p.pw_dir = utf8(host.env.get('HOME') ?? '/'); p.pw_shell = utf8('/bin/sh'); p.pw_gecos = p.pw_passwd = utf8(''); return p; }
export function getpwuid_r(uid: number, out: passwd, _buf: Ptr, _size: number, result: Arr<passwd>): number { const p = getpwuid(uid); if (p === null) { result[0] = null as any; return 0; } out.$set(p); result[0] = out; return 0; }
export function getpwnam(name: Ptr): passwd { return cstring(name) === host.user ? getpwuid(host.uid) : null as any; }
export function getgrnam(name: Ptr): group { if (cstring(name) !== host.user) return null as any; const g = new group(); g.gr_name = name; g.gr_gid = host.uid; return g; }
export function sysconf(name: number): number { return name === 30 ? 4096 : name === 84 ? 4 : -1; }

/** The path of this program, from which the folders share and lib are found. */
export function find_my_exec(_argv0: Ptr, out: Ptr): number { strlcpy(out, utf8(host.program), 1024); return 0; }
export function find_other_exec(_argv0: Ptr, target: Ptr, _version: Ptr, out: Ptr): number { strlcpy(out, utf8(host.program.replace(/[^/]*$/, cstring(target))), 1024); return 0; }
export function set_pglocale_pgservice(_argv0: Ptr, _app: Ptr): void {}
export function pg_link_canary_is_frontend(): boolean { return true; }

export function pg_strong_random(buf: any, n: number): boolean { const b = new Uint8Array(n); for (let i = 0; i < n; i += 65536) host.random(b.subarray(i, i + 65536)); if (buf instanceof Ptr) buf.$m.u8.set(b, buf.$o); else copyAs(buf, 'any', bytesOf(b, 'u32'), 'mem', n); return true; }
export function pg_strong_random_init(): void {}
export function srandom(_seed: number): void {}

// ---------------------------------------------------------------- loadable modules

let loadError: Ptr = null as any;
export function dlopen(path: Ptr, _flags: number): any { const m = moduleAt(pathOf(path)); if (m !== null) return modules.get(m); loadError = utf8(`${fromUtf8(path)}: ${cstring(pg_strerror(ERRNO.ENOENT))}`); return null; }
export function dlsym(module: any, name: Ptr): any { const n = cstring(name); for (const part of module) if (n in part) return part[n]; return null; }
export function dlerror(): Ptr { return loadError; }
export function dlclose(_module: any): number { return 0; }

// ---------------------------------------------------------------- just-in-time compilation and memory nodes: JavaScript does that itself

export let jit_enabled = false;
export function set_jit_enabled(v: boolean): boolean { return (jit_enabled = v); }
export let jit_provider: Ptr = null as any;
export function set_jit_provider(v: Ptr): Ptr { return (jit_provider = v); }
export let jit_debugging_support = false;
export function set_jit_debugging_support(v: boolean): boolean { return (jit_debugging_support = v); }
export let jit_dump_bitcode = false;
export function set_jit_dump_bitcode(v: boolean): boolean { return (jit_dump_bitcode = v); }
export let jit_expressions = true;
export function set_jit_expressions(v: boolean): boolean { return (jit_expressions = v); }
export let jit_profiling_support = false;
export function set_jit_profiling_support(v: boolean): boolean { return (jit_profiling_support = v); }
export let jit_tuple_deforming = true;
export function set_jit_tuple_deforming(v: boolean): boolean { return (jit_tuple_deforming = v); }
export let jit_above_cost = 100000;
export function set_jit_above_cost(v: number): number { return (jit_above_cost = v); }
export let jit_inline_above_cost = 500000;
export function set_jit_inline_above_cost(v: number): number { return (jit_inline_above_cost = v); }
export let jit_optimize_above_cost = 500000;
export function set_jit_optimize_above_cost(v: number): number { return (jit_optimize_above_cost = v); }
export function pg_jit_available(_fcinfo: any): any { return 0; }
export function jit_compile_expr(_state: any): boolean { return false; }
export function jit_release_context(_context: any): void {}
export function jit_reset_after_error(): void {}
export function InstrJitAgg(_dst: any, _add: any): void {}
export function pg_numa_init(): number { return -1; }
export function pg_numa_get_max_node(): number { return 0; }
export function pg_numa_query_pages(_pid: number, _count: number, _pages: any, _status: any): number { return -1; }

// ---------------------------------------------------------------- names of hosts

const NONAME = -2, SERVICE = -8, AGAIN = -3;
export function getaddrinfo(node: Ptr, service: Ptr, hints: addrinfo, out: Arr<addrinfo>): number {
  const port = service ? cstring(service) : '0'; if (!/^\d+$/.test(port)) return SERVICE; const name = node ? cstring(node) : null; const flags = hints ? hints.ai_flags : 0, family = hints ? hints.ai_family : 0;
  let found: string[]; if (name === null) found = flags & 1 ? ['0.0.0.0', '::'] : ['127.0.0.1', '::1'];
  else if (/^\d+(\.\d+){3}$/.test(name)) { if (name.split('.').some((x) => Number(x) > 255)) return NONAME; found = [name]; } else if (/^[0-9a-f:.]+(%\w+)?$/i.test(name) && name.includes(':')) { if (parseIp6(name).length !== 16) return NONAME; found = [name]; }
  else { if (flags & 4) return NONAME; if (name === 'localhost') found = ['127.0.0.1', '::1']; else { const r = ask({ resolve: name }); if (!Array.isArray(r)) return r === -ERRNO.EAGAIN ? AGAIN : NONAME; found = r; } }
  let first: addrinfo = null as any, last: addrinfo = null as any;
  for (const ip of found) { const v6 = ip.includes(':'); if (family !== 0 && family !== (v6 ? 10 : 2)) continue; const a = new addrinfo(); a.ai_family = v6 ? 10 : 2; a.ai_socktype = hints?.ai_socktype || 1; a.ai_protocol = 6; const p = newBytes(128); a.ai_addrlen = putAddress(p, `${ip} ${port}`); a.ai_addr = new sockaddr(p.$m, p.$o); if (last) last.ai_next = a; else first = a; last = a; }
  if (first === null) return NONAME; out[0] = first; return 0;
}
export function freeaddrinfo(_a: addrinfo): void {}
export function getnameinfo(addr: any, _len: number, node: Ptr, nodeLen: number, service: Ptr, serviceLen: number, flags: number): number {
  const [ip, port] = addressText(addr as Ptr).split(' '); let name = ip; if (node && !(flags & 1)) { const r = ip === '127.0.0.1' || ip === '::1' ? 'localhost' : ask({ reverse: ip }); if (typeof r === 'string') name = r; else if (flags & 8) return NONAME; }
  if (node) strlcpy(node, utf8(name), nodeLen); if (service) strlcpy(service, utf8(port ?? ''), serviceLen); return 0;
}
export function gai_strerror(e: number): Ptr { return utf8(e === NONAME ? 'Name or service not known' : e === SERVICE ? 'Servname not supported for ai_socktype' : e === AGAIN ? 'Temporary failure in name resolution' : 'Unknown error'); }

// ---------------------------------------------------------------- page checksums

const BASES = new Int32Array([0x5B1F36E9, 0xB8525960, 0x02AB50AA, 0x1DE66D2A, 0x79FF467A, 0x9BB9F8A3, 0x217E7CD2, 0x83E13D2C, 0xF8D4474F, 0xE39EB970, 0x42C6AE16, 0x993216FA, 0x7B093B5D, 0x98DAFF3C, 0xF718902A, 0x0B1C9CDB, 0xE58F764B, 0x187636BC, 0x5D7B3BB1, 0xE73DE7DE, 0x92BEC979, 0xCCA6C0B2, 0x304A0979, 0x85AA43D4, 0x783125BB, 0x6CA8EAA2, 0xE407EAC6, 0x4B5CFC3E, 0x9FBF8C76, 0x15CA20BE, 0xF2CA9FD3, 0x959BD756]);
const sums = new Int32Array(32); let copy: Int32Array | null = null;
export function pg_checksum_page(page: Ptr, block: number): number {
  const PRIME = 16777619; const m = page.$m; let o = page.$o >> 2, w = m.i32; if (page.$o & 3) { copy ??= new Int32Array(2048); new Uint8Array(copy.buffer).set(m.u8.subarray(page.$o, page.$o + 8192)); w = copy; o = 0; }
  sums.set(BASES); for (let j = 0; j < 32; j++) { const t = sums[j] ^ (j === 2 ? w[o + 2] & 0xffff0000 : w[o + j]); sums[j] = Math.imul(t, PRIME) ^ (t >>> 17); }
  for (let i = o + 32, e = o + 2048; i < e; i += 32) for (let j = 0; j < 32; j++) { const t = sums[j] ^ w[i + j]; sums[j] = Math.imul(t, PRIME) ^ (t >>> 17); }
  let r = 0; for (let j = 0; j < 32; j++) { let t = sums[j]; t = Math.imul(t, PRIME) ^ (t >>> 17); t = Math.imul(t, PRIME) ^ (t >>> 17); r ^= t; } return (((r ^ block) >>> 0) % 65535) + 1;
}

// ---------------------------------------------------------------- depth of the call stack

// JavaScript has a fixed amount of stack and reports its end with a RangeError,
// which catchError turns into the usual message. Probing some calls ahead makes
// that happen here, not in the middle of a change to shared state.
// V8 checks at the start of a function whether its variables fit, so one that has
// very many of them, and never uses them, looks 48 kB ahead at the price of a comparison.
function probe(n: number): number { return n === 0 ? 0 : probe(n - 1) + 1; }
const lookAhead: () => unknown = (() => {
  const rows = Array.from({ length: 128 }, (_, i) => Array.from({ length: 48 }, (_, j) => `v${i}_${j}`));
  try { return new Function(`let never = 0; return [function lookAhead() { if (never) { let ${rows.join()}; ${rows.map((x) => `${x.join('=')}=never;`).join('')} } }, (v) => { never = v; }]`)()[0]; } catch { return () => probe(24); }
})();
// A small max_stack_depth is honoured by counting the calls, at FRAME bytes each.
const FRAME = 64, SMALL = 2 ** 20;
function shallow(): boolean {
  const E = Error as any, max = Math.floor(max_stack_depth_bytes / FRAME), old = E.stackTraceLimit, prepare = E.prepareStackTrace; if (!E.captureStackTrace) return true;
  try { E.stackTraceLimit = max; E.prepareStackTrace = (_: any, calls: any[]) => calls.length; const o: any = {}; E.captureStackTrace(o); return o.stack < max; } finally { E.stackTraceLimit = old; E.prepareStackTrace = prepare; }
}
export function check_stack_depth(): void { if (max_stack_depth_bytes < SMALL && !shallow()) throw new RangeError('call stack is deeper than max_stack_depth'); lookAhead(); }
export function stack_is_too_deep(): boolean { if (max_stack_depth_bytes < SMALL && !shallow()) return true; try { lookAhead(); return false; } catch { return true; } }
export function set_stack_base(): Ptr { return null as any; }
export function restore_stack_base(_base: Ptr): void {}

/** Addresses of this computer, for samehost and samenet in pg_hba.conf. */
export function pg_foreach_ifaddr(callback: (addr: any, mask: any, data: any) => void, data: any): number {
  const list = ask({ interfaces: 1 }); if (!Array.isArray(list)) return -1; for (const [ip, mask] of list) { const a = newBytes(128), b = newBytes(128); putAddress(a, `${ip} 0`); putAddress(b, `${mask} 0`); callback(new sockaddr(a.$m, a.$o), new sockaddr(b.$m, b.$o), data); } return 0;
}
export function pg_range_sockaddr(addr: Ptr, net: Ptr, mask: Ptr): number {
  const v = addr.$m.getU16(addr.$o); const at = v === 2 ? 4 : 8, n = v === 2 ? 4 : v === 10 ? 16 : 0; for (let i = at; i < at + n; i++) if (((addr.$u8(i) ^ net.$u8(i)) & mask.$u8(i)) !== 0) return 0; return n > 0 ? 1 : 0;
}
/** numbits null means every bit. */
export function pg_sockaddr_cidr_mask(mask: Ptr, numbits: Ptr, family: number): number {
  const size = family === 2 ? 32 : 128; let bits = size; if (numbits !== null) { const s = cstring(numbits); if (!/^\d+$/.test(s)) return -1; bits = Number(s); } if ((family !== 2 && family !== 10) || bits > size) return -1;
  mask.$m.u8.fill(0, mask.$o, mask.$o + 28); mask.$m.setU16(mask.$o, family); const at = family === 2 ? 4 : 8; for (let i = 0; i < bits; i++) mask.$m.u8[mask.$o + at + (i >> 3)] |= 128 >> (i & 7); return 0;
}
