// fe-secure-common.c
//
// common implementation-independent SSL support code
//
// While fe-secure.c contains the interfaces that the rest of libpq call, this
// file contains support routines that are used by the library-specific
// implementations such as fe-secure-openssl.c.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/interfaces/libpq/fe-secure-common.c
import { AF_INET, AF_INET6, in6_addr, in_addr } from '../../include/system.ts';
import { libpq_append_conn_error } from './fe-misc.ts';
import { pgtls_verify_peer_name_matches_certificate_guts } from './fe-secure-openssl.ts';
import { pg_conn_host } from './libpq-int.ts';
import { appendPQExpBuffer, appendPQExpBufferChar } from './pqexpbuffer.ts';
import { pg_inet_net_ntop } from '../../port/inet_net_ntop.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Ptr, compareAs, memcmp, memcpy, newBytes, refAt } from '../../runtime/c.ts';
import { inet_aton, inet_pton } from '../../runtime/io.ts';
import { errno, free, malloc, strchr, strcmp, strdup, strlen } from '../../runtime/libc.ts';
import { pg_strerror_r } from '../../runtime/printf.ts';
import type { PGconn } from './libpq-int.ts';

/**
 * Check if a wildcard certificate matches the server hostname.
 *
 * The rule for this is:
 * 1. We only match the '*' character as wildcard
 * 2. We match only wildcards at the start of the string
 * 3. The '*' character does *not* match '.', meaning that we match only
 *    a single pathname component.
 * 4. We don't support more than one '*' in a single pattern.
 *
 * This is roughly in line with RFC2818, but contrary to what most browsers
 * appear to be implementing (point 3 being the difference)
 *
 * Matching is always case-insensitive, since DNS is case insensitive.
 */
export function wildcard_certificate_match(pattern: Ptr, string: Ptr): boolean {
  const lenpat: number = strlen(pattern) | 0;
  const lenstr: number = strlen(string) | 0;
  // If we don't start with a wildcard, it's not a match (rule 1 & 2)
  if (lenpat < 3 || pattern.$m.i8[pattern.$o] !== 42 /* \x2a */ || pattern.$m.i8[pattern.$o + 1] !== 46 /* '.' */) {
    return false;
  }
  // If pattern is longer than the string, we can never match
  if (lenpat > lenstr) {
    return false;
  }
  // If string does not end in pattern (minus the wildcard), we don't match
  if (pg_strcasecmp(pattern.$add(1), string.$add((lenstr + -lenpat) + 1)) !== 0) {
    return false;
  }
  // If there is a dot left of where the pattern started to match, we don't
  // match (rule 3)
  if (strchr(string, 46 /* '.' */).$o < string.$add(lenstr + -lenpat).$o) {
    return false;
  }
  // String ended with pattern, and didn't have a dot before, so we match
  return true;
}

/**
 * Check if a name from a server's certificate matches the peer's hostname.
 *
 * Returns 1 if the name matches, and 0 if it does not. On error, returns
 * -1, and sets the libpq error message.
 *
 * The name extracted from the certificate is returned in *store_name. The
 * caller is responsible for freeing it.
 */
export function pq_verify_peer_name_matches_certificate_name(conn: PGconn, namedata: Ptr, namelen: number, store_name: Arr<Ptr>): number {
  let name: Ptr = null;
  let result: number = 0;
  const host: Ptr = pg_conn_host.at(conn.connhost, conn.whichhost).host;
  store_name[0] = null;
  if (!(host !== null && host.$m.i8[host.$o] !== 0 /* \x0 */)) {
    libpq_append_conn_error(conn, "host name must be specified");
    return -1;
  }
  // There is no guarantee the string returned from the certificate is
  // NULL-terminated, so make a copy that is.
  name = malloc(namelen + 1);
  if (name === null) {
    libpq_append_conn_error(conn, "out of memory");
    return -1;
  }
  memcpy(name, namedata, namelen);
  name.$m.i8[name.$o + namelen] = 0 /* \x0 */;
  // Reject embedded NULLs in certificate common or alternative name to
  // prevent attacks like CVE-2009-4034.
  if (namelen !== strlen(name)) {
    free(name);
    libpq_append_conn_error(conn, "SSL certificate's name contains embedded null");
    return -1;
  }
  if (pg_strcasecmp(name, host) === 0) {
    // Exact name match
    result = 1;
  } else if (wildcard_certificate_match(name, host)) {
    // Matched wildcard name
    result = 1;
  } else {
    result = 0;
  }
  store_name[0] = name;
  return result;
}

/**
 * Check if an IP address from a server's certificate matches the peer's
 * hostname (which must itself be an IPv4/6 address).
 *
 * Returns 1 if the address matches, and 0 if it does not. On error, returns
 * -1, and sets the libpq error message.
 *
 * A string representation of the certificate's IP address is returned in
 * *store_name. The caller is responsible for freeing it.
 */
export function pq_verify_peer_name_matches_certificate_ip(conn: PGconn, ipdata: Ptr, iplen: number, store_name: Arr<Ptr>): number {
  let addrstr: Ptr = null;
  let match: number = 0;
  const host: Ptr = pg_conn_host.at(conn.connhost, conn.whichhost).host;
  let family: number = 0;
  store_name[0] = null;
  if (!(host !== null && host.$m.i8[host.$o] !== 0 /* \x0 */)) {
    libpq_append_conn_error(conn, "host name must be specified");
    return -1;
  }
  // The data from the certificate is in network byte order. Convert our
  // host string to network-ordered bytes as well, for comparison. (The host
  // string isn't guaranteed to actually be an IP address, so if this
  // conversion fails we need to consider it a mismatch rather than an
  // error.)
  if (iplen === 4) {
    // IPv4
    family = AF_INET;
    const addr = in_addr.alloc();
    // The use of inet_aton() is deliberate; we accept alternative IPv4
    // address notations that are accepted by inet_aton() but not
    // inet_pton() as server addresses.
    if (inet_aton(host, addr)) {
      if (compareAs(ipdata, "mem", refAt(addr, 0, "u32"), "u32", iplen) === 0) {
        match = 1;
      }
    }
  // If they don't have inet_pton(), skip this.  Then, an IPv6 address in a
  // certificate will cause an error.
  } else if (iplen === 16) {
    // IPv6
    family = AF_INET6;
    const addr = in6_addr.alloc();
    if (inet_pton(AF_INET6, host, addr) === 1) {
      if (memcmp(ipdata, addr.__in6_u.__u6_addr8, iplen) === 0) {
        match = 1;
      }
    }
  } else {
    // Not IPv4 or IPv6. We could ignore the field, but leniency seems
    // wrong given the subject matter.
    libpq_append_conn_error(conn, "certificate contains IP address with invalid length %zu", iplen);
    return -1;
  }
  const tmp = newBytes(46);
  // Generate a human-readable representation of the certificate's IP.
  addrstr = pg_inet_net_ntop(family, ipdata, 8 * iplen | 0, tmp, 46);
  if (addrstr === null) {
    const sebuf = newBytes(256);
    libpq_append_conn_error(conn, "could not convert certificate's IP address to string: %s", pg_strerror_r(errno, sebuf, 256));
    return -1;
  }
  store_name[0] = strdup(addrstr);
  return match;
}

/**
 * Verify that the server certificate matches the hostname we connected to.
 *
 * The certificate's Common Name and Subject Alternative Names are considered.
 */
export function pq_verify_peer_name_matches_certificate(conn: PGconn): boolean {
  const host: Ptr = pg_conn_host.at(conn.connhost, conn.whichhost).host;
  let rc: number = 0;
  const names_examined = [0];
  const first_name = [null] as Arr<Ptr>;
  // If told not to verify the peer name, don't do it. Return true
  // indicating that the verification was successful.
  if (strcmp(conn.sslmode, $("verify-full")) !== 0) {
    return true;
  }
  // Check that we have a hostname to compare with.
  if (!(host !== null && host.$m.i8[host.$o] !== 0 /* \x0 */)) {
    libpq_append_conn_error(conn, "host name must be specified for a verified SSL connection");
    return false;
  }
  rc = pgtls_verify_peer_name_matches_certificate_guts(conn, names_examined, first_name);
  if (rc === 0) {
    // No match. Include the name from the server certificate in the error
    // message, to aid debugging broken configurations. If there are
    // multiple names, only print the first one to avoid an overly long
    // error message.
    if (names_examined[0] > 1) {
      appendPQExpBuffer(conn.errorMessage, names_examined[0] - 1 === 1 ? "server certificate for \"%s\" (and %d other name) does not match host name \"%s\"" : "server certificate for \"%s\" (and %d other names) does not match host name \"%s\"", first_name[0], names_examined[0] - 1, host);
      appendPQExpBufferChar(conn.errorMessage, 10 /* \xa */);
    } else if (names_examined[0] === 1) {
      libpq_append_conn_error(conn, "server certificate for \"%s\" does not match host name \"%s\"", first_name[0], host);
    } else {
      libpq_append_conn_error(conn, "could not get server's host name from server certificate");
    }
  }
  // clean up
  free(first_name[0]);
  return rc === 1;
}
