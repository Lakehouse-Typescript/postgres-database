// ip.c
//   IPv6-aware network access.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/common/ip.c
//
// This file and the IPV6 implementation were initially provided by
// Nigel Kukard <nkukard@lbsd.net>, Linux Based Systems Design
// http://www.lbsd.net.
import { AF_UNIX, EAI_FAIL, EAI_MEMORY, SOCK_STREAM, addrinfo, sockaddr, sockaddr_un } from '../include/system.ts';
import { $, Arr, Ptr } from '../runtime/c.ts';
import { free, strcpy, strlcpy, strlen } from '../runtime/libc.ts';
import { pg_snprintf } from '../runtime/printf.ts';
import { freeaddrinfo, getaddrinfo, getnameinfo } from '../runtime/sys.ts';
import type { sockaddr_storage } from '../include/system.ts';

/**
 * pg_getaddrinfo_all - get address info for Unix, IPv4 and IPv6 sockets
 *
 * The API of this routine differs from the standard getaddrinfo() definition
 * in that it requires a valid hintp, a null pointer is not allowed.
 */
export function pg_getaddrinfo_all(hostname: Ptr, servname: Ptr, hintp: addrinfo, result: Arr<addrinfo>): number {
  let rc: number = 0;
  // not all versions of getaddrinfo() zero *result on failure
  result[0] = null;
  if (hintp.ai_family === AF_UNIX) {
    return getaddrinfo_unix(servname, hintp, result);
  }
  // NULL has special meaning to getaddrinfo().
  rc = getaddrinfo(hostname === null || hostname.$m.i8[hostname.$o] === 0 /* \x0 */ ? null : hostname, servname, hintp, result);
  return rc;
}

/**
 * pg_freeaddrinfo_all - free addrinfo structures for IPv4, IPv6, or Unix
 *
 * Note: the ai_family field of the original hint structure must be passed
 * so that we can tell whether the addrinfo struct was built by the system's
 * getaddrinfo() routine or our own getaddrinfo_unix() routine.  Some versions
 * of getaddrinfo() might be willing to return AF_UNIX addresses, so it's
 * not safe to look at ai_family in the addrinfo itself.
 */
export function pg_freeaddrinfo_all(hint_ai_family: number, ai: addrinfo): void {
  if (hint_ai_family === AF_UNIX) {
    // struct was built by getaddrinfo_unix (see pg_getaddrinfo_all)
    while (ai !== null) {
      const p: addrinfo = ai;
      ai = ai.ai_next;
      free(p.ai_addr);
      free(p);
    }
  } else {
    // struct was built by getaddrinfo()
    if (ai !== null) {
      freeaddrinfo(ai);
    }
  }
}

/**
 * pg_getnameinfo_all - get name info for Unix, IPv4 and IPv6 sockets
 *
 * The API of this routine differs from the standard getnameinfo() definition
 * in two ways: first, the addr parameter is declared as sockaddr_storage
 * rather than struct sockaddr, and second, the node and service fields are
 * guaranteed to be filled with something even on failure return.
 */
export function pg_getnameinfo_all(addr: sockaddr_storage, salen: number, node: Ptr, nodelen: number, service: Ptr, servicelen: number, flags: number): number {
  let rc: number = 0;
  if (addr !== null && addr.ss_family === AF_UNIX) {
    rc = getnameinfo_unix(sockaddr_un.of(addr), salen, node, nodelen, service, servicelen, flags);
  } else {
    rc = getnameinfo(sockaddr.of(addr), salen >>> 0, node, nodelen >>> 0, service, servicelen >>> 0, flags);
  }
  if (rc !== 0) {
    if (node) {
      strlcpy(node, $("???"), nodelen);
    }
    if (service) {
      strlcpy(service, $("???"), servicelen);
    }
  }
  return rc;
}

/**
 * getaddrinfo_unix - get unix socket info using IPv6-compatible API
 *
 * Bugs: only one addrinfo is set even though hintsp is NULL or
 *     ai_socktype is 0
 *     AI_CANONNAME is not supported.
 */
export function getaddrinfo_unix(path: Ptr, hintsp: addrinfo, result: Arr<addrinfo>): number {
  let aip: addrinfo = null;
  let unp: sockaddr_un = null;
  result[0] = null;
  if (strlen(path) >= 108) {
    return EAI_FAIL;
  }
  const hints = new addrinfo();
  if (hintsp === null) {
    hints.ai_family = AF_UNIX;
    hints.ai_socktype = SOCK_STREAM;
  } else {
    hints.$set(hintsp);
  }
  if (hints.ai_socktype === 0) {
    hints.ai_socktype = SOCK_STREAM;
  }
  if (hints.ai_family !== AF_UNIX) {
    // shouldn't have been called
    return EAI_FAIL;
  }
  aip = new addrinfo();
  if (aip === null) {
    return EAI_MEMORY;
  }
  unp = sockaddr_un.alloc();
  if (unp === null) {
    free(aip);
    return EAI_MEMORY;
  }
  aip.ai_family = AF_UNIX;
  aip.ai_socktype = hints.ai_socktype;
  aip.ai_protocol = hints.ai_protocol;
  aip.ai_next = null;
  aip.ai_canonname = null;
  result[0] = aip;
  unp.sun_family = AF_UNIX;
  aip.ai_addr = sockaddr.of(unp);
  aip.ai_addrlen = 110;
  strcpy(unp.sun_path, path);
  // If the supplied path starts with @, replace that with a zero byte for
  // the internal representation.  In that mode, the entire sun_path is the
  // address, including trailing zero bytes.  But we set the address length
  // to only include the length of the original string.  That way the
  // trailing zero bytes won't show up in any network or socket lists of the
  // operating system.  This is just a convention, also followed by other
  // packages.
  if (path.$m.i8[path.$o] === 64 /* '@' */) {
    unp.sun_path$put(0, 0 /* \x0 */);
    aip.ai_addrlen = 2 /* sun_path */ + strlen(path) >>> 0;
  }
  return 0;
}

/** Convert an address to a hostname. */
export function getnameinfo_unix(sa: sockaddr_un, salen: number, node: Ptr, nodelen: number, service: Ptr, servicelen: number, flags: number): number {
  let ret: number = 0;
  // Invalid arguments.
  if (sa === null || sa.sun_family !== AF_UNIX || node === null && service === null) {
    return EAI_FAIL;
  }
  if (node) {
    ret = pg_snprintf(node, nodelen, "%s", "[local]");
    if (ret < 0 || ret >= nodelen) {
      return EAI_MEMORY;
    }
  }
  if (service) {
    // Check whether it looks like an abstract socket, but it could also
    // just be an empty string.
    if (sa.sun_path$at(0) === 0 /* \x0 */ && sa.sun_path$at(1) !== 0 /* \x0 */) {
      ret = pg_snprintf(service, servicelen, "@%s", sa.sun_path.$add(1));
    } else {
      ret = pg_snprintf(service, servicelen, "%s", sa.sun_path);
    }
    if (ret < 0 || ret >= servicelen) {
      return EAI_MEMORY;
    }
  }
  return 0;
}
