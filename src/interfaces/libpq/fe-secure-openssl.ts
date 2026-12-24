// fe-secure-openssl.c
//   OpenSSL support
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/interfaces/libpq/fe-secure-openssl.c
//
// NOTES
//
//   We don't provide informational callbacks here (like
//   info_cb() in be-secure-openssl.c), since there's no good mechanism to
//   display such information to the user.
import { BIO_CTRL_EOF, BIO_CTRL_FLUSH, BIO_TYPE_SOURCE_SINK, ERR_LIB_SSL, GEN_DNS, GEN_IPADD, NID_commonName, NID_md5, NID_sha1, NID_subject_alt_name, SSL_AD_NO_APPLICATION_PROTOCOL, SSL_AD_REASON_OFFSET, SSL_ERROR_NONE, SSL_ERROR_SSL, SSL_ERROR_SYSCALL, SSL_ERROR_WANT_READ, SSL_ERROR_WANT_WRITE, SSL_ERROR_ZERO_RETURN, SSL_FILETYPE_ASN1, SSL_FILETYPE_PEM, SSL_MODE_ACCEPT_MOVING_WRITE_BUFFER, SSL_OP_NO_COMPRESSION, SSL_OP_NO_SSLv2, SSL_OP_NO_SSLv3, SSL_R_BAD_PROTOCOL_VERSION_NUMBER, SSL_R_NO_PROTOCOLS_AVAILABLE, SSL_R_TLSV1_ALERT_PROTOCOL_VERSION, SSL_R_UNKNOWN_PROTOCOL, SSL_R_UNKNOWN_SSL_VERSION, SSL_R_UNSUPPORTED_PROTOCOL, SSL_R_UNSUPPORTED_SSL_VERSION, SSL_R_VERSION_TOO_HIGH, SSL_R_VERSION_TOO_LOW, SSL_R_WRONG_SSL_VERSION, SSL_R_WRONG_VERSION_NUMBER, SSL_VERIFY_PEER, TLS1_1_VERSION, TLS1_2_VERSION, TLS1_3_VERSION, TLS1_VERSION, X509_V_ERR_UNABLE_TO_GET_ISSUER_CERT_LOCALLY, X509_V_FLAG_CRL_CHECK, X509_V_FLAG_CRL_CHECK_ALL } from '../../include/openssl/ssl.ts';
import { AF_INET6, EAGAIN, ECONNRESET, EINTR, ENOENT, ENOTDIR, EPIPE, INT_MAX, O_APPEND, O_CREAT, O_WRONLY, PTHREAD_MUTEX_TIMED_NP, S_IRWXG, S_IRWXO, S_IWGRP, S_IXGRP, in6_addr, in_addr, pthread_mutex_t, stat_ } from '../../include/system.ts';
import { pqGetHomeDirectory } from './fe-connect.ts';
import { libpq_append_conn_error } from './fe-misc.ts';
import { pqsecure_raw_read, pqsecure_raw_write } from './fe-secure.ts';
import { pq_verify_peer_name_matches_certificate, pq_verify_peer_name_matches_certificate_ip, pq_verify_peer_name_matches_certificate_name } from './fe-secure-common.ts';
import { PGRES_POLLING_FAILED, PGRES_POLLING_OK, PGRES_POLLING_READING, PGRES_POLLING_WRITING } from './libpq-fe.ts';
import { ENC_SSL, pg_conn_host } from './libpq-int.ts';
import { appendPQExpBufferStr } from './pqexpbuffer.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Layout, Ptr, Struct, and64, byteArray, charArray, elemAt, memcmp, memcpy, newBytes, samePtr, shr64, struct } from '../../runtime/c.ts';
import { close, inet_aton, inet_pton, open, stat, write } from '../../runtime/io.ts';
import { errno, free, malloc, set_errno, strchr, strcmp, strlcpy, strlen, strncpy, strspn } from '../../runtime/libc.ts';
import { ASN1_STRING_get0_data, ASN1_STRING_length, BIO_clear_retry_flags, BIO_get_data, BIO_get_new_index, BIO_meth_free, BIO_meth_new, BIO_meth_set_ctrl, BIO_meth_set_read, BIO_meth_set_write, BIO_new, BIO_set_data, BIO_set_init, BIO_set_retry_read, BIO_set_retry_write, ERR_clear_error, ERR_get_error, ERR_reason_error_string, EVP_get_digestbynid, EVP_sha256, GENERAL_NAME_free, OBJ_nid2sn, SSL_CTX_free, SSL_CTX_get_cert_store, SSL_CTX_load_verify_locations, SSL_CTX_new, SSL_CTX_set_default_passwd_cb, SSL_CTX_set_default_passwd_cb_userdata, SSL_CTX_set_default_verify_paths, SSL_CTX_set_keylog_callback, SSL_CTX_set_max_proto_version, SSL_CTX_set_min_proto_version, SSL_CTX_set_mode, SSL_CTX_set_options, SSL_CTX_use_certificate_chain_file, SSL_check_private_key, SSL_clear_options, SSL_connect, SSL_free, SSL_get0_alpn_selected, SSL_get_cipher, SSL_get_cipher_bits, SSL_get_current_compression, SSL_get_error, SSL_get_ex_data, SSL_get_peer_certificate, SSL_get_verify_result, SSL_get_version, SSL_new, SSL_pending, SSL_read, SSL_set_alpn_protos, SSL_set_bio, SSL_set_ex_data, SSL_set_options, SSL_set_tlsext_host_name, SSL_set_verify, SSL_shutdown, SSL_use_PrivateKey_file, SSL_write, SSLv23_method, X509_NAME_ENTRY_get_data, X509_NAME_get_entry, X509_NAME_get_index_by_NID, X509_STORE_load_locations, X509_STORE_set_flags, X509_digest, X509_free, X509_get_ext_d2i, X509_get_signature_info, X509_get_subject_name, X509_verify_cert_error_string, sk_GENERAL_NAME_num, sk_GENERAL_NAME_pop_free, sk_GENERAL_NAME_value } from '../../runtime/openssl.ts';
import { pg_snprintf, pg_strerror_r } from '../../runtime/printf.ts';
import { pthread_mutex_lock, pthread_mutex_unlock } from '../../runtime/process.ts';
import { pg_fprintf, stderr } from '../../runtime/stdio.ts';
import type { GENERAL_NAME } from '../../include/openssl/ssl.ts';
import type { ASN1_INTEGER, GENERAL_NAME_LIST } from '../../include/system.ts';
import type { PQsslKeyPassHook_OpenSSL_type, PostgresPollingStatusType } from './libpq-fe.ts';
import type { PGconn } from './libpq-int.ts';
import type { BIO, BIO_METHOD, EVP_MD, SSL, SSL_CTX, X509, X509_NAME, X509_STORE, X509_STORE_CTX } from '../../runtime/openssl.ts';

export const SSL_ERR_LEN = 128;

// These SSL-related #includes must come after all system-provided headers.
// This ensures that OpenSSL can take care of conflicts with Windows'
// <wincrypt.h> by #undef'ing the conflicting macros.  (We don't directly
// include <wincrypt.h>, but some other Windows headers do.)
export const ssl_config_mutex: pthread_mutex_t = struct(pthread_mutex_t, { __data: { __lock: 0, __count: 0, __owner: 0, __nusers: 0, __kind: PTHREAD_MUTEX_TIMED_NP, __spins: 0, __elision: 0, __list: { __prev: null, __next: null } } });

export let PQsslKeyPassHook: PQsslKeyPassHook_OpenSSL_type = null;
export function set_PQsslKeyPassHook(v: PQsslKeyPassHook_OpenSSL_type): PQsslKeyPassHook_OpenSSL_type { return (PQsslKeyPassHook = v); }

// Procedures common to all secure sessions

export function pgtls_open_client(conn: PGconn): PostgresPollingStatusType {
  // First time through?
  if (conn.ssl === null) {
    // Create a connection-specific SSL object, and load client
    // certificate, private key, and trusted CA certs.
    if (initialize_SSL(conn) !== 0) {
      // initialize_SSL already put a message in conn->errorMessage
      pgtls_close(conn);
      return PGRES_POLLING_FAILED;
    }
  }
  // Begin or continue the actual handshake
  return open_client_SSL(conn);
}

export function pgtls_read(conn: PGconn, ptr: any, len: number): number {
  let n: number = 0;
  let result_errno: number = 0;
  let sebuf: Ptr;
  let err: number = 0;
  let ecode: number = 0;
  result_errno = 0;
  sebuf = newBytes(256);
  rloop$again: for (;;) {
    // Prepare to call SSL_get_error() by clearing thread's OpenSSL error
    // queue.  In general, the current thread's error queue must be empty
    // before the TLS/SSL I/O operation is attempted, or SSL_get_error() will
    // not work reliably.  Since the possibility exists that other OpenSSL
    // clients running in the same thread but not under our control will fail
    // to call ERR_get_error() themselves (after their own I/O operations),
    // pro-actively clear the per-thread error queue now.
    set_errno(0);
    ERR_clear_error();
    n = SSL_read(conn.ssl, ptr, len | 0);
    err = SSL_get_error(conn.ssl, n | 0);
    // Other clients of OpenSSL may fail to call ERR_get_error(), but we
    // always do, so as to not cause problems for OpenSSL clients that don't
    // call ERR_clear_error() defensively.  Be sure that this happens by
    // calling now.  SSL_get_error() relies on the OpenSSL per-thread error
    // queue being intact, so this is the earliest possible point
    // ERR_get_error() may be called.
    ecode = err !== SSL_ERROR_NONE || n < 0 ? ERR_get_error() : 0;
    switch (err) {
      case SSL_ERROR_NONE:
        if (n < 0) {
          // Not supposed to happen, so we don't translate the msg
          appendPQExpBufferStr(conn.errorMessage, $("SSL_read failed but did not provide error information\n"));
          // assume the connection is broken
          result_errno = ECONNRESET;
        }
        break;
      case SSL_ERROR_WANT_READ:
        n = 0;
        break;
      case SSL_ERROR_WANT_WRITE:
        // Returning 0 here would cause caller to wait for read-ready,
        // which is not correct since what SSL wants is wait for
        // write-ready.  The former could get us stuck in an infinite
        // wait, so don't risk it; busy-loop instead.
        continue rloop$again;
      case SSL_ERROR_SYSCALL:
        if (n < 0 && errno !== 0) {
          result_errno = errno;
          if (result_errno === EPIPE || result_errno === ECONNRESET) {
            libpq_append_conn_error(conn, "server closed the connection unexpectedly\n\tThis probably means the server terminated abnormally\n\tbefore or while processing the request.");
          } else {
            libpq_append_conn_error(conn, "SSL SYSCALL error: %s", pg_strerror_r(result_errno, sebuf, 256));
          }
        } else {
          libpq_append_conn_error(conn, "SSL SYSCALL error: EOF detected");
          // assume the connection is broken
          result_errno = ECONNRESET;
          n = -1;
        }
        break;
      case SSL_ERROR_SSL:
        {
          const errm: Ptr = SSLerrmessage(ecode);
          libpq_append_conn_error(conn, "SSL error: %s", errm);
          SSLerrfree(errm);
          // assume the connection is broken
          result_errno = ECONNRESET;
          n = -1;
          break;
        }
      case SSL_ERROR_ZERO_RETURN:
        // Per OpenSSL documentation, this error code is only returned for
        // a clean connection closure, so we should not report it as a
        // server crash.
        libpq_append_conn_error(conn, "SSL connection has been closed unexpectedly");
        result_errno = ECONNRESET;
        n = -1;
        break;
      default:
        libpq_append_conn_error(conn, "unrecognized SSL error code: %d", err);
        // assume the connection is broken
        result_errno = ECONNRESET;
        n = -1;
        break;
    }
    // ensure we return the intended errno to caller
    set_errno(result_errno);
    return n;
  }
}

export function pgtls_bytes_pending(conn: PGconn): number {
  let pending: number = 0;
  // OpenSSL readahead is documented to break SSL_pending().  Plus, we can't
  // afford to have OpenSSL take bytes off the socket without processing
  // them; that breaks the postconditions for pqsecure_drain_pending().
  pending = SSL_pending(conn.ssl);
  if (pending < 0) {
    // shouldn't be possible
    libpq_append_conn_error(conn, "OpenSSL reports negative bytes pending");
    return -1;
  } else if (pending === INT_MAX) {
    // If we ever found a legitimate way to hit this, we'd need to loop
    // around in the caller to call pgtls_bytes_pending() again.  Throw an
    // error rather than complicate the code in that way, because
    // SSL_read() should be bounded to the size of a single TLS record,
    // and conn->inBuffer can't currently go past INT_MAX in size anyway.
    libpq_append_conn_error(conn, "OpenSSL reports INT_MAX bytes pending");
    return -1;
  }
  return pending;
}

export function pgtls_write(conn: PGconn, ptr: any, len: number): number {
  let n: number = 0;
  let result_errno: number = 0;
  let err: number = 0;
  let ecode: number = 0;
  set_errno(0);
  ERR_clear_error();
  n = SSL_write(conn.ssl, ptr, len | 0);
  err = SSL_get_error(conn.ssl, n | 0);
  ecode = err !== SSL_ERROR_NONE || n < 0 ? ERR_get_error() : 0;
  const sebuf = newBytes(256);
  switch (err) {
    case SSL_ERROR_NONE:
      if (n < 0) {
        // Not supposed to happen, so we don't translate the msg
        appendPQExpBufferStr(conn.errorMessage, $("SSL_write failed but did not provide error information\n"));
        // assume the connection is broken
        result_errno = ECONNRESET;
      }
      break;
    case SSL_ERROR_WANT_READ:
      // Returning 0 here causes caller to wait for write-ready, which
      // is not really the right thing, but it's the best we can do.
      n = 0;
      break;
    case SSL_ERROR_WANT_WRITE:
      n = 0;
      break;
    case SSL_ERROR_SYSCALL:
      // If errno is still zero then assume it's a read EOF situation,
      // and report EOF.  (This seems possible because SSL_write can
      // also do reads.)
      if (n < 0 && errno !== 0) {
        result_errno = errno;
        if (result_errno === EPIPE || result_errno === ECONNRESET) {
          libpq_append_conn_error(conn, "server closed the connection unexpectedly\n\tThis probably means the server terminated abnormally\n\tbefore or while processing the request.");
        } else {
          libpq_append_conn_error(conn, "SSL SYSCALL error: %s", pg_strerror_r(result_errno, sebuf, 256));
        }
      } else {
        libpq_append_conn_error(conn, "SSL SYSCALL error: EOF detected");
        // assume the connection is broken
        result_errno = ECONNRESET;
        n = -1;
      }
      break;
    case SSL_ERROR_SSL:
      {
        const errm: Ptr = SSLerrmessage(ecode);
        libpq_append_conn_error(conn, "SSL error: %s", errm);
        SSLerrfree(errm);
        // assume the connection is broken
        result_errno = ECONNRESET;
        n = -1;
        break;
      }
    case SSL_ERROR_ZERO_RETURN:
      // Per OpenSSL documentation, this error code is only returned for
      // a clean connection closure, so we should not report it as a
      // server crash.
      libpq_append_conn_error(conn, "SSL connection has been closed unexpectedly");
      result_errno = ECONNRESET;
      n = -1;
      break;
    default:
      libpq_append_conn_error(conn, "unrecognized SSL error code: %d", err);
      // assume the connection is broken
      result_errno = ECONNRESET;
      n = -1;
      break;
  }
  // ensure we return the intended errno to caller
  set_errno(result_errno);
  return n;
}

export function pgtls_get_peer_certificate_hash(conn: PGconn, len: Arr<number>): Ptr {
  let peer_cert: X509 = null;
  let algo_type: EVP_MD = null;
  // size for SHA-512
  const hash_size = [0];
  const algo_nid = [0];
  let cert_hash: Ptr = null;
  len[0] = 0;
  if (conn.peer === null) {
    return null;
  }
  peer_cert = conn.peer;
  // Get the signature algorithm of the certificate to determine the hash
  // algorithm to use for the result.  Prefer X509_get_signature_info(),
  // introduced in OpenSSL 1.1.1, which can handle RSA-PSS signatures.
  if (X509_get_signature_info(peer_cert, algo_nid, null, null, null) === 0) {
    libpq_append_conn_error(conn, "could not determine server certificate signature algorithm");
    return null;
  }
  // The TLS server's certificate bytes need to be hashed with SHA-256 if
  // its signature algorithm is MD5 or SHA-1 as per RFC 5929
  // (https://tools.ietf.org/html/rfc5929#section-4.1).  If something else
  // is used, the same hash as the signature algorithm is used.
  switch (algo_nid[0]) {
    case NID_md5:
    case NID_sha1:
      algo_type = EVP_sha256();
      break;
    default:
      algo_type = EVP_get_digestbynid(algo_nid[0]);
      if (algo_type === null) {
        libpq_append_conn_error(conn, "could not find digest for NID %s", OBJ_nid2sn(algo_nid[0]));
        return null;
      }
      break;
  }
  const hash = newBytes(64);
  if (X509_digest(peer_cert, algo_type, hash, hash_size) === 0) {
    libpq_append_conn_error(conn, "could not generate peer certificate hash");
    return null;
  }
  // save result
  cert_hash = malloc(hash_size[0]);
  if (cert_hash === null) {
    libpq_append_conn_error(conn, "out of memory");
    return null;
  }
  memcpy(cert_hash, hash, hash_size[0]);
  len[0] = hash_size[0];
  return cert_hash;
}

// OpenSSL specific code

/**
 * Certificate verification callback
 *
 * This callback allows us to log intermediate problems during
 * verification, but there doesn't seem to be a clean way to get
 * our PGconn * structure.  So we can't log anything!
 *
 * This callback also allows us to override the default acceptance
 * criteria (e.g., accepting self-signed or expired certs), but
 * for now we accept the default checks.
 */
export function verify_cb(ok: number, ctx: X509_STORE_CTX): number {
  return ok;
}

/**
 * OpenSSL-specific wrapper around
 * pq_verify_peer_name_matches_certificate_name(), converting the ASN1_STRING
 * into a plain C string.
 */
export function openssl_verify_peer_name_matches_certificate_name(conn: PGconn, name_entry: ASN1_INTEGER, store_name: Arr<Ptr>): number {
  let len: number = 0;
  let namedata: Ptr = null;
  // Should not happen...
  if (name_entry === null) {
    libpq_append_conn_error(conn, "SSL certificate's name entry is missing");
    return -1;
  }
  // GEN_DNS can be only IA5String, equivalent to US ASCII.
  namedata = ASN1_STRING_get0_data(name_entry);
  len = ASN1_STRING_length(name_entry);
  // OK to cast from unsigned to plain char, since it's all ASCII.
  return pq_verify_peer_name_matches_certificate_name(conn, namedata, len, store_name);
}

/**
 * OpenSSL-specific wrapper around
 * pq_verify_peer_name_matches_certificate_ip(), converting the
 * ASN1_OCTET_STRING into a plain C string.
 */
export function openssl_verify_peer_name_matches_certificate_ip(conn: PGconn, addr_entry: ASN1_INTEGER, store_name: Arr<Ptr>): number {
  let len: number = 0;
  let addrdata: Ptr = null;
  // Should not happen...
  if (addr_entry === null) {
    libpq_append_conn_error(conn, "SSL certificate's address entry is missing");
    return -1;
  }
  // GEN_IPADD is an OCTET STRING containing an IP address in network byte
  // order.
  addrdata = ASN1_STRING_get0_data(addr_entry);
  len = ASN1_STRING_length(addr_entry);
  return pq_verify_peer_name_matches_certificate_ip(conn, addrdata, len, store_name);
}

export function is_ip_address(host: Ptr): boolean {
  const dummy6 = in6_addr.alloc();
  const dummy4 = in_addr.alloc();
  return inet_aton(host, dummy4) !== 0 || inet_pton(AF_INET6, host, dummy6) === 1;
}

/**
 * Verify that the server certificate matches the hostname we connected to.
 *
 * The certificate's Common Name and Subject Alternative Names are considered.
 */
export function pgtls_verify_peer_name_matches_certificate_guts(conn: PGconn, names_examined: Arr<number>, first_name: Arr<Ptr>): number {
  let peer_san: GENERAL_NAME_LIST = null;
  let i: number = 0;
  let rc: number = 0;
  const host: Ptr = pg_conn_host.at(conn.connhost, conn.whichhost).host;
  let host_type: number = 0;
  let check_cn: boolean = true; // should be guaranteed by caller
  // We try to match the NSS behavior here, which is a slight departure from
  // the spec but seems to make more intuitive sense:
  //
  // If connhost contains a DNS name, and the certificate's SANs contain any
  // dNSName entries, then we'll ignore the Subject Common Name entirely;
  // otherwise, we fall back to checking the CN. (This behavior matches the
  // RFC.)
  //
  // If connhost contains an IP address, and the SANs contain iPAddress
  // entries, we again ignore the CN. Otherwise, we allow the CN to match,
  // EVEN IF there is a dNSName in the SANs. (RFC 6125 prohibits this: "A
  // client MUST NOT seek a match for a reference identifier of CN-ID if the
  // presented identifiers include a DNS-ID, SRV-ID, URI-ID, or any
  // application-specific identifier types supported by the client.")
  //
  // NOTE: Prior versions of libpq did not consider iPAddress entries at
  // all, so this new behavior might break a certificate that has different
  // IP addresses in the Subject CN and the SANs.
  if (is_ip_address(host)) {
    host_type = GEN_IPADD;
  } else {
    host_type = GEN_DNS;
  }
  // First, get the Subject Alternative Names (SANs) from the certificate,
  // and compare them against the originally given hostname.
  peer_san = X509_get_ext_d2i(conn.peer, NID_subject_alt_name, null, null);
  if (peer_san) {
    const san_len: number = sk_GENERAL_NAME_num(peer_san);
    for (i = 0; i < san_len; i++) {
      const name: GENERAL_NAME = sk_GENERAL_NAME_value(peer_san, i);
      const alt_name = [null] as Arr<Ptr>;
      if (name.type === host_type) {
        // This SAN is of the same type (IP or DNS) as our host name,
        // so don't allow a fallback check of the CN.
        check_cn = false;
      }
      if (name.type === GEN_DNS) {
        names_examined[0]++;
        rc = openssl_verify_peer_name_matches_certificate_name(conn, name.d.dNSName, alt_name);
      } else if (name.type === GEN_IPADD) {
        names_examined[0]++;
        rc = openssl_verify_peer_name_matches_certificate_ip(conn, name.d.iPAddress, alt_name);
      }
      if (alt_name[0]) {
        if (first_name[0] === null) {
          first_name[0] = alt_name[0];
        } else {
          free(alt_name[0]);
        }
      }
      if (rc !== 0) {
        // Either we hit an error or a match, and either way we should
        // not fall back to the CN.
        check_cn = false;
        break;
      }
    }
    sk_GENERAL_NAME_pop_free(peer_san, GENERAL_NAME_free);
  }
  // If there is no subjectAltName extension of the matching type, check the
  // Common Name.
  //
  // (Per RFC 2818 and RFC 6125, if the subjectAltName extension of type
  // dNSName is present, the CN must be ignored. We break this rule if host
  // is an IP address; see the comment above.)
  if (check_cn) {
    let subject_name: X509_NAME = null;
    subject_name = X509_get_subject_name(conn.peer);
    if (subject_name !== null) {
      let cn_index: number = 0;
      cn_index = X509_NAME_get_index_by_NID(subject_name, NID_commonName, -1);
      if (cn_index >= 0) {
        const common_name = [null] as Arr<Ptr>;
        names_examined[0]++;
        rc = openssl_verify_peer_name_matches_certificate_name(conn, X509_NAME_ENTRY_get_data(X509_NAME_get_entry(subject_name, cn_index)), common_name);
        if (common_name[0]) {
          if (first_name[0] === null) {
            first_name[0] = common_name[0];
          } else {
            free(common_name[0]);
          }
        }
      }
    }
  }
  return rc;
}

// See pqcomm.h comments on OpenSSL implementation of ALPN (RFC 7301)
export const alpn_protos: Ptr = byteArray([10, 112 /* 'p' */, 111 /* 'o' */, 115 /* 's' */, 116 /* 't' */, 103 /* 'g' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */, 113 /* 'q' */, 108 /* 'l' */], 11);

/**
 * SSL Key Logging callback
 *
 * This callback lets the user store all key material to a file for debugging
 * purposes.  The file will be written using the NSS keylog format.  LibreSSL
 * 3.5 introduced stub function to set the callback for OpenSSL compatibility
 * but the callback is never invoked.
 *
 * Error messages added to the connection object won't be printed anywhere if
 * the connection is successful.  Errors in processing keylogging are printed
 * to stderr to overcome this.
 */
export function SSL_CTX_keylog_cb(ssl: SSL, line: Ptr): void {
  let fd: number = 0;
  let rc: number = 0;
  const conn: PGconn = SSL_get_ex_data(ssl, 0);
  if (conn === null) {
    return;
  }
  fd = open(conn.sslkeylogfile, O_WRONLY | O_APPEND | O_CREAT, 384);
  if (fd === -1) {
    pg_fprintf(stderr, "WARNING: could not open SSL key logging file \"%s\": %m\n", conn.sslkeylogfile);
    return;
  }
  // line is guaranteed by OpenSSL to be NUL terminated
  rc = write(fd, line, strlen(line));
  if (rc < 0) {
    pg_fprintf(stderr, "WARNING: could not write to SSL key logging file \"%s\": %m\n", conn.sslkeylogfile);
  } else {
    rc = write(fd, $("\n"), 1);
  } // silence compiler warnings
  close(fd);
}

/**
 * Create per-connection SSL object, and load the client certificate,
 * private key, and trusted CA certs.
 *
 * Returns 0 if OK, -1 on failure (with a message in conn->errorMessage).
 */
export function initialize_SSL(conn: PGconn): number {
  let SSL_context: SSL_CTX = null;
  let have_homedir: boolean = false;
  let have_cert: boolean = false;
  let have_rootcert: boolean = false;
  const homedir = newBytes(1024);
  // We'll need the home directory if any of the relevant parameters are
  // defaulted.  If pqGetHomeDirectory fails, act as though none of the
  // files could be found.
  if (!(conn.sslcert !== null && strlen(conn.sslcert) > 0) || !(conn.sslkey !== null && strlen(conn.sslkey) > 0) || !(conn.sslrootcert !== null && strlen(conn.sslrootcert) > 0) || !(conn.sslcrl !== null && strlen(conn.sslcrl) > 0 || conn.sslcrldir !== null && strlen(conn.sslcrldir) > 0)) {
    have_homedir = pqGetHomeDirectory(homedir, 1024);
  } else {
    // won't need it
    have_homedir = false;
  }
  // Create a new SSL_CTX object.
  //
  // We used to share a single SSL_CTX between all connections, but it was
  // complicated if connections used different certificates. So now we
  // create a separate context for each connection, and accept the overhead.
  SSL_context = SSL_CTX_new(SSLv23_method());
  if (SSL_context === null) {
    const err: Ptr = SSLerrmessage(ERR_get_error());
    libpq_append_conn_error(conn, "could not create SSL context: %s", err);
    SSLerrfree(err);
    return -1;
  }
  // Delegate the client cert password prompt to the libpq wrapper callback
  // if any is defined.
  //
  // If the application hasn't installed its own and the sslpassword
  // parameter is non-null, we install ours now to make sure we supply
  // PGconn->sslpassword to OpenSSL instead of letting it prompt on stdin.
  //
  // This will replace OpenSSL's default PEM_def_callback (which prompts on
  // stdin), but we're only setting it for this SSL context so it's
  // harmless.
  if (PQsslKeyPassHook !== null || conn.sslpassword !== null && strlen(conn.sslpassword) > 0) {
    SSL_CTX_set_default_passwd_cb(SSL_context, PQssl_passwd_cb);
    SSL_CTX_set_default_passwd_cb_userdata(SSL_context, conn);
  }
  // Disable old protocol versions
  SSL_CTX_set_options(SSL_context, SSL_OP_NO_SSLv2 | SSL_OP_NO_SSLv3);
  // Set the minimum and maximum protocol versions if necessary
  if (conn.ssl_min_protocol_version !== null && strlen(conn.ssl_min_protocol_version) !== 0) {
    let ssl_min_ver: number = 0;
    ssl_min_ver = ssl_protocol_version_to_openssl(conn.ssl_min_protocol_version);
    if (ssl_min_ver === -1) {
      libpq_append_conn_error(conn, "invalid value \"%s\" for minimum SSL protocol version", conn.ssl_min_protocol_version);
      SSL_CTX_free(SSL_context);
      return -1;
    }
    if (SSL_CTX_set_min_proto_version(SSL_context, ssl_min_ver) === 0) {
      const err: Ptr = SSLerrmessage(ERR_get_error());
      libpq_append_conn_error(conn, "could not set minimum SSL protocol version: %s", err);
      SSLerrfree(err);
      SSL_CTX_free(SSL_context);
      return -1;
    }
  }
  if (conn.ssl_max_protocol_version !== null && strlen(conn.ssl_max_protocol_version) !== 0) {
    let ssl_max_ver: number = 0;
    ssl_max_ver = ssl_protocol_version_to_openssl(conn.ssl_max_protocol_version);
    if (ssl_max_ver === -1) {
      libpq_append_conn_error(conn, "invalid value \"%s\" for maximum SSL protocol version", conn.ssl_max_protocol_version);
      SSL_CTX_free(SSL_context);
      return -1;
    }
    if (SSL_CTX_set_max_proto_version(SSL_context, ssl_max_ver) === 0) {
      const err: Ptr = SSLerrmessage(ERR_get_error());
      libpq_append_conn_error(conn, "could not set maximum SSL protocol version: %s", err);
      SSLerrfree(err);
      SSL_CTX_free(SSL_context);
      return -1;
    }
  }
  // Disable OpenSSL's moving-write-buffer sanity check, because it causes
  // unnecessary failures in nonblocking send cases.
  SSL_CTX_set_mode(SSL_context, SSL_MODE_ACCEPT_MOVING_WRITE_BUFFER);
  const fnbuf = newBytes(1024);
  // If the root cert file exists, load it so we can perform certificate
  // verification. If sslmode is "verify-full" we will also do further
  // verification after the connection has been completed.
  if (conn.sslrootcert !== null && strlen(conn.sslrootcert) > 0) {
    strlcpy(fnbuf, conn.sslrootcert, 1024);
  } else if (have_homedir) {
    pg_snprintf(fnbuf, 1024, "%s/%s", homedir, ".postgresql/root.crt");
  } else {
    fnbuf.$m.i8[fnbuf.$o] = 0 /* \x0 */;
  }
  const buf = new stat_();
  if (strcmp(fnbuf, $("system")) === 0) {
    // The "system" sentinel value indicates that we should load whatever
    // root certificates are installed for use by OpenSSL; these locations
    // differ by platform. Note that the default system locations may be
    // further overridden by the SSL_CERT_DIR and SSL_CERT_FILE
    // environment variables.
    if (SSL_CTX_set_default_verify_paths(SSL_context) !== 1) {
      const err: Ptr = SSLerrmessage(ERR_get_error());
      libpq_append_conn_error(conn, "could not load system root certificate paths: %s", err);
      SSLerrfree(err);
      SSL_CTX_free(SSL_context);
      return -1;
    }
    have_rootcert = true;
  } else if (fnbuf.$m.i8[fnbuf.$o] !== 0 /* \x0 */ && stat(fnbuf, buf) === 0) {
    let cvstore: X509_STORE = null;
    if (SSL_CTX_load_verify_locations(SSL_context, fnbuf, null) !== 1) {
      const err: Ptr = SSLerrmessage(ERR_get_error());
      libpq_append_conn_error(conn, "could not read root certificate file \"%s\": %s", fnbuf, err);
      SSLerrfree(err);
      SSL_CTX_free(SSL_context);
      return -1;
    }
    if ((cvstore = SSL_CTX_get_cert_store(SSL_context)) !== null) {
      let fname: Ptr = null;
      let dname: Ptr = null;
      if (conn.sslcrl !== null && strlen(conn.sslcrl) > 0) {
        fname = conn.sslcrl;
      }
      if (conn.sslcrldir !== null && strlen(conn.sslcrldir) > 0) {
        dname = conn.sslcrldir;
      }
      // defaults to use the default CRL file
      if (fname === null && dname === null && have_homedir) {
        pg_snprintf(fnbuf, 1024, "%s/%s", homedir, ".postgresql/root.crl");
        fname = fnbuf;
      }
      // Set the flags to check against the complete CRL chain
      if ((fname !== null || dname !== null) && X509_STORE_load_locations(cvstore, fname, dname) === 1) {
        X509_STORE_set_flags(cvstore, X509_V_FLAG_CRL_CHECK | X509_V_FLAG_CRL_CHECK_ALL);
      }
      // if not found, silently ignore;  we do not require CRL
      ERR_clear_error();
    }
    have_rootcert = true;
  } else {
    // stat() failed; assume root file doesn't exist.  If sslmode is
    // verify-ca or verify-full, this is an error.  Otherwise, continue
    // without performing any server cert verification.
    if (conn.sslmode.$i8(0) === 118 /* 'v' */) {
      // "verify-ca" or "verify-full"
      // The only way to reach here with an empty filename is if
      // pqGetHomeDirectory failed.  That's a sufficiently unusual case
      // that it seems worth having a specialized error message for it.
      if (fnbuf.$m.i8[fnbuf.$o] === 0 /* \x0 */) {
        libpq_append_conn_error(conn, "could not get home directory to locate root certificate file\nEither provide the file, use the system's trusted roots with sslrootcert=system, or change sslmode to disable server certificate verification.");
      } else {
        libpq_append_conn_error(conn, "root certificate file \"%s\" does not exist\nEither provide the file, use the system's trusted roots with sslrootcert=system, or change sslmode to disable server certificate verification.", fnbuf);
      }
      SSL_CTX_free(SSL_context);
      return -1;
    }
    have_rootcert = false;
  }
  // Read the client certificate file
  if (conn.sslcert !== null && strlen(conn.sslcert) > 0) {
    strlcpy(fnbuf, conn.sslcert, 1024);
  } else if (have_homedir) {
    pg_snprintf(fnbuf, 1024, "%s/%s", homedir, ".postgresql/postgresql.crt");
  } else {
    fnbuf.$m.i8[fnbuf.$o] = 0 /* \x0 */;
  }
  if (conn.sslcertmode.$i8(0) === 100 /* 'd' */) {
    // disable
    // don't send a client cert even if we have one
    have_cert = false;
  } else {
    if (fnbuf.$m.i8[fnbuf.$o] === 0 /* \x0 */) {
      // no home directory, proceed without a client cert
      have_cert = false;
    } else {
      if (stat(fnbuf, buf) !== 0) {
        // If file is not present, just go on without a client cert; server
        // might or might not accept the connection.  Any other error,
        // however, is grounds for complaint.
        if (errno !== ENOENT && errno !== ENOTDIR) {
          const sebuf = newBytes(256);
          libpq_append_conn_error(conn, "could not open certificate file \"%s\": %s", fnbuf, pg_strerror_r(errno, sebuf, 256));
          SSL_CTX_free(SSL_context);
          return -1;
        }
        have_cert = false;
      } else {
        // Cert file exists, so load it. Since OpenSSL doesn't provide the
        // equivalent of "SSL_use_certificate_chain_file", we have to load it
        // into the SSL context, rather than the SSL object.
        if (SSL_CTX_use_certificate_chain_file(SSL_context, fnbuf) !== 1) {
          const err: Ptr = SSLerrmessage(ERR_get_error());
          libpq_append_conn_error(conn, "could not read certificate file \"%s\": %s", fnbuf, err);
          SSLerrfree(err);
          SSL_CTX_free(SSL_context);
          return -1;
        }
        // need to load the associated private key, too
        have_cert = true;
      }
    }
  }
  // The SSL context is now loaded with the correct root and client
  // certificates. Create a connection-specific SSL object. The private key
  // is loaded directly into the SSL object. (We could load the private key
  // into the context, too, but we have done it this way historically, and
  // it doesn't really matter.)
  if ((conn.ssl = SSL_new(SSL_context)) === null || SSL_set_ex_data(conn.ssl, 0, conn) === 0 || ssl_set_pgconn_bio(conn) === 0) {
    const err: Ptr = SSLerrmessage(ERR_get_error());
    libpq_append_conn_error(conn, "could not establish SSL connection: %s", err);
    SSLerrfree(err);
    SSL_CTX_free(SSL_context);
    return -1;
  }
  conn.ssl_in_use = true;
  // If SSL key logging is requested, set up the callback if a compatible
  // version of OpenSSL is used and libpq was compiled to support it.
  if (conn.sslkeylogfile !== null && strlen(conn.sslkeylogfile) > 0) {
    SSL_CTX_set_keylog_callback(SSL_context, SSL_CTX_keylog_cb);
  }
  // SSL contexts are reference counted by OpenSSL. We can free it as soon
  // as we have created the SSL object, and it will stick around for as long
  // as it's actually needed.
  SSL_CTX_free(SSL_context);
  SSL_context = null;
  // Set Server Name Indication (SNI), if enabled by connection parameters.
  // Per RFC 6066, do not set it if the host is a literal IP address (IPv4
  // or IPv6).
  if (conn.sslsni !== null && conn.sslsni.$i8(0) === 49 /* '1' */) {
    const host: Ptr = pg_conn_host.at(conn.connhost, conn.whichhost).host;
    if (host !== null && host.$m.i8[host.$o] !== 0 && !(strspn(host, $("0123456789.")) === strlen(host) || strchr(host, 58 /* ':' */) !== null)) {
      if (SSL_set_tlsext_host_name(conn.ssl, host) !== 1) {
        const err: Ptr = SSLerrmessage(ERR_get_error());
        libpq_append_conn_error(conn, "could not set SSL Server Name Indication (SNI): %s", err);
        SSLerrfree(err);
        return -1;
      }
    }
  }
  {
    // Set ALPN
    let retval: number = 0;
    retval = SSL_set_alpn_protos(conn.ssl, alpn_protos, 11);
    if (retval !== 0) {
      const err: Ptr = SSLerrmessage(ERR_get_error());
      libpq_append_conn_error(conn, "could not set SSL ALPN extension: %s", err);
      SSLerrfree(err);
      return -1;
    }
  }
  // Read the SSL key. If a key is specified, treat it as an engine:key
  // combination if there is colon present - we don't support files with
  // colon in the name. The exception is if the second character is a colon,
  // in which case it can be a Windows filename with drive specification.
  if (have_cert && conn.sslkey !== null && strlen(conn.sslkey) > 0) {
    {
      // USE_SSL_ENGINE
      // PGSSLKEY is not an engine, treat it as a filename
      strlcpy(fnbuf, conn.sslkey, 1024);
    }
  } else if (have_homedir) {
    // No PGSSLKEY specified, load default file
    pg_snprintf(fnbuf, 1024, "%s/%s", homedir, ".postgresql/postgresql.key");
  } else {
    fnbuf.$m.i8[fnbuf.$o] = 0 /* \x0 */;
  }
  if (have_cert && fnbuf.$m.i8[fnbuf.$o] !== 0 /* \x0 */) {
    // read the client key from file
    if (stat(fnbuf, buf) !== 0) {
      if (errno === ENOENT) {
        libpq_append_conn_error(conn, "certificate present, but not private key file \"%s\"", fnbuf);
      } else {
        libpq_append_conn_error(conn, "could not stat private key file \"%s\": %m", fnbuf);
      }
      return -1;
    }
    // Key file must be a regular file
    if (!((buf.st_mode & 61440) === 32768)) {
      libpq_append_conn_error(conn, "private key file \"%s\" is not a regular file", fnbuf);
      return -1;
    }
    // Refuse to load world-readable key files.  We accept root-owned
    // files with mode 0640 or less, so that we can access system-wide
    // certificates if we have a supplementary group membership that
    // allows us to read 'em.  For files with non-root ownership, require
    // mode 0600 or less.  We need not check the file's ownership exactly;
    // if we're able to read it despite it having such restrictive
    // permissions, it must have the right ownership.
    //
    // Note: be very careful about tightening these rules.  Some people
    // expect, for example, that a client process running as root should
    // be able to use a non-root-owned key file.
    //
    // Note that roughly similar checks are performed in
    // src/backend/libpq/be-secure-common.c so any changes here may need
    // to be made there as well.  However, this code caters for the case
    // of current user == root, while that code does not.
    //
    // Ideally we would do similar permissions checks on Windows, but it
    // is not clear how that would work since Unix-style permissions may
    // not be available.
    if (buf.st_uid === 0 ? buf.st_mode & (S_IWGRP | S_IXGRP | S_IRWXO) : buf.st_mode & (S_IRWXG | S_IRWXO)) {
      libpq_append_conn_error(conn, "private key file \"%s\" has group or world access; file must have permissions u=rw (0600) or less if owned by the current user, or permissions u=rw,g=r (0640) or less if owned by root", fnbuf);
      return -1;
    }
    if (SSL_use_PrivateKey_file(conn.ssl, fnbuf, SSL_FILETYPE_PEM) !== 1) {
      const err: Ptr = SSLerrmessage(ERR_get_error());
      // We'll try to load the file in DER (binary ASN.1) format, and if
      // that fails too, report the original error. This could mask
      // issues where there's something wrong with a DER-format cert,
      // but we'd have to duplicate openssl's format detection to be
      // smarter than this. We can't just probe for a leading -----BEGIN
      // because PEM can have leading non-matching lines and blanks.
      // OpenSSL doesn't expose its get_name(...) and its PEM routines
      // don't differentiate between failure modes in enough detail to
      // let us tell the difference between "not PEM, try DER" and
      // "wrong password".
      if (SSL_use_PrivateKey_file(conn.ssl, fnbuf, SSL_FILETYPE_ASN1) !== 1) {
        libpq_append_conn_error(conn, "could not load private key file \"%s\": %s", fnbuf, err);
        SSLerrfree(err);
        return -1;
      }
      SSLerrfree(err);
    }
  }
  // verify that the cert and key go together
  if (have_cert && SSL_check_private_key(conn.ssl) !== 1) {
    const err: Ptr = SSLerrmessage(ERR_get_error());
    libpq_append_conn_error(conn, "certificate does not match private key file \"%s\": %s", fnbuf, err);
    SSLerrfree(err);
    return -1;
  }
  // If a root cert was loaded, also set our certificate verification
  // callback.
  if (have_rootcert) {
    SSL_set_verify(conn.ssl, SSL_VERIFY_PEER, verify_cb);
  }
  // Set compression option if necessary.
  if (conn.sslcompression !== null && conn.sslcompression.$i8(0) === 48 /* '0' */) {
    SSL_set_options(conn.ssl, SSL_OP_NO_COMPRESSION);
  } else {
    SSL_clear_options(conn.ssl, SSL_OP_NO_COMPRESSION);
  }
  return 0;
}

/** Attempt to negotiate SSL connection. */
export function open_client_SSL(conn: PGconn): PostgresPollingStatusType {
  let r: number = 0;
  set_errno(0);
  ERR_clear_error();
  r = SSL_connect(conn.ssl);
  if (r <= 0) {
    const save_errno: number = errno;
    const err: number = SSL_get_error(conn.ssl, r);
    let ecode: number = 0;
    ecode = ERR_get_error();
    switch (err) {
      case SSL_ERROR_WANT_READ:
        return PGRES_POLLING_READING;
      case SSL_ERROR_WANT_WRITE:
        return PGRES_POLLING_WRITING;
      case SSL_ERROR_SYSCALL:
        {
          let vcode: number = 0;
          vcode = SSL_get_verify_result(conn.ssl);
          // If we get an X509 error here for failing to load the
          // local issuer cert, without an error in the socket layer
          // it means that verification failed due to a missing
          // system CA pool without it being a protocol error. We
          // inspect the sslrootcert setting to ensure that the user
          // was using the system CA pool. For other errors, log
          // them using the normal SYSCALL logging.
          if (save_errno === 0 && vcode === X509_V_ERR_UNABLE_TO_GET_ISSUER_CERT_LOCALLY && strcmp(conn.sslrootcert, $("system")) === 0) {
            libpq_append_conn_error(conn, "SSL error: certificate verify failed: %s", X509_verify_cert_error_string(vcode | 0));
          } else {
            if (r === -1 && save_errno !== 0) {
              const sebuf = newBytes(256);
              libpq_append_conn_error(conn, "SSL SYSCALL error: %s", pg_strerror_r(save_errno, sebuf, 256));
            } else {
              libpq_append_conn_error(conn, "SSL SYSCALL error: EOF detected");
            }
          }
          pgtls_close(conn);
          return PGRES_POLLING_FAILED;
        }
      case SSL_ERROR_SSL:
        {
          const err: Ptr = SSLerrmessage(ecode);
          libpq_append_conn_error(conn, "SSL error: %s", err);
          SSLerrfree(err);
          switch (and64(ecode, 0x80000000) !== 0 ? ecode & 0x7fffffff | 0 : ecode & 0x7fffff | 0) {
            // UNSUPPORTED_PROTOCOL, WRONG_VERSION_NUMBER, and
            // TLSV1_ALERT_PROTOCOL_VERSION have been observed
            // when trying to communicate with an old OpenSSL
            // library, or when the client and server specify
            // disjoint protocol ranges.
            // NO_PROTOCOLS_AVAILABLE occurs if there's a
            // local misconfiguration (which can happen
            // despite our checks, if openssl.cnf injects a
            // limit we didn't account for).  It's not very
            // clear what would make OpenSSL return the other
            // codes listed here, but a hint about protocol
            // versions seems like it's appropriate for all.
            case SSL_R_NO_PROTOCOLS_AVAILABLE:
            case SSL_R_UNSUPPORTED_PROTOCOL:
            case SSL_R_BAD_PROTOCOL_VERSION_NUMBER:
            case SSL_R_UNKNOWN_PROTOCOL:
            case SSL_R_UNKNOWN_SSL_VERSION:
            case SSL_R_UNSUPPORTED_SSL_VERSION:
            case SSL_R_WRONG_SSL_VERSION:
            case SSL_R_WRONG_VERSION_NUMBER:
            case SSL_R_TLSV1_ALERT_PROTOCOL_VERSION:
            case SSL_R_VERSION_TOO_HIGH:
            case SSL_R_VERSION_TOO_LOW:
              libpq_append_conn_error(conn, "This may indicate that the server does not support any SSL protocol version between %s and %s.", conn.ssl_min_protocol_version ? conn.ssl_min_protocol_version : $("TLSv1"), conn.ssl_max_protocol_version ? conn.ssl_max_protocol_version : $("TLSv1.3"));
              break;
            default:
              break;
          }
          pgtls_close(conn);
          return PGRES_POLLING_FAILED;
        }
      default:
        libpq_append_conn_error(conn, "unrecognized SSL error code: %d", err);
        pgtls_close(conn);
        return PGRES_POLLING_FAILED;
    }
  }
  // ALPN is mandatory with direct SSL connections
  if (conn.current_enc_method === ENC_SSL && conn.sslnegotiation.$i8(0) === 100 /* 'd' */) {
    const selected = [null] as Arr<Ptr>;
    const len = [0];
    SSL_get0_alpn_selected(conn.ssl, selected, len);
    if (selected[0] === null) {
      libpq_append_conn_error(conn, "direct SSL connection was established without ALPN protocol negotiation extension");
      pgtls_close(conn);
      return PGRES_POLLING_FAILED;
    }
    // We only support one protocol so that's what the negotiation should
    // always choose, but doesn't hurt to check.
    if (len[0] !== strlen($("postgresql")) || memcmp(selected[0], $("postgresql"), strlen($("postgresql"))) !== 0) {
      libpq_append_conn_error(conn, "SSL connection was established with unexpected ALPN protocol");
      pgtls_close(conn);
      return PGRES_POLLING_FAILED;
    }
  }
  // We already checked the server certificate in initialize_SSL() using
  // SSL_CTX_set_verify(), if root.crt exists.
  // get server certificate
  conn.peer = SSL_get_peer_certificate(conn.ssl);
  if (conn.peer === null) {
    const err: Ptr = SSLerrmessage(ERR_get_error());
    libpq_append_conn_error(conn, "certificate could not be obtained: %s", err);
    SSLerrfree(err);
    pgtls_close(conn);
    return PGRES_POLLING_FAILED;
  }
  if (!pq_verify_peer_name_matches_certificate(conn)) {
    pgtls_close(conn);
    return PGRES_POLLING_FAILED;
  }
  // SSL handshake is complete
  return PGRES_POLLING_OK;
}

export function pgtls_close(conn: PGconn): void {
  if (conn.ssl_in_use) {
    if (conn.ssl) {
      // We can't destroy everything SSL-related here due to the
      // possible later calls to OpenSSL routines which may need our
      // thread callbacks, so set a flag here and check at the end.
      SSL_shutdown(conn.ssl);
      SSL_free(conn.ssl);
      conn.ssl = null;
      conn.ssl_in_use = false;
      conn.ssl_handshake_started = false;
    }
    if (conn.peer) {
      X509_free(conn.peer);
      conn.peer = null;
    }
  }
}

// Obtain reason string for passed SSL errcode
//
// ERR_get_error() is used by caller to get errcode to pass here.
// The result must be freed after use, using SSLerrfree.
//
// Some caution is needed here since ERR_reason_error_string will return NULL
// if it doesn't recognize the error code, or (in OpenSSL >= 3) if the code
// represents a system errno value.  We don't want to return NULL ever.
export const ssl_nomem: Ptr = charArray("out of memory allocating error description", 43);

export function SSLerrmessage(ecode: number): Ptr {
  let errreason: Ptr = null;
  let errbuf: Ptr = null;
  errbuf = malloc(SSL_ERR_LEN);
  if (errbuf === null) {
    return ssl_nomem;
  }
  if (ecode === 0) {
    pg_snprintf(errbuf, SSL_ERR_LEN, "no SSL error reported");
    return errbuf;
  }
  errreason = ERR_reason_error_string(ecode >>> 0);
  if (errreason !== null) {
    strlcpy(errbuf, errreason, SSL_ERR_LEN);
    return errbuf;
  }
  // Server aborted the connection with TLS "no_application_protocol" alert.
  // The ERR_reason_error_string() function doesn't give any error string
  // for that for some reason, so do it ourselves.  See
  // https://github.com/openssl/openssl/issues/24300.  This is available in
  // OpenSSL 1.1.0 and later, as well as in LibreSSL 3.4.3 (OpenBSD 7.0) and
  // later.
  if ((shr64(ecode, 23) & 0xff | 0) === ERR_LIB_SSL && (and64(ecode, 0x80000000) !== 0 ? ecode & 0x7fffffff | 0 : ecode & 0x7fffff | 0) === SSL_AD_REASON_OFFSET + SSL_AD_NO_APPLICATION_PROTOCOL) {
    pg_snprintf(errbuf, SSL_ERR_LEN, "no application protocol");
    return errbuf;
  }
  // In OpenSSL 3.0.0 and later, ERR_reason_error_string does not map system
  // errno values anymore.  (See OpenSSL source code for the explanation.)
  // We can cover that shortcoming with this bit of code.  Older OpenSSL
  // versions don't have the ERR_SYSTEM_ERROR macro, but that's okay because
  // they don't have the shortcoming either.
  if (and64(ecode, 0x80000000) !== 0) {
    pg_strerror_r(and64(ecode, 0x80000000) !== 0 ? ecode & 0x7fffffff | 0 : ecode & 0x7fffff | 0, errbuf, SSL_ERR_LEN);
    return errbuf;
  }
  // No choice but to report the numeric ecode
  pg_snprintf(errbuf, SSL_ERR_LEN, "SSL error code %lu", ecode);
  return errbuf;
}

export function SSLerrfree(buf: Ptr): void {
  if (!samePtr(buf, ssl_nomem)) {
    free(buf);
  }
}

// SSL information functions

/** Return pointer to OpenSSL object. */
export function PQgetssl(conn: PGconn): any {
  if (conn === null) {
    return null;
  }
  return conn.ssl;
}

export function PQsslStruct(conn: PGconn, struct_name: Ptr): any {
  if (conn === null) {
    return null;
  }
  if (strcmp(struct_name, $("OpenSSL")) === 0) {
    return conn.ssl;
  }
  return null;
}

let PQsslAttributeNames$openssl_attrs: Arr<Ptr> = [$("library"), $("key_bits"), $("cipher"), $("compression"), $("protocol"), $("alpn"), null];
let PQsslAttributeNames$empty_attrs: Arr<Ptr> = [null];

export function PQsslAttributeNames(conn: PGconn): Arr<Ptr> {
  if (conn === null) {
    // Return attributes of default SSL library
    return PQsslAttributeNames$openssl_attrs;
  }
  // No attrs for unencrypted connection
  if (conn.ssl === null) {
    return PQsslAttributeNames$empty_attrs;
  }
  return PQsslAttributeNames$openssl_attrs;
}

let PQsslAttribute$sslbits_str: Ptr = newBytes(12);
let PQsslAttribute$alpn_str: Ptr = newBytes(256);

export function PQsslAttribute(conn: PGconn, attribute_name: Ptr): Ptr {
  if (conn === null) {
    // PQsslAttribute(NULL, "library") reports the default SSL library
    if (strcmp(attribute_name, $("library")) === 0) {
      return $("OpenSSL");
    }
    return null;
  }
  // All attributes read as NULL for a non-encrypted connection
  if (conn.ssl === null) {
    return null;
  }
  if (strcmp(attribute_name, $("library")) === 0) {
    return $("OpenSSL");
  }
  if (strcmp(attribute_name, $("key_bits")) === 0) {
    const sslbits = [0];
    SSL_get_cipher_bits(conn.ssl, sslbits);
    pg_snprintf(PQsslAttribute$sslbits_str, 12, "%d", sslbits[0]);
    return PQsslAttribute$sslbits_str;
  }
  if (strcmp(attribute_name, $("cipher")) === 0) {
    return SSL_get_cipher(conn.ssl);
  }
  if (strcmp(attribute_name, $("compression")) === 0) {
    return SSL_get_current_compression(conn.ssl) ? $("on") : $("off");
  }
  if (strcmp(attribute_name, $("protocol")) === 0) {
    return SSL_get_version(conn.ssl);
  }
  if (strcmp(attribute_name, $("alpn")) === 0) {
    const data = [null] as Arr<Ptr>;
    const len = [0];
    // alpn doesn't support longer than 255
    // bytes
    SSL_get0_alpn_selected(conn.ssl, data, len);
    if (data[0] === null || len[0] === 0 || len[0] > 255) {
      return $("");
    }
    memcpy(PQsslAttribute$alpn_str, data[0], len[0]);
    PQsslAttribute$alpn_str.$m.i8[PQsslAttribute$alpn_str.$o + len[0]] = 0;
    return PQsslAttribute$alpn_str;
  }
  return null; // unknown attribute
}

// Private substitute BIO: this does the sending and receiving using
// pqsecure_raw_write() and pqsecure_raw_read() instead, to allow those
// functions to disable SIGPIPE and give better error messages on I/O errors.
//
// These functions are closely modelled on the standard socket BIO in OpenSSL;
// see sock_read() and sock_write() in OpenSSL's crypto/bio/bss_sock.c.
// protected by ssl_config_mutex
export let pgconn_bio_method_ptr: BIO_METHOD = null;
export function set_pgconn_bio_method_ptr(v: BIO_METHOD): BIO_METHOD { return (pgconn_bio_method_ptr = v); }

export function pgconn_bio_read(h: BIO, buf: Ptr, size: number): number {
  const conn: PGconn = BIO_get_data(h);
  let res: number = 0;
  res = pqsecure_raw_read(conn, buf, size) | 0;
  BIO_clear_retry_flags(h);
  conn.last_read_was_eof = res === 0;
  if (res < 0) {
    // If we were interrupted, tell caller to retry
    switch (errno) {
      case EAGAIN:
      case EINTR:
        BIO_set_retry_read(h);
        break;
      default:
        break;
    }
  }
  if (res > 0) {
    conn.ssl_handshake_started = true;
  }
  return res;
}

export function pgconn_bio_write(h: BIO, buf: Ptr, size: number): number {
  let res: number = 0;
  res = pqsecure_raw_write(BIO_get_data(h), buf, size) | 0;
  BIO_clear_retry_flags(h);
  if (res < 0) {
    // If we were interrupted, tell caller to retry
    switch (errno) {
      case EAGAIN:
      case EINTR:
        BIO_set_retry_write(h);
        break;
      default:
        break;
    }
  }
  return res;
}

export function pgconn_bio_ctrl(h: BIO, cmd: number, num: number, ptr: any): number {
  let res: number = 0;
  const conn: PGconn = BIO_get_data(h);
  switch (cmd) {
    case BIO_CTRL_EOF:
      // This should not be needed. pgconn_bio_read already has a way to
      // signal EOF to OpenSSL. However, OpenSSL made an undocumented,
      // backwards-incompatible change and now expects EOF via BIO_ctrl.
      // See https://github.com/openssl/openssl/issues/8208
      res = +conn.last_read_was_eof;
      break;
    case BIO_CTRL_FLUSH:
      // libssl expects all BIOs to support BIO_flush.
      res = 1;
      break;
    default:
      res = 0;
      break;
  }
  return res;
}

export function pgconn_bio_method(): BIO_METHOD {
  let res: BIO_METHOD = null;
  err: {
    if (pthread_mutex_lock(ssl_config_mutex)) {
      return null;
    }
    res = pgconn_bio_method_ptr;
    if (pgconn_bio_method_ptr === null) {
      let my_bio_index: number = 0;
      my_bio_index = BIO_get_new_index();
      if (my_bio_index === -1) {
        break err;
      }
      my_bio_index |= BIO_TYPE_SOURCE_SINK;
      res = BIO_meth_new(my_bio_index, $("libpq socket"));
      if (res === null) {
        break err;
      }
      // As of this writing, these functions never fail. But check anyway,
      // like OpenSSL's own examples do.
      if (BIO_meth_set_write(res, pgconn_bio_write) === 0 || BIO_meth_set_read(res, pgconn_bio_read) === 0 || BIO_meth_set_ctrl(res, pgconn_bio_ctrl) === 0) {
        break err;
      }
    }
    pgconn_bio_method_ptr = res;
    pthread_mutex_unlock(ssl_config_mutex);
    return res;
  }
  if (res) {
    BIO_meth_free(res);
  }
  pthread_mutex_unlock(ssl_config_mutex);
  return null;
}

export function ssl_set_pgconn_bio(conn: PGconn): number {
  let bio: BIO = null;
  let bio_method: BIO_METHOD = null;
  bio_method = pgconn_bio_method();
  if (bio_method === null) {
    return 0;
  }
  bio = BIO_new(bio_method);
  if (bio === null) {
    return 0;
  }
  BIO_set_data(bio, conn);
  BIO_set_init(bio, 1);
  SSL_set_bio(conn.ssl, bio, bio);
  return 1;
}

/**
 * This is the default handler to return a client cert password from
 * conn->sslpassword. Apps may install it explicitly if they want to
 * prevent openssl from ever prompting on stdin.
 */
export function PQdefaultSSLKeyPassHook_OpenSSL(buf: Ptr, size: number, conn: PGconn): number {
  if (conn !== null && conn.sslpassword !== null) {
    if (strlen(conn.sslpassword) + 1 > size) {
      pg_fprintf(stderr, "WARNING: sslpassword truncated\n");
    }
    strncpy(buf, conn.sslpassword, size);
    buf.$m.i8[buf.$o + (size - 1)] = 0 /* \x0 */;
    return strlen(buf) | 0;
  } else {
    buf.$m.i8[buf.$o] = 0 /* \x0 */;
    return 0;
  }
}

export function PQgetSSLKeyPassHook_OpenSSL(): PQsslKeyPassHook_OpenSSL_type {
  return PQsslKeyPassHook;
}

export function PQsetSSLKeyPassHook_OpenSSL(hook: PQsslKeyPassHook_OpenSSL_type): void {
  PQsslKeyPassHook = hook;
}

/**
 * Supply a password to decrypt a client certificate.
 *
 * This must match OpenSSL type pem_password_cb.
 */
export function PQssl_passwd_cb(buf: Ptr, size: number, rwflag: number, userdata: any): number {
  const conn: PGconn = userdata;
  if (PQsslKeyPassHook) {
    return PQsslKeyPassHook(buf, size, conn);
  } else {
    return PQdefaultSSLKeyPassHook_OpenSSL(buf, size, conn);
  }
}

/**
 * Convert TLS protocol version string to OpenSSL values
 *
 * If a version is passed that is not supported by the current OpenSSL version,
 * then we return -1. If a non-negative value is returned, subsequent code can
 * assume it is working with a supported version.
 *
 * Note: this is rather similar to the backend routine in be-secure-openssl.c,
 * so make sure to update both routines if changing this one.
 */
export function ssl_protocol_version_to_openssl(protocol: Ptr): number {
  if (pg_strcasecmp($("TLSv1"), protocol) === 0) {
    return TLS1_VERSION;
  }
  if (pg_strcasecmp($("TLSv1.1"), protocol) === 0) {
    return TLS1_1_VERSION;
  }
  if (pg_strcasecmp($("TLSv1.2"), protocol) === 0) {
    return TLS1_2_VERSION;
  }
  if (pg_strcasecmp($("TLSv1.3"), protocol) === 0) {
    return TLS1_3_VERSION;
  }
  return -1;
}
