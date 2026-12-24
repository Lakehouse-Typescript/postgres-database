import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { ASN1_INTEGER } from '../system.ts';

export const SSL_MODE_ACCEPT_MOVING_WRITE_BUFFER = 2;
export const SSL_OP_NO_TICKET = 16384;
export const SSL_SESS_CACHE_OFF = 0;
export const SSL_OP_NO_COMPRESSION = 131072;
export const SSL_OP_NO_RENEGOTIATION = 1073741824;
export const SSL_OP_CIPHER_SERVER_PREFERENCE = 4194304;
export const SSL_FILETYPE_PEM = 1;
export const X509_V_FLAG_CRL_CHECK = 4;
export const X509_V_FLAG_CRL_CHECK_ALL = 8;
export const SSL_ERROR_WANT_READ = 2;
export const SSL_ERROR_WANT_WRITE = 3;
export const SSL_ERROR_SYSCALL = 5;
export const SSL_ERROR_SSL = 1;
export const SSL_R_NO_PROTOCOLS_AVAILABLE = 191;
export const SSL_R_UNSUPPORTED_PROTOCOL = 258;
export const SSL_R_BAD_PROTOCOL_VERSION_NUMBER = 116;
export const SSL_R_UNKNOWN_PROTOCOL = 252;
export const SSL_R_UNKNOWN_SSL_VERSION = 254;
export const SSL_R_UNSUPPORTED_SSL_VERSION = 259;
export const SSL_R_WRONG_SSL_VERSION = 266;
export const SSL_R_WRONG_VERSION_NUMBER = 267;
export const SSL_R_TLSV1_ALERT_PROTOCOL_VERSION = 1070;
export const SSL_R_VERSION_TOO_HIGH = 166;
export const SSL_R_VERSION_TOO_LOW = 396;
export const SSL_ERROR_ZERO_RETURN = 6;
export const NID_commonName = 13;
export const XN_FLAG_RFC2253 = 17892119;
export const SSL_ERROR_NONE = 0;
export const BIO_CTRL_EOF = 2;
export const BIO_CTRL_FLUSH = 11;
export const BIO_TYPE_SOURCE_SINK = 1024;
export const DH_CHECK_P_NOT_PRIME = 1;
export const DH_NOT_SUITABLE_GENERATOR = 8;
export const DH_CHECK_P_NOT_SAFE_PRIME = 2;
export const SSL_CB_HANDSHAKE_START = 16;
export const SSL_CB_HANDSHAKE_DONE = 32;
export const SSL_CB_ACCEPT_LOOP = 8193;
export const SSL_CB_ACCEPT_EXIT = 8194;
export const SSL_CB_CONNECT_LOOP = 4097;
export const SSL_CB_CONNECT_EXIT = 4098;
export const SSL_CB_READ_ALERT = 16388;
export const SSL_CB_WRITE_ALERT = 16392;
export const SSL_TLSEXT_ERR_NOACK = 3;
export const OPENSSL_NPN_NEGOTIATED = 1;
export const SSL_TLSEXT_ERR_OK = 0;
export const SSL_TLSEXT_ERR_ALERT_FATAL = 2;
export const SSL_VERIFY_PEER = 1;
export const SSL_VERIFY_CLIENT_ONCE = 4;
export const TLSEXT_TYPE_server_name = 0;
export const SSL_AD_DECODE_ERROR = 50;
export const TLSEXT_NAMETYPE_host_name = 0;
export const SSL_AD_MISSING_EXTENSION = 109;
export const SSL_CLIENT_HELLO_ERROR = 0;
export const SSL_AD_UNRECOGNIZED_NAME = 112;
export const SSL_AD_INTERNAL_ERROR = 80;
export const SSL_CLIENT_HELLO_SUCCESS = 1;
export const SSL_OP_SINGLE_DH_USE = 0;
export const NID_md5 = 4;
export const NID_sha1 = 64;
export const BIO_CLOSE = 1;
export const NID_undef = 0;
export const ASN1_STRFLGS_RFC2253 = 791;
export const ASN1_STRFLGS_ESC_MSB = 4;
export const ASN1_STRFLGS_UTF8_CONVERT = 16;
export const TLS1_VERSION = 769;
export const TLS1_1_VERSION = 770;
export const TLS1_2_VERSION = 771;
export const TLS1_3_VERSION = 772;
export const GEN_IPADD = 7;
export const GEN_DNS = 2;
export const NID_subject_alt_name = 85;
export const SSL_OP_NO_SSLv2 = 0;
export const SSL_OP_NO_SSLv3 = 33554432;
export const SSL_FILETYPE_ASN1 = 2;
export const X509_V_ERR_UNABLE_TO_GET_ISSUER_CERT_LOCALLY = 20;
export const ERR_LIB_SSL = 20;
export const SSL_AD_REASON_OFFSET = 1000;
export const SSL_AD_NO_APPLICATION_PROTOCOL = 120;
export type pem_password_cb = (a0: Ptr, a1: number, a2: number, a3: any) => number;

export class BUF_MEM extends Struct {
  length: number = 0;
  data: Ptr = null;
  $copy(s: any): void { this.length = s.length; this.data = s.data; }
  $clear(): void { this.length = 0; this.data = null; }
  static at(p: BUF_MEM, i: number): BUF_MEM { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["length", 0, "un64", 0], ["data", 8, "ptr", 0]];
}

export class GENERAL_NAME extends Struct {
  type: number = 0;
  d: GENERAL_NAME_d = new GENERAL_NAME_d();
  $copy(s: any): void { this.type = s.type; this.d.$set(s.d); }
  $clear(): void { this.type = 0; this.d.$zero(); }
  static at(p: GENERAL_NAME, i: number): GENERAL_NAME { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "i32", 0], ["d", 8, "obj", 0, () => GENERAL_NAME_d]];
}

export class GENERAL_NAME_d extends Struct {
  dNSName: ASN1_INTEGER = null;
  iPAddress: ASN1_INTEGER = null;
  $copy(s: any): void { this.dNSName = s.dNSName; this.iPAddress = s.iPAddress; }
  $clear(): void { this.dNSName = null; this.iPAddress = null; }
  static at(p: GENERAL_NAME_d, i: number): GENERAL_NAME_d { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["dNSName", 0, "ptr", 0], ["iPAddress", 8, "ptr", 0]];
}
