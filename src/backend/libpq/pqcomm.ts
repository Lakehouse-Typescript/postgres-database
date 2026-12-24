// pqcomm.c
//   Communication functions between the Frontend and the Backend
//
// These routines handle the low-level details of communication between
// frontend and backend.  They just shove data across the communication
// channel, and are ignorant of the semantics of the data.
//
// To emit an outgoing message, use the routines in pqformat.c to construct
// the message in a buffer and then emit it in one call to pq_putmessage.
// There are no functions to send raw bytes or partial messages; this
// ensures that the channel will not be clogged by an incomplete message if
// execution is aborted by ereport(ERROR) partway through the message.
//
// At one time, libpq was shared between frontend and backend, but now
// the backend's "backend/libpq" is quite separate from "interfaces/libpq".
// All that remains is similarities of names to trap the unwary...
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/libpq/pqcomm.c
import { secure_close, secure_read, secure_write } from './be-secure.ts';
import { lappend } from '../nodes/list.ts';
import { on_proc_exit } from '../storage/ipc/ipc.ts';
import { ResetLatch } from '../storage/ipc/latch.ts';
import { AddWaitEventToSet, CreateWaitEventSet, ModifyWaitEvent, WaitEventSetWait } from '../storage/ipc/waiteventset.ts';
import { errcode, errcode_for_file_access, errcode_for_socket_access, errhint, errmsg } from '../utils/error/elog.ts';
import { MaxConnections, MyLatch, MyProcPort, set_ClientConnectionLost, set_InterruptPending } from '../utils/init/globals.ts';
import { CreateSocketLockFile } from '../utils/init/miscinit.ts';
import { tcp_keepalives_count, tcp_keepalives_idle, tcp_keepalives_interval, tcp_user_timeout } from '../utils/misc/guc_tables.ts';
import { TopMemoryContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { pg_freeaddrinfo_all, pg_getaddrinfo_all, pg_getnameinfo_all } from '../../common/ip.ts';
import { enlargeStringInfo, resetStringInfo } from '../../common/stringinfo.ts';
import { STATUS_ERROR, STATUS_OK } from '../../include/c.ts';
import { FeBeWaitSetNEvents, FeBeWaitSetSocketPos, PQcommMethods } from '../../include/libpq/libpq.ts';
import { Port } from '../../include/libpq/libpq-be.ts';
import { UNIXSOCK_PATH_BUFLEN } from '../../include/libpq/pqcomm.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { PGINVALID_SOCKET } from '../../include/port.ts';
import { pg_bswap32 } from '../../include/port/pg_bswap.inline.ts';
import { WL_LATCH_SET, WL_POSTMASTER_DEATH, WL_SOCKET_CLOSED, WL_SOCKET_WRITEABLE, WaitEvent } from '../../include/storage/waiteventset.ts';
import { AF_INET, AF_INET6, AF_UNIX, AI_PASSIVE, EAGAIN, EINTR, EWOULDBLOCK, FD_CLOEXEC, F_SETFD, IPPROTO_IPV6, IPPROTO_TCP, IPV6_V6ONLY, NI_NUMERICHOST, SOCK_STREAM, SOL_SOCKET, SO_KEEPALIVE, SO_REUSEADDR, TCP_KEEPCNT, TCP_KEEPINTVL, TCP_NODELAY, TCP_USER_TIMEOUT, __CONST_SOCKADDR_ARG, __SOCKADDR_ARG, addrinfo, sockaddr, sockaddr_storage } from '../../include/system.ts';
import { $, Arr, Datum, Mem, Ptr, allocArray, byteBox, bytesOf, copyBytes, firstOf, globalRef, memOf, memcpy, memmove, newBytes, offOf, ptrTo, refAt, scalarBox, struct, toBytes, typed } from '../../runtime/c.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../runtime/error.ts';
import { accept, bind, chmod, chown, close, fcntl, getsockname, getsockopt, listen, pg_set_noblock, setsockopt, socket, unlink, utime } from '../../runtime/io.ts';
import { errno, set_errno, strlen, strtoul } from '../../runtime/libc.ts';
import { MemoryContextAlloc, repalloc } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { pg_usleep } from '../../runtime/process.ts';
import { gai_strerror, getgrnam } from '../../runtime/sys.ts';
import type { WaitEventSet } from '../storage/ipc/waiteventset.ts';
import type { StringInfoData } from '../../include/lib/stringinfo.ts';
import type { ClientSocket } from '../../include/libpq/libpq-be.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { pgsocket } from '../../include/port.ts';
import type { group } from '../../include/system.ts';

export const PQ_SEND_BUFFER_SIZE = 8192;
export const PQ_RECV_BUFFER_SIZE = 8192;
export const PG_TCP_KEEPALIVE_IDLE = 4;

/** For error reports. */
const $c = 'pqcomm.c';

// INTERFACE ROUTINES
//
// setup/teardown:
//   ListenServerPort  - Open postmaster's server port
//   AcceptConnection  - Accept new connection with client
//   TouchSocketFiles  - Protect socket files against /tmp cleaners
//   pq_init        - initialize libpq at backend startup
//   socket_comm_reset  - reset libpq during error recovery
//   socket_close    - shutdown libpq at backend exit
//
// low-level I/O:
//   pq_getbytes    - get a known number of bytes from connection
//   pq_getmessage  - get a message with length word from connection
//   pq_getbyte    - get next byte from connection
//   pq_peekbyte    - peek at next byte from connection
//   pq_flush    - flush pending output
//   pq_flush_if_writable - flush pending output if writable without blocking
//   pq_getbyte_if_available - get a byte if available without blocking
//
// message-level I/O
//   pq_putmessage  - send a normal message (suppressed in COPY OUT mode)
//   pq_putmessage_noblock - buffer a normal message (suppressed in COPY OUT)
// Cope with the various platform-specific ways to spell TCP keepalive socket
// options.  This doesn't cover Windows, which as usual does its own thing.
// TCP_KEEPIDLE is the name of this option on Linux and *BSD
// Configuration options
export let Unix_socket_permissions: number = 0;
export function set_Unix_socket_permissions(v: number): number { return (Unix_socket_permissions = v); }

export let Unix_socket_group: Ptr = null;
export function set_Unix_socket_group(v: Ptr): Ptr { return (Unix_socket_group = v); }

// Where the Unix socket files are (list of palloc'd strings)
export let sock_paths: List = null;
export function set_sock_paths(v: List): List { return (sock_paths = v); }

// Buffers for low-level I/O.
//
// The receive buffer is fixed size. Send buffer is usually 8k, but can be
// enlarged by pq_putmessage_noblock() if the message doesn't fit otherwise.
export let PqSendBuffer: Ptr = null;
export function set_PqSendBuffer(v: Ptr): Ptr { return (PqSendBuffer = v); }

export let PqSendBufferSize: number = 0; // Size send buffer
export function set_PqSendBufferSize(v: number): number { return (PqSendBufferSize = v); }

export let PqSendPointer: number = 0; // Next index to store a byte in PqSendBuffer
export function set_PqSendPointer(v: number): number { return (PqSendPointer = v); }

export let PqSendStart: number = 0; // Next index to send a byte in PqSendBuffer
export function set_PqSendStart(v: number): number { return (PqSendStart = v); }

export const PqRecvBuffer: Ptr = newBytes(8192);

export let PqRecvPointer: number = 0; // Next index to read a byte from PqRecvBuffer
export function set_PqRecvPointer(v: number): number { return (PqRecvPointer = v); }

export let PqRecvLength: number = 0; // End of data available in PqRecvBuffer
export function set_PqRecvLength(v: number): number { return (PqRecvLength = v); }

// Message status
export let PqCommBusy: boolean = false; // busy sending data to the client
export function set_PqCommBusy(v: boolean): boolean { return (PqCommBusy = v); }

export let PqCommReadingMsg: boolean = false; // in the middle of reading a message
export function set_PqCommReadingMsg(v: boolean): boolean { return (PqCommReadingMsg = v); }

// Internal functions
export const PqCommSocketMethods: PQcommMethods = struct(PQcommMethods, { comm_reset: socket_comm_reset, flush: socket_flush, flush_if_writable: socket_flush_if_writable, is_send_pending: socket_is_send_pending, putmessage: socket_putmessage, putmessage_noblock: socket_putmessage_noblock });

export let PqCommMethods: PQcommMethods = PqCommSocketMethods;
export function set_PqCommMethods(v: PQcommMethods): PQcommMethods { return (PqCommMethods = v); }

export let FeBeWaitSet: WaitEventSet = null;
export function set_FeBeWaitSet(v: WaitEventSet): WaitEventSet { return (FeBeWaitSet = v); }

/** pq_init - initialize libpq at backend startup */
export function pq_init(client_sock: ClientSocket): Port {
  let port: Port = null;
  let socket_pos: number = 0;
  let latch_pos: number = 0;
  // allocate the Port struct and copy the ClientSocket contents to it
  port = new Port();
  port.sock = client_sock.sock;
  memcpy(port.raddr, client_sock.raddr, client_sock.raddr.salen);
  port.raddr.salen = client_sock.raddr.salen;
  // fill in the server (local) address
  port.laddr.salen = 128;
  if (getsockname(port.sock, struct(__SOCKADDR_ARG, { __sockaddr__: sockaddr.of(port.laddr) }), refAt(port.laddr, 128, "u32")) < 0) {
    throw ereport(22, $c, 193, 'pq_init')(errmsg("%s() failed: %m", "getsockname"));
  }
  // select NODELAY and KEEPALIVE options if it's a TCP connection
  if (port.laddr.ss_family !== AF_UNIX) {
    const on = scalarBox("i32", 0);
    on[0] = 1;
    if (setsockopt(port.sock, IPPROTO_TCP, TCP_NODELAY, bytesOf(on, "i32"), 4) < 0) {
      throw ereport(22, $c, 212, 'pq_init')(errmsg("%s(%s) failed: %m", "setsockopt", "TCP_NODELAY"));
    }
    on[0] = 1;
    if (setsockopt(port.sock, SOL_SOCKET, SO_KEEPALIVE, bytesOf(on, "i32"), 4) < 0) {
      throw ereport(22, $c, 220, 'pq_init')(errmsg("%s(%s) failed: %m", "setsockopt", "SO_KEEPALIVE"));
    }
    // Also apply the current keepalive parameters.  If we fail to set a
    // parameter, don't error out, because these aren't universally
    // supported.  (Note: you might think we need to reset the GUC
    // variables to 0 in such a case, but it's not necessary because the
    // show hooks for these variables report the truth anyway.)
    pq_setkeepalivesidle(tcp_keepalives_idle, port);
    pq_setkeepalivesinterval(tcp_keepalives_interval, port);
    pq_setkeepalivescount(tcp_keepalives_count, port);
    pq_settcpusertimeout(tcp_user_timeout, port);
  }
  // initialize state variables
  PqSendBufferSize = PQ_SEND_BUFFER_SIZE;
  PqSendBuffer = MemoryContextAlloc(TopMemoryContext, PqSendBufferSize);
  PqSendPointer = PqSendStart = PqRecvPointer = PqRecvLength = 0;
  PqCommBusy = false;
  PqCommReadingMsg = false;
  // set up process-exit hook to close the socket
  on_proc_exit(socket_close, 0);
  // In backends (as soon as forked) we operate the underlying socket in
  // nonblocking mode and use latches to implement blocking semantics if
  // needed. That allows us to provide safely interruptible reads and
  // writes.
  if (!pg_set_noblock(port.sock)) {
    throw ereport(22, $c, 297, 'pq_init')(errmsg("could not set socket to nonblocking mode: %m"));
  }
  // Don't give the socket to any subprograms we execute.
  if (fcntl(port.sock, F_SETFD, FD_CLOEXEC) < 0) {
    throw elog(22, $c, 305, 'pq_init')("fcntl(F_SETFD) failed on socket: %m");
  }
  FeBeWaitSet = CreateWaitEventSet(null, FeBeWaitSetNEvents);
  socket_pos = AddWaitEventToSet(FeBeWaitSet, WL_SOCKET_WRITEABLE, port.sock, null, null);
  latch_pos = AddWaitEventToSet(FeBeWaitSet, WL_LATCH_SET, PGINVALID_SOCKET, MyLatch, null);
  AddWaitEventToSet(FeBeWaitSet, WL_POSTMASTER_DEATH, PGINVALID_SOCKET, null, null);
  // The event positions match the order we added them, but let's sanity
  // check them to be sure.
  return port;
}

/**
 *   socket_comm_reset - reset libpq during error recovery
 *
 * This is called from error recovery at the outer idle loop.  It's
 * just to get us out of trouble if we somehow manage to elog() from
 * inside a pqcomm.c routine (which ideally will never happen, but...)
 */
export function socket_comm_reset(): void {
  // Do not throw away pending data, but do reset the busy flag
  PqCommBusy = false;
}

/**
 *   socket_close - shutdown libpq at backend exit
 *
 * This is the one pg_on_exit_callback in place during BackendInitialize().
 * That function's unusual signal handling constrains that this callback be
 * safe to run at any instant.
 */
export function socket_close(code: number, arg: Datum): void {
  // Nothing to do in a standalone backend, where MyProcPort is NULL.
  if (MyProcPort !== null) {
    // ENABLE_GSS
    // Cleanly shut down SSL layer.  Nowhere else does a postmaster child
    // call this, so this is safe when interrupting BackendInitialize().
    secure_close(MyProcPort);
    // Formerly we did an explicit close() here, but it seems better to
    // leave the socket open until the process dies.  This allows clients
    // to perform a "synchronous close" if they care --- wait till the
    // transport layer reports connection closure, and you can be sure the
    // backend has exited.
    //
    // We do set sock to PGINVALID_SOCKET to prevent any further I/O,
    // though.
    MyProcPort.sock = PGINVALID_SOCKET;
  }
}

// Postmaster functions to handle sockets.

/**
 * ListenServerPort -- open a "listening" port to accept connections.
 *
 * family should be AF_UNIX or AF_UNSPEC; portNumber is the port number.
 * For AF_UNIX ports, hostName should be NULL and unixSocketDir must be
 * specified.  For TCP ports, hostName is either NULL for all interfaces or
 * the interface to listen on, and unixSocketDir is ignored (can be NULL).
 *
 * Successfully opened sockets are appended to the ListenSockets[] array.  On
 * entry, *NumListenSockets holds the number of elements currently in the
 * array, and it is updated to reflect the opened sockets.  MaxListen is the
 * allocated size of the array.
 *
 * RETURNS: STATUS_OK or STATUS_ERROR
 */
export function ListenServerPort(family: number, hostName: Ptr, portNumber: number, unixSocketDir: Ptr, ListenSockets: Arr<pgsocket>, NumListenSockets: Arr<number>, MaxListen: number): number {
  let fd: pgsocket = 0;
  let err: number = 0;
  let maxconn: number = 0;
  let ret: number = 0;
  let familyDesc: Ptr = null;
  let addrDesc: Ptr = null;
  let service: Ptr = null;
  const addrs = [null] as Arr<addrinfo>;
  let addr: addrinfo = null;
  let added: number = 0;
  const one = scalarBox("i32", 1);
  const hint = new addrinfo();
  // Initialize hint structure
  hint.ai_family = family;
  hint.ai_flags = AI_PASSIVE;
  hint.ai_socktype = SOCK_STREAM;
  const unixSocketPath = newBytes(1024);
  if (family === AF_UNIX) {
    // Create unixSocketPath from portNumber and unixSocketDir and lock
    // that file path
    pg_snprintf(unixSocketPath, 1024, "%s/.s.PGSQL.%d", unixSocketDir, portNumber);
    if (strlen(unixSocketPath) >= UNIXSOCK_PATH_BUFLEN) {
      ereport(15, $c, 457, 'ListenServerPort')?.(errmsg("Unix-domain socket path \"%s\" is too long (maximum %zu bytes)", unixSocketPath, 107));
      return STATUS_ERROR;
    }
    if (Lock_AF_UNIX(unixSocketDir, unixSocketPath) !== STATUS_OK) {
      return STATUS_ERROR;
    }
    service = unixSocketPath;
  } else {
    const portNumberStr = newBytes(32);
    pg_snprintf(portNumberStr, 32, "%d", portNumber);
    service = portNumberStr;
  }
  ret = pg_getaddrinfo_all(hostName, service, hint, addrs);
  if (ret !== 0 || addrs[0] === null) {
    if (hostName) {
      ereport(15, $c, 477, 'ListenServerPort')?.(errmsg("could not translate host name \"%s\", service \"%s\" to address: %s", hostName, service, gai_strerror(ret)));
    } else {
      ereport(15, $c, 481, 'ListenServerPort')?.(errmsg("could not translate service \"%s\" to address: %s", service, gai_strerror(ret)));
    }
    if (addrs[0]) {
      pg_freeaddrinfo_all(hint.ai_family, addrs[0]);
    }
    return STATUS_ERROR;
  }
  const addrBuf = newBytes(1025);
  const familyDescBuf = newBytes(64);
  for (addr = addrs[0]; addr; addr = addr.ai_next) {
    if (family !== AF_UNIX && addr.ai_family === AF_UNIX) {
      // Only set up a unix domain socket when they really asked for it.
      // The service/port is different in that case.
      continue;
    }
    // See if there is still room to add 1 more socket.
    if (NumListenSockets[0] === MaxListen) {
      ereport(15, $c, 503, 'ListenServerPort')?.(errmsg("could not bind to all requested addresses: MAXLISTEN (%d) exceeded", MaxListen));
      break;
    }
    // set up address family name for log messages
    switch (addr.ai_family) {
      case AF_INET:
        familyDesc = $("IPv4");
        break;
      case AF_INET6:
        familyDesc = $("IPv6");
        break;
      case AF_UNIX:
        familyDesc = $("Unix");
        break;
      default:
        pg_snprintf(familyDescBuf, 64, "unrecognized address family %d", addr.ai_family);
        familyDesc = familyDescBuf;
        break;
    }
    // set up text form of address for log messages
    if (addr.ai_family === AF_UNIX) {
      addrDesc = unixSocketPath;
    } else {
      pg_getnameinfo_all(sockaddr_storage.of(addr.ai_addr), addr.ai_addrlen | 0, addrBuf, 1025, null, 0, NI_NUMERICHOST);
      addrDesc = addrBuf;
    }
    if ((fd = socket(addr.ai_family, SOCK_STREAM, 0)) === PGINVALID_SOCKET) {
      ereport(15, $c, 544, 'ListenServerPort')?.(errcode_for_socket_access(), errmsg("could not create %s socket for address \"%s\": %m", familyDesc, addrDesc));
      // translator: first %s is IPv4, IPv6, or Unix
      continue;
    }
    // Don't give the listen socket to any subprograms we execute.
    if (fcntl(fd, F_SETFD, FD_CLOEXEC) < 0) {
      throw elog(22, $c, 555, 'ListenServerPort')("fcntl(F_SETFD) failed on socket: %m");
    }
    // Without the SO_REUSEADDR flag, a new postmaster can't be started
    // right away after a stop or crash, giving "address already in use"
    // error on TCP ports.
    //
    // On win32, however, this behavior only happens if the
    // SO_EXCLUSIVEADDRUSE is set. With SO_REUSEADDR, win32 allows
    // multiple servers to listen on the same address, resulting in
    // unpredictable behavior. With no flags at all, win32 behaves as Unix
    // with SO_REUSEADDR.
    if (addr.ai_family !== AF_UNIX) {
      if (setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, bytesOf(one, "i32"), 4) === -1) {
        ereport(15, $c, 573, 'ListenServerPort')?.(errcode_for_socket_access(), errmsg("%s(%s) failed for %s address \"%s\": %m", "setsockopt", "SO_REUSEADDR", familyDesc, addrDesc));
        // translator: third %s is IPv4 or IPv6
        close(fd);
        continue;
      }
    }
    if (addr.ai_family === AF_INET6) {
      if (setsockopt(fd, IPPROTO_IPV6, IPV6_V6ONLY, bytesOf(one, "i32"), 4) === -1) {
        ereport(15, $c, 591, 'ListenServerPort')?.(errcode_for_socket_access(), errmsg("%s(%s) failed for %s address \"%s\": %m", "setsockopt", "IPV6_V6ONLY", familyDesc, addrDesc));
        // translator: third %s is IPv6
        close(fd);
        continue;
      }
    }
    // Note: This might fail on some OS's, like Linux older than
    // 2.4.21-pre3, that don't have the IPV6_V6ONLY socket option, and map
    // ipv4 addresses to ipv6.  It will show ::ffff:ipv4 for all ipv4
    // connections.
    err = bind(fd, struct(__CONST_SOCKADDR_ARG, { __sockaddr__: addr.ai_addr }), addr.ai_addrlen);
    if (err < 0) {
      const saved_errno: number = errno;
      ereport(15, $c, 614, 'ListenServerPort')?.(errcode_for_socket_access(), errmsg("could not bind %s address \"%s\": %m", familyDesc, addrDesc), saved_errno === 98 ? addr.ai_family === 1 ? errhint("Is another postmaster already running on port %d?", portNumber) : errhint("Is another postmaster already running on port %d? If not, wait a few seconds and retry.", portNumber) : 0);
      // translator: first %s is IPv4, IPv6, or Unix
      close(fd);
      continue;
    }
    if (addr.ai_family === AF_UNIX) {
      if (Setup_AF_UNIX(service) !== STATUS_OK) {
        close(fd);
        break;
      }
    }
    // Select appropriate accept-queue length limit.  It seems reasonable
    // to use a value similar to the maximum number of child processes
    // that the postmaster will permit.
    maxconn = MaxConnections * 2;
    err = listen(fd, maxconn);
    if (err < 0) {
      ereport(15, $c, 649, 'ListenServerPort')?.(errcode_for_socket_access(), errmsg("could not listen on %s address \"%s\": %m", familyDesc, addrDesc));
      // translator: first %s is IPv4, IPv6, or Unix
      close(fd);
      continue;
    }
    if (addr.ai_family === AF_UNIX) {
      ereport(15, $c, 659, 'ListenServerPort')?.(errmsg("listening on Unix socket \"%s\"", addrDesc));
    } else {
      ereport(15, $c, 663, 'ListenServerPort')?.(errmsg("listening on %s address \"%s\", port %d", familyDesc, addrDesc, portNumber));
    }
    // translator: first %s is IPv4 or IPv6
    ListenSockets[NumListenSockets[0]] = fd;
    NumListenSockets[0]++;
    added++;
  }
  pg_freeaddrinfo_all(hint.ai_family, addrs[0]);
  if (added === 0) {
    return STATUS_ERROR;
  }
  return STATUS_OK;
}

/** Lock_AF_UNIX -- configure unix socket file path */
export function Lock_AF_UNIX(unixSocketDir: Ptr, unixSocketPath: Ptr): number {
  // no lock file for abstract sockets
  if (unixSocketPath.$m.i8[unixSocketPath.$o] === 64 /* '@' */) {
    return STATUS_OK;
  }
  // Grab an interlock file associated with the socket file.
  //
  // Note: there are two reasons for using a socket lock file, rather than
  // trying to interlock directly on the socket itself.  First, it's a lot
  // more portable, and second, it lets us remove any pre-existing socket
  // file without race conditions.
  CreateSocketLockFile(unixSocketPath, true, unixSocketDir);
  // Once we have the interlock, we can safely delete any pre-existing
  // socket file to avoid failure at bind() time.
  unlink(unixSocketPath);
  // Remember socket file pathnames for later maintenance.
  sock_paths = lappend(sock_paths, pstrdup(unixSocketPath));
  return STATUS_OK;
}

/** Setup_AF_UNIX -- configure unix socket permissions */
export function Setup_AF_UNIX(sock_path: Ptr): number {
  // no file system permissions for abstract sockets
  if (sock_path.$m.i8[sock_path.$o] === 64 /* '@' */) {
    return STATUS_OK;
  }
  // Fix socket ownership/permission if requested.  Note we must do this
  // before we listen() to avoid a window where unwanted connections could
  // get accepted.
  if (Unix_socket_group.$m.i8[Unix_socket_group.$o] !== 0 /* \x0 */) {
    const endptr = [null] as Arr<Ptr>;
    let val: number = 0;
    let gid: number = 0;
    val = strtoul(Unix_socket_group, endptr, 10);
    if (endptr[0].$i8(0) === 0 /* \x0 */) {
      // numeric group id
      gid = val >>> 0;
    } else {
      // convert group name to id
      let gr: group = null;
      gr = getgrnam(Unix_socket_group);
      if (gr === null) {
        ereport(15, $c, 754, 'Setup_AF_UNIX')?.(errmsg("group \"%s\" does not exist", Unix_socket_group));
        return STATUS_ERROR;
      }
      gid = gr.gr_gid;
    }
    if (chown(sock_path, 4294967295, gid) === -1) {
      ereport(15, $c, 763, 'Setup_AF_UNIX')?.(errcode_for_file_access(), errmsg("could not set group of file \"%s\": %m", sock_path));
      return STATUS_ERROR;
    }
  }
  if (chmod(sock_path, Unix_socket_permissions >>> 0) === -1) {
    ereport(15, $c, 774, 'Setup_AF_UNIX')?.(errcode_for_file_access(), errmsg("could not set permissions of file \"%s\": %m", sock_path));
    return STATUS_ERROR;
  }
  return STATUS_OK;
}

/**
 * AcceptConnection -- accept a new connection with client using
 *   server port.  Fills *client_sock with the FD and endpoint info
 *   of the new connection.
 *
 * ASSUME: that this doesn't need to be non-blocking because
 *   the Postmaster waits for the socket to be ready to accept().
 *
 * RETURNS: STATUS_OK or STATUS_ERROR
 */
export function AcceptConnection(server_fd: pgsocket, client_sock: ClientSocket): number {
  // accept connection and fill in the client (remote) address
  client_sock.raddr.salen = 128;
  if ((client_sock.sock = accept(server_fd, struct(__SOCKADDR_ARG, { __sockaddr__: sockaddr.of(client_sock.raddr) }), refAt(client_sock.raddr, 128, "u32"))) === PGINVALID_SOCKET) {
    ereport(15, $c, 803, 'AcceptConnection')?.(errcode_for_socket_access(), errmsg("could not accept new connection: %m"));
    // If accept() fails then postmaster.c will still see the server
    // socket as read-ready, and will immediately try again.  To avoid
    // uselessly sucking lots of CPU, delay a bit before trying again.
    // (The most likely reason for failure is being out of kernel file
    // table slots; we can do little except hope some will get freed up.)
    pg_usleep(100000); // wait 0.1 sec
    return STATUS_ERROR;
  }
  return STATUS_OK;
}

/**
 * TouchSocketFiles -- mark socket files as recently accessed
 *
 * This routine should be called every so often to ensure that the socket
 * files have a recent mod date (ordinary operations on sockets usually won't
 * change the mod date).  That saves them from being removed by
 * overenthusiastic /tmp-directory-cleaner daemons.  (Another reason we should
 * never have put the socket file in /tmp...)
 */
export function TouchSocketFiles(): void {
  let l: ListCell = null;
  // Loop through all created sockets...
  for (let l__state = { l: sock_paths, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const sock_path: Ptr = l.ptr_value;
    // Ignore errors; there's no point in complaining
    utime(sock_path, null);
  }
}

/** RemoveSocketFiles -- unlink socket files at postmaster shutdown */
export function RemoveSocketFiles(): void {
  let l: ListCell = null;
  // Loop through all created sockets...
  for (let l__state = { l: sock_paths, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const sock_path: Ptr = l.ptr_value;
    // Ignore any error.
    unlink(sock_path);
  }
  // Since we're about to exit, no need to reclaim storage
}

// Low-level I/O routines begin here.
//
// These routines communicate with a frontend client across a connection
// already established by the preceding routines.

/**
 *       socket_set_nonblocking - set socket blocking/non-blocking
 *
 * Sets the socket non-blocking if nonblocking is true, or sets it
 * blocking otherwise.
 */
export function socket_set_nonblocking(nonblocking: boolean): void {
  if (MyProcPort === null) {
    throw ereport(21, $c, 884, 'socket_set_nonblocking')(errcode(50332160), errmsg("there is no client connection"));
  }
  MyProcPort.noblock = nonblocking;
}

/**
 *   pq_recvbuf - load some bytes into the input buffer
 *
 *   returns 0 if OK, EOF if trouble
 */
export function pq_recvbuf(): number {
  if (PqRecvPointer > 0) {
    if (PqRecvLength > PqRecvPointer) {
      // still some unread data, left-justify it in the buffer
      memmove(PqRecvBuffer, PqRecvBuffer.$add(PqRecvPointer), PqRecvLength - PqRecvPointer);
      PqRecvLength -= PqRecvPointer;
      PqRecvPointer = 0;
    } else {
      PqRecvLength = PqRecvPointer = 0;
    }
  }
  // Ensure that we're in blocking mode
  socket_set_nonblocking(false);
  // Can fill buffer from PqRecvLength and upwards
  for (;;) {
    let r: number = 0;
    set_errno(0);
    r = secure_read(MyProcPort, PqRecvBuffer.$add(PqRecvLength), PQ_RECV_BUFFER_SIZE - PqRecvLength) | 0;
    if (r < 0) {
      if (errno === EINTR) {
        continue;
      }
      // Ok if interrupted
      // Careful: an ereport() that tries to write to the client would
      // cause recursion to here, leading to stack overflow and core
      // dump!  This message must go *only* to the postmaster log.
      //
      // If errno is zero, assume it's EOF and let the caller complain.
      if (errno !== 0) {
        ereport(16, $c, 940, 'pq_recvbuf')?.(errcode_for_socket_access(), errmsg("could not receive data from client: %m"));
      }
      return -1;
    }
    if (r === 0) {
      // EOF detected.  We used to write a log message here, but it's
      // better to expect the ultimate caller to do that.
      return -1;
    }
    // r contains number of bytes read, so just incr length
    PqRecvLength += r;
    return 0;
  }
}

/** pq_getbyte  - get a single byte from connection, or return EOF */
export function pq_getbyte(): number {
  while (PqRecvPointer >= PqRecvLength) {
    if (pq_recvbuf()) { // If nothing in buffer, then recv some
      return -1; // Failed to recv data
    }
  }
  return PqRecvBuffer.$m.i8[PqRecvBuffer.$o + PqRecvPointer++] & 0xff;
}

/**
 *   pq_peekbyte    - peek at next byte from connection
 *
 *  Same as pq_getbyte() except we don't advance the pointer.
 */
export function pq_peekbyte(): number {
  while (PqRecvPointer >= PqRecvLength) {
    if (pq_recvbuf()) { // If nothing in buffer, then recv some
      return -1; // Failed to recv data
    }
  }
  return PqRecvBuffer.$m.i8[PqRecvBuffer.$o + PqRecvPointer] & 0xff;
}

/**
 *   pq_getbyte_if_available - get a single byte from connection,
 *     if available
 *
 * The received byte is stored in *c. Returns 1 if a byte was read,
 * 0 if no data was available, or EOF if trouble.
 */
export function pq_getbyte_if_available(c: Ptr): number {
  let r: number = 0;
  if (PqRecvPointer < PqRecvLength) {
    c.$m.u8[c.$o] = PqRecvBuffer.$m.i8[PqRecvBuffer.$o + PqRecvPointer++] & 0xff;
    return 1;
  }
  // Put the socket into non-blocking mode
  socket_set_nonblocking(true);
  set_errno(0);
  r = secure_read(MyProcPort, c, 1) | 0;
  if (r < 0) {
    // Ok if no data available without blocking or interrupted (though
    // EINTR really shouldn't happen with a non-blocking socket). Report
    // other errors.
    if (errno === EAGAIN || errno === EWOULDBLOCK || errno === EINTR) {
      r = 0;
    } else {
      // Careful: an ereport() that tries to write to the client would
      // cause recursion to here, leading to stack overflow and core
      // dump!  This message must go *only* to the postmaster log.
      //
      // If errno is zero, assume it's EOF and let the caller complain.
      if (errno !== 0) {
        ereport(16, $c, 1041, 'pq_getbyte_if_available')?.(errcode_for_socket_access(), errmsg("could not receive data from client: %m"));
      }
      r = -1;
    }
  } else if (r === 0) {
    // EOF detected
    r = -1;
  }
  return r;
}

/**
 *   pq_getbytes    - get a known number of bytes from connection
 *
 *   returns 0 if OK, EOF if trouble
 */
export function pq_getbytes(b: any, len: number): number {
  let $tmp: Ptr;
  let s$: Mem = memOf($tmp = toBytes(b)), s = offOf($tmp);
  let amount: number = 0;
  while (len > 0) {
    while (PqRecvPointer >= PqRecvLength) {
      if (pq_recvbuf()) { // If nothing in buffer, then recv some
        return -1; // Failed to recv data
      }
    }
    amount = PqRecvLength - PqRecvPointer;
    if (amount > len) {
      amount = len;
    }
    memcpy(ptrTo(s$, s), PqRecvBuffer.$add(PqRecvPointer), amount);
    PqRecvPointer = PqRecvPointer + amount | 0;
    s += amount;
    len -= amount;
  }
  return 0;
}

/**
 *   pq_discardbytes    - throw away a known number of bytes
 *
 *   same as pq_getbytes except we do not copy the data to anyplace.
 *   this is used for resynchronizing after read errors.
 *
 *   returns 0 if OK, EOF if trouble
 */
export function pq_discardbytes(len: number): number {
  let amount: number = 0;
  while (len > 0) {
    while (PqRecvPointer >= PqRecvLength) {
      if (pq_recvbuf()) { // If nothing in buffer, then recv some
        return -1; // Failed to recv data
      }
    }
    amount = PqRecvLength - PqRecvPointer;
    if (amount > len) {
      amount = len;
    }
    PqRecvPointer = PqRecvPointer + amount | 0;
    len -= amount;
  }
  return 0;
}

/**
 *   pq_buffer_remaining_data  - return number of bytes in receive buffer
 *
 * This will *not* attempt to read more data. And reading up to that number of
 * bytes should not cause reading any more data either.
 */
export function pq_buffer_remaining_data(): number {
  return PqRecvLength - PqRecvPointer;
}

/**
 *   pq_startmsgread - begin reading a message from the client.
 *
 *   This must be called before any of the pq_get* functions.
 */
export function pq_startmsgread(): void {
  // There shouldn't be a read active already, but let's check just to be
  // sure.
  if (PqCommReadingMsg) {
    throw ereport(22, $c, 1149, 'pq_startmsgread')(errcode(16908800), errmsg("terminating connection because protocol synchronization was lost"));
  }
  PqCommReadingMsg = true;
}

/**
 *   pq_endmsgread  - finish reading message.
 *
 *   This must be called after reading a message with pq_getbytes()
 *   and friends, to indicate that we have read the whole message.
 *   pq_getmessage() does this implicitly.
 */
export function pq_endmsgread(): void {
  PqCommReadingMsg = false;
}

/**
 *   pq_is_reading_msg - are we currently reading a message?
 *
 * This is used in error recovery at the outer idle loop to detect if we have
 * lost protocol sync, and need to terminate the connection. pq_startmsgread()
 * will check for that too, but it's nicer to detect it earlier.
 */
export function pq_is_reading_msg(): boolean {
  return PqCommReadingMsg;
}

/**
 *   pq_getmessage  - get a message with length word from connection
 *
 *   The return value is placed in an expansible StringInfo, which has
 *   already been initialized by the caller.
 *   Only the message body is placed in the StringInfo; the length word
 *   is removed.  Also, s->cursor is initialized to zero for convenience
 *   in scanning the message contents.
 *
 *   maxlen is the upper limit on the length of the
 *   message we are willing to accept.  We abort the connection (by
 *   returning EOF) if client tries to send more than that.
 *
 *   returns 0 if OK, EOF if trouble
 */
export function pq_getmessage(s: StringInfoData, maxlen: number): number {
  const len = scalarBox("i32", 0);
  resetStringInfo(s);
  // Read message length word
  if (PqRecvLength - PqRecvPointer >= 4) {
    // mostly it is there already
    len[0] = PqRecvBuffer.$m.dv.getInt32(PqRecvBuffer.$o + PqRecvPointer, true);
    PqRecvPointer += 4;
  } else if (pq_getbytes(typed(len, "i32"), 4) === -1) {
    ereport(16, $c, 1215, 'pq_getmessage')?.(errcode(16908800), errmsg("unexpected EOF within message length word"));
    return -1;
  }
  len[0] = pg_bswap32(len[0] >>> 0) | 0;
  if (len[0] < 4 || len[0] > maxlen) {
    ereport(16, $c, 1225, 'pq_getmessage')?.(errcode(16908800), errmsg("invalid message length"));
    return -1;
  }
  len[0] -= 4; // discount length itself
  if (len[0] > 0) {
    // Allocate space for message.  If we run out of room (ridiculously
    // large message), we will elog(ERROR), but we want to discard the
    // message body so as not to lose communication sync.
    const $ctx1 = tryStart();
    try {
      {
        enlargeStringInfo(s, len[0]);
      }
    } catch ($e) {
      catchError($e, $ctx1);
      {
        if (pq_discardbytes(len[0]) === -1) {
          ereport(16, $c, 1247, 'pq_getmessage')?.(errcode(16908800), errmsg("incomplete message from client"));
        }
        // we discarded the rest of the message so we're back in sync.
        PqCommReadingMsg = false;
        throw rethrow();
      }
    }
    tryEnd($ctx1);
    // And grab the message
    if (pq_getbytes(s.data, len[0]) === -1) {
      ereport(16, $c, 1260, 'pq_getmessage')?.(errcode(16908800), errmsg("incomplete message from client"));
      return -1;
    }
    s.len = len[0];
    // Place a trailing null per StringInfo convention
    s.data.$put(len[0], 0 /* \x0 */);
  }
  // finished reading the message.
  PqCommReadingMsg = false;
  return 0;
}

export function internal_putbytes(b: any, len_in: number): number {
  let $tmp: Ptr;
  const len = [len_in];
  let s$: Mem = memOf($tmp = toBytes(b)), s = offOf($tmp);
  while (len[0] > 0) {
    // If buffer is full, then flush it out
    if (PqSendPointer >= PqSendBufferSize) {
      socket_set_nonblocking(false);
      if (internal_flush()) {
        return -1;
      }
    }
    // If the buffer is empty and data length is larger than the buffer
    // size, send it without buffering.  Otherwise, copy as much data as
    // possible into the buffer.
    if (len[0] >= PqSendBufferSize && PqSendStart === PqSendPointer) {
      const start = [0];
      socket_set_nonblocking(false);
      if (internal_flush_buffer(ptrTo(s$, s), start, len)) {
        return -1;
      }
    } else {
      let amount: number = PqSendBufferSize - PqSendPointer;
      if (amount > len[0]) {
        amount = len[0];
      }
      memcpy(PqSendBuffer.$add(PqSendPointer), ptrTo(s$, s), amount);
      PqSendPointer += amount;
      s += amount;
      len[0] -= amount;
    }
  }
  return 0;
}

/**
 *   socket_flush    - flush pending output
 *
 *   returns 0 if OK, EOF if trouble
 */
export function socket_flush(): number {
  let res: number = 0;
  // No-op if reentrant call
  if (PqCommBusy) {
    return 0;
  }
  PqCommBusy = true;
  socket_set_nonblocking(false);
  res = internal_flush();
  PqCommBusy = false;
  return res;
}

/**
 *   internal_flush - flush pending output
 *
 * Returns 0 if OK (meaning everything was sent, or operation would block
 * and the socket is in non-blocking mode), or EOF if trouble.
 */
export function internal_flush(): number {
  return internal_flush_buffer(PqSendBuffer, globalRef(() => PqSendStart, (v) => { PqSendStart = v; }, "un64"), globalRef(() => PqSendPointer, (v) => { PqSendPointer = v; }, "un64"));
}

/**
 *   internal_flush_buffer - flush the given buffer content
 *
 * Returns 0 if OK (meaning everything was sent, or operation would block
 * and the socket is in non-blocking mode), or EOF if trouble.
 */
let internal_flush_buffer$last_reported_send_errno: number = 0;

export function internal_flush_buffer(buf: Ptr, start: Arr<number>, end: Arr<number>): number {
  let $tmp: Ptr;
  let bufptr$: Mem = memOf($tmp = buf.$add(start[0])), bufptr = offOf($tmp);
  const bufend: Ptr = buf.$add(end[0]);
  while (bufptr < bufend.$o) {
    let r: number = 0;
    r = secure_write(MyProcPort, ptrTo(bufptr$, bufptr), bufend.$o - bufptr) | 0;
    if (r <= 0) {
      if (errno === EINTR) {
        continue;
      }
      // Ok if we were interrupted
      // Ok if no data writable without blocking, and the socket is in
      // non-blocking mode.
      if (errno === EAGAIN || errno === EWOULDBLOCK) {
        return 0;
      }
      // Careful: an ereport() that tries to write to the client would
      // cause recursion to here, leading to stack overflow and core
      // dump!  This message must go *only* to the postmaster log.
      //
      // If a client disconnects while we're in the midst of output, we
      // might write quite a bit of data before we get to a safe query
      // abort point.  So, suppress duplicate log messages.
      if (errno !== internal_flush_buffer$last_reported_send_errno) {
        internal_flush_buffer$last_reported_send_errno = errno;
        ereport(16, $c, 1403, 'internal_flush_buffer')?.(errcode_for_socket_access(), errmsg("could not send data to client: %m"));
      }
      // We drop the buffered data anyway so that processing can
      // continue, even though we'll probably quit soon. We also set a
      // flag that'll cause the next CHECK_FOR_INTERRUPTS to terminate
      // the connection.
      start[0] = end[0] = 0;
      set_ClientConnectionLost(1);
      set_InterruptPending(1);
      return -1;
    }
    internal_flush_buffer$last_reported_send_errno = 0; // reset after any successful send
    bufptr += r;
    start[0] += r;
  }
  start[0] = end[0] = 0;
  return 0;
}

/**
 *   pq_flush_if_writable - flush pending output if writable without blocking
 *
 * Returns 0 if OK, or EOF if trouble.
 */
export function socket_flush_if_writable(): number {
  let res: number = 0;
  // Quick exit if nothing to do
  if (PqSendPointer === PqSendStart) {
    return 0;
  }
  // No-op if reentrant call
  if (PqCommBusy) {
    return 0;
  }
  // Temporarily put the socket into non-blocking mode
  socket_set_nonblocking(true);
  PqCommBusy = true;
  res = internal_flush();
  PqCommBusy = false;
  return res;
}

/** socket_is_send_pending  - is there any pending data in the output buffer? */
export function socket_is_send_pending(): boolean {
  return PqSendStart < PqSendPointer;
}

// Message-level I/O routines begin here.

/**
 *   socket_putmessage - send a normal message (suppressed in COPY OUT mode)
 *
 *   msgtype is a message type code to place before the message body.
 *
 *   len is the length of the message body data at *s.  A message length
 *   word (equal to len+4 because it counts itself too) is inserted by this
 *   routine.
 *
 *   We suppress messages generated while pqcomm.c is busy.  This
 *   avoids any possibility of messages being inserted within other
 *   messages.  The only known trouble case arises if SIGQUIT occurs
 *   during a pqcomm.c routine --- quickdie() will try to send a warning
 *   message, and the most reasonable approach seems to be to drop it.
 *
 *   returns 0 if OK, EOF if trouble
 */
export function socket_putmessage(msgtype_in: number, s: Ptr, len: number): number {
  if (!PqCommBusy && len + 5 <= PqSendBufferSize - PqSendPointer && (len === 0 || s instanceof Ptr)) {
    const m = PqSendBuffer.$m, o = PqSendBuffer.$o + PqSendPointer;
    m.u8[o] = msgtype_in;
    m.dv.setInt32(o + 1, len + 4);
    if (len > 0) {
      copyBytes(m.u8, o + 5, s.$m.u8, s.$o, len);
    }
    PqSendPointer += len + 5;
    return 0;
  }
  const msgtype = byteBox(msgtype_in);
  let n32 = scalarBox("u32", 0);
  fail: {
    if (PqCommBusy) {
      return 0;
    }
    PqCommBusy = true;
    if (internal_putbytes(msgtype, 1)) {
      break fail;
    }
    n32[0] = pg_bswap32(len + 4 >>> 0);
    if (internal_putbytes(typed(n32, "u32"), 4)) {
      break fail;
    }
    if (internal_putbytes(s, len)) {
      break fail;
    }
    PqCommBusy = false;
    return 0;
  }
  PqCommBusy = false;
  return -1;
}

/**
 *   pq_putmessage_noblock  - like pq_putmessage, but never blocks
 *
 *   If the output buffer is too small to hold the message, the buffer
 *   is enlarged.
 */
export function socket_putmessage_noblock(msgtype: number, s: Ptr, len: number): void {
  let res: number = 0;
  let required: number = 0;
  // Ensure we have enough space in the output buffer for the message header
  // as well as the message itself.
  required = PqSendPointer + 1 + 4 + len | 0;
  if (required > PqSendBufferSize) {
    PqSendBuffer = repalloc(PqSendBuffer, required);
    PqSendBufferSize = required;
  }
  res = PqCommMethods.putmessage(msgtype, s, len);
  // should not fail when the message fits in
  // buffer
}

/**
 *   pq_putmessage_v2 - send a message in protocol version 2
 *
 *   msgtype is a message type code to place before the message body.
 *
 *   We no longer support protocol version 2, but we have kept this
 *   function so that if a client tries to connect with protocol version 2,
 *   as a courtesy we can still send the "unsupported protocol version"
 *   error to the client in the old format.
 *
 *   Like in pq_putmessage(), we suppress messages generated while
 *   pqcomm.c is busy.
 *
 *   returns 0 if OK, EOF if trouble
 */
export function pq_putmessage_v2(msgtype_in: number, s: Ptr, len: number): number {
  const msgtype = byteBox(msgtype_in);
  fail: {
    if (PqCommBusy) {
      return 0;
    }
    PqCommBusy = true;
    if (internal_putbytes(msgtype, 1)) {
      break fail;
    }
    if (internal_putbytes(s, len)) {
      break fail;
    }
    PqCommBusy = false;
    return 0;
  }
  PqCommBusy = false;
  return -1;
}

// Support for TCP Keepalive parameters

/**
 * On Windows, we need to set both idle and interval at the same time.
 * We also cannot reset them to the default (setting to zero will
 * actually set them to zero, not default), therefore we fallback to
 * the out-of-the-box default instead.
 */
export function pq_getkeepalivesidle(port: Port): number {
  if (port === null || port.laddr.ss_family === AF_UNIX) {
    return 0;
  }
  if (port.keepalives_idle !== 0) {
    return port.keepalives_idle;
  }
  if (port.default_keepalives_idle === 0) {
    const size = [4];
    if (getsockopt(port.sock, IPPROTO_TCP, PG_TCP_KEEPALIVE_IDLE, bytesOf(port.default_keepalives_idle$, "i32"), size) < 0) {
      ereport(15, $c, 1651, 'pq_getkeepalivesidle')?.(errmsg("%s(%s) failed: %m", "getsockopt", "TCP_KEEPIDLE"));
      port.default_keepalives_idle = -1; // don't know
    }
    // WIN32
    // WIN32
  }
  return port.default_keepalives_idle;
}

export function pq_setkeepalivesidle(idle_in: number, port: Port): number {
  const idle = scalarBox("i32", idle_in);
  if (port === null || port.laddr.ss_family === AF_UNIX) {
    return STATUS_OK;
  }
  // check SIO_KEEPALIVE_VALS here, not just WIN32, as some toolchains lack it
  if (idle[0] === port.keepalives_idle) {
    return STATUS_OK;
  }
  if (port.default_keepalives_idle <= 0) {
    if (pq_getkeepalivesidle(port) < 0) {
      if (idle[0] === 0) {
        return STATUS_OK; // default is set but unknown
      } else {
        return STATUS_ERROR;
      }
    }
  }
  if (idle[0] === 0) {
    idle[0] = port.default_keepalives_idle;
  }
  if (setsockopt(port.sock, IPPROTO_TCP, PG_TCP_KEEPALIVE_IDLE, bytesOf(idle, "i32"), 4) < 0) {
    ereport(15, $c, 1696, 'pq_setkeepalivesidle')?.(errmsg("%s(%s) failed: %m", "setsockopt", "TCP_KEEPIDLE"));
    return STATUS_ERROR;
  }
  port.keepalives_idle = idle[0];
  // WIN32
  return STATUS_OK;
}

export function pq_getkeepalivesinterval(port: Port): number {
  if (port === null || port.laddr.ss_family === AF_UNIX) {
    return 0;
  }
  if (port.keepalives_interval !== 0) {
    return port.keepalives_interval;
  }
  if (port.default_keepalives_interval === 0) {
    const size = [4];
    if (getsockopt(port.sock, IPPROTO_TCP, TCP_KEEPINTVL, bytesOf(port.default_keepalives_interval$, "i32"), size) < 0) {
      ereport(15, $c, 1736, 'pq_getkeepalivesinterval')?.(errmsg("%s(%s) failed: %m", "getsockopt", "TCP_KEEPINTVL"));
      port.default_keepalives_interval = -1; // don't know
    }
    // WIN32
  }
  return port.default_keepalives_interval;
}

export function pq_setkeepalivesinterval(interval_in: number, port: Port): number {
  const interval = scalarBox("i32", interval_in);
  if (port === null || port.laddr.ss_family === AF_UNIX) {
    return STATUS_OK;
  }
  if (interval[0] === port.keepalives_interval) {
    return STATUS_OK;
  }
  if (port.default_keepalives_interval <= 0) {
    if (pq_getkeepalivesinterval(port) < 0) {
      if (interval[0] === 0) {
        return STATUS_OK; // default is set but unknown
      } else {
        return STATUS_ERROR;
      }
    }
  }
  if (interval[0] === 0) {
    interval[0] = port.default_keepalives_interval;
  }
  if (setsockopt(port.sock, IPPROTO_TCP, TCP_KEEPINTVL, bytesOf(interval, "i32"), 4) < 0) {
    ereport(15, $c, 1780, 'pq_setkeepalivesinterval')?.(errmsg("%s(%s) failed: %m", "setsockopt", "TCP_KEEPINTVL"));
    return STATUS_ERROR;
  }
  port.keepalives_interval = interval[0];
  // WIN32
  return STATUS_OK;
}

export function pq_getkeepalivescount(port: Port): number {
  if (port === null || port.laddr.ss_family === AF_UNIX) {
    return 0;
  }
  if (port.keepalives_count !== 0) {
    return port.keepalives_count;
  }
  if (port.default_keepalives_count === 0) {
    const size = [4];
    if (getsockopt(port.sock, IPPROTO_TCP, TCP_KEEPCNT, bytesOf(port.default_keepalives_count$, "i32"), size) < 0) {
      ereport(15, $c, 1819, 'pq_getkeepalivescount')?.(errmsg("%s(%s) failed: %m", "getsockopt", "TCP_KEEPCNT"));
      port.default_keepalives_count = -1; // don't know
    }
  }
  return port.default_keepalives_count;
}

export function pq_setkeepalivescount(count_in: number, port: Port): number {
  const count = scalarBox("i32", count_in);
  if (port === null || port.laddr.ss_family === AF_UNIX) {
    return STATUS_OK;
  }
  if (count[0] === port.keepalives_count) {
    return STATUS_OK;
  }
  if (port.default_keepalives_count <= 0) {
    if (pq_getkeepalivescount(port) < 0) {
      if (count[0] === 0) {
        return STATUS_OK; // default is set but unknown
      } else {
        return STATUS_ERROR;
      }
    }
  }
  if (count[0] === 0) {
    count[0] = port.default_keepalives_count;
  }
  if (setsockopt(port.sock, IPPROTO_TCP, TCP_KEEPCNT, bytesOf(count, "i32"), 4) < 0) {
    ereport(15, $c, 1858, 'pq_setkeepalivescount')?.(errmsg("%s(%s) failed: %m", "setsockopt", "TCP_KEEPCNT"));
    return STATUS_ERROR;
  }
  port.keepalives_count = count[0];
  return STATUS_OK;
}

export function pq_gettcpusertimeout(port: Port): number {
  if (port === null || port.laddr.ss_family === AF_UNIX) {
    return 0;
  }
  if (port.tcp_user_timeout !== 0) {
    return port.tcp_user_timeout;
  }
  if (port.default_tcp_user_timeout === 0) {
    const size = [4];
    if (getsockopt(port.sock, IPPROTO_TCP, TCP_USER_TIMEOUT, bytesOf(port.default_tcp_user_timeout$, "i32"), size) < 0) {
      ereport(15, $c, 1894, 'pq_gettcpusertimeout')?.(errmsg("%s(%s) failed: %m", "getsockopt", "TCP_USER_TIMEOUT"));
      port.default_tcp_user_timeout = -1; // don't know
    }
  }
  return port.default_tcp_user_timeout;
}

export function pq_settcpusertimeout(timeout_in: number, port: Port): number {
  const timeout = scalarBox("i32", timeout_in);
  if (port === null || port.laddr.ss_family === AF_UNIX) {
    return STATUS_OK;
  }
  if (timeout[0] === port.tcp_user_timeout) {
    return STATUS_OK;
  }
  if (port.default_tcp_user_timeout <= 0) {
    if (pq_gettcpusertimeout(port) < 0) {
      if (timeout[0] === 0) {
        return STATUS_OK; // default is set but unknown
      } else {
        return STATUS_ERROR;
      }
    }
  }
  if (timeout[0] === 0) {
    timeout[0] = port.default_tcp_user_timeout;
  }
  if (setsockopt(port.sock, IPPROTO_TCP, TCP_USER_TIMEOUT, bytesOf(timeout, "i32"), 4) < 0) {
    ereport(15, $c, 1933, 'pq_settcpusertimeout')?.(errmsg("%s(%s) failed: %m", "setsockopt", "TCP_USER_TIMEOUT"));
    return STATUS_ERROR;
  }
  port.tcp_user_timeout = timeout[0];
  return STATUS_OK;
}

/** GUC assign_hook for tcp_keepalives_idle */
export function assign_tcp_keepalives_idle(newval: number, extra: any): void {
  // The kernel API provides no way to test a value without setting it; and
  // once we set it we might fail to unset it.  So there seems little point
  // in fully implementing the check-then-assign GUC API for these
  // variables.  Instead we just do the assignment on demand.
  // pq_setkeepalivesidle reports any problems via ereport(LOG).
  //
  // This approach means that the GUC value might have little to do with the
  // actual kernel value, so we use a show_hook that retrieves the kernel
  // value rather than trusting GUC's copy.
  pq_setkeepalivesidle(newval, MyProcPort);
}

/** GUC show_hook for tcp_keepalives_idle */
let show_tcp_keepalives_idle$nbuf: Ptr = newBytes(16);

export function show_tcp_keepalives_idle(): Ptr {
  // See comments in assign_tcp_keepalives_idle
  pg_snprintf(show_tcp_keepalives_idle$nbuf, 16, "%d", pq_getkeepalivesidle(MyProcPort));
  return show_tcp_keepalives_idle$nbuf;
}

/** GUC assign_hook for tcp_keepalives_interval */
export function assign_tcp_keepalives_interval(newval: number, extra: any): void {
  // See comments in assign_tcp_keepalives_idle
  pq_setkeepalivesinterval(newval, MyProcPort);
}

/** GUC show_hook for tcp_keepalives_interval */
let show_tcp_keepalives_interval$nbuf: Ptr = newBytes(16);

export function show_tcp_keepalives_interval(): Ptr {
  // See comments in assign_tcp_keepalives_idle
  pg_snprintf(show_tcp_keepalives_interval$nbuf, 16, "%d", pq_getkeepalivesinterval(MyProcPort));
  return show_tcp_keepalives_interval$nbuf;
}

/** GUC assign_hook for tcp_keepalives_count */
export function assign_tcp_keepalives_count(newval: number, extra: any): void {
  // See comments in assign_tcp_keepalives_idle
  pq_setkeepalivescount(newval, MyProcPort);
}

/** GUC show_hook for tcp_keepalives_count */
let show_tcp_keepalives_count$nbuf: Ptr = newBytes(16);

export function show_tcp_keepalives_count(): Ptr {
  // See comments in assign_tcp_keepalives_idle
  pg_snprintf(show_tcp_keepalives_count$nbuf, 16, "%d", pq_getkeepalivescount(MyProcPort));
  return show_tcp_keepalives_count$nbuf;
}

/** GUC assign_hook for tcp_user_timeout */
export function assign_tcp_user_timeout(newval: number, extra: any): void {
  // See comments in assign_tcp_keepalives_idle
  pq_settcpusertimeout(newval, MyProcPort);
}

/** GUC show_hook for tcp_user_timeout */
let show_tcp_user_timeout$nbuf: Ptr = newBytes(16);

export function show_tcp_user_timeout(): Ptr {
  // See comments in assign_tcp_keepalives_idle
  pg_snprintf(show_tcp_user_timeout$nbuf, 16, "%d", pq_gettcpusertimeout(MyProcPort));
  return show_tcp_user_timeout$nbuf;
}

/** Check if the client is still connected. */
export function pq_check_connection(): boolean {
  let events: WaitEvent[];
  let rc: number = 0;
  events = allocArray(WaitEvent, 3);
  // It's OK to modify the socket event filter without restoring, because
  // all FeBeWaitSet socket wait sites do the same.
  ModifyWaitEvent(FeBeWaitSet, FeBeWaitSetSocketPos, WL_SOCKET_CLOSED, null);
  retry$again: for (;;) {
    rc = WaitEventSetWait(FeBeWaitSet, 0, firstOf(events), 3, 0);
    for (let i: number = 0; i < rc; ++i) {
      if (events[i].events & WL_SOCKET_CLOSED) {
        return false;
      }
      if (events[i].events & WL_LATCH_SET) {
        // A latch event might be preventing other events from being
        // reported.  Reset it and poll again.  No need to restore it
        // because no code should expect latches to survive across
        // CHECK_FOR_INTERRUPTS().
        ResetLatch(MyLatch);
        continue retry$again;
      }
    }
    return true;
  }
}
