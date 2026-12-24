// fe-secure.c
//   functions related to setting up a secure connection to the backend.
//   Secure connections are expected to provide confidentiality,
//   message integrity and endpoint authentication.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/interfaces/libpq/fe-secure.c
import { EAGAIN, ECONNRESET, EINTR, EINVAL, EPIPE, MSG_NOSIGNAL, SIGPIPE, SIG_SETMASK, __sigset_t } from '../../include/system.ts';
import { libpq_append_conn_error } from './fe-misc.ts';
import { pgtls_bytes_pending, pgtls_close, pgtls_open_client, pgtls_read, pgtls_write } from './fe-secure-openssl.ts';
import { $, Arr, Layout, Ptr, bare, elemAt, fieldBox, newArray, newBytes, signed64 } from '../../runtime/c.ts';
import { recv, send } from '../../runtime/io.ts';
import { errno, set_errno, strdup, strlcat } from '../../runtime/libc.ts';
import { pg_snprintf, pg_strerror_r } from '../../runtime/printf.ts';
import { pthread_sigmask, sigaddset, sigemptyset, sigismember, sigpending, sigwait } from '../../runtime/process.ts';
import type { PostgresPollingStatusType } from './libpq-fe.ts';
import type { PGconn } from './libpq-int.ts';

export class sigpipe_info extends bare(__sigset_t) {
  sigpipe_pending$v: boolean = false;
  sigpipe_pending$p: Arr<boolean> = null;
  get sigpipe_pending(): boolean { const p = this.sigpipe_pending$p; return p === null ? this.sigpipe_pending$v : p[0]; }
  set sigpipe_pending(v: boolean) { const p = this.sigpipe_pending$p; if (p === null) this.sigpipe_pending$v = v; else p[0] = v; }
  get sigpipe_pending$(): Arr<boolean> { return (this.sigpipe_pending$p ??= fieldBox(this.sigpipe_pending$v, "bool")); }
  got_epipe: boolean = false;
  constructor() { super(); this.__val = newArray(16, 0); }
  $copy(s: any): void { super.$copy(s); this.sigpipe_pending = s.sigpipe_pending; this.got_epipe = s.got_epipe; }
  $clear(): void { super.$clear(); this.sigpipe_pending = false; this.got_epipe = false; }
  static at(p: sigpipe_info, i: number): sigpipe_info { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["sigpipe_pending", 128, "bool", 0], ["got_epipe", 129, "bool", 0]];
}

// Macros to handle disabling and then restoring the state of SIGPIPE handling.
// On Windows, these are all no-ops since there's no SIGPIPEs.

// WIN32

// WIN32

// Procedures common to all secure sessions

export function PQsslInUse(conn: PGconn): number {
  if (conn === null) {
    return 0;
  }
  return +conn.ssl_in_use;
}

/**
 * Exported function to allow application to tell us it's already initialized
 * OpenSSL.  Since OpenSSL 1.1.0 it is no longer required to explicitly
 * initialize libssl and libcrypto, so this is a no-op.  This function remains
 * for backwards API compatibility.
 */
export function PQinitSSL(do_init: number): void {
  // no-op
}

/**
 * Exported function to allow application to tell us it's already initialized
 * OpenSSL.  Since OpenSSL 1.1.0 it is no longer required to explicitly
 * initialize libssl and libcrypto, so this is a no-op.  This function remains
 * for backwards API compatibility.
 */
export function PQinitOpenSSL(do_ssl: number, do_crypto: number): void {
  // no-op
}

/** Begin or continue negotiating a secure session. */
export function pqsecure_open_client(conn: PGconn): PostgresPollingStatusType {
  return pgtls_open_client(conn);
}

/** Close secure session. */
export function pqsecure_close(conn: PGconn): void {
  pgtls_close(conn);
}

/**
 * Read data from a secure connection.
 *
 * On failure, this function is responsible for appending a suitable message
 * to conn->errorMessage.  The caller must still inspect errno, but only
 * to determine whether to continue/retry after error.
 */
export function pqsecure_read(conn: PGconn, ptr: any, len: number): number {
  let n: number = 0;
  if (conn.ssl_in_use) {
    n = pgtls_read(conn, ptr, len);
  } else {
    n = pqsecure_raw_read(conn, ptr, len);
  }
  return n;
}

export function pqsecure_raw_read(conn: PGconn, ptr: any, len: number): number {
  let n: number = 0;
  let result_errno: number = 0;
  set_errno(0);
  n = recv(conn.sock, ptr, len, 0);
  if (n < 0) {
    result_errno = errno;
    const sebuf = newBytes(256);
    // Set error message if appropriate
    switch (result_errno) {
      case EAGAIN:
      case EINTR:
        // no error message, caller is expected to retry
        break;
      case EPIPE:
      case ECONNRESET:
        libpq_append_conn_error(conn, "server closed the connection unexpectedly\n\tThis probably means the server terminated abnormally\n\tbefore or while processing the request.");
        break;
      case 0:
        // If errno didn't get set, treat it as regular EOF
        n = 0;
        break;
      default:
        libpq_append_conn_error(conn, "could not receive data from server: %s", pg_strerror_r(result_errno, sebuf, 256));
        break;
    }
  }
  // ensure we return the intended errno to caller
  set_errno(result_errno);
  return n;
}

/**
 * Return the number of bytes available in the transport buffer.
 *
 * If pqsecure_read() is called for this number of bytes, it's guaranteed to
 * return successfully with the same number of bytes, without reading from the
 * underlying socket.  See pqDrainPending() for a more complete discussion of
 * the concepts involved.
 */
export function pqsecure_bytes_pending(conn: PGconn): number {
  if (conn.ssl_in_use) {
    return pgtls_bytes_pending(conn);
  }
  // Plaintext connections have no transport buffer.
  return 0;
}

/**
 * Write data to a secure connection.
 *
 * Returns the number of bytes written, or a negative value (with errno
 * set) upon failure.  The write count could be less than requested.
 *
 * Note that socket-level hard failures are masked from the caller,
 * instead setting conn->write_failed and storing an error message
 * in conn->write_err_msg; see pqsecure_raw_write.  This allows us to
 * postpone reporting of write failures until we're sure no error
 * message is available from the server.
 *
 * However, errors detected in the SSL or GSS management level are reported
 * via a negative result, with message appended to conn->errorMessage.
 * It's frequently unclear whether such errors should be considered read or
 * write errors, so we don't attempt to postpone reporting them.
 *
 * The caller must still inspect errno upon failure, but only to determine
 * whether to continue/retry; a message has been saved someplace in any case.
 */
export function pqsecure_write(conn: PGconn, ptr: any, len: number): number {
  let n: number = 0;
  if (conn.ssl_in_use) {
    n = pgtls_write(conn, ptr, len);
  } else {
    n = pqsecure_raw_write(conn, ptr, len);
  }
  return n;
}

/**
 * Low-level implementation of pqsecure_write.
 *
 * This is used directly for an unencrypted connection.  For encrypted
 * connections, this does the physical I/O on behalf of pgtls_write or
 * pg_GSS_write.
 *
 * This function reports failure (i.e., returns a negative result) only
 * for retryable errors such as EINTR.  Looping for such cases is to be
 * handled at some outer level, maybe all the way up to the application.
 * For hard failures, we set conn->write_failed and store an error message
 * in conn->write_err_msg, but then claim to have written the data anyway.
 * This is because we don't want to report write failures so long as there
 * is a possibility of reading from the server and getting an error message
 * that could explain why the connection dropped.  Many TCP stacks have
 * race conditions such that a write failure may or may not be reported
 * before all incoming data has been read.
 *
 * Note that this error behavior happens below the SSL management level when
 * we are using SSL.  That's because at least some versions of OpenSSL are
 * too quick to report a write failure when there's still a possibility to
 * get a more useful error from the server.
 */
export function pqsecure_raw_write(conn: PGconn, ptr: any, len: number): number {
  let n: number = 0;
  let flags: number = 0;
  let result_errno: number = 0;
  let msgbuf: Ptr;
  let sebuf: Ptr;
  let spinfo: sigpipe_info;
  flags = 0;
  result_errno = 0;
  msgbuf = newBytes(1024);
  sebuf = newBytes(256);
  spinfo = new sigpipe_info();
  // If we already had a write failure, we will never again try to send data
  // on that connection.  Even if the kernel would let us, we've probably
  // lost message boundary sync with the server.  conn->write_failed
  // therefore persists until the connection is reset, and we just discard
  // all data presented to be written.
  if (conn.write_failed) {
    return signed64(len);
  }
  if (conn.sigpipe_flag) {
    flags |= MSG_NOSIGNAL;
  }
  retry_masked$again: for (;;) {
    // MSG_NOSIGNAL
    spinfo.got_epipe = false;
    if (!(conn.sigpipe_so || conn.sigpipe_flag)) {
      if (pq_block_sigpipe(spinfo, spinfo.sigpipe_pending$) < 0) {
        return -1;
      }
    }
    n = send(conn.sock, ptr, len, flags);
    if (n < 0) {
      result_errno = errno;
      // If we see an EINVAL, it may be because MSG_NOSIGNAL isn't available
      // on this machine.  So, clear sigpipe_flag so we don't try the flag
      // again, and retry the send().
      if (flags !== 0 && result_errno === EINVAL) {
        conn.sigpipe_flag = false;
        flags = 0;
        continue retry_masked$again;
      }
      // MSG_NOSIGNAL
      // Set error message if appropriate
      switch (result_errno) {
        case EAGAIN:
        case EINTR:
          // no error message, caller is expected to retry
          break;
        case EPIPE:
          // Set flag for EPIPE
          spinfo.got_epipe = true;
        case ECONNRESET:
          conn.write_failed = true;
          // Store error message in conn->write_err_msg, if possible
          // (strdup failure is OK, we'll cope later)
          pg_snprintf(msgbuf, 1024, "server closed the connection unexpectedly\n\tThis probably means the server terminated abnormally\n\tbefore or while processing the request.");
          // keep newline out of translated string
          strlcat(msgbuf, $("\n"), 1024);
          conn.write_err_msg = strdup(msgbuf);
          // Now claim the write succeeded
          n = signed64(len);
          break;
        default:
          conn.write_failed = true;
          // Store error message in conn->write_err_msg, if possible
          // (strdup failure is OK, we'll cope later)
          pg_snprintf(msgbuf, 1024, "could not send data to server: %s", pg_strerror_r(result_errno, sebuf, 256));
          // keep newline out of translated string
          strlcat(msgbuf, $("\n"), 1024);
          conn.write_err_msg = strdup(msgbuf);
          // Now claim the write succeeded
          n = signed64(len);
          break;
      }
    }
    if (!(conn.sigpipe_so || conn.sigpipe_flag)) {
      pq_reset_sigpipe(spinfo, spinfo.sigpipe_pending, spinfo.got_epipe);
    }
    // ensure we return the intended errno to caller
    set_errno(result_errno);
    return n;
  }
}

// Dummy versions of SSL info functions, when built without SSL support

// USE_SSL

// Dummy versions of OpenSSL key password hook functions, when built without
// OpenSSL.

// USE_OPENSSL

/** Dummy version of GSSAPI information functions, when built without GSS support */
export function PQgetgssctx(conn: PGconn): any {
  return null;
}

export function PQgssEncInUse(conn: PGconn): number {
  return 0;
}

// ENABLE_GSS

/**
 * Block SIGPIPE for this thread.  This prevents send()/write() from exiting
 * the application.
 */
export function pq_block_sigpipe(osigset: __sigset_t, sigpipe_pending: Arr<boolean>): number {
  const sigpipe_sigset = new __sigset_t();
  sigemptyset(sigpipe_sigset);
  sigaddset(sigpipe_sigset, SIGPIPE);
  // Block SIGPIPE and save previous mask for later reset
  set_errno(pthread_sigmask(0, sigpipe_sigset, osigset));
  if (errno) {
    return -1;
  }
  // We can have a pending SIGPIPE only if it was blocked before
  if (sigismember(osigset, SIGPIPE)) {
    const sigset = new __sigset_t();
    // Is there a pending SIGPIPE?
    if (sigpending(sigset) !== 0) {
      return -1;
    }
    if (sigismember(sigset, SIGPIPE)) {
      sigpipe_pending[0] = true;
    } else {
      sigpipe_pending[0] = false;
    }
  } else {
    sigpipe_pending[0] = false;
  }
  return 0;
}

/**
 * Discard any pending SIGPIPE and reset the signal mask.
 *
 * Note: we are effectively assuming here that the C library doesn't queue
 * up multiple SIGPIPE events.  If it did, then we'd accidentally leave
 * ours in the queue when an event was already pending and we got another.
 * As long as it doesn't queue multiple events, we're OK because the caller
 * can't tell the difference.
 *
 * The caller should say got_epipe = false if it is certain that it
 * didn't get an EPIPE error; in that case we'll skip the clear operation
 * and things are definitely OK, queuing or no.  If it got one or might have
 * gotten one, pass got_epipe = true.
 *
 * We do not want this to change errno, since if it did that could lose
 * the error code from a preceding send().  We essentially assume that if
 * we were able to do pq_block_sigpipe(), this can't fail.
 */
export function pq_reset_sigpipe(osigset: __sigset_t, sigpipe_pending: boolean, got_epipe: boolean): void {
  const save_errno: number = errno;
  const signo = [0];
  // Clear SIGPIPE only if none was pending
  if (got_epipe && !sigpipe_pending) {
    const sigset = new __sigset_t();
    if (sigpending(sigset) === 0 && sigismember(sigset, SIGPIPE) !== 0) {
      const sigpipe_sigset = new __sigset_t();
      sigemptyset(sigpipe_sigset);
      sigaddset(sigpipe_sigset, SIGPIPE);
      sigwait(sigpipe_sigset, signo);
    }
  }
  // Restore saved block mask
  pthread_sigmask(SIG_SETMASK, osigset, null);
  set_errno(save_errno);
}
