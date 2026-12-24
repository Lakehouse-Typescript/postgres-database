// be-secure-openssl.c
//   functions for OpenSSL support in the backend.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/libpq/be-secure-openssl.c
import { SSLCipherList, SSLCipherSuites, SSLECDHCurve, SSLPreferServerCiphers, secure_raw_read, secure_raw_write, set_ssl_loaded_verify_locations, ssl_ca_file, ssl_cert_file, ssl_crl_dir, ssl_crl_file, ssl_dh_params_file, ssl_key_file, ssl_max_protocol_version, ssl_min_protocol_version, ssl_passphrase_command, ssl_passphrase_command_supports_reload, ssl_sni } from './be-secure.ts';
import { check_ssl_key_file_permissions, load_hosts, run_ssl_passphrase_command } from './be-secure-common.ts';
import { lappend } from '../nodes/list.ts';
import { AllocateFile, FreeFile } from '../storage/file/fd.ts';
import { WaitLatchOrSocket } from '../storage/ipc/latch.ts';
import { errcode, errcode_for_file_access, errcode_for_socket_access, errcontext_msg, errdetail, errdetail_internal, errhint, errmsg, errmsg_internal } from '../utils/error/elog.ts';
import { IsUnderPostmaster } from '../utils/init/globals.ts';
import { pg_any_to_server } from '../utils/mb/mbutils.ts';
import { GetConfigOption } from '../utils/misc/guc.ts';
import { HostsFileName } from '../utils/misc/guc_tables.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextRegisterResetCallback, TopMemoryContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { string_hash } from '../../common/hashfn.ts';
import { pg_clean_ascii } from '../../common/string.ts';
import { appendStringInfo, appendStringInfoChar, initStringInfo } from '../../common/stringinfo.ts';
import { host_cache_hash } from '../../include/lib/generated_types.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { HostsLine } from '../../include/libpq/hba.ts';
import { HOSTSFILE_DISABLED, HOSTSFILE_EMPTY, HOSTSFILE_LOAD_FAILED, HOSTSFILE_LOAD_OK, HOSTSFILE_MISSING, PG_TLS1_1_VERSION, PG_TLS1_2_VERSION, PG_TLS1_3_VERSION, PG_TLS1_VERSION, PG_TLS_ANY } from '../../include/libpq/libpq.ts';
import { PG_UTF8 } from '../../include/mb/pg_wchar.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { ASN1_STRFLGS_ESC_MSB, ASN1_STRFLGS_RFC2253, ASN1_STRFLGS_UTF8_CONVERT, BIO_CLOSE, BIO_CTRL_EOF, BIO_CTRL_FLUSH, BIO_TYPE_SOURCE_SINK, DH_CHECK_P_NOT_PRIME, DH_CHECK_P_NOT_SAFE_PRIME, DH_NOT_SUITABLE_GENERATOR, NID_commonName, NID_md5, NID_sha1, NID_undef, OPENSSL_NPN_NEGOTIATED, SSL_AD_DECODE_ERROR, SSL_AD_INTERNAL_ERROR, SSL_AD_MISSING_EXTENSION, SSL_AD_UNRECOGNIZED_NAME, SSL_CB_ACCEPT_EXIT, SSL_CB_ACCEPT_LOOP, SSL_CB_CONNECT_EXIT, SSL_CB_CONNECT_LOOP, SSL_CB_HANDSHAKE_DONE, SSL_CB_HANDSHAKE_START, SSL_CB_READ_ALERT, SSL_CB_WRITE_ALERT, SSL_CLIENT_HELLO_ERROR, SSL_CLIENT_HELLO_SUCCESS, SSL_ERROR_NONE, SSL_ERROR_SSL, SSL_ERROR_SYSCALL, SSL_ERROR_WANT_READ, SSL_ERROR_WANT_WRITE, SSL_ERROR_ZERO_RETURN, SSL_FILETYPE_PEM, SSL_MODE_ACCEPT_MOVING_WRITE_BUFFER, SSL_OP_CIPHER_SERVER_PREFERENCE, SSL_OP_NO_COMPRESSION, SSL_OP_NO_RENEGOTIATION, SSL_OP_NO_TICKET, SSL_OP_SINGLE_DH_USE, SSL_R_BAD_PROTOCOL_VERSION_NUMBER, SSL_R_NO_PROTOCOLS_AVAILABLE, SSL_R_TLSV1_ALERT_PROTOCOL_VERSION, SSL_R_UNKNOWN_PROTOCOL, SSL_R_UNKNOWN_SSL_VERSION, SSL_R_UNSUPPORTED_PROTOCOL, SSL_R_UNSUPPORTED_SSL_VERSION, SSL_R_VERSION_TOO_HIGH, SSL_R_VERSION_TOO_LOW, SSL_R_WRONG_SSL_VERSION, SSL_R_WRONG_VERSION_NUMBER, SSL_SESS_CACHE_OFF, SSL_TLSEXT_ERR_ALERT_FATAL, SSL_TLSEXT_ERR_NOACK, SSL_TLSEXT_ERR_OK, SSL_VERIFY_CLIENT_ONCE, SSL_VERIFY_PEER, TLS1_1_VERSION, TLS1_2_VERSION, TLS1_3_VERSION, TLS1_VERSION, TLSEXT_NAMETYPE_host_name, TLSEXT_TYPE_server_name, X509_V_FLAG_CRL_CHECK, X509_V_FLAG_CRL_CHECK_ALL, XN_FLAG_RFC2253 } from '../../include/openssl/ssl.ts';
import { pg_nextpower2_64 } from '../../include/port/pg_bitutils.inline.ts';
import { WL_EXIT_ON_PM_DEATH, WL_SOCKET_READABLE, WL_SOCKET_WRITEABLE } from '../../include/storage/waiteventset.ts';
import { EAGAIN, ECONNRESET, EINTR, EWOULDBLOCK } from '../../include/system.ts';
import { MCXT_ALLOC_HUGE, MCXT_ALLOC_ZERO, MemoryContextCallback } from '../../include/utils/palloc.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { WAIT_EVENT_SSL_OPEN_SERVER } from '../../include/utils/wait_event_types.ts';
import { pg_strcasecmp, pg_strncasecmp, pg_tolower } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Layout, Ptr, Struct, allocObjs, and64, byteArray, byteBox, elemAt, intPtr, memcmp, memcpy, newBytes, samePtr, toBytes, toInt8 } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { errno, set_errno, strcmp, strlcpy, strlen } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, MemoryContextAlloc, MemoryContextAllocExtended, palloc, pfree } from '../../runtime/memory.ts';
import { ASN1_INTEGER_to_BN, ASN1_STRING_print_ex, BIO_clear_retry_flags, BIO_free, BIO_get_data, BIO_get_mem_data, BIO_get_mem_ptr, BIO_get_new_index, BIO_meth_free, BIO_meth_new, BIO_meth_set_ctrl, BIO_meth_set_read, BIO_meth_set_write, BIO_new, BIO_new_mem_buf, BIO_printf, BIO_s_mem, BIO_set_close, BIO_set_data, BIO_set_init, BIO_set_retry_read, BIO_set_retry_write, BIO_write, BN_bn2dec, BN_free, DH_check, DH_free, ERR_clear_error, ERR_get_error, ERR_reason_error_string, EVP_get_digestbynid, EVP_sha256, OBJ_nid2ln, OBJ_nid2sn, OBJ_obj2nid, OPENSSL_free, PEM_read_DHparams, PEM_read_bio_DHparams, SSL_CTX_check_private_key, SSL_CTX_free, SSL_CTX_get0_certificate, SSL_CTX_get0_chain_certs, SSL_CTX_get0_privatekey, SSL_CTX_get_cert_store, SSL_CTX_get_client_CA_list, SSL_CTX_load_verify_locations, SSL_CTX_new, SSL_CTX_set1_cert_store, SSL_CTX_set1_groups_list, SSL_CTX_set_alpn_select_cb, SSL_CTX_set_cipher_list, SSL_CTX_set_ciphersuites, SSL_CTX_set_client_CA_list, SSL_CTX_set_client_hello_cb, SSL_CTX_set_default_passwd_cb, SSL_CTX_set_default_passwd_cb_userdata, SSL_CTX_set_info_callback, SSL_CTX_set_max_proto_version, SSL_CTX_set_min_proto_version, SSL_CTX_set_mode, SSL_CTX_set_num_tickets, SSL_CTX_set_options, SSL_CTX_set_session_cache_mode, SSL_CTX_set_tmp_dh, SSL_CTX_use_PrivateKey_file, SSL_CTX_use_certificate_chain_file, SSL_accept, SSL_check_private_key, SSL_client_hello_get0_ext, SSL_dup_CA_list, SSL_free, SSL_get0_alpn_selected, SSL_get_certificate, SSL_get_cipher, SSL_get_cipher_bits, SSL_get_error, SSL_get_ex_data, SSL_get_ex_data_X509_STORE_CTX_idx, SSL_get_peer_certificate, SSL_get_version, SSL_load_client_CA_file, SSL_new, SSL_read, SSL_select_next_proto, SSL_set_bio, SSL_set_client_CA_list, SSL_set_ex_data, SSL_set_verify, SSL_shutdown, SSL_state_string_long, SSL_use_cert_and_key, SSL_write, SSLv23_method, X509_NAME_ENTRY_get_data, X509_NAME_ENTRY_get_object, X509_NAME_entry_count, X509_NAME_get_entry, X509_NAME_get_text_by_NID, X509_NAME_print_ex, X509_STORE_CTX_get_current_cert, X509_STORE_CTX_get_error, X509_STORE_CTX_get_error_depth, X509_STORE_CTX_get_ex_data, X509_STORE_load_locations, X509_STORE_set_flags, X509_digest, X509_free, X509_get_issuer_name, X509_get_serialNumber, X509_get_signature_info, X509_get_subject_name, X509_verify_cert_error_string, ssl_receive_context, ssl_receive_host, ssl_receive_name, ssl_send_context, ssl_send_host, ssl_send_name } from '../../runtime/openssl.ts';
import { pg_snprintf, pg_strerror } from '../../runtime/printf.ts';
import type { HostsFileLoadResult } from '../../include/libpq/libpq.ts';
import type { Port, openssl_tls_init_hook_typ } from '../../include/libpq/libpq-be.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { BUF_MEM } from '../../include/openssl/ssl.ts';
import type { ASN1_INTEGER, BIGNUM, X509_LIST, X509_NAME_LIST } from '../../include/system.ts';
import type { BIO, BIO_METHOD, DH, EVP_MD, EVP_PKEY, SSL, SSL_CTX, X509, X509_NAME, X509_NAME_ENTRY, X509_STORE, X509_STORE_CTX } from '../../runtime/openssl.ts';
import type { FILE } from '../../runtime/stdio.ts';

export const MAXLEN = 71;
export const SH_MAX_SIZE = 4294967296;
export const SH_MAX_FILLFACTOR = 0.98;
export const SH_FILLFACTOR = 0.9;
export const SH_STATUS_EMPTY = 0;
export const SH_STATUS_IN_USE = 1;
export const SH_GROW_MIN_FILLFACTOR = 0.1;

/**
 * Simplehash for tracking configured hostnames to guard against duplicate
 * entries.  Each list of hosts is traversed and added to the hash during
 * parsing and if a duplicate error is detected an error will be thrown.
 */
export class HostCacheEntry extends Struct {
  status: number = 0;
  hostname: Ptr = null;
  $copy(s: any): void { this.status = s.status; this.hostname = s.hostname; }
  $clear(): void { this.status = 0; this.hostname = null; }
  static at(p: HostCacheEntry, i: number): HostCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["status", 0, "u32", 0], ["hostname", 8, "ptr", 0]];
}

export class hosts extends Struct {
  sni: List = null;
  no_sni: HostsLine = null;
  default_host: HostsLine = null;
  sni_enabled: boolean = false;
  $copy(s: any): void { this.sni = s.sni; this.no_sni = s.no_sni; this.default_host = s.default_host; this.sni_enabled = s.sni_enabled; }
  $clear(): void { this.sni = null; this.no_sni = null; this.default_host = null; this.sni_enabled = false; }
  static at(p: hosts, i: number): hosts { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["sni", 0, "ptr", 0], ["no_sni", 8, "ptr", 0], ["default_host", 16, "ptr", 0], ["sni_enabled", 24, "bool", 0]];
}

export class CallbackErr extends Struct {
  cert_errdetail: Ptr = null;
  $copy(s: any): void { this.cert_errdetail = s.cert_errdetail; }
  $clear(): void { this.cert_errdetail = null; }
  static at(p: CallbackErr, i: number): CallbackErr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["cert_errdetail", 0, "ptr", 0]];
}

/** For error reports. */
const $c = 'be-secure-openssl.c';

export function host_cache_compute_size(newsize: bigint): bigint {
  let size: bigint = 0n;
  size = newsize > 2n ? newsize : 2n;
  size = pg_nextpower2_64(size);
  if (BigInt.asUintN(64, 16n * size) >= 9223372036854775807n) {
    throw elog(21, 'simplehash.h', 332, 'host_cache_compute_size')("hash table too large");
  }
  return size;
}

export function host_cache_update_parameters(tb: host_cache_hash, newsize: bigint): void {
  const size: bigint = host_cache_compute_size(newsize);
  tb.size = size;
  tb.sizemask = Number(BigInt.asUintN(32, BigInt.asUintN(64, size - 1n)));
  if (tb.size === 4294967296n) {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_MAX_FILLFACTOR) >>> 0;
  } else {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_FILLFACTOR) >>> 0;
  }
}

export function host_cache_initial_bucket(tb: host_cache_hash, hash: number): number {
  return (hash & tb.sizemask) >>> 0;
}

export function host_cache_next(tb: host_cache_hash, curelem: number, startelem: number): number {
  curelem = ((curelem + 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function host_cache_prev(tb: host_cache_hash, curelem: number, startelem: number): number {
  curelem = ((curelem - 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function host_cache_distance(tb: host_cache_hash, optimal: number, bucket: number): number {
  if (optimal <= bucket) {
    return (bucket - optimal) >>> 0;
  } else {
    return Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, tb.size + BigInt(bucket)) - BigInt(optimal))));
  }
}

export function host_cache_entry_hash(tb: host_cache_hash, entry: HostCacheEntry): number {
  return host_cache_pointer(entry.hostname);
}

export function host_cache_allocate(type: host_cache_hash, size: number): any {
  return MemoryContextAllocExtended(type.ctx, size, MCXT_ALLOC_HUGE | MCXT_ALLOC_ZERO);
}

export function host_cache_free(type: host_cache_hash, pointer: any): void {
  pfree(pointer);
}

export function host_cache_create(ctx: MemoryContextData, nelements: number, private_data: any): host_cache_hash {
  let tb: host_cache_hash = null;
  let size: bigint = 0n;
  tb = new host_cache_hash();
  tb.ctx = ctx;
  tb.private_data = private_data;
  size = BigInt(Math.trunc(4294967296 < nelements / 0.9 ? 4294967296 : nelements / 0.9));
  size = host_cache_compute_size(size);
  tb.data = allocObjs(HostCacheEntry, Number(size));
  host_cache_update_parameters(tb, size);
  return tb;
}

export function host_cache_grow(tb: host_cache_hash, newsize: bigint): void {
  const oldsize: bigint = tb.size;
  const olddata: HostCacheEntry = tb.data;
  let newdata: HostCacheEntry = null;
  let i: number = 0;
  let startelem: number = 0;
  let copyelem: number = 0;
  newsize = host_cache_compute_size(newsize);
  tb.data = allocObjs(HostCacheEntry, Number(newsize));
  host_cache_update_parameters(tb, newsize);
  newdata = tb.data;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: HostCacheEntry = HostCacheEntry.at(olddata, i);
    let hash: number = 0;
    let optimal: number = 0;
    if (oldentry.status !== SH_STATUS_IN_USE) {
      startelem = i;
      break;
    }
    hash = host_cache_entry_hash(tb, oldentry);
    optimal = host_cache_initial_bucket(tb, hash);
    if (optimal === i) {
      startelem = i;
      break;
    }
  }
  copyelem = startelem;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: HostCacheEntry = HostCacheEntry.at(olddata, copyelem);
    if (oldentry.status === SH_STATUS_IN_USE) {
      let hash: number = 0;
      let startelem2: number = 0;
      let curelem: number = 0;
      let newentry: HostCacheEntry = null;
      hash = host_cache_entry_hash(tb, oldentry);
      startelem2 = host_cache_initial_bucket(tb, hash);
      curelem = startelem2;
      while (true) {
        newentry = HostCacheEntry.at(newdata, curelem);
        if (newentry.status === SH_STATUS_EMPTY) {
          break;
        }
        curelem = host_cache_next(tb, curelem, startelem2);
      }
      newentry.$set(oldentry);
    }
    copyelem = (copyelem + 1) >>> 0;
    if (BigInt(copyelem) >= oldsize) {
      copyelem = 0;
    }
  }
  host_cache_free(tb, olddata);
}

export function host_cache_insert_hash_internal(tb: host_cache_hash, key: Ptr, hash: number, found: Arr<boolean>): HostCacheEntry {
  let startelem: number = 0;
  let curelem: number = 0;
  let data: HostCacheEntry = null;
  let insertdist: number = 0;
  restart$again: for (;;) {
    insertdist = 0;
    if (tb.members >= tb.grow_threshold) {
      if (tb.size === 4294967296n) {
        throw elog(21, 'simplehash.h', 635, 'host_cache_insert_hash_internal')("hash table size exceeded");
      }
      host_cache_grow(tb, BigInt.asUintN(64, tb.size * 2n));
    }
    data = tb.data;
    startelem = host_cache_initial_bucket(tb, hash);
    curelem = startelem;
    while (true) {
      let curdist: number = 0;
      let curhash: number = 0;
      let curoptimal: number = 0;
      const entry: HostCacheEntry = HostCacheEntry.at(data, curelem);
      if (entry.status === SH_STATUS_EMPTY) {
        tb.members = (tb.members + 1) >>> 0;
        entry.hostname = key;
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      if (pg_strcasecmp(entry.hostname, key) === 0) {
        found[0] = true;
        return entry;
      }
      curhash = host_cache_entry_hash(tb, entry);
      curoptimal = host_cache_initial_bucket(tb, curhash);
      curdist = host_cache_distance(tb, curoptimal, curelem);
      if (insertdist > curdist) {
        let lastentry: HostCacheEntry = entry;
        let emptyelem: number = curelem;
        let moveelem: number = 0;
        let emptydist: number = 0;
        while (true) {
          let emptyentry: HostCacheEntry = null;
          emptyelem = host_cache_next(tb, emptyelem, startelem);
          emptyentry = HostCacheEntry.at(data, emptyelem);
          if (emptyentry.status === SH_STATUS_EMPTY) {
            lastentry = emptyentry;
            break;
          }
          if (++emptydist > 150 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
            tb.grow_threshold = 0;
            continue restart$again;
          }
        }
        moveelem = emptyelem;
        while (moveelem !== curelem) {
          let moveentry: HostCacheEntry = null;
          moveelem = host_cache_prev(tb, moveelem, startelem);
          moveentry = HostCacheEntry.at(data, moveelem);
          lastentry.$set(moveentry);
          lastentry = moveentry;
        }
        tb.members = (tb.members + 1) >>> 0;
        entry.hostname = key;
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      curelem = host_cache_next(tb, curelem, startelem);
      insertdist = (insertdist + 1) >>> 0;
      if (insertdist > 25 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
        tb.grow_threshold = 0;
        continue restart$again;
      }
    }
    break;
  }
}

export function host_cache_insert(tb: host_cache_hash, key: Ptr, found: Arr<boolean>): HostCacheEntry {
  const hash: number = host_cache_pointer(key);
  return host_cache_insert_hash_internal(tb, key, hash, found);
}

// These SSL-related #includes must come after all system-provided headers.
// This ensures that OpenSSL can take care of conflicts with Windows'
// <wincrypt.h> by #undef'ing the conflicting macros.  (We don't directly
// include <wincrypt.h>, but some other Windows headers do.)
// Simplehash for tracking configured hostnames to guard against duplicate
// entries.  Each list of hosts is traversed and added to the hash during
// parsing and if a duplicate error is detected an error will be thrown.
// default init hook can be overridden by a shared library
export let openssl_tls_init_hook: openssl_tls_init_hook_typ = default_openssl_tls_init;
export function set_openssl_tls_init_hook(v: openssl_tls_init_hook_typ): openssl_tls_init_hook_typ { return (openssl_tls_init_hook = v); }

export let SSL_context: SSL_CTX = null;
export function set_SSL_context(v: SSL_CTX): SSL_CTX { return (SSL_context = v); }

export let SSL_hosts_memcxt: MemoryContextData = null;
export function set_SSL_hosts_memcxt(v: MemoryContextData): MemoryContextData { return (SSL_hosts_memcxt = v); }

// List of HostsLine structures containing SSL configurations for
// connections with hostnames defined in the SNI extension.
// The SSL configuration to use for connections without SNI
// The default SSL configuration to use as a fallback in case no hostname
// matches the supplied hostname in the SNI extension.
// Whether the configuration was loaded with ssl_sni enabled.
export let SSL_hosts: hosts = null;
export function set_SSL_hosts(v: hosts): hosts { return (SSL_hosts = v); }

export let dummy_ssl_passwd_cb_called: boolean = false;
export function set_dummy_ssl_passwd_cb_called(v: boolean): boolean { return (dummy_ssl_passwd_cb_called = v); }

export let ssl_is_server_start: boolean = false;
export function set_ssl_is_server_start(v: boolean): boolean { return (ssl_is_server_start = v); }

// Storage for passing certificate verification error logging from the
// callback.

// Public interface

export function be_tls_init(isServerStart: boolean): number {
  let pg_hosts = [null] as Arr<List>;
  let line: ListCell = null;
  let oldcxt: MemoryContextData = null;
  let host_memcxt: MemoryContextData = null;
  let host_memcxt_cb: MemoryContextCallback = null;
  let err_msg = [null] as Arr<Ptr>;
  let res: HostsFileLoadResult = 0;
  let new_hosts: hosts = null;
  let context: SSL_CTX = null;
  let ssl_ver_min: number = 0;
  let ssl_ver_max: number = 0;
  let host_cache: host_cache_hash = null;
  let nloaded: number = 0;
  error: {
    pg_hosts[0] = null;
    host_memcxt = null;
    err_msg[0] = null;
    context = null;
    ssl_ver_min = -1;
    ssl_ver_max = -1;
    host_cache = null;
    nloaded = 0;
    // Since we don't know which host we're using until the ClientHello is
    // sent, ssl_loaded_verify_locations *always* starts out as false. The
    // only place it's set to true is in sni_clienthello_cb().
    set_ssl_loaded_verify_locations(false);
    host_memcxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("hosts file parser context"), 0, 1024, 8192);
    oldcxt = MemoryContextSwitchTo(host_memcxt);
    // Allocate a tentative replacement for SSL_hosts.
    new_hosts = new hosts();
    new_hosts.sni_enabled = ssl_sni;
    // Register a reset callback for the memory context which is responsible
    // for freeing OpenSSL managed allocations upon context deletion.  The
    // callback is allocated here to make sure it gets cleaned up along with
    // the memory context it's registered for.
    host_memcxt_cb = new MemoryContextCallback();
    host_memcxt_cb.func = host_context_cleanup_cb;
    host_memcxt_cb.arg = new_hosts;
    MemoryContextRegisterResetCallback(host_memcxt, host_memcxt_cb);
    // If ssl_sni is enabled, attempt to load and parse TLS configuration from
    // the pg_hosts.conf file with the set of hosts returned as a list.  If
    // there are hosts configured they take precedence over the configuration
    // in postgresql.conf.  Make sure to allocate the parsed rows in their own
    // memory context so that we can delete them easily in case parsing fails.
    // If ssl_sni is disabled then set the state accordingly to make sure we
    // instead parse the config from postgresql.conf.
    //
    // The reason for not doing everything in this if-else conditional is that
    // we want to use the same processing of postgresql.conf for when ssl_sni
    // is off as well as when it's on but the hosts file is missing etc.  Thus
    // we set res to the state and continue with a new conditional instead of
    // duplicating logic and risk it diverging over time.
    if (ssl_sni) {
      // The GUC check hook should have already blocked this but to be on
      // the safe side we double-check here.
      // Attempt to load configuration from pg_hosts.conf
      res = load_hosts(pg_hosts, err_msg);
      // pg_hosts.conf is not required to contain configuration, but if it
      // does we error out in case it fails to load rather than continue to
      // try the postgresql.conf configuration to avoid silently falling
      // back on an undesired configuration.
      if (res === HOSTSFILE_LOAD_FAILED) {
        ereport(isServerStart ? 22 : 15, $c, 236, 'be_tls_init')?.(errcode(22), errmsg("could not load file \"%s\": %s", HostsFileName, err_msg[0] ? err_msg[0] : $("unknown error")));
        break error;
      }
    } else {
      res = HOSTSFILE_DISABLED;
    }
    // Loading and parsing the hosts file was successful, create configs for
    // each host entry and add to the list of hosts to be checked during
    // login.
    if (res === HOSTSFILE_LOAD_OK) {
      for (let line__state = { l: pg_hosts[0], i: 0 } as ForEachState; line__state.l !== null && line__state.i < line__state.l.length ? (line = ListCell.at(line__state.l.elements, line__state.i), 1) : (line = null, 0); line__state.i++) {
        const host: HostsLine = line.ptr_value;
        // The hostname in the config will be set to NULL for the default
        // host as well as in configs used for non-SNI connections.  Lists
        // of hostnames in pg_hosts.conf are not allowed to contain the
        // default '*' entry or a '/no_sni/' entry and this is checked
        // during parsing.  Thus we can inspect the head of the hostnames
        // list for these since they will never be anywhere else.
        if (strcmp(list_nth_cell(host.hostnames, 0).ptr_value, $("*")) === 0) {
          if (new_hosts.default_host) {
            ereport(isServerStart ? 22 : 15, $c, 271, 'be_tls_init')?.(errcode(22), errmsg("multiple default hosts specified"), errcontext_msg("line %d of configuration file \"%s\"", host.linenumber, host.sourcefile));
            break error;
          }
          new_hosts.default_host = host;
        } else if (strcmp(list_nth_cell(host.hostnames, 0).ptr_value, $("/no_sni/")) === 0) {
          if (new_hosts.no_sni) {
            ereport(isServerStart ? 22 : 15, $c, 285, 'be_tls_init')?.(errcode(22), errmsg("multiple no_sni hosts specified"), errcontext_msg("line %d of configuration file \"%s\"", host.linenumber, host.sourcefile));
            break error;
          }
          new_hosts.no_sni = host;
        } else {
          // Check the hostnames for duplicates
          if (host_cache === null) {
            host_cache = host_cache_create(host_memcxt, 32, null);
          }
          {
            let hostname: Ptr = null;
            let hostname__outerloop: Ptr = intPtr(1);
            for (; hostname__outerloop; hostname__outerloop = null) {
              for (let hostname__state = { l: host.hostnames, i: 0 } as ForEachState; hostname__state.l !== null && hostname__state.i < hostname__state.l.length && (hostname = ListCell.at(hostname__state.l.elements, hostname__state.i).ptr_value, true); hostname__state.i++) {
                let entry: HostCacheEntry = null;
                const found = [false];
                entry = host_cache_insert(host_cache, hostname, found);
                if (found[0]) {
                  ereport(isServerStart ? 22 : 15, $c, 309, 'be_tls_init')?.(errcode(22), errmsg("multiple entries for host \"%s\" specified", hostname), errcontext_msg("line %d of configuration file \"%s\"", host.linenumber, host.sourcefile));
                  break error;
                } else {
                  entry.hostname = pstrdup(hostname);
                }
              }
            }
          }
          // At this point we know we have a configuration with a list
          // of distinct 1..n hostnames for literal string matching with
          // the SNI extension from the user.
          new_hosts.sni = lappend(new_hosts.sni, host);
        }
        // Create the SSL context only once the entry has been accepted
        // and added to new_hosts, as the cleanup callback can only free
        // contexts of entries it can reach from there.
        //
        // An EXEC_BACKEND child has no previous configuration to fall
        // back on, so rather than leaving the backend without SSL for all
        // hosts we keep a failed entry without a context.  Connections
        // selecting it will fail the handshake.
        if (init_host_context(host, isServerStart)) {
          nloaded++;
        } else if (!IsUnderPostmaster) {
          break error;
        }
      }
      if (nloaded === 0) {
        break error;
      }
    // If SNI is disabled, then we load configuration from postgresql.conf. If
    // SNI is enabled but the pg_hosts.conf file doesn't exist, or is empty,
    // then we also load the config from postgresql.conf.
    } else if (res === HOSTSFILE_DISABLED || res === HOSTSFILE_EMPTY || res === HOSTSFILE_MISSING) {
      const pgconf: HostsLine = new HostsLine();
      // Copy the configuration from the GUC variables since they aren't
      // guaranteed to survive a failed reload.
      pgconf.ssl_cert = pstrdup(ssl_cert_file);
      pgconf.ssl_key = pstrdup(ssl_key_file);
      pgconf.ssl_ca = pstrdup(ssl_ca_file);
      pgconf.ssl_passphrase_cmd = pstrdup(ssl_passphrase_command);
      pgconf.ssl_passphrase_reload = ssl_passphrase_command_supports_reload;
      if (!init_host_context(pgconf, isServerStart)) {
        break error;
      }
      // If postgresql.conf is used to configure SSL then by definition it
      // will be the default context as we don't have per-host config.
      new_hosts.default_host = pgconf;
    }
    // Make sure we have at least one configuration loaded to use, without
    // that we cannot drive a connection so exit.
    if (new_hosts.sni === null && new_hosts.default_host === null && new_hosts.no_sni === null) {
      ereport(isServerStart ? 22 : 15, $c, 389, 'be_tls_init')?.(errcode(22), errmsg("no SSL configurations loaded"), errhint("If ssl_sni is enabled then add configuration to file \"%s\", else file \"%s\".", HostsFileName, "postgresql.conf"));
      // - translator: The two %s contain filenames
      break error;
    }
    // Create a new SSL context into which we'll load all the configuration
    // settings.  If we fail partway through, we can avoid memory leakage by
    // freeing this context; we don't install it as active until the end.
    //
    // We use SSLv23_method() because it can negotiate use of the highest
    // mutually supported protocol version, while alternatives like
    // TLSv1_2_method() permit only one specific version.  Note that we don't
    // actually allow SSL v2 or v3, only TLS protocols (see below).
    context = SSL_CTX_new(SSLv23_method());
    if (context === null) {
      ereport(isServerStart ? 22 : 15, $c, 413, 'be_tls_init')?.(errmsg("could not create SSL context: %s", SSLerrmessage(ERR_get_error())));
      break error;
    }
    // Disable OpenSSL's moving-write-buffer sanity check, because it causes
    // unnecessary failures in nonblocking send cases.
    SSL_CTX_set_mode(context, SSL_MODE_ACCEPT_MOVING_WRITE_BUFFER);
    if (ssl_min_protocol_version) {
      ssl_ver_min = ssl_protocol_version_to_openssl(ssl_min_protocol_version);
      if (ssl_ver_min === -1) {
        ereport(isServerStart ? 22 : 15, $c, 447, 'be_tls_init')?.(errmsg("\"%s\" setting \"%s\" not supported by this build", "ssl_min_protocol_version", GetConfigOption($("ssl_min_protocol_version"), false, false)));
        // - translator: first %s is a GUC option name, second %s is its value
        break error;
      }
      if (SSL_CTX_set_min_proto_version(context, ssl_ver_min) === 0) {
        ereport(isServerStart ? 22 : 15, $c, 458, 'be_tls_init')?.(errmsg("could not set minimum SSL protocol version"));
        break error;
      }
    }
    if (ssl_max_protocol_version) {
      ssl_ver_max = ssl_protocol_version_to_openssl(ssl_max_protocol_version);
      if (ssl_ver_max === -1) {
        ereport(isServerStart ? 22 : 15, $c, 470, 'be_tls_init')?.(errmsg("\"%s\" setting \"%s\" not supported by this build", "ssl_max_protocol_version", GetConfigOption($("ssl_max_protocol_version"), false, false)));
        // - translator: first %s is a GUC option name, second %s is its value
        break error;
      }
      if (SSL_CTX_set_max_proto_version(context, ssl_ver_max) === 0) {
        ereport(isServerStart ? 22 : 15, $c, 481, 'be_tls_init')?.(errmsg("could not set maximum SSL protocol version"));
        break error;
      }
    }
    // Check compatibility of min/max protocols
    if (ssl_min_protocol_version !== 0 && ssl_max_protocol_version !== 0) {
      // No need to check for invalid values (-1) for each protocol number
      // as the code above would have already generated an error.
      if (ssl_ver_min > ssl_ver_max) {
        ereport(isServerStart ? 22 : 15, $c, 497, 'be_tls_init')?.(errcode(22), errmsg("could not set SSL protocol version range"), errdetail("\"%s\" cannot be higher than \"%s\".", "ssl_min_protocol_version", "ssl_max_protocol_version"));
        break error;
      }
    }
    // Disallow SSL session tickets. OpenSSL use both stateful and stateless
    // tickets for TLSv1.3, and stateless ticket for TLSv1.2. SSL_OP_NO_TICKET
    // is available since 0.9.8f but only turns off stateless tickets. In
    // order to turn off stateful tickets we need SSL_CTX_set_num_tickets,
    // which is available since OpenSSL 1.1.1.  LibreSSL 3.5.4 (from OpenBSD
    // 7.1) introduced this API for compatibility, but doesn't support session
    // tickets at all so it's a no-op there.
    SSL_CTX_set_num_tickets(context, 0);
    SSL_CTX_set_options(context, SSL_OP_NO_TICKET);
    // disallow SSL session caching, too
    SSL_CTX_set_session_cache_mode(context, SSL_SESS_CACHE_OFF);
    // disallow SSL compression
    SSL_CTX_set_options(context, SSL_OP_NO_COMPRESSION);
    // Disallow SSL renegotiation.  This concerns only TLSv1.2 and older
    // protocol versions, as TLSv1.3 has no support for renegotiation.
    // SSL_OP_NO_RENEGOTIATION is available in OpenSSL since 1.1.0h (via a
    // backport from 1.1.1). SSL_OP_NO_CLIENT_RENEGOTIATION is available in
    // LibreSSL since 2.5.1 disallowing all client-initiated renegotiation
    // (this is usually on by default).
    SSL_CTX_set_options(context, SSL_OP_NO_RENEGOTIATION);
    // set up ephemeral DH and ECDH keys
    if (!initialize_dh(context, isServerStart)) {
      break error;
    }
    if (!initialize_ecdh(context, isServerStart)) {
      break error;
    }
    // set up the allowed cipher list for TLSv1.2 and below
    if (SSL_CTX_set_cipher_list(context, SSLCipherList) !== 1) {
      ereport(isServerStart ? 22 : 15, $c, 551, 'be_tls_init')?.(errcode(22), errmsg("could not set the TLSv1.2 cipher list (no valid ciphers available)"));
      break error;
    }
    // Set up the allowed cipher suites for TLSv1.3. If the GUC is an empty
    // string we leave the allowed suites to be the OpenSSL default value.
    if (SSLCipherSuites.$m.i8[SSLCipherSuites.$o]) {
      // set up the allowed cipher suites
      if (SSL_CTX_set_ciphersuites(context, SSLCipherSuites) !== 1) {
        ereport(isServerStart ? 22 : 15, $c, 566, 'be_tls_init')?.(errcode(22), errmsg("could not set the TLSv1.3 cipher suites (no valid ciphers available)"));
        break error;
      }
    }
    // Let server choose order
    if (SSLPreferServerCiphers) {
      SSL_CTX_set_options(context, SSL_OP_CIPHER_SERVER_PREFERENCE);
    }
    // Success!  Replace any existing SSL_context and host configurations.
    if (SSL_context) {
      SSL_CTX_free(SSL_context);
      SSL_context = null;
    }
    MemoryContextSwitchTo(oldcxt);
    if (SSL_hosts_memcxt) {
      MemoryContextDelete(SSL_hosts_memcxt);
    }
    SSL_hosts_memcxt = host_memcxt;
    SSL_hosts = new_hosts;
    SSL_context = context;
    return 0;
  }
  // Clean up by releasing working SSL contexts as well as allocations
  // performed during parsing.  Since all our allocations are done in a
  // local memory context all we need to do is delete it.
  if (context) {
    SSL_CTX_free(context);
  }
  // If the initialization failed, and the ssl_sni setting was changed, we
  // issue a WARNING to indicate that the ssl_sni setting won't match the
  // SSL configuration in use.
  if (SSL_context !== null && SSL_hosts !== null && SSL_hosts.sni_enabled !== ssl_sni) {
    ereport(19, $c, 614, 'be_tls_init')?.(errcode(22), SSL_hosts.sni_enabled ? errmsg("SSL configuration not reloaded, SNI remains on") : errmsg("SSL configuration not reloaded, SNI remains off"), errdetail("The SSL configuration failed to reload; the previous configuration and SNI state will remain active."));
  }
  MemoryContextSwitchTo(oldcxt);
  MemoryContextDelete(host_memcxt);
  return -1;
}

/**
 * host_context_cleanup_cb
 *
 * Memory context reset callback for clearing OpenSSL managed resources when
 * hosts are reloaded and the previous set of configured hosts are freed. As
 * all hosts are allocated in a single context we don't need to free each host
 * individually, just resources managed by OpenSSL.
 */
export function host_context_cleanup_cb(arg: any): void {
  const hosts_: hosts = arg;
  {
    let host: HostsLine = null;
    let host__outerloop: HostsLine = intPtr(1);
    for (; host__outerloop; host__outerloop = null) {
      for (let host__state = { l: hosts_.sni, i: 0 } as ForEachState; host__state.l !== null && host__state.i < host__state.l.length && (host = ListCell.at(host__state.l.elements, host__state.i).ptr_value, true); host__state.i++) {
        if (host.ssl_ctx !== null) {
          SSL_CTX_free(host.ssl_ctx);
        }
      }
    }
  }
  if (hosts_.no_sni !== null && hosts_.no_sni.ssl_ctx !== null) {
    SSL_CTX_free(hosts_.no_sni.ssl_ctx);
  }
  if (hosts_.default_host !== null && hosts_.default_host.ssl_ctx !== null) {
    SSL_CTX_free(hosts_.default_host.ssl_ctx);
  }
}

let init_host_context$init_warned: boolean = false;

export function init_host_context(host: HostsLine, isServerStart: boolean): boolean {
  let ctx: SSL_CTX = null;
  error: {
    ctx = SSL_CTX_new(SSLv23_method());
    if (ctx === null) {
      ereport(isServerStart ? 22 : 15, $c, 661, 'init_host_context')?.(errmsg("could not create SSL context: %s", SSLerrmessage(ERR_get_error())));
      break error;
    }
    // Call init hook (usually to set password callback) in case SNI hasn't
    // been enabled. If SNI is enabled the hook won't operate on the actual
    // TLS context used so it cannot function properly; we warn if one has
    // been installed.
    //
    // If SNI is enabled, we set password callback based what was configured.
    if (!ssl_sni) {
      openssl_tls_init_hook(ctx, isServerStart);
    } else {
      if (openssl_tls_init_hook !== default_openssl_tls_init && !init_host_context$init_warned) {
        ereport(19, $c, 681, 'init_host_context')?.(errcode(22), errmsg("SNI is enabled; installed TLS init hook will be ignored"), errhint("TLS init hooks are incompatible with SNI. Set \"%s\" to \"off\" to make use of the hook that is currently installed, or remove the hook and use per-host passphrase commands in \"%s\".", "ssl_sni", HostsFileName));
        // - translator: first %s is a GUC, second %s contains a filename
        init_host_context$init_warned = true;
      }
      // Set up the password callback, if configured.
      if (isServerStart) {
        if (host.ssl_passphrase_cmd !== null && host.ssl_passphrase_cmd.$i8(0) !== 0) {
          SSL_CTX_set_default_passwd_cb(ctx, ssl_external_passwd_cb);
          SSL_CTX_set_default_passwd_cb_userdata(ctx, host.ssl_passphrase_cmd);
        }
      } else {
        // If ssl_passphrase_reload is true then ssl_passphrase_cmd cannot
        // be NULL due to their parsing order, but just in case and to
        // self-document the code we replicate the nullness checks.
        if (host.ssl_passphrase_reload && (host.ssl_passphrase_cmd !== null && host.ssl_passphrase_cmd.$i8(0) !== 0)) {
          SSL_CTX_set_default_passwd_cb(ctx, ssl_external_passwd_cb);
          SSL_CTX_set_default_passwd_cb_userdata(ctx, host.ssl_passphrase_cmd);
        } else {
          // If reloading and no external command is configured,
          // override OpenSSL's default handling of passphrase-protected
          // files, because we don't want to prompt for a passphrase in
          // an already-running server.
          SSL_CTX_set_default_passwd_cb(ctx, dummy_ssl_passwd_cb);
        }
      }
    }
    // Load and verify server's certificate and private key
    if (SSL_CTX_use_certificate_chain_file(ctx, host.ssl_cert) !== 1) {
      ereport(isServerStart ? 22 : 15, $c, 735, 'init_host_context')?.(errcode(22), errmsg("could not load server certificate file \"%s\": %s", host.ssl_cert, SSLerrmessage(ERR_get_error())));
      break error;
    }
    if (!check_ssl_key_file_permissions(host.ssl_key, isServerStart)) {
      break error;
    }
    // used by the callback
    ssl_is_server_start = isServerStart;
    // OK, try to load the private key file.
    dummy_ssl_passwd_cb_called = false;
    if (SSL_CTX_use_PrivateKey_file(ctx, host.ssl_key, SSL_FILETYPE_PEM) !== 1) {
      if (dummy_ssl_passwd_cb_called) {
        ereport(isServerStart ? 22 : 15, $c, 759, 'init_host_context')?.(errcode(22), errmsg("private key file \"%s\" cannot be reloaded because it requires a passphrase", host.ssl_key));
      } else {
        ereport(isServerStart ? 22 : 15, $c, 764, 'init_host_context')?.(errcode(22), errmsg("could not load private key file \"%s\": %s", host.ssl_key, SSLerrmessage(ERR_get_error())));
      }
      break error;
    }
    if (SSL_CTX_check_private_key(ctx) !== 1) {
      ereport(isServerStart ? 22 : 15, $c, 773, 'init_host_context')?.(errcode(22), errmsg("check of private key failed: %s", SSLerrmessage(ERR_get_error())));
      break error;
    }
    // Load CA store, so we can verify client certificates if needed.
    if (host.ssl_ca !== null && host.ssl_ca.$i8(0) !== 0) {
      let root_cert_list: X509_NAME_LIST = null;
      if (SSL_CTX_load_verify_locations(ctx, host.ssl_ca, null) !== 1 || (root_cert_list = SSL_load_client_CA_file(host.ssl_ca)) === null) {
        ereport(isServerStart ? 22 : 15, $c, 790, 'init_host_context')?.(errcode(22), errmsg("could not load root certificate file \"%s\": %s", host.ssl_ca, SSLerrmessage(ERR_get_error())));
        break error;
      }
      // Tell OpenSSL to send the list of root certs we trust to clients in
      // CertificateRequests.  This lets a client with a keystore select the
      // appropriate client certificate to send to us.  Also, this ensures
      // that the SSL context will "own" the root_cert_list and remember to
      // free it when no longer needed.
      SSL_CTX_set_client_CA_list(ctx, root_cert_list);
    }
    // Load the Certificate Revocation List (CRL).
    // http://searchsecurity.techtarget.com/sDefinition/0,,sid14_gci803160,00.html
    if (ssl_crl_file.$m.i8[ssl_crl_file.$o] !== 0 || ssl_crl_dir.$m.i8[ssl_crl_dir.$o] !== 0) {
      const cvstore: X509_STORE = SSL_CTX_get_cert_store(ctx);
      if (cvstore) {
        // Set the flags to check against the complete CRL chain
        if (X509_STORE_load_locations(cvstore, ssl_crl_file.$m.i8[ssl_crl_file.$o] ? ssl_crl_file : null, ssl_crl_dir.$m.i8[ssl_crl_dir.$o] ? ssl_crl_dir : null) === 1) {
          X509_STORE_set_flags(cvstore, X509_V_FLAG_CRL_CHECK | X509_V_FLAG_CRL_CHECK_ALL);
        } else if (ssl_crl_dir.$m.i8[ssl_crl_dir.$o] === 0) {
          ereport(isServerStart ? 22 : 15, $c, 829, 'init_host_context')?.(errcode(22), errmsg("could not load SSL certificate revocation list file \"%s\": %s", ssl_crl_file, SSLerrmessage(ERR_get_error())));
          break error;
        } else if (ssl_crl_file.$m.i8[ssl_crl_file.$o] === 0) {
          ereport(isServerStart ? 22 : 15, $c, 837, 'init_host_context')?.(errcode(22), errmsg("could not load SSL certificate revocation list directory \"%s\": %s", ssl_crl_dir, SSLerrmessage(ERR_get_error())));
          break error;
        } else {
          ereport(isServerStart ? 22 : 15, $c, 845, 'init_host_context')?.(errcode(22), errmsg("could not load SSL certificate revocation list file \"%s\" or directory \"%s\": %s", ssl_crl_file, ssl_crl_dir, SSLerrmessage(ERR_get_error())));
          break error;
        }
      }
    }
    host.ssl_ctx = ctx;
    return true;
  }
  if (ctx) {
    SSL_CTX_free(ctx);
  }
  return false;
}

export function be_tls_destroy(): void {
  if (SSL_context) {
    SSL_CTX_free(SSL_context);
  }
  SSL_context = null;
  set_ssl_loaded_verify_locations(false);
  if (SSL_hosts_memcxt) {
    MemoryContextDelete(SSL_hosts_memcxt);
    SSL_hosts_memcxt = null;
    SSL_hosts = null;
  }
}

let be_tls_open_server$err_context: CallbackErr = new CallbackErr();

export function be_tls_open_server(port: Port): number {
  let r: number = 0;
  let err: number = 0;
  let waitfor: number = 0;
  let ecode: number = 0;
  let give_proto_hint: boolean = false;
  if (SSL_context === null) {
    ereport(16, $c, 895, 'be_tls_open_server')?.(errcode(16908800), errmsg("could not initialize SSL connection: SSL context not set up"));
    return -1;
  }
  // set up debugging/info callback
  SSL_CTX_set_info_callback(SSL_context, info_cb);
  // enable ALPN
  SSL_CTX_set_alpn_select_cb(SSL_context, alpn_cb, port);
  if ((port.ssl = SSL_new(SSL_context)) === null) {
    ereport(16, $c, 909, 'be_tls_open_server')?.(errcode(16908800), errmsg("could not initialize SSL connection: %s", SSLerrmessage(ERR_get_error())));
    return -1;
  }
  if (ssl_set_port_bio(port) === 0) {
    ereport(16, $c, 917, 'be_tls_open_server')?.(errcode(16908800), errmsg("could not set SSL socket: %s", SSLerrmessage(ERR_get_error())));
    return -1;
  }
  // If the underlying TLS library supports the client hello callback we use
  // that in order to support host based configuration using the SNI TLS
  // extension.  If the user has disabled SNI via the ssl_sni GUC we still
  // make use of the callback in order to have consistent handling of
  // OpenSSL contexts, except in that case the callback will install the
  // default configuration regardless of the hostname sent by the user in
  // the handshake.
  //
  // In case the TLS library does not support the client hello callback, as
  // of this writing LibreSSL does not, we need to install the client cert
  // verification callback here (if the user configured a CA) since we
  // cannot use the OpenSSL context update functionality.
  SSL_CTX_set_client_hello_cb(SSL_context, sni_clienthello_cb, null);
  be_tls_open_server$err_context.cert_errdetail = null;
  SSL_set_ex_data(port.ssl, 0, be_tls_open_server$err_context);
  port.ssl_in_use = true;
  aloop$again: for (;;) {
    // Prepare to call SSL_get_error() by clearing thread's OpenSSL error
    // queue.  In general, the current thread's error queue must be empty
    // before the TLS/SSL I/O operation is attempted, or SSL_get_error() will
    // not work reliably.  An extension may have failed to clear the
    // per-thread error queue following another call to an OpenSSL I/O
    // routine.
    set_errno(0);
    ERR_clear_error();
    r = SSL_accept(port.ssl);
    if (r <= 0) {
      err = SSL_get_error(port.ssl, r);
      // Other clients of OpenSSL in the backend may fail to call
      // ERR_get_error(), but we always do, so as to not cause problems for
      // OpenSSL clients that don't call ERR_clear_error() defensively.  Be
      // sure that this happens by calling now. SSL_get_error() relies on
      // the OpenSSL per-thread error queue being intact, so this is the
      // earliest possible point ERR_get_error() may be called.
      ecode = ERR_get_error();
      switch (err) {
        case SSL_ERROR_WANT_READ:
        case SSL_ERROR_WANT_WRITE:
          // not allowed during connection establishment
          // No need to care about timeouts/interrupts here. At this
          // point authentication_timeout still employs
          // StartupPacketTimeoutHandler() which directly exits.
          if (err === SSL_ERROR_WANT_READ) {
            waitfor = WL_SOCKET_READABLE | WL_EXIT_ON_PM_DEATH;
          } else {
            waitfor = WL_SOCKET_WRITEABLE | WL_EXIT_ON_PM_DEATH;
          }
          WaitLatchOrSocket(null, waitfor, port.sock, 0, WAIT_EVENT_SSL_OPEN_SERVER);
          continue aloop$again;
        case SSL_ERROR_SYSCALL:
          if (r < 0 && errno !== 0) {
            ereport(16, $c, 1009, 'be_tls_open_server')?.(errcode_for_socket_access(), errmsg("could not accept SSL connection: %m"));
          } else {
            ereport(16, $c, 1013, 'be_tls_open_server')?.(errcode(16908800), errmsg("could not accept SSL connection: EOF detected"));
          }
          break;
        case SSL_ERROR_SSL:
          switch (and64(ecode, 0x80000000) !== 0 ? ecode & 0x7fffffff | 0 : ecode & 0x7fffff | 0) {
            // UNSUPPORTED_PROTOCOL, WRONG_VERSION_NUMBER, and
            // TLSV1_ALERT_PROTOCOL_VERSION have been observed
            // when trying to communicate with an old OpenSSL
            // library, or when the client and server specify
            // disjoint protocol ranges.  NO_PROTOCOLS_AVAILABLE
            // occurs if there's a local misconfiguration (which
            // can happen despite our checks, if openssl.cnf
            // injects a limit we didn't account for).  It's not
            // very clear what would make OpenSSL return the other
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
              give_proto_hint = true;
              break;
            default:
              give_proto_hint = false;
              break;
          }
          ereport(16, $c, 1054, 'be_tls_open_server')?.(errcode(16908800), errmsg("could not accept SSL connection: %s", SSLerrmessage(ecode)), be_tls_open_server$err_context.cert_errdetail ? errdetail_internal("%s", be_tls_open_server$err_context.cert_errdetail) : 0, give_proto_hint ? errhint("This may indicate that the client does not support any SSL protocol version between %s and %s.", ssl_min_protocol_version ? ssl_protocol_version_to_string(ssl_min_protocol_version) : $("TLSv1"), ssl_max_protocol_version ? ssl_protocol_version_to_string(ssl_max_protocol_version) : $("TLSv1.3")) : 0);
          if (be_tls_open_server$err_context.cert_errdetail) {
            pfree(be_tls_open_server$err_context.cert_errdetail);
          }
          break;
        case SSL_ERROR_ZERO_RETURN:
          ereport(16, $c, 1071, 'be_tls_open_server')?.(errcode(16908800), errmsg("could not accept SSL connection: EOF detected"));
          break;
        default:
          ereport(16, $c, 1076, 'be_tls_open_server')?.(errcode(16908800), errmsg("unrecognized SSL error code: %d", err));
          break;
      }
      return -1;
    }
    // Get the protocol selected by ALPN
    port.alpn_used = false;
    {
      const selected = [null] as Arr<Ptr>;
      const len = [0];
      SSL_get0_alpn_selected(port.ssl, selected, len);
      // If ALPN is used, check that we negotiated the expected protocol
      if (selected[0] !== null) {
        if (len[0] === strlen($("postgresql")) && memcmp(selected[0], $("postgresql"), strlen($("postgresql"))) === 0) {
          port.alpn_used = true;
        } else {
          // shouldn't happen
          ereport(16, $c, 1104, 'be_tls_open_server')?.(errcode(16908800), errmsg("received SSL connection request with unexpected ALPN protocol"));
        }
      }
    }
    // Get client certificate, if available.
    port.peer = SSL_get_peer_certificate(port.ssl);
    // and extract the Common Name and Distinguished Name from it.
    port.peer_cn = null;
    port.peer_dn = null;
    port.peer_cert_valid = false;
    if (port.peer !== null) {
      let len: number = 0;
      const x509name: X509_NAME = X509_get_subject_name(port.peer);
      let peer_dn: Ptr = null;
      let bio: BIO = null;
      const bio_buf = [null] as Arr<BUF_MEM>;
      len = X509_NAME_get_text_by_NID(x509name, NID_commonName, null, 0);
      if (len !== -1) {
        let peer_cn: Ptr = null;
        peer_cn = MemoryContextAlloc(TopMemoryContext, len + 1);
        r = X509_NAME_get_text_by_NID(x509name, NID_commonName, peer_cn, len + 1);
        peer_cn.$m.i8[peer_cn.$o + len] = 0 /* \x0 */;
        if (r !== len) {
          // shouldn't happen
          pfree(peer_cn);
          return -1;
        }
        // Reject embedded NULLs in certificate common name to prevent
        // attacks like CVE-2009-4034.
        if (len !== strlen(peer_cn)) {
          ereport(16, $c, 1148, 'be_tls_open_server')?.(errcode(16908800), errmsg("SSL certificate's common name contains embedded null"));
          pfree(peer_cn);
          return -1;
        }
        port.peer_cn = peer_cn;
      }
      bio = BIO_new(BIO_s_mem());
      if (bio === null) {
        if (port.peer_cn !== null) {
          pfree(port.peer_cn);
          port.peer_cn = null;
        }
        return -1;
      }
      // RFC2253 is the closest thing to an accepted standard format for
      // DNs. We have documented how to produce this format from a
      // certificate. It uses commas instead of slashes for delimiters,
      // which make regular expression matching a bit easier. Also note that
      // it prints the Subject fields in reverse order.
      if (X509_NAME_print_ex(bio, x509name, 0, XN_FLAG_RFC2253) === -1 || BIO_get_mem_ptr(bio, bio_buf) <= 0) {
        BIO_free(bio);
        if (port.peer_cn !== null) {
          pfree(port.peer_cn);
          port.peer_cn = null;
        }
        return -1;
      }
      peer_dn = MemoryContextAlloc(TopMemoryContext, bio_buf[0].length + 1);
      memcpy(peer_dn, bio_buf[0].data, bio_buf[0].length);
      len = bio_buf[0].length | 0;
      BIO_free(bio);
      peer_dn.$m.i8[peer_dn.$o + len] = 0 /* \x0 */;
      if (len !== strlen(peer_dn)) {
        ereport(16, $c, 1194, 'be_tls_open_server')?.(errcode(16908800), errmsg("SSL certificate's distinguished name contains embedded null"));
        pfree(peer_dn);
        if (port.peer_cn !== null) {
          pfree(port.peer_cn);
          port.peer_cn = null;
        }
        return -1;
      }
      port.peer_dn = peer_dn;
      port.peer_cert_valid = true;
    }
    return 0;
  }
}

export function be_tls_close(port: Port): void {
  if (port.ssl) {
    SSL_shutdown(port.ssl);
    SSL_free(port.ssl);
    port.ssl = null;
    port.ssl_in_use = false;
  }
  if (port.peer) {
    X509_free(port.peer);
    port.peer = null;
  }
  if (port.peer_cn) {
    pfree(port.peer_cn);
    port.peer_cn = null;
  }
  if (port.peer_dn) {
    pfree(port.peer_dn);
    port.peer_dn = null;
  }
}

export function be_tls_read(port: Port, ptr: any, len: number, waitfor: Arr<number>): number {
  let n: number = 0;
  let err: number = 0;
  let ecode: number = 0;
  set_errno(0);
  ERR_clear_error();
  n = SSL_read(port.ssl, ptr, len | 0);
  err = SSL_get_error(port.ssl, n | 0);
  ecode = err !== SSL_ERROR_NONE || n < 0 ? ERR_get_error() : 0;
  switch (err) {
    case SSL_ERROR_NONE:
      // a-ok
      break;
    case SSL_ERROR_WANT_READ:
      waitfor[0] = WL_SOCKET_READABLE;
      set_errno(EWOULDBLOCK);
      n = -1;
      break;
    case SSL_ERROR_WANT_WRITE:
      waitfor[0] = WL_SOCKET_WRITEABLE;
      set_errno(EWOULDBLOCK);
      n = -1;
      break;
    case SSL_ERROR_SYSCALL:
      // leave it to caller to ereport the value of errno
      if (n !== -1 || errno === 0) {
        set_errno(ECONNRESET);
        n = -1;
      }
      break;
    case SSL_ERROR_SSL:
      ereport(16, $c, 1280, 'be_tls_read')?.(errcode(16908800), errmsg("SSL error: %s", SSLerrmessage(ecode)));
      set_errno(ECONNRESET);
      n = -1;
      break;
    case SSL_ERROR_ZERO_RETURN:
      // connection was cleanly shut down by peer
      n = 0;
      break;
    default:
      ereport(16, $c, 1291, 'be_tls_read')?.(errcode(16908800), errmsg("unrecognized SSL error code: %d", err));
      set_errno(ECONNRESET);
      n = -1;
      break;
  }
  return n;
}

export function be_tls_write(port: Port, ptr: any, len: number, waitfor: Arr<number>): number {
  let n: number = 0;
  let err: number = 0;
  let ecode: number = 0;
  set_errno(0);
  ERR_clear_error();
  n = SSL_write(port.ssl, ptr, len | 0);
  err = SSL_get_error(port.ssl, n | 0);
  ecode = err !== SSL_ERROR_NONE || n < 0 ? ERR_get_error() : 0;
  switch (err) {
    case SSL_ERROR_NONE:
      // a-ok
      break;
    case SSL_ERROR_WANT_READ:
      waitfor[0] = WL_SOCKET_READABLE;
      set_errno(EWOULDBLOCK);
      n = -1;
      break;
    case SSL_ERROR_WANT_WRITE:
      waitfor[0] = WL_SOCKET_WRITEABLE;
      set_errno(EWOULDBLOCK);
      n = -1;
      break;
    case SSL_ERROR_SYSCALL:
      // Leave it to caller to ereport the value of errno.  However, if
      // errno is still zero then assume it's a read EOF situation, and
      // report ECONNRESET.  (This seems possible because SSL_write can
      // also do reads.)
      if (n !== -1 || errno === 0) {
        set_errno(ECONNRESET);
        n = -1;
      }
      break;
    case SSL_ERROR_SSL:
      ereport(16, $c, 1345, 'be_tls_write')?.(errcode(16908800), errmsg("SSL error: %s", SSLerrmessage(ecode)));
      set_errno(ECONNRESET);
      n = -1;
      break;
    case SSL_ERROR_ZERO_RETURN:
      // the SSL connection was closed, leave it to the caller to
      // ereport it
      set_errno(ECONNRESET);
      n = -1;
      break;
    default:
      ereport(16, $c, 1361, 'be_tls_write')?.(errcode(16908800), errmsg("unrecognized SSL error code: %d", err));
      set_errno(ECONNRESET);
      n = -1;
      break;
  }
  return n;
}

// Internal functions
// Private substitute BIO: this does the sending and receiving using send() and
// recv() instead. This is so that we can enable and disable interrupts
// just while calling recv(). We cannot have interrupts occurring while
// the bulk of OpenSSL runs, because it uses malloc() and possibly other
// non-reentrant libc facilities. We also need to call send() and recv()
// directly so it gets passed through the socket/signals layer on Win32.
//
// These functions are closely modelled on the standard socket BIO in OpenSSL;
// see sock_read() and sock_write() in OpenSSL's crypto/bio/bss_sock.c.
export let port_bio_method_ptr: BIO_METHOD = null;
export function set_port_bio_method_ptr(v: BIO_METHOD): BIO_METHOD { return (port_bio_method_ptr = v); }

export function port_bio_read(h: BIO, buf: Ptr, size: number): number {
  let res: number = 0;
  const port: Port = BIO_get_data(h);
  if (buf !== null) {
    res = secure_raw_read(port, buf, size) | 0;
    BIO_clear_retry_flags(h);
    port.last_read_was_eof = res === 0;
    if (res <= 0) {
      // If we were interrupted, tell caller to retry
      if (errno === EINTR || errno === EWOULDBLOCK || errno === EAGAIN) {
        BIO_set_retry_read(h);
      }
    }
  }
  return res;
}

export function port_bio_write(h: BIO, buf: Ptr, size: number): number {
  let res: number = 0;
  res = secure_raw_write(BIO_get_data(h), buf, size) | 0;
  BIO_clear_retry_flags(h);
  if (res <= 0) {
    // If we were interrupted, tell caller to retry
    if (errno === EINTR || errno === EWOULDBLOCK || errno === EAGAIN) {
      BIO_set_retry_write(h);
    }
  }
  return res;
}

export function port_bio_ctrl(h: BIO, cmd: number, num: number, ptr: any): number {
  let res: number = 0;
  const port: Port = BIO_get_data(h);
  switch (cmd) {
    case BIO_CTRL_EOF:
      // This should not be needed. port_bio_read already has a way to
      // signal EOF to OpenSSL. However, OpenSSL made an undocumented,
      // backwards-incompatible change and now expects EOF via BIO_ctrl.
      // See https://github.com/openssl/openssl/issues/8208
      res = +port.last_read_was_eof;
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

export function port_bio_method(): BIO_METHOD {
  if (port_bio_method_ptr === null) {
    let my_bio_index: number = 0;
    my_bio_index = BIO_get_new_index();
    if (my_bio_index === -1) {
      return null;
    }
    my_bio_index |= BIO_TYPE_SOURCE_SINK;
    port_bio_method_ptr = BIO_meth_new(my_bio_index, $("PostgreSQL backend socket"));
    if (port_bio_method_ptr === null) {
      return null;
    }
    if (BIO_meth_set_write(port_bio_method_ptr, port_bio_write) === 0 || BIO_meth_set_read(port_bio_method_ptr, port_bio_read) === 0 || BIO_meth_set_ctrl(port_bio_method_ptr, port_bio_ctrl) === 0) {
      BIO_meth_free(port_bio_method_ptr);
      port_bio_method_ptr = null;
      return null;
    }
  }
  return port_bio_method_ptr;
}

export function ssl_set_port_bio(port: Port): number {
  let bio: BIO = null;
  let bio_method: BIO_METHOD = null;
  bio_method = port_bio_method();
  if (bio_method === null) {
    return 0;
  }
  bio = BIO_new(bio_method);
  if (bio === null) {
    return 0;
  }
  BIO_set_data(bio, port);
  BIO_set_init(bio, 1);
  SSL_set_bio(port.ssl, bio, bio);
  return 1;
}

/**
 * Load precomputed DH parameters.
 *
 * To prevent "downgrade" attacks, we perform a number of checks
 * to verify that the DBA-generated DH parameters file contains
 * what we expect it to contain.
 */
export function load_dh_file(filename: Ptr, isServerStart: boolean): DH {
  let fp: FILE = null;
  let dh: DH = null;
  const codes = [0];
  // attempt to open file.  It's not an error if it doesn't exist.
  if ((fp = AllocateFile(filename, $("r"))) === null) {
    ereport(isServerStart ? 22 : 15, $c, 1528, 'load_dh_file')?.(errcode_for_file_access(), errmsg("could not open DH parameters file \"%s\": %m", filename));
    return null;
  }
  dh = PEM_read_DHparams(fp, null, null, null);
  FreeFile(fp);
  if (dh === null) {
    ereport(isServerStart ? 22 : 15, $c, 1540, 'load_dh_file')?.(errcode(22), errmsg("could not load DH parameters file: %s", SSLerrmessage(ERR_get_error())));
    return null;
  }
  // make sure the DH parameters are usable
  if (DH_check(dh, codes) === 0) {
    ereport(isServerStart ? 22 : 15, $c, 1550, 'load_dh_file')?.(errcode(22), errmsg("invalid DH parameters: %s", SSLerrmessage(ERR_get_error())));
    DH_free(dh);
    return null;
  }
  if (codes[0] & DH_CHECK_P_NOT_PRIME) {
    ereport(isServerStart ? 22 : 15, $c, 1559, 'load_dh_file')?.(errcode(22), errmsg("invalid DH parameters: p is not prime"));
    DH_free(dh);
    return null;
  }
  if ((codes[0] & DH_NOT_SUITABLE_GENERATOR) !== 0 && (codes[0] & DH_CHECK_P_NOT_SAFE_PRIME) !== 0) {
    ereport(isServerStart ? 22 : 15, $c, 1568, 'load_dh_file')?.(errcode(22), errmsg("invalid DH parameters: neither suitable generator or safe prime"));
    DH_free(dh);
    return null;
  }
  return dh;
}

/**
 * Load hardcoded DH parameters.
 *
 * If DH parameters cannot be loaded from a specified file, we can load
 * the hardcoded DH parameters supplied with the backend to prevent
 * problems.
 */
export function load_dh_buffer(buffer: Ptr, len: number): DH {
  let bio: BIO = null;
  let dh: DH = null;
  bio = BIO_new_mem_buf(buffer, len | 0);
  if (bio === null) {
    return null;
  }
  dh = PEM_read_bio_DHparams(bio, null, null, null);
  if (dh === null) {
    ereport(13, $c, 1596, 'load_dh_buffer')?.(errmsg_internal("DH load buffer: %s", SSLerrmessage(ERR_get_error())));
  }
  BIO_free(bio);
  return dh;
}

/** Passphrase collection callback using ssl_passphrase_command */
export function ssl_external_passwd_cb(buf: Ptr, size: number, rwflag: number, userdata: any): number {
  // same prompt as OpenSSL uses internally
  const prompt: Ptr = $("Enter PEM pass phrase:");
  const cmd: Ptr = toBytes(userdata);
  return run_ssl_passphrase_command(cmd, prompt, ssl_is_server_start, buf, size);
}

/**
 * Dummy passphrase callback
 *
 * If OpenSSL is told to use a passphrase-protected server key, by default
 * it will issue a prompt on /dev/tty and try to read a key from there.
 * That's no good during a postmaster SIGHUP cycle, not to mention SSL context
 * reload in an EXEC_BACKEND postmaster child.  So override it with this dummy
 * function that just returns an empty passphrase, guaranteeing failure.
 */
export function dummy_ssl_passwd_cb(buf: Ptr, size: number, rwflag: number, userdata: any): number {
  // Set flag to change the error message we'll report
  dummy_ssl_passwd_cb_called = true;
  // And return empty string
  buf.$m.i8[buf.$o] = 0 /* \x0 */;
  return 0;
}

/**
 * Examines the provided certificate name, and if it's too long to log or
 * contains unprintable ASCII, escapes and truncates it. The return value is
 * always a new palloc'd string. (The input string is still modified in place,
 * for ease of implementation.)
 */
export function prepare_cert_name(name: Ptr): Ptr {
  let namelen: number = strlen(name);
  let truncated: Ptr = name;
  // Common Names are 64 chars max, so for a common case where the CN is the
  // last field, we can still print the longest possible CN with a
  // 7-character prefix (".../CN=[64 chars]"), for a reasonable limit of 71
  // characters.
  if (namelen > MAXLEN) {
    // Keep the end of the name, not the beginning, since the most
    // specific field is likely to give users the most information.
    truncated = name.$add(namelen + -MAXLEN);
    truncated.$m.i8[truncated.$o] = truncated.$m.i8[truncated.$o + 1] = truncated.$m.i8[truncated.$o + 2] = 46 /* '.' */;
    namelen = MAXLEN;
  }
  return pg_clean_ascii(truncated, 0);
}

/**
 * Certificate verification callback
 *
 * This callback allows us to examine intermediate problems during
 * verification, for later logging.
 *
 * This callback also allows us to override the default acceptance
 * criteria (e.g., accepting self-signed or expired certs), but
 * for now we accept the default checks.
 */
export function verify_cb(ok: number, ctx: X509_STORE_CTX): number {
  let depth: number = 0;
  let errcode: number = 0;
  let errstring: Ptr = null;
  let cert: X509 = null;
  let ssl: SSL = null;
  let cb_err: CallbackErr = null;
  if (ok) {
    // Nothing to do for the successful case.
    return ok;
  }
  // Pull all the information we have on the verification failure.
  depth = X509_STORE_CTX_get_error_depth(ctx);
  errcode = X509_STORE_CTX_get_error(ctx);
  errstring = X509_verify_cert_error_string(errcode);
  // Extract the current SSL and CallbackErr object to use for passing error
  // detail back from the callback.
  ssl = X509_STORE_CTX_get_ex_data(ctx, SSL_get_ex_data_X509_STORE_CTX_idx());
  cb_err = SSL_get_ex_data(ssl, 0);
  const str = new StringInfoData();
  initStringInfo(str);
  appendStringInfo(str, "Client certificate verification failed at depth %d: %s.", depth, errstring);
  cert = X509_STORE_CTX_get_current_cert(ctx);
  if (cert) {
    let subject: Ptr = null;
    let issuer: Ptr = null;
    let sub_prepared: Ptr = null;
    let iss_prepared: Ptr = null;
    let serialno: Ptr = null;
    let sn: ASN1_INTEGER = null;
    let b: BIGNUM = null;
    // Get the Subject and Issuer for logging, but don't let maliciously
    // huge certs flood the logs, and don't reflect non-ASCII bytes into
    // it either.
    subject = X509_NAME_to_cstring(X509_get_subject_name(cert));
    sub_prepared = prepare_cert_name(subject);
    pfree(subject);
    issuer = X509_NAME_to_cstring(X509_get_issuer_name(cert));
    iss_prepared = prepare_cert_name(issuer);
    pfree(issuer);
    // Pull the serial number, too, in case a Subject is still ambiguous.
    // This mirrors be_tls_get_peer_serial().
    sn = X509_get_serialNumber(cert);
    b = ASN1_INTEGER_to_BN(sn, null);
    serialno = BN_bn2dec(b);
    appendStringInfoChar(str, 10 /* \xa */);
    appendStringInfo(str, "Failed certificate data (unverified): subject \"%s\", serial number %s, issuer \"%s\".", sub_prepared, serialno ? serialno : $("unknown"), iss_prepared);
    BN_free(b);
    OPENSSL_free(serialno);
    pfree(iss_prepared);
    pfree(sub_prepared);
  }
  // Store our detail message to be logged later.
  cb_err.cert_errdetail = str.data;
  return ok;
}

/**
 * This callback is used to copy SSL information messages
 * into the PostgreSQL log.
 */
export function info_cb(ssl: SSL, type: number, args: number): void {
  let desc: Ptr = null;
  desc = SSL_state_string_long(ssl);
  switch (type) {
    case SSL_CB_HANDSHAKE_START:
      ereport(11, $c, 1783, 'info_cb')?.(errmsg_internal("SSL: handshake start: \"%s\"", desc));
      break;
    case SSL_CB_HANDSHAKE_DONE:
      ereport(11, $c, 1787, 'info_cb')?.(errmsg_internal("SSL: handshake done: \"%s\"", desc));
      break;
    case SSL_CB_ACCEPT_LOOP:
      ereport(11, $c, 1791, 'info_cb')?.(errmsg_internal("SSL: accept loop: \"%s\"", desc));
      break;
    case SSL_CB_ACCEPT_EXIT:
      ereport(11, $c, 1795, 'info_cb')?.(errmsg_internal("SSL: accept exit (%d): \"%s\"", args, desc));
      break;
    case SSL_CB_CONNECT_LOOP:
      ereport(11, $c, 1799, 'info_cb')?.(errmsg_internal("SSL: connect loop: \"%s\"", desc));
      break;
    case SSL_CB_CONNECT_EXIT:
      ereport(11, $c, 1803, 'info_cb')?.(errmsg_internal("SSL: connect exit (%d): \"%s\"", args, desc));
      break;
    case SSL_CB_READ_ALERT:
      ereport(11, $c, 1807, 'info_cb')?.(errmsg_internal("SSL: read alert (0x%04x): \"%s\"", args, desc));
      break;
    case SSL_CB_WRITE_ALERT:
      ereport(11, $c, 1811, 'info_cb')?.(errmsg_internal("SSL: write alert (0x%04x): \"%s\"", args, desc));
      break;
  }
}

// See pqcomm.h comments on OpenSSL implementation of ALPN (RFC 7301)
export const alpn_protos: Ptr = byteArray([10, 112 /* 'p' */, 111 /* 'o' */, 115 /* 's' */, 116 /* 't' */, 103 /* 'g' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */, 113 /* 'q' */, 108 /* 'l' */], 11);

/**
 * Server callback for ALPN negotiation. We use the standard "helper" function
 * even though currently we only accept one value.
 */
export function alpn_cb(ssl: SSL, out: Arr<Ptr>, outlen: Ptr, in_: Ptr, inlen: number, userdata: any): number {
  // Why does OpenSSL provide a helper function that requires a nonconst
  // vector when the callback is declared to take a const vector? What are
  // we to do with that?
  let retval: number = 0;
  retval = SSL_select_next_proto(out, outlen, alpn_protos, 11, in_, inlen);
  if (out[0] === null || outlen.$m.u8[outlen.$o] > 11 || outlen.$m.u8[outlen.$o] <= 0) {
    return SSL_TLSEXT_ERR_NOACK; // can't happen
  }
  if (retval === OPENSSL_NPN_NEGOTIATED) {
    return SSL_TLSEXT_ERR_OK;
  } else {
    // The client doesn't support our protocol.  Reject the connection
    // with TLS "no_application_protocol" alert, per RFC 7301.
    return SSL_TLSEXT_ERR_ALERT_FATAL;
  }
}

/**
 * ssl_update_ssl
 *
 * Replace certificate/key and CA in an SSL object to match the, via the SNI
 * extension, selected host configuration for the connection.  The SSL_CTX
 * object to use should be passed in as ctx.  This function will update the
 * SSL object in-place.
 */
export function ssl_update_ssl(ssl: SSL, host_config: HostsLine): boolean {
  const ctx: SSL_CTX = host_config.ssl_ctx;
  let cert: X509 = null;
  let key: EVP_PKEY = null;
  const chain = [null] as Arr<X509_LIST>;
  // -
  // Make use of the already-loaded certificate chain and key. At first
  // glance, SSL_set_SSL_CTX() looks like the easiest way to do this, but
  // beware -- it has very odd behavior:
  //
  //     https://github.com/openssl/openssl/issues/6109
  cert = SSL_CTX_get0_certificate(ctx);
  key = SSL_CTX_get0_privatekey(ctx);
  if (SSL_CTX_get0_chain_certs(ctx, chain) === 0 || SSL_use_cert_and_key(ssl, cert, key, chain[0], 1) === 0 || SSL_check_private_key(ssl) === 0) {
    // override
    // This shouldn't really be possible, since the inputs came from a
    // SSL_CTX that was already populated by OpenSSL.
    ereport(16, $c, 1902, 'ssl_update_ssl')?.(errcode(2600), errmsg_internal("could not update certificate chain: %s", SSLerrmessage(ERR_get_error())));
    return false;
  }
  if (host_config.ssl_ca !== null && host_config.ssl_ca.$i8(0) !== 0) {
    // Copy the trust store and list of roots over from the SSL_CTX.
    const ca_store: X509_STORE = SSL_CTX_get_cert_store(ctx);
    let roots: X509_NAME_LIST = null;
    // The trust store appears to be the only setting that this function
    // can't override via the (SSL *) pointer directly. Instead, share it
    // with the active SSL_CTX (this should always be SSL_context).
    SSL_CTX_set1_cert_store(SSL_context, ca_store);
    // SSL_set_client_CA_list() will take ownership of its argument, so we
    // need to duplicate it.
    if ((roots = SSL_CTX_get_client_CA_list(ctx)) === null || (roots = SSL_dup_CA_list(roots)) === null) {
      ereport(16, $c, 1933, 'ssl_update_ssl')?.(errcode(2600), errmsg_internal("could not duplicate SSL_CTX CA list: %s", SSLerrmessage(ERR_get_error())));
      return false;
    }
    SSL_set_client_CA_list(ssl, roots);
    // Always ask for SSL client cert, but don't fail if it's not
    // presented.  We might fail such connections later, depending on what
    // we find in pg_hba.conf.
    SSL_set_verify(ssl, SSL_VERIFY_PEER | SSL_VERIFY_CLIENT_ONCE, verify_cb);
    set_ssl_loaded_verify_locations(true);
  }
  return true;
}

/**
 * sni_clienthello_cb
 *
 * Callback for extracting the servername extension from the TLS handshake
 * during ClientHello.  There is a callback in OpenSSL for the servername
 * specifically but OpenSSL themselves advice against using it as it is more
 * dependent on ordering for execution.
 */
export function sni_clienthello_cb(ssl: SSL, al: Arr<number>, arg: any): number {
  let tlsext_hostname: Ptr = null;
  let tlsext = [null] as Arr<Ptr>;
  let left = [0];
  let len: number = 0;
  let install_config: HostsLine = null;
  found: {
    install_config = null;
    if (!SSL_hosts.sni_enabled) {
      // A configuration loaded without SNI must have a default host
      install_config = SSL_hosts.default_host;
      break found;
    }
    if (SSL_client_hello_get0_ext(ssl, TLSEXT_TYPE_server_name, tlsext, left)) {
      if (left[0] <= 2) {
        al[0] = SSL_AD_DECODE_ERROR;
        return 0;
      }
      len = (tlsext[0] = tlsext[0].$add(1), tlsext[0].$add(-1)).$u8(0) << 8;
      len += (tlsext[0] = tlsext[0].$add(1), tlsext[0].$add(-1)).$u8(0);
      if (len + 2 !== left[0]) {
        al[0] = SSL_AD_DECODE_ERROR;
        return 0;
      }
      left[0] = len;
      if (left[0] === 0 || (tlsext[0] = tlsext[0].$add(1), tlsext[0].$add(-1)).$u8(0) !== TLSEXT_NAMETYPE_host_name) {
        al[0] = SSL_AD_DECODE_ERROR;
        return 0;
      }
      left[0]--;
      // Now we can finally pull out the byte array with the actual
      // hostname.
      if (left[0] <= 2) {
        al[0] = SSL_AD_DECODE_ERROR;
        return 0;
      }
      len = (tlsext[0] = tlsext[0].$add(1), tlsext[0].$add(-1)).$u8(0) << 8;
      len += (tlsext[0] = tlsext[0].$add(1), tlsext[0].$add(-1)).$u8(0);
      if (len + 2 > left[0]) {
        al[0] = SSL_AD_DECODE_ERROR;
        return 0;
      }
      left[0] = len;
      tlsext_hostname = tlsext[0];
      // We have a requested hostname from the client, match against all
      // entries in the pg_hosts configuration and attempt to find a match.
      // Matching is done case insensitive as per RFC 952 and RFC 921.
      {
        let host: HostsLine = null;
        let host__outerloop: HostsLine = intPtr(1);
        for (; host__outerloop; host__outerloop = null) {
          for (let host__state = { l: SSL_hosts.sni, i: 0 } as ForEachState; host__state.l !== null && host__state.i < host__state.l.length && (host = ListCell.at(host__state.l.elements, host__state.i).ptr_value, true); host__state.i++) {
            {
              let hostname: Ptr = null;
              let hostname__outerloop: Ptr = intPtr(1);
              for (; hostname__outerloop; hostname__outerloop = null) {
                for (let hostname__state = { l: host.hostnames, i: 0 } as ForEachState; hostname__state.l !== null && hostname__state.i < hostname__state.l.length && (hostname = ListCell.at(hostname__state.l.elements, hostname__state.i).ptr_value, true); hostname__state.i++) {
                  if (strlen(hostname) === len && pg_strncasecmp(hostname, tlsext_hostname, len) === 0) {
                    install_config = host;
                    break found;
                  }
                }
              }
            }
          }
        }
      }
      // If no host specific match was found, and there is a default config,
      // then fall back to using that.
      if (install_config === null && SSL_hosts.default_host !== null) {
        install_config = SSL_hosts.default_host;
      }
    } else {
      // No hostname TLS extension in the handshake, use the default or no_sni
      // configurations if available.
      tlsext_hostname = null;
      if (SSL_hosts.no_sni) {
        install_config = SSL_hosts.no_sni;
      } else if (SSL_hosts.default_host) {
        install_config = SSL_hosts.default_host;
      } else {
        // Reaching here means that we didn't get a hostname in the TLS
        // extension and the server has been configured to not allow any
        // connections without a specified hostname.
        //
        // The error message for a missing server_name should, according
        // to RFC 8446, be missing_extension. This isn't entirely ideal
        // since the user won't be able to tell which extension the server
        // considered missing.  Sending unrecognized_name would be a more
        // helpful error, but for now we stick to the RFC.
        al[0] = SSL_AD_MISSING_EXTENSION;
        ereport(16, $c, 2079, 'sni_clienthello_cb')?.(errcode(16908800), errmsg("no hostname provided in callback, and no fallback configured"));
        return SSL_CLIENT_HELLO_ERROR;
      }
    }
    // If we reach here without a context chosen as the session context then
    // fail the handshake and terminate the connection.
    if (install_config === null) {
      if (tlsext_hostname) {
        al[0] = SSL_AD_UNRECOGNIZED_NAME;
      } else {
        al[0] = SSL_AD_MISSING_EXTENSION;
      }
      return SSL_CLIENT_HELLO_ERROR;
    }
  }
  if (install_config.ssl_ctx === null) {
    al[0] = SSL_AD_INTERNAL_ERROR;
    ereport(16, $c, 2103, 'sni_clienthello_cb')?.(errcode(22), errmsg("SSL configuration for host could not be loaded, terminating connection"), errcontext_msg("line %d of configuration file \"%s\"", install_config.linenumber, install_config.sourcefile));
    return SSL_CLIENT_HELLO_ERROR;
  }
  if (!ssl_update_ssl(ssl, install_config)) {
    al[0] = SSL_AD_INTERNAL_ERROR;
    ereport(16, $c, 2114, 'sni_clienthello_cb')?.(errcode(16908800), errmsg("failed to switch to SSL configuration for host, terminating connection"));
    return SSL_CLIENT_HELLO_ERROR;
  }
  return SSL_CLIENT_HELLO_SUCCESS;
}

// HAVE_SSL_CTX_SET_CLIENT_HELLO_CB

/**
 * Set DH parameters for generating ephemeral DH keys.  The
 * DH parameters can take a long time to compute, so they must be
 * precomputed.
 *
 * Since few sites will bother to create a parameter file, we also
 * provide a fallback to the parameters provided by the OpenSSL
 * project.
 *
 * These values can be static (once loaded or computed) since the
 * OpenSSL library can efficiently generate random keys from the
 * information provided.
 */
export function initialize_dh(context: SSL_CTX, isServerStart: boolean): boolean {
  let dh: DH = null;
  SSL_CTX_set_options(context, SSL_OP_SINGLE_DH_USE);
  if (ssl_dh_params_file.$m.i8[ssl_dh_params_file.$o]) {
    dh = load_dh_file(ssl_dh_params_file, isServerStart);
  }
  if (dh === null) {
    dh = load_dh_buffer($("-----BEGIN DH PARAMETERS-----\nMIIBCAKCAQEA///////////JD9qiIWjCNMTGYouA3BzRKQJOCIpnzHQCC76mOxOb\nIlFKCHmONATd75UZs806QxswKwpt8l8UN0/hNW1tUcJF5IW1dmJefsb0TELppjft\nawv/XLb0Brft7jhr+1qJn6WunyQRfEsf5kkoZlHs5Fs9wgB8uKFjvwWY2kg2HFXT\nmmkWP6j9JM9fg2VdI9yjrZYcYvNWIIVSu57VKQdwlpZtZww1Tkq8mATxdGwIyhgh\nfDKQXkYuNs474553LBgOhgObJ4Oi7Aeij7XFXfBvTFLJ3ivL9pVYFxg5lUl86pVq\n5RXSJhiY+gUQFXKOWoqsqmj//////////wIBAg==\n-----END DH PARAMETERS-----\n"), 425);
  }
  if (dh === null) {
    ereport(isServerStart ? 22 : 15, $c, 2150, 'initialize_dh')?.(errcode(22), errmsg("DH: could not load DH parameters"));
    return false;
  }
  if (SSL_CTX_set_tmp_dh(context, dh) !== 1) {
    ereport(isServerStart ? 22 : 15, $c, 2158, 'initialize_dh')?.(errcode(22), errmsg("DH: could not set DH parameters: %s", SSLerrmessage(ERR_get_error())));
    DH_free(dh);
    return false;
  }
  DH_free(dh);
  return true;
}

/**
 * Set ECDH parameters for generating ephemeral Elliptic Curve DH
 * keys.  This is much simpler than the DH parameters, as we just
 * need to provide the name of the curve to OpenSSL.
 */
export function initialize_ecdh(context: SSL_CTX, isServerStart: boolean): boolean {
  if (SSL_CTX_set1_groups_list(context, SSLECDHCurve) !== 1) {
    // OpenSSL 3.3.0 introduced proper error messages for group parsing
    // errors, earlier versions returns "no SSL error reported" which is
    // far from helpful. For older versions, we replace with a better
    // error message. Injecting the error into the OpenSSL error queue
    // need APIs from OpenSSL 3.0.
    ereport(isServerStart ? 22 : 15, $c, 2187, 'initialize_ecdh')?.(errcode(22), errmsg("could not set group names specified in ssl_groups: %s", SSLerrmessageExt(ERR_get_error(), $("No valid groups found"))), errhint("Ensure that each group name is spelled correctly and supported by the installed version of OpenSSL."));
    return false;
  }
  return true;
}

/**
 * Obtain reason string for passed SSL errcode with replacement
 *
 * The error message supplied in replacement will be used in case the error
 * code from OpenSSL is 0, else the error message from SSLerrmessage() will
 * be returned.
 *
 * Not all versions of OpenSSL place an error on the queue even for failing
 * operations, which will yield "no SSL error reported" by SSLerrmessage. This
 * function can be used to ensure that a proper error message is displayed for
 * versions reporting no error, while using the OpenSSL error via SSLerrmessage
 * for versions where there is one.
 */
export function SSLerrmessageExt(ecode: number, replacement: Ptr): Ptr {
  if (ecode === 0) {
    return replacement;
  } else {
    return SSLerrmessage(ecode);
  }
}

/**
 * Obtain reason string for passed SSL errcode
 *
 * ERR_get_error() is used by caller to get errcode to pass here.
 *
 * Some caution is needed here since ERR_reason_error_string will return NULL
 * if it doesn't recognize the error code, or (in OpenSSL >= 3) if the code
 * represents a system errno value.  We don't want to return NULL ever.
 */
let SSLerrmessage$errbuf: Ptr = newBytes(36);

export function SSLerrmessage(ecode: number): Ptr {
  let errreason: Ptr = null;
  if (ecode === 0) {
    return $("no SSL error reported");
  }
  errreason = ERR_reason_error_string(ecode >>> 0);
  if (errreason !== null) {
    return errreason;
  }
  // In OpenSSL 3.0.0 and later, ERR_reason_error_string does not map system
  // errno values anymore.  (See OpenSSL source code for the explanation.)
  // We can cover that shortcoming with this bit of code.  Older OpenSSL
  // versions don't have the ERR_SYSTEM_ERROR macro, but that's okay because
  // they don't have the shortcoming either.
  if (and64(ecode, 0x80000000) !== 0) {
    return pg_strerror(and64(ecode, 0x80000000) !== 0 ? ecode & 0x7fffffff | 0 : ecode & 0x7fffff | 0);
  }
  // No choice but to report the numeric ecode
  pg_snprintf(SSLerrmessage$errbuf, 36, "SSL error code %lu", ecode);
  return SSLerrmessage$errbuf;
}

export function be_tls_get_cipher_bits(port: Port): number {
  const bits = [0];
  if (port.ssl) {
    SSL_get_cipher_bits(port.ssl, bits);
    return bits[0];
  } else {
    return 0;
  }
}

export function be_tls_get_version(port: Port): Ptr {
  if (port.ssl) {
    return SSL_get_version(port.ssl);
  } else {
    return null;
  }
}

export function be_tls_get_cipher(port: Port): Ptr {
  if (port.ssl) {
    return SSL_get_cipher(port.ssl);
  } else {
    return null;
  }
}

export function be_tls_get_peer_subject_name(port: Port, ptr: Ptr, len: number): void {
  if (port.peer) {
    strlcpy(ptr, X509_NAME_to_cstring(X509_get_subject_name(port.peer)), len);
  } else {
    ptr.$m.i8[ptr.$o] = 0 /* \x0 */;
  }
}

export function be_tls_get_peer_issuer_name(port: Port, ptr: Ptr, len: number): void {
  if (port.peer) {
    strlcpy(ptr, X509_NAME_to_cstring(X509_get_issuer_name(port.peer)), len);
  } else {
    ptr.$m.i8[ptr.$o] = 0 /* \x0 */;
  }
}

export function be_tls_get_peer_serial(port: Port, ptr: Ptr, len: number): void {
  if (port.peer) {
    let serial: ASN1_INTEGER = null;
    let b: BIGNUM = null;
    let decimal: Ptr = null;
    serial = X509_get_serialNumber(port.peer);
    b = ASN1_INTEGER_to_BN(serial, null);
    decimal = BN_bn2dec(b);
    BN_free(b);
    strlcpy(ptr, decimal, len);
    OPENSSL_free(decimal);
  } else {
    ptr.$m.i8[ptr.$o] = 0 /* \x0 */;
  }
}

export function be_tls_get_certificate_hash(port: Port, len: Arr<number>): Ptr {
  let server_cert: X509 = null;
  let cert_hash: Ptr = null;
  let algo_type: EVP_MD = null;
  // size for SHA-512
  const hash_size = [0];
  const algo_nid = [0];
  len[0] = 0;
  server_cert = SSL_get_certificate(port.ssl);
  if (server_cert === null) {
    return null;
  }
  // Get the signature algorithm of the certificate to determine the hash
  // algorithm to use for the result.  Prefer X509_get_signature_info(),
  // introduced in OpenSSL 1.1.1, which can handle RSA-PSS signatures.
  if (X509_get_signature_info(server_cert, algo_nid, null, null, null) === 0) {
    throw elog(21, $c, 2356, 'be_tls_get_certificate_hash')("could not determine server certificate signature algorithm");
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
        throw elog(21, $c, 2373, 'be_tls_get_certificate_hash')("could not find digest for NID %s", OBJ_nid2sn(algo_nid[0]));
      }
      break;
  }
  const hash = newBytes(64);
  // generate and save the certificate hash
  if (X509_digest(server_cert, algo_type, hash, hash_size) === 0) {
    throw elog(21, $c, 2380, 'be_tls_get_certificate_hash')("could not generate server certificate hash");
  }
  cert_hash = palloc(hash_size[0]);
  memcpy(cert_hash, hash, hash_size[0]);
  len[0] = hash_size[0];
  return cert_hash;
}

/** Convert an X509 subject name to a cstring. */
export function X509_NAME_to_cstring(name: X509_NAME): Ptr {
  const membuf: BIO = BIO_new(BIO_s_mem());
  let i: number = 0;
  let nid: number = 0;
  const count: number = X509_NAME_entry_count(name);
  let e: X509_NAME_ENTRY = null;
  let v: ASN1_INTEGER = null;
  let field_name: Ptr = null;
  let size: number = 0;
  const nullterm = byteBox(0);
  const sp = [null] as Arr<Ptr>;
  let dp: Ptr = null;
  let result: Ptr = null;
  if (membuf === null) {
    throw ereport(21, $c, 2410, 'X509_NAME_to_cstring')(errcode(8389), errmsg("could not create BIO"));
  }
  BIO_set_close(membuf, BIO_CLOSE);
  for (i = 0; i < count; i++) {
    e = X509_NAME_get_entry(name, i);
    nid = OBJ_obj2nid(X509_NAME_ENTRY_get_object(e));
    if (nid === NID_undef) {
      throw ereport(21, $c, 2420, 'X509_NAME_to_cstring')(errcode(50856066), errmsg("could not get NID for ASN1_OBJECT object"));
    }
    v = X509_NAME_ENTRY_get_data(e);
    field_name = OBJ_nid2sn(nid);
    if (field_name === null) {
      field_name = OBJ_nid2ln(nid);
    }
    if (field_name === null) {
      throw ereport(21, $c, 2428, 'X509_NAME_to_cstring')(errcode(50856066), errmsg("could not convert NID %d to an ASN1_OBJECT structure", nid));
    }
    BIO_printf(membuf, "/%s=", field_name);
    ASN1_STRING_print_ex(membuf, v, ASN1_STRFLGS_RFC2253 & ~ASN1_STRFLGS_ESC_MSB | ASN1_STRFLGS_UTF8_CONVERT);
  }
  // ensure null termination of the BIO's content
  nullterm.$m.i8[nullterm.$o] = 0 /* \x0 */;
  BIO_write(membuf, nullterm, 1);
  size = BIO_get_mem_data(membuf, sp);
  dp = pg_any_to_server(sp[0], size - 1 | 0, PG_UTF8);
  result = pstrdup(dp);
  if (!samePtr(dp, sp[0])) {
    pfree(dp);
  }
  if (BIO_free(membuf) !== 1) {
    throw elog(21, $c, 2447, 'X509_NAME_to_cstring')("could not free OpenSSL BIO structure");
  }
  return result;
}

/**
 * Convert TLS protocol version GUC enum to OpenSSL values
 *
 * This is a straightforward one-to-one mapping, but doing it this way makes
 * the definitions of ssl_min_protocol_version and ssl_max_protocol_version
 * independent of OpenSSL availability and version.
 *
 * If a version is passed that is not supported by the current OpenSSL
 * version, then we return -1.  If a nonnegative value is returned,
 * subsequent code can assume it's working with a supported version.
 *
 * Note: this is rather similar to libpq's routine in fe-secure-openssl.c,
 * so make sure to update both routines if changing this one.
 */
export function ssl_protocol_version_to_openssl(v: number): number {
  switch (v) {
    case PG_TLS_ANY:
      return 0;
    case PG_TLS1_VERSION:
      return TLS1_VERSION;
    case PG_TLS1_1_VERSION:
      return TLS1_1_VERSION;
    case PG_TLS1_2_VERSION:
      return TLS1_2_VERSION;
    case PG_TLS1_3_VERSION:
      return TLS1_3_VERSION;
  }
  return -1;
}

/** Likewise provide a mapping to strings. */
export function ssl_protocol_version_to_string(v: number): Ptr {
  switch (v) {
    case PG_TLS_ANY:
      return $("any");
    case PG_TLS1_VERSION:
      return $("TLSv1");
    case PG_TLS1_1_VERSION:
      return $("TLSv1.1");
    case PG_TLS1_2_VERSION:
      return $("TLSv1.2");
    case PG_TLS1_3_VERSION:
      return $("TLSv1.3");
  }
  return $("(unrecognized)");
}

export function host_cache_pointer(key: Ptr): number {
  let hash: number = 0;
  const lkey: Ptr = pstrdup(key);
  const len: number = strlen(key) | 0;
  for (let i: number = 0; i < len; i++) {
    lkey.$m.i8[lkey.$o + i] = toInt8(pg_tolower(lkey.$m.i8[lkey.$o + i] & 0xff));
  }
  hash = string_hash(lkey, len);
  pfree(lkey);
  return hash;
}

export function default_openssl_tls_init(context: SSL_CTX, isServerStart: boolean): void {
  if (isServerStart) {
    if (ssl_passphrase_command.$m.i8[ssl_passphrase_command.$o]) {
      SSL_CTX_set_default_passwd_cb(context, ssl_external_passwd_cb);
      SSL_CTX_set_default_passwd_cb_userdata(context, ssl_passphrase_command);
    }
  } else {
    if (ssl_passphrase_command.$m.i8[ssl_passphrase_command.$o] !== 0 && ssl_passphrase_command_supports_reload) {
      SSL_CTX_set_default_passwd_cb(context, ssl_external_passwd_cb);
      SSL_CTX_set_default_passwd_cb_userdata(context, ssl_passphrase_command);
    } else {
      // If reloading and no external command is configured, override
      // OpenSSL's default handling of passphrase-protected files,
      // because we don't want to prompt for a passphrase in an
      // already-running server.
      SSL_CTX_set_default_passwd_cb(context, dummy_ssl_passwd_cb);
    }
  }
}

export function send_host(kind: number, host: HostsLine): void {
  ssl_send_host(kind, host.ssl_ctx, host.sourcefile, host.linenumber, host.ssl_ca);
  {
    let hostname: Ptr = null;
    let hostname__outerloop: Ptr = intPtr(1);
    for (; hostname__outerloop; hostname__outerloop = null) {
      for (let hostname__state = { l: host.hostnames, i: 0 } as ForEachState; hostname__state.l !== null && hostname__state.i < hostname__state.l.length && (hostname = ListCell.at(hostname__state.l.elements, hostname__state.i).ptr_value, true); hostname__state.i++) {
        ssl_send_name(hostname);
      }
    }
  }
}

/** Pack the loaded configuration for a new server process. */
export function be_tls_send(): void {
  if (SSL_context === null) {
    return;
  }
  ssl_send_context(SSL_context, SSL_hosts.sni_enabled);
  if (SSL_hosts.default_host) {
    send_host(0, SSL_hosts.default_host);
  }
  if (SSL_hosts.no_sni) {
    send_host(1, SSL_hosts.no_sni);
  }
  {
    let host: HostsLine = null;
    let host__outerloop: HostsLine = intPtr(1);
    for (; host__outerloop; host__outerloop = null) {
      for (let host__state = { l: SSL_hosts.sni, i: 0 } as ForEachState; host__state.l !== null && host__state.i < host__state.l.length && (host = ListCell.at(host__state.l.elements, host__state.i).ptr_value, true); host__state.i++) {
        send_host(2, host);
      }
    }
  }
}

/** Take over the configuration of the postmaster. */
export function be_tls_receive(): boolean {
  let oldcxt: MemoryContextData = null;
  let context: SSL_CTX = null;
  const ctx = [null] as Arr<SSL_CTX>;
  const sni = [false];
  const kind = [0];
  const line = [0];
  const file = [null] as Arr<Ptr>;
  const ca = [null] as Arr<Ptr>;
  let name: Ptr = null;
  context = ssl_receive_context(sni);
  if (context === null) {
    return false;
  }
  oldcxt = MemoryContextSwitchTo(TopMemoryContext);
  SSL_hosts = new hosts();
  SSL_hosts.sni_enabled = sni[0];
  while (ssl_receive_host(kind, ctx, file, line, ca)) {
    const host: HostsLine = new HostsLine();
    host.ssl_ctx = ctx[0];
    host.sourcefile = pstrdup(file[0]);
    host.linenumber = line[0];
    host.ssl_ca = pstrdup(ca[0]);
    while ((name = ssl_receive_name()) !== null) {
      host.hostnames = lappend(host.hostnames, pstrdup(name));
    }
    if (kind[0] === 0) {
      SSL_hosts.default_host = host;
    } else if (kind[0] === 1) {
      SSL_hosts.no_sni = host;
    } else {
      SSL_hosts.sni = lappend(SSL_hosts.sni, host);
    }
  }
  MemoryContextSwitchTo(oldcxt);
  SSL_context = context;
  return true;
}
