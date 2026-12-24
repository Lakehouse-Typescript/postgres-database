// be-secure.c
//   functions related to setting up a secure connection to the frontend.
//   Secure connections are expected to provide confidentiality,
//   message integrity and endpoint authentication.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/libpq/be-secure.c
import { be_tls_close, be_tls_destroy, be_tls_init, be_tls_open_server, be_tls_read, be_tls_write } from './be-secure-openssl.ts';
import { FeBeWaitSet, pq_buffer_remaining_data, pq_endmsgread, pq_getbytes, pq_startmsgread } from './pqcomm.ts';
import { ResetLatch } from '../storage/ipc/latch.ts';
import { ModifyWaitEvent, WaitEventSetWait } from '../storage/ipc/waiteventset.ts';
import { ProcessClientReadInterrupt, ProcessClientWriteInterrupt } from '../tcop/postgres.ts';
import { errcode, errmsg, errmsg_internal } from '../utils/error/elog.ts';
import { MyLatch } from '../utils/init/globals.ts';
import { InjectionPointRun } from '../utils/misc/injection_point.ts';
import { STATUS_ERROR } from '../../include/c.ts';
import { FeBeWaitSetSocketPos, PG_TLS1_2_VERSION, PG_TLS_ANY } from '../../include/libpq/libpq.ts';
import { WL_LATCH_SET, WL_POSTMASTER_DEATH, WL_SOCKET_READABLE, WL_SOCKET_WRITEABLE, WaitEvent } from '../../include/storage/waiteventset.ts';
import { EAGAIN, EWOULDBLOCK } from '../../include/system.ts';
import { WAIT_EVENT_CLIENT_READ, WAIT_EVENT_CLIENT_WRITE } from '../../include/utils/wait_event_types.ts';
import { $, Ptr, copyAs, signed64 } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { recv, send } from '../../runtime/io.ts';
import { errno } from '../../runtime/libc.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import { testing } from '../../runtime/testing.ts';
import type { Port } from '../../include/libpq/libpq-be.ts';

/** For error reports. */
const $c = 'be-secure.c';

export let ssl_library: Ptr = null;
export function set_ssl_library(v: Ptr): Ptr { return (ssl_library = v); }

export let ssl_cert_file: Ptr = null;
export function set_ssl_cert_file(v: Ptr): Ptr { return (ssl_cert_file = v); }

export let ssl_key_file: Ptr = null;
export function set_ssl_key_file(v: Ptr): Ptr { return (ssl_key_file = v); }

export let ssl_ca_file: Ptr = null;
export function set_ssl_ca_file(v: Ptr): Ptr { return (ssl_ca_file = v); }

export let ssl_crl_file: Ptr = null;
export function set_ssl_crl_file(v: Ptr): Ptr { return (ssl_crl_file = v); }

export let ssl_crl_dir: Ptr = null;
export function set_ssl_crl_dir(v: Ptr): Ptr { return (ssl_crl_dir = v); }

export let ssl_dh_params_file: Ptr = null;
export function set_ssl_dh_params_file(v: Ptr): Ptr { return (ssl_dh_params_file = v); }

export let ssl_passphrase_command: Ptr = null;
export function set_ssl_passphrase_command(v: Ptr): Ptr { return (ssl_passphrase_command = v); }

export let ssl_passphrase_command_supports_reload: boolean = false;
export function set_ssl_passphrase_command_supports_reload(v: boolean): boolean { return (ssl_passphrase_command_supports_reload = v); }

export let ssl_loaded_verify_locations: boolean = false;
export function set_ssl_loaded_verify_locations(v: boolean): boolean { return (ssl_loaded_verify_locations = v); }

// GUC variable controlling SSL cipher list
export let SSLCipherSuites: Ptr = null;
export function set_SSLCipherSuites(v: Ptr): Ptr { return (SSLCipherSuites = v); }

export let SSLCipherList: Ptr = null;
export function set_SSLCipherList(v: Ptr): Ptr { return (SSLCipherList = v); }

// GUC variable for default ECDH curve.
export let SSLECDHCurve: Ptr = null;
export function set_SSLECDHCurve(v: Ptr): Ptr { return (SSLECDHCurve = v); }

// GUC variable: if false, prefer client ciphers
export let SSLPreferServerCiphers: boolean = false;
export function set_SSLPreferServerCiphers(v: boolean): boolean { return (SSLPreferServerCiphers = v); }

export let ssl_min_protocol_version: number = PG_TLS1_2_VERSION;
export function set_ssl_min_protocol_version(v: number): number { return (ssl_min_protocol_version = v); }

export let ssl_max_protocol_version: number = PG_TLS_ANY;
export function set_ssl_max_protocol_version(v: number): number { return (ssl_max_protocol_version = v); }

// GUC variable: if false, discards hostname extensions in handshake
export let ssl_sni: boolean = false;
export function set_ssl_sni(v: boolean): boolean { return (ssl_sni = v); }

// Procedures common to all secure sessions

/**
 * Initialize global context.
 *
 * If isServerStart is true, report any errors as FATAL (so we don't return).
 * Otherwise, log errors at LOG level and return -1 to indicate trouble,
 * preserving the old SSL state if any.  Returns 0 if OK.
 */
export function secure_initialize(isServerStart: boolean): number {
  return be_tls_init(isServerStart);
}

/** Destroy global context, if any. */
export function secure_destroy(): void {
  be_tls_destroy();
}

/** Indicate if we have loaded the root CA store to verify certificates */
export function secure_loaded_verify_locations(): boolean {
  return ssl_loaded_verify_locations;
}

/** Attempt to negotiate secure session. */
export function secure_open_server(port: Port): number {
  let r: number = 0;
  let len: number = 0;
  // push unencrypted buffered data back through SSL setup
  len = pq_buffer_remaining_data();
  if (len > 0) {
    const buf: Ptr = palloc(len);
    pq_startmsgread();
    if (pq_getbytes(buf, len) === -1) {
      return STATUS_ERROR; // shouldn't be possible
    }
    pq_endmsgread();
    port.raw_buf = buf;
    port.raw_buf_remaining = len;
    port.raw_buf_consumed = 0;
  }
  if (testing) {
    InjectionPointRun($("backend-ssl-startup"), null);
  }
  r = be_tls_open_server(port);
  if (port.raw_buf_remaining > 0) {
    // This shouldn't be possible -- it would mean the client sent
    // encrypted data before we established a session key...
    elog(15, $c, 148, 'secure_open_server')?.("buffered unencrypted data remains after negotiating SSL connection");
    return STATUS_ERROR;
  }
  if (port.raw_buf !== null) {
    pfree(port.raw_buf);
    port.raw_buf = null;
  }
  ereport(13, $c, 157, 'secure_open_server')?.(errmsg_internal("SSL connection from DN:\"%s\" CN:\"%s\"", port.peer_dn ? port.peer_dn : $("(anonymous)"), port.peer_cn ? port.peer_cn : $("(anonymous)")));
  return r;
}

/** Close secure session. */
export function secure_close(port: Port): void {
  if (port.ssl_in_use) {
    be_tls_close(port);
  }
}

/** Read data from a secure connection. */
export function secure_read(port: Port, ptr: any, len: number): number {
  let n: number = 0;
  let waitfor = [0];
  // Deal with any already-pending interrupt condition.
  ProcessClientReadInterrupt(false);
  retry$again: for (;;) {
    waitfor[0] = 0;
    if (port.ssl_in_use) {
      n = be_tls_read(port, ptr, len, waitfor);
    } else {
      n = secure_raw_read(port, ptr, len);
      waitfor[0] = WL_SOCKET_READABLE;
    }
    // In blocking mode, wait until the socket is ready
    if (n < 0 && !port.noblock && (errno === EWOULDBLOCK || errno === EAGAIN)) {
      ModifyWaitEvent(FeBeWaitSet, FeBeWaitSetSocketPos, waitfor[0] >>> 0, null);
      const event = new WaitEvent();
      WaitEventSetWait(FeBeWaitSet, -1, event, 1, WAIT_EVENT_CLIENT_READ);
      // no timeout
      // If the postmaster has died, it's not safe to continue running,
      // because it is the postmaster's job to kill us if some other backend
      // exits uncleanly.  Moreover, we won't run very well in this state;
      // helper processes like walwriter and the bgwriter will exit, so
      // performance may be poor.  Finally, if we don't exit, pg_ctl will be
      // unable to restart the postmaster without manual intervention, so no
      // new connections can be accepted.  Exiting clears the deck for a
      // postmaster restart.
      //
      // (Note that we only make this check when we would otherwise sleep on
      // our latch.  We might still continue running for a while if the
      // postmaster is killed in mid-query, or even through multiple queries
      // if we never have to wait for read.  We don't want to burn too many
      // cycles checking for this very rare condition, and this should cause
      // us to exit quickly in most cases.)
      if (event.events & WL_POSTMASTER_DEATH) {
        throw ereport(22, $c, 243, 'secure_read')(errcode(16908741), errmsg("terminating connection due to unexpected postmaster exit"));
      }
      // Handle interrupt.
      if (event.events & WL_LATCH_SET) {
        ResetLatch(MyLatch);
        ProcessClientReadInterrupt(true);
        // We'll retry the read. Most likely it will return immediately
        // because there's still no data available, and we'll wait for the
        // socket to become ready again.
      }
      continue retry$again;
    }
    // Process interrupts that happened during a successful (or non-blocking,
    // or hard-failed) read.
    ProcessClientReadInterrupt(false);
    return n;
  }
}

export function secure_raw_read(port: Port, ptr: any, len: number): number {
  let n: number = 0;
  // Read from the "unread" buffered data first. c.f. libpq-be.h
  if (port.raw_buf_remaining > 0) {
    // consume up to len bytes from the raw_buf
    if (len > port.raw_buf_remaining) {
      len = port.raw_buf_remaining;
    }
    copyAs(ptr, "any", port.raw_buf.$add(port.raw_buf_consumed), "mem", len);
    port.raw_buf_consumed += len;
    port.raw_buf_remaining -= len;
    return signed64(len);
  }
  // Try to read from the socket without blocking. If it succeeds we're
  // done, otherwise we'll wait for the socket using the latch mechanism.
  n = recv(port.sock, ptr, len, 0);
  return n;
}

/** Write data to a secure connection. */
export function secure_write(port: Port, ptr: any, len: number): number {
  let n: number = 0;
  let waitfor = [0];
  // Deal with any already-pending interrupt condition.
  ProcessClientWriteInterrupt(false);
  retry$again: for (;;) {
    waitfor[0] = 0;
    if (port.ssl_in_use) {
      n = be_tls_write(port, ptr, len, waitfor);
    } else {
      n = secure_raw_write(port, ptr, len);
      waitfor[0] = WL_SOCKET_WRITEABLE;
    }
    if (n < 0 && !port.noblock && (errno === EWOULDBLOCK || errno === EAGAIN)) {
      ModifyWaitEvent(FeBeWaitSet, FeBeWaitSetSocketPos, waitfor[0] >>> 0, null);
      const event = new WaitEvent();
      WaitEventSetWait(FeBeWaitSet, -1, event, 1, WAIT_EVENT_CLIENT_WRITE);
      // no timeout
      // See comments in secure_read.
      if (event.events & WL_POSTMASTER_DEATH) {
        throw ereport(22, $c, 352, 'secure_write')(errcode(16908741), errmsg("terminating connection due to unexpected postmaster exit"));
      }
      // Handle interrupt.
      if (event.events & WL_LATCH_SET) {
        ResetLatch(MyLatch);
        ProcessClientWriteInterrupt(true);
        // We'll retry the write. Most likely it will return immediately
        // because there's still no buffer space available, and we'll wait
        // for the socket to become ready again.
      }
      continue retry$again;
    }
    // Process interrupts that happened during a successful (or non-blocking,
    // or hard-failed) write.
    ProcessClientWriteInterrupt(false);
    return n;
  }
}

export function secure_raw_write(port: Port, ptr: any, len: number): number {
  let n: number = 0;
  n = send(port.sock, ptr, len, 0);
  return n;
}
