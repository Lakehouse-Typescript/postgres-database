import { sockaddr_storage } from '../system.ts';
import { Layout, Ptr, Struct, elemAt, fieldBox, memset } from '../../runtime/c.ts';
import type { List } from '../nodes/pg_list.ts';
import type { pg_regex_t } from '../regex/regex.ts';
import type { Arr } from '../../runtime/c.ts';

/**
 * The following enum represents the authentication methods that
 * are supported by PostgreSQL.
 *
 * Note: keep this in sync with the UserAuthName array in hba.c.
 */

export const uaReject: number = 0;
export const uaImplicitReject: number = 1;
export const uaTrust: number = 2;
export const uaIdent: number = 3;
export const uaPassword: number = 4;
export const uaMD5: number = 5;
export const uaSCRAM: number = 6;
export const uaGSS: number = 7;
export const uaSSPI: number = 8;
export const uaPAM: number = 9;
export const uaBSD: number = 10;
export const uaLDAP: number = 11;
export const uaCert: number = 12;
export const uaPeer: number = 13;
export const uaOAuth: number = 14;
export const ctLocal: number = 0;
export const ctHost: number = 1;
export const ctHostSSL: number = 2;
export const ctHostNoSSL: number = 3;
export const ctHostGSS: number = 4;
export const ctHostNoGSS: number = 5;
export const ipCmpMask: number = 0;
export const ipCmpSameHost: number = 1;
export const ipCmpSameNet: number = 2;
export const ipCmpAll: number = 3;
export const clientCertOff: number = 0;
export const clientCertCA: number = 1;
export const clientCertFull: number = 2;
export const clientCertCN: number = 0;
export const clientCertDN: number = 1;
export type UserAuth = number;
export type ConnType = number;
export type IPCompareMethod = number;
export type ClientCertMode = number;
export type ClientCertName = number;

/**
 * A single string token lexed from an authentication configuration file
 * (pg_ident.conf or pg_hba.conf), together with whether the token has
 * been quoted.  If "string" begins with a slash, it may optionally
 * contain a regular expression (currently used for pg_ident.conf when
 * building IdentLines and for pg_hba.conf when building HbaLines).
 */
export class AuthToken extends Struct {
  string: Ptr = null;
  quoted: boolean = false;
  regex: pg_regex_t = null;
  $copy(s: any): void { this.string = s.string; this.quoted = s.quoted; this.regex = s.regex; }
  $clear(): void { this.string = null; this.quoted = false; this.regex = null; }
  static at(p: AuthToken, i: number): AuthToken { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["string", 0, "ptr", 0], ["quoted", 8, "bool", 0], ["regex", 16, "ptr", 0]];
}

export class HbaLine extends Struct {
  sourcefile: Ptr = null;
  linenumber: number = 0;
  rawline: Ptr = null;
  conntype: ConnType = 0;
  databases: List = null;
  roles: List = null;
  addr: sockaddr_storage = sockaddr_storage.alloc();
  /** zero if we don't have a valid addr */
  addrlen: number = 0;
  mask: sockaddr_storage = sockaddr_storage.alloc();
  /** zero if we don't have a valid mask */
  masklen: number = 0;
  ip_cmp_method: IPCompareMethod = 0;
  hostname: Ptr = null;
  auth_method: UserAuth = 0;
  usermap: Ptr = null;
  pamservice: Ptr = null;
  pam_use_hostname: boolean = false;
  ldaptls: boolean = false;
  ldapscheme: Ptr = null;
  ldapserver: Ptr = null;
  ldapport: number = 0;
  ldapbinddn: Ptr = null;
  ldapbindpasswd: Ptr = null;
  ldapsearchattribute: Ptr = null;
  ldapsearchfilter: Ptr = null;
  ldapbasedn: Ptr = null;
  ldapscope: number = 0;
  ldapprefix: Ptr = null;
  ldapsuffix: Ptr = null;
  clientcert: ClientCertMode = 0;
  clientcertname: ClientCertName = 0;
  krb_realm: Ptr = null;
  include_realm: boolean = false;
  compat_realm: boolean = false;
  upn_username: boolean = false;
  oauth_issuer: Ptr = null;
  oauth_scope: Ptr = null;
  oauth_validator: Ptr = null;
  oauth_skip_usermap: boolean = false;
  oauth_opt_keys: List = null;
  oauth_opt_vals: List = null;
  $copy(s: any): void { this.sourcefile = s.sourcefile; this.linenumber = s.linenumber; this.rawline = s.rawline; this.conntype = s.conntype; this.databases = s.databases; this.roles = s.roles; this.addr.$set(s.addr); this.addrlen = s.addrlen; this.mask.$set(s.mask); this.masklen = s.masklen; this.ip_cmp_method = s.ip_cmp_method; this.hostname = s.hostname; this.auth_method = s.auth_method; this.usermap = s.usermap; this.pamservice = s.pamservice; this.pam_use_hostname = s.pam_use_hostname; this.ldaptls = s.ldaptls; this.ldapscheme = s.ldapscheme; this.ldapserver = s.ldapserver; this.ldapport = s.ldapport; this.ldapbinddn = s.ldapbinddn; this.ldapbindpasswd = s.ldapbindpasswd; this.ldapsearchattribute = s.ldapsearchattribute; this.ldapsearchfilter = s.ldapsearchfilter; this.ldapbasedn = s.ldapbasedn; this.ldapscope = s.ldapscope; this.ldapprefix = s.ldapprefix; this.ldapsuffix = s.ldapsuffix; this.clientcert = s.clientcert; this.clientcertname = s.clientcertname; this.krb_realm = s.krb_realm; this.include_realm = s.include_realm; this.compat_realm = s.compat_realm; this.upn_username = s.upn_username; this.oauth_issuer = s.oauth_issuer; this.oauth_scope = s.oauth_scope; this.oauth_validator = s.oauth_validator; this.oauth_skip_usermap = s.oauth_skip_usermap; this.oauth_opt_keys = s.oauth_opt_keys; this.oauth_opt_vals = s.oauth_opt_vals; }
  $clear(): void { this.sourcefile = null; this.linenumber = 0; this.rawline = null; this.conntype = 0; this.databases = null; this.roles = null; memset(this.addr, 0, sockaddr_storage.$size); this.addrlen = 0; memset(this.mask, 0, sockaddr_storage.$size); this.masklen = 0; this.ip_cmp_method = 0; this.hostname = null; this.auth_method = 0; this.usermap = null; this.pamservice = null; this.pam_use_hostname = false; this.ldaptls = false; this.ldapscheme = null; this.ldapserver = null; this.ldapport = 0; this.ldapbinddn = null; this.ldapbindpasswd = null; this.ldapsearchattribute = null; this.ldapsearchfilter = null; this.ldapbasedn = null; this.ldapscope = 0; this.ldapprefix = null; this.ldapsuffix = null; this.clientcert = 0; this.clientcertname = 0; this.krb_realm = null; this.include_realm = false; this.compat_realm = false; this.upn_username = false; this.oauth_issuer = null; this.oauth_scope = null; this.oauth_validator = null; this.oauth_skip_usermap = false; this.oauth_opt_keys = null; this.oauth_opt_vals = null; }
  static at(p: HbaLine, i: number): HbaLine { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 520;
  static $layout: Layout = [["sourcefile", 0, "ptr", 0], ["linenumber", 8, "i32", 0], ["rawline", 16, "ptr", 0], ["conntype", 24, "e32", 0], ["databases", 32, "ptr", 0], ["roles", 40, "ptr", 0], ["addr", 48, "mem", 0, () => sockaddr_storage], ["addrlen", 176, "i32", 0], ["mask", 184, "mem", 0, () => sockaddr_storage], ["masklen", 312, "i32", 0], ["ip_cmp_method", 316, "e32", 0], ["hostname", 320, "ptr", 0], ["auth_method", 328, "e32", 0], ["usermap", 336, "ptr", 0], ["pamservice", 344, "ptr", 0], ["pam_use_hostname", 352, "bool", 0], ["ldaptls", 353, "bool", 0], ["ldapscheme", 360, "ptr", 0], ["ldapserver", 368, "ptr", 0], ["ldapport", 376, "i32", 0], ["ldapbinddn", 384, "ptr", 0], ["ldapbindpasswd", 392, "ptr", 0], ["ldapsearchattribute", 400, "ptr", 0], ["ldapsearchfilter", 408, "ptr", 0], ["ldapbasedn", 416, "ptr", 0], ["ldapscope", 424, "i32", 0], ["ldapprefix", 432, "ptr", 0], ["ldapsuffix", 440, "ptr", 0], ["clientcert", 448, "e32", 0], ["clientcertname", 452, "e32", 0], ["krb_realm", 456, "ptr", 0], ["include_realm", 464, "bool", 0], ["compat_realm", 465, "bool", 0], ["upn_username", 466, "bool", 0], ["oauth_issuer", 472, "ptr", 0], ["oauth_scope", 480, "ptr", 0], ["oauth_validator", 488, "ptr", 0], ["oauth_skip_usermap", 496, "bool", 0], ["oauth_opt_keys", 504, "ptr", 0], ["oauth_opt_vals", 512, "ptr", 0]];
}

export class IdentLine extends Struct {
  linenumber: number = 0;
  usermap: Ptr = null;
  system_user: AuthToken = null;
  pg_user: AuthToken = null;
  $copy(s: any): void { this.linenumber = s.linenumber; this.usermap = s.usermap; this.system_user = s.system_user; this.pg_user = s.pg_user; }
  $clear(): void { this.linenumber = 0; this.usermap = null; this.system_user = null; this.pg_user = null; }
  static at(p: IdentLine, i: number): IdentLine { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["linenumber", 0, "i32", 0], ["usermap", 8, "ptr", 0], ["system_user", 16, "ptr", 0], ["pg_user", 24, "ptr", 0]];
}

export class HostsLine extends Struct {
  linenumber: number = 0;
  sourcefile: Ptr = null;
  rawline: Ptr = null;
  hostnames: List = null;
  ssl_key: Ptr = null;
  ssl_cert: Ptr = null;
  ssl_ca: Ptr = null;
  ssl_passphrase_cmd: Ptr = null;
  ssl_passphrase_reload$v: boolean = false;
  ssl_passphrase_reload$p: Arr<boolean> = null;
  get ssl_passphrase_reload(): boolean { const p = this.ssl_passphrase_reload$p; return p === null ? this.ssl_passphrase_reload$v : p[0]; }
  set ssl_passphrase_reload(v: boolean) { const p = this.ssl_passphrase_reload$p; if (p === null) this.ssl_passphrase_reload$v = v; else p[0] = v; }
  get ssl_passphrase_reload$(): Arr<boolean> { return (this.ssl_passphrase_reload$p ??= fieldBox(this.ssl_passphrase_reload$v, "bool")); }
  /** associated SSL_CTX* for the above settings */
  ssl_ctx: any = null;
  $copy(s: any): void { this.linenumber = s.linenumber; this.sourcefile = s.sourcefile; this.rawline = s.rawline; this.hostnames = s.hostnames; this.ssl_key = s.ssl_key; this.ssl_cert = s.ssl_cert; this.ssl_ca = s.ssl_ca; this.ssl_passphrase_cmd = s.ssl_passphrase_cmd; this.ssl_passphrase_reload = s.ssl_passphrase_reload; this.ssl_ctx = s.ssl_ctx; }
  $clear(): void { this.linenumber = 0; this.sourcefile = null; this.rawline = null; this.hostnames = null; this.ssl_key = null; this.ssl_cert = null; this.ssl_ca = null; this.ssl_passphrase_cmd = null; this.ssl_passphrase_reload = false; this.ssl_ctx = null; }
  static at(p: HostsLine, i: number): HostsLine { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["linenumber", 0, "i32", 0], ["sourcefile", 8, "ptr", 0], ["rawline", 16, "ptr", 0], ["hostnames", 24, "ptr", 0], ["ssl_key", 32, "ptr", 0], ["ssl_cert", 40, "ptr", 0], ["ssl_ca", 48, "ptr", 0], ["ssl_passphrase_cmd", 56, "ptr", 0], ["ssl_passphrase_reload", 64, "bool", 0], ["ssl_ctx", 72, "ptr", 0]];
}

/**
 * TokenizedAuthLine represents one line lexed from an authentication
 * configuration file.  Each item in the "fields" list is a sub-list of
 * AuthTokens.  We don't emit a TokenizedAuthLine for empty or all-comment
 * lines, so "fields" is never NIL (nor are any of its sub-lists).
 *
 * Exception: if an error occurs during tokenization, we might have
 * fields == NIL, in which case err_msg != NULL.
 */
export class TokenizedAuthLine extends Struct {
  /** List of lists of AuthTokens */
  fields: List = null;
  /** File name of origin */
  file_name: Ptr = null;
  /** Line number */
  line_num: number = 0;
  /** Raw line text */
  raw_line: Ptr = null;
  /** Error message if any */
  err_msg$v: Ptr = null;
  err_msg$p: Arr<Ptr> = null;
  get err_msg(): Ptr { const p = this.err_msg$p; return p === null ? this.err_msg$v : p[0]; }
  set err_msg(v: Ptr) { const p = this.err_msg$p; if (p === null) this.err_msg$v = v; else p[0] = v; }
  get err_msg$(): Arr<Ptr> { return (this.err_msg$p ??= fieldBox(this.err_msg$v, "ptr")); }
  $copy(s: any): void { this.fields = s.fields; this.file_name = s.file_name; this.line_num = s.line_num; this.raw_line = s.raw_line; this.err_msg = s.err_msg; }
  $clear(): void { this.fields = null; this.file_name = null; this.line_num = 0; this.raw_line = null; this.err_msg = null; }
  static at(p: TokenizedAuthLine, i: number): TokenizedAuthLine { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["fields", 0, "ptr", 0], ["file_name", 8, "ptr", 0], ["line_num", 16, "i32", 0], ["raw_line", 24, "ptr", 0], ["err_msg", 32, "ptr", 0]];
}
