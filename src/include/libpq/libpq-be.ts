import { SockAddr } from './pqcomm.ts';
import { Layout, Ptr, Struct, elemAt, fieldBox, memset, newBytes, setArr, zeroArr } from '../../runtime/c.ts';
import type { HbaLine, UserAuth } from './hba.ts';
import type { ProtocolVersion } from './pqcomm.ts';
import type { List } from '../nodes/pg_list.ts';
import type { pgsocket } from '../port.ts';
import type { Arr } from '../../runtime/c.ts';
import type { SSL, SSL_CTX, X509 } from '../../runtime/openssl.ts';

export type openssl_tls_init_hook_typ = (a0: SSL_CTX, a1: boolean) => void;

/**
 * ClientConnectionInfo includes the fields describing the client connection
 * that are copied over to parallel workers as nothing from Port does that.
 * The same rules apply for allocations here as for Port (everything must be
 * malloc'd or palloc'd in TopMemoryContext).
 *
 * If you add a struct member here, remember to also handle serialization in
 * SerializeClientConnectionInfo() and co.
 */
export class ClientConnectionInfo extends Struct {
  authn_id: Ptr = null;
  auth_method: UserAuth = 0;
  $copy(s: any): void { this.authn_id = s.authn_id; this.auth_method = s.auth_method; }
  $clear(): void { this.authn_id = null; this.auth_method = 0; }
  static at(p: ClientConnectionInfo, i: number): ClientConnectionInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["authn_id", 0, "ptr", 0], ["auth_method", 8, "e32", 0]];
}

export class Port extends Struct {
  /** File descriptor */
  sock: pgsocket = 0;
  /** is the socket in non-blocking mode? */
  noblock: boolean = false;
  /** FE/BE protocol version */
  proto: ProtocolVersion = 0;
  /** local addr (postmaster) */
  laddr: SockAddr = SockAddr.alloc();
  /** remote addr (client) */
  raddr: SockAddr = SockAddr.alloc();
  /** name (or ip addr) of remote host */
  remote_host: Ptr = null;
  remote_hostname: Ptr = null;
  /** see above */
  remote_hostname_resolv: number = 0;
  /** see above */
  remote_hostname_errcode: number = 0;
  /** text rep of remote port */
  remote_port: Ptr = null;
  /** ip addr of local socket for client conn */
  local_host: Ptr = newBytes(64);
  database_name: Ptr = null;
  user_name: Ptr = null;
  cmdline_options: Ptr = null;
  guc_options: List = null;
  application_name: Ptr = null;
  hba: HbaLine = null;
  default_keepalives_idle$v: number = 0;
  default_keepalives_idle$p: Arr<number> = null;
  get default_keepalives_idle(): number { const p = this.default_keepalives_idle$p; return p === null ? this.default_keepalives_idle$v : p[0]; }
  set default_keepalives_idle(v: number) { const p = this.default_keepalives_idle$p; if (p === null) this.default_keepalives_idle$v = v; else p[0] = v; }
  get default_keepalives_idle$(): Arr<number> { return (this.default_keepalives_idle$p ??= fieldBox(this.default_keepalives_idle$v, "i32")); }
  default_keepalives_interval$v: number = 0;
  default_keepalives_interval$p: Arr<number> = null;
  get default_keepalives_interval(): number { const p = this.default_keepalives_interval$p; return p === null ? this.default_keepalives_interval$v : p[0]; }
  set default_keepalives_interval(v: number) { const p = this.default_keepalives_interval$p; if (p === null) this.default_keepalives_interval$v = v; else p[0] = v; }
  get default_keepalives_interval$(): Arr<number> { return (this.default_keepalives_interval$p ??= fieldBox(this.default_keepalives_interval$v, "i32")); }
  default_keepalives_count$v: number = 0;
  default_keepalives_count$p: Arr<number> = null;
  get default_keepalives_count(): number { const p = this.default_keepalives_count$p; return p === null ? this.default_keepalives_count$v : p[0]; }
  set default_keepalives_count(v: number) { const p = this.default_keepalives_count$p; if (p === null) this.default_keepalives_count$v = v; else p[0] = v; }
  get default_keepalives_count$(): Arr<number> { return (this.default_keepalives_count$p ??= fieldBox(this.default_keepalives_count$v, "i32")); }
  default_tcp_user_timeout$v: number = 0;
  default_tcp_user_timeout$p: Arr<number> = null;
  get default_tcp_user_timeout(): number { const p = this.default_tcp_user_timeout$p; return p === null ? this.default_tcp_user_timeout$v : p[0]; }
  set default_tcp_user_timeout(v: number) { const p = this.default_tcp_user_timeout$p; if (p === null) this.default_tcp_user_timeout$v = v; else p[0] = v; }
  get default_tcp_user_timeout$(): Arr<number> { return (this.default_tcp_user_timeout$p ??= fieldBox(this.default_tcp_user_timeout$v, "i32")); }
  keepalives_idle: number = 0;
  keepalives_interval: number = 0;
  keepalives_count: number = 0;
  tcp_user_timeout: number = 0;
  scram_ClientKey: Ptr = newBytes(32);
  scram_ServerKey: Ptr = newBytes(32);
  /** true if the above two are valid */
  has_scram_keys: boolean = false;
  gss: any = null;
  ssl_in_use: boolean = false;
  peer_cn: Ptr = null;
  peer_dn: Ptr = null;
  peer_cert_valid: boolean = false;
  alpn_used: boolean = false;
  last_read_was_eof: boolean = false;
  ssl: SSL = null;
  peer: X509 = null;
  raw_buf: Ptr = null;
  raw_buf_consumed: number = 0;
  raw_buf_remaining: number = 0;
  $copy(s: any): void { this.sock = s.sock; this.noblock = s.noblock; this.proto = s.proto; this.laddr.$set(s.laddr); this.raddr.$set(s.raddr); this.remote_host = s.remote_host; this.remote_hostname = s.remote_hostname; this.remote_hostname_resolv = s.remote_hostname_resolv; this.remote_hostname_errcode = s.remote_hostname_errcode; this.remote_port = s.remote_port; setArr(this.local_host, s.local_host, 64); this.database_name = s.database_name; this.user_name = s.user_name; this.cmdline_options = s.cmdline_options; this.guc_options = s.guc_options; this.application_name = s.application_name; this.hba = s.hba; this.default_keepalives_idle = s.default_keepalives_idle; this.default_keepalives_interval = s.default_keepalives_interval; this.default_keepalives_count = s.default_keepalives_count; this.default_tcp_user_timeout = s.default_tcp_user_timeout; this.keepalives_idle = s.keepalives_idle; this.keepalives_interval = s.keepalives_interval; this.keepalives_count = s.keepalives_count; this.tcp_user_timeout = s.tcp_user_timeout; setArr(this.scram_ClientKey, s.scram_ClientKey, 32); setArr(this.scram_ServerKey, s.scram_ServerKey, 32); this.has_scram_keys = s.has_scram_keys; this.gss = s.gss; this.ssl_in_use = s.ssl_in_use; this.peer_cn = s.peer_cn; this.peer_dn = s.peer_dn; this.peer_cert_valid = s.peer_cert_valid; this.alpn_used = s.alpn_used; this.last_read_was_eof = s.last_read_was_eof; this.ssl = s.ssl; this.peer = s.peer; this.raw_buf = s.raw_buf; this.raw_buf_consumed = s.raw_buf_consumed; this.raw_buf_remaining = s.raw_buf_remaining; }
  $clear(): void { this.sock = 0; this.noblock = false; this.proto = 0; memset(this.laddr, 0, SockAddr.$size); memset(this.raddr, 0, SockAddr.$size); this.remote_host = null; this.remote_hostname = null; this.remote_hostname_resolv = 0; this.remote_hostname_errcode = 0; this.remote_port = null; zeroArr(this.local_host, "mem", 64, null); this.database_name = null; this.user_name = null; this.cmdline_options = null; this.guc_options = null; this.application_name = null; this.hba = null; this.default_keepalives_idle = 0; this.default_keepalives_interval = 0; this.default_keepalives_count = 0; this.default_tcp_user_timeout = 0; this.keepalives_idle = 0; this.keepalives_interval = 0; this.keepalives_count = 0; this.tcp_user_timeout = 0; zeroArr(this.scram_ClientKey, "mem", 32, null); zeroArr(this.scram_ServerKey, "mem", 32, null); this.has_scram_keys = false; this.gss = null; this.ssl_in_use = false; this.peer_cn = null; this.peer_dn = null; this.peer_cert_valid = false; this.alpn_used = false; this.last_read_was_eof = false; this.ssl = null; this.peer = null; this.raw_buf = null; this.raw_buf_consumed = 0; this.raw_buf_remaining = 0; }
  static at(p: Port, i: number): Port { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 616;
  static $layout: Layout = [["sock", 0, "i32", 0], ["noblock", 4, "bool", 0], ["proto", 8, "u32", 0], ["laddr", 16, "mem", 0, () => SockAddr], ["raddr", 152, "mem", 0, () => SockAddr], ["remote_host", 288, "ptr", 0], ["remote_hostname", 296, "ptr", 0], ["remote_hostname_resolv", 304, "i32", 0], ["remote_hostname_errcode", 308, "i32", 0], ["remote_port", 312, "ptr", 0], ["local_host", 320, "mem[]", 64], ["database_name", 384, "ptr", 0], ["user_name", 392, "ptr", 0], ["cmdline_options", 400, "ptr", 0], ["guc_options", 408, "ptr", 0], ["application_name", 416, "ptr", 0], ["hba", 424, "ptr", 0], ["default_keepalives_idle", 432, "i32", 0], ["default_keepalives_interval", 436, "i32", 0], ["default_keepalives_count", 440, "i32", 0], ["default_tcp_user_timeout", 444, "i32", 0], ["keepalives_idle", 448, "i32", 0], ["keepalives_interval", 452, "i32", 0], ["keepalives_count", 456, "i32", 0], ["tcp_user_timeout", 460, "i32", 0], ["scram_ClientKey", 464, "mem[]", 32], ["scram_ServerKey", 496, "mem[]", 32], ["has_scram_keys", 528, "bool", 0], ["gss", 536, "ptr", 0], ["ssl_in_use", 544, "bool", 0], ["peer_cn", 552, "ptr", 0], ["peer_dn", 560, "ptr", 0], ["peer_cert_valid", 568, "bool", 0], ["alpn_used", 569, "bool", 0], ["last_read_was_eof", 570, "bool", 0], ["ssl", 576, "ptr", 0], ["peer", 584, "ptr", 0], ["raw_buf", 592, "ptr", 0], ["raw_buf_consumed", 600, "n64", 0], ["raw_buf_remaining", 608, "n64", 0]];
}

/**
 * ClientSocket holds a socket for an accepted connection, along with the
 * information about the remote endpoint.  This is passed from postmaster to
 * the backend process.
 */
export class ClientSocket extends Struct {
  /** File descriptor */
  sock$v: pgsocket = 0;
  sock$p: Arr<pgsocket> = null;
  get sock(): pgsocket { const p = this.sock$p; return p === null ? this.sock$v : p[0]; }
  set sock(v: pgsocket) { const p = this.sock$p; if (p === null) this.sock$v = v; else p[0] = v; }
  get sock$(): Arr<pgsocket> { return (this.sock$p ??= fieldBox(this.sock$v, "i32")); }
  /** remote addr (client) */
  raddr: SockAddr = SockAddr.alloc();
  $copy(s: any): void { this.sock = s.sock; this.raddr.$set(s.raddr); }
  $clear(): void { this.sock = 0; memset(this.raddr, 0, SockAddr.$size); }
  static at(p: ClientSocket, i: number): ClientSocket { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["sock", 0, "i32", 0], ["raddr", 8, "mem", 0, () => SockAddr]];
}
