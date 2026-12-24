// fe-lobj.c
//   Front-end large object interface
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/interfaces/libpq/fe-lobj.c
import { PG_BINARY } from '../../include/c.ts';
import { INV_READ, INV_WRITE } from '../../include/libpq/libpq-fs.ts';
import { pg_bswap32 } from '../../include/port/pg_bswap.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { INT_MAX, O_CREAT, O_RDONLY, O_TRUNC, O_WRONLY } from '../../include/system.ts';
import { PQclear, PQexec, PQfn, PQgetvalue, PQnfn, PQntuples, PQresultStatus } from './fe-exec.ts';
import { libpq_append_conn_error } from './fe-misc.ts';
import { PGRES_COMMAND_OK, PGRES_TUPLES_OK, PQArgBlock } from './libpq-fe.ts';
import { PGlobjfuncs } from './libpq-int.ts';
import { resetPQExpBuffer } from './pqexpbuffer.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, allocArray, allocator, arrAt, arrIn, asView, elemAt, firstOf, newBytes, recast, reserve, reserved, scalarBox, setArr, typed } from '../../runtime/c.ts';
import { close, open, read, write } from '../../runtime/io.ts';
import { atoi, errno, free, strcmp } from '../../runtime/libc.ts';
import { pg_strerror_r } from '../../runtime/printf.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { PGconn, PGresult } from './libpq-int.ts';

export const LO_BUFSIZE = 8192;

export class Anon_fe_lobj_c_1025 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get i64(): bigint { return this.$m.getI64(this.$o); }
  set i64(v: bigint) { this.$m.setI64(this.$o, v); }
  i32$at(i: number): number { return this.$m.getU32(this.$o + i * 4); }
  i32$put(i: number, v: number): number { this.$m.setU32(this.$o + i * 4, v); return v; }
  get i32(): Arr<number> { return arrIn(this.$m, this.$o, "u32", 2) as any; }
  set i32(v: Arr<number>) { setArr(this.i32, v, 2); }
  static of(p: any): Anon_fe_lobj_c_1025 { return p === null || p.constructor === Anon_fe_lobj_c_1025 ? p : p.$m !== undefined ? new Anon_fe_lobj_c_1025(p.$m, p.$o) : asView(Anon_fe_lobj_c_1025, p); }
  static at(p: Ptr, i: number): Anon_fe_lobj_c_1025 { return new Anon_fe_lobj_c_1025(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): Anon_fe_lobj_c_1025 { return new Anon_fe_lobj_c_1025(p.$m, p.$o + n); }
  static alloc(n: number = 8): Anon_fe_lobj_c_1025 { const o = reserve(n); return new Anon_fe_lobj_c_1025(reserved, o); }
  static palloc(n: number = 8): Anon_fe_lobj_c_1025 { const o = allocator.take(allocator.current(), n); return new Anon_fe_lobj_c_1025(reserved, o); }
  static $size = 8;
}

export class Anon_fe_lobj_c_1050 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get i64(): bigint { return this.$m.getI64(this.$o); }
  set i64(v: bigint) { this.$m.setI64(this.$o, v); }
  i32$at(i: number): number { return this.$m.getU32(this.$o + i * 4); }
  i32$put(i: number, v: number): number { this.$m.setU32(this.$o + i * 4, v); return v; }
  get i32(): Arr<number> { return arrIn(this.$m, this.$o, "u32", 2) as any; }
  set i32(v: Arr<number>) { setArr(this.i32, v, 2); }
  static of(p: any): Anon_fe_lobj_c_1050 { return p === null || p.constructor === Anon_fe_lobj_c_1050 ? p : p.$m !== undefined ? new Anon_fe_lobj_c_1050(p.$m, p.$o) : asView(Anon_fe_lobj_c_1050, p); }
  static at(p: Ptr, i: number): Anon_fe_lobj_c_1050 { return new Anon_fe_lobj_c_1050(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): Anon_fe_lobj_c_1050 { return new Anon_fe_lobj_c_1050(p.$m, p.$o + n); }
  static alloc(n: number = 8): Anon_fe_lobj_c_1050 { const o = reserve(n); return new Anon_fe_lobj_c_1050(reserved, o); }
  static palloc(n: number = 8): Anon_fe_lobj_c_1050 { const o = allocator.take(allocator.current(), n); return new Anon_fe_lobj_c_1050(reserved, o); }
  static $size = 8;
}

// must come after sys/stat.h

/**
 * lo_open
 *   opens an existing large object
 *
 * returns the file descriptor for use in later lo_* calls
 * return -1 upon failure.
 */
export function lo_open(conn: PGconn, lobjId: Oid, mode: number): number {
  const fd = [0];
  const result_len = [0];
  let res: PGresult = null;
  if (lo_initialize(conn) < 0) {
    return -1;
  }
  const argv = allocArray(PQArgBlock, 2);
  argv[0].isint = 1;
  argv[0].len = 4;
  argv[0].u.integer = lobjId | 0;
  argv[1].isint = 1;
  argv[1].len = 4;
  argv[1].u.integer = mode;
  res = PQfn(conn, conn.lobjfuncs.fn_lo_open | 0, fd, result_len, 1, firstOf(argv), 2);
  if (PQresultStatus(res) === PGRES_COMMAND_OK) {
    PQclear(res);
    return fd[0];
  } else {
    PQclear(res);
    return -1;
  }
}

/**
 * lo_close
 *   closes an existing large object
 *
 * returns 0 upon success
 * returns -1 upon failure.
 */
export function lo_close(conn: PGconn, fd: number): number {
  let res: PGresult = null;
  const retval = [0];
  const result_len = [0];
  if (lo_initialize(conn) < 0) {
    return -1;
  }
  const argv = allocArray(PQArgBlock, 1);
  argv[0].isint = 1;
  argv[0].len = 4;
  argv[0].u.integer = fd;
  res = PQfn(conn, conn.lobjfuncs.fn_lo_close | 0, retval, result_len, 1, firstOf(argv), 1);
  if (PQresultStatus(res) === PGRES_COMMAND_OK) {
    PQclear(res);
    return retval[0];
  } else {
    PQclear(res);
    return -1;
  }
}

/**
 * lo_truncate
 *   truncates an existing large object to the given size
 *
 * returns 0 upon success
 * returns -1 upon failure
 */
export function lo_truncate(conn: PGconn, fd: number, len: number): number {
  let res: PGresult = null;
  const retval = [0];
  const result_len = [0];
  if (lo_initialize(conn) < 0) {
    return -1;
  }
  // Must check this on-the-fly because it's not there pre-8.3
  if (conn.lobjfuncs.fn_lo_truncate === 0) {
    libpq_append_conn_error(conn, "cannot determine OID of function %s", "lo_truncate");
    return -1;
  }
  // Long ago, somebody thought it'd be a good idea to declare this function
  // as taking size_t ... but the underlying backend function only accepts a
  // signed int32 length.  So throw error if the given value overflows
  // int32.  (A possible alternative is to automatically redirect the call
  // to lo_truncate64; but if the caller wanted to rely on that backend
  // function being available, he could have called lo_truncate64 for
  // himself.)
  if (len > INT_MAX) {
    libpq_append_conn_error(conn, "argument of lo_truncate exceeds integer range");
    return -1;
  }
  const argv = allocArray(PQArgBlock, 2);
  argv[0].isint = 1;
  argv[0].len = 4;
  argv[0].u.integer = fd;
  argv[1].isint = 1;
  argv[1].len = 4;
  argv[1].u.integer = len | 0;
  res = PQfn(conn, conn.lobjfuncs.fn_lo_truncate | 0, retval, result_len, 1, firstOf(argv), 2);
  if (PQresultStatus(res) === PGRES_COMMAND_OK) {
    PQclear(res);
    return retval[0];
  } else {
    PQclear(res);
    return -1;
  }
}

/**
 * lo_truncate64
 *   truncates an existing large object to the given size
 *
 * returns 0 upon success
 * returns -1 upon failure
 */
export function lo_truncate64(conn: PGconn, fd: number, len_in: bigint): number {
  const len = scalarBox("i64", len_in);
  let res: PGresult = null;
  const retval = [0];
  const result_len = [0];
  if (lo_initialize(conn) < 0) {
    return -1;
  }
  if (conn.lobjfuncs.fn_lo_truncate64 === 0) {
    libpq_append_conn_error(conn, "cannot determine OID of function %s", "lo_truncate64");
    return -1;
  }
  const argv = allocArray(PQArgBlock, 2);
  argv[0].isint = 1;
  argv[0].len = 4;
  argv[0].u.integer = fd;
  len[0] = lo_hton64(len[0]);
  argv[1].isint = 0;
  argv[1].len = 8;
  argv[1].u.ptr = recast(len, "i32");
  res = PQfn(conn, conn.lobjfuncs.fn_lo_truncate64 | 0, retval, result_len, 1, firstOf(argv), 2);
  if (PQresultStatus(res) === PGRES_COMMAND_OK) {
    PQclear(res);
    return retval[0];
  } else {
    PQclear(res);
    return -1;
  }
}

/**
 * lo_read
 *   read len bytes of the large object into buf
 *
 * returns the number of bytes read, or -1 on failure.
 * the CALLER must have allocated enough space to hold the result returned
 */
export function pq_lo_read(conn: PGconn, fd: number, buf: Ptr, len: number): number {
  let res: PGresult = null;
  const result_len = [0];
  if (lo_initialize(conn) < 0) {
    return -1;
  }
  // Long ago, somebody thought it'd be a good idea to declare this function
  // as taking size_t ... but the underlying backend function only accepts a
  // signed int32 length.  So throw error if the given value overflows
  // int32.
  if (len > INT_MAX) {
    libpq_append_conn_error(conn, "argument of lo_read exceeds integer range");
    return -1;
  }
  const argv = allocArray(PQArgBlock, 2);
  argv[0].isint = 1;
  argv[0].len = 4;
  argv[0].u.integer = fd;
  argv[1].isint = 1;
  argv[1].len = 4;
  argv[1].u.integer = len | 0;
  res = PQnfn(conn, conn.lobjfuncs.fn_lo_read | 0, arrAt(buf, "i32"), len | 0, result_len, 0, firstOf(argv), 2);
  if (PQresultStatus(res) === PGRES_COMMAND_OK) {
    PQclear(res);
    return result_len[0];
  } else {
    PQclear(res);
    return -1;
  }
}

/**
 * lo_write
 *   write len bytes of buf into the large object fd
 *
 * returns the number of bytes written, or -1 on failure.
 */
export function pq_lo_write(conn: PGconn, fd: number, buf: Ptr, len: number): number {
  let res: PGresult = null;
  const result_len = [0];
  const retval = [0];
  if (lo_initialize(conn) < 0) {
    return -1;
  }
  // Long ago, somebody thought it'd be a good idea to declare this function
  // as taking size_t ... but the underlying backend function only accepts a
  // signed int32 length.  So throw error if the given value overflows
  // int32.
  if (len > INT_MAX) {
    libpq_append_conn_error(conn, "argument of lo_write exceeds integer range");
    return -1;
  }
  const argv = allocArray(PQArgBlock, 2);
  argv[0].isint = 1;
  argv[0].len = 4;
  argv[0].u.integer = fd;
  argv[1].isint = 0;
  argv[1].len = len | 0;
  argv[1].u.ptr = arrAt(buf, "i32");
  res = PQfn(conn, conn.lobjfuncs.fn_lo_write | 0, retval, result_len, 1, firstOf(argv), 2);
  if (PQresultStatus(res) === PGRES_COMMAND_OK) {
    PQclear(res);
    return retval[0];
  } else {
    PQclear(res);
    return -1;
  }
}

/**
 * lo_lseek
 *   change the current read or write location on a large object
 */
export function lo_lseek(conn: PGconn, fd: number, offset: number, whence: number): number {
  let res: PGresult = null;
  const retval = [0];
  const result_len = [0];
  if (lo_initialize(conn) < 0) {
    return -1;
  }
  const argv = allocArray(PQArgBlock, 3);
  argv[0].isint = 1;
  argv[0].len = 4;
  argv[0].u.integer = fd;
  argv[1].isint = 1;
  argv[1].len = 4;
  argv[1].u.integer = offset;
  argv[2].isint = 1;
  argv[2].len = 4;
  argv[2].u.integer = whence;
  res = PQfn(conn, conn.lobjfuncs.fn_lo_lseek | 0, retval, result_len, 1, firstOf(argv), 3);
  if (PQresultStatus(res) === PGRES_COMMAND_OK) {
    PQclear(res);
    return retval[0];
  } else {
    PQclear(res);
    return -1;
  }
}

/**
 * lo_lseek64
 *   change the current read or write location on a large object
 */
export function lo_lseek64(conn: PGconn, fd: number, offset_in: bigint, whence: number): bigint {
  const offset = scalarBox("i64", offset_in);
  let res: PGresult = null;
  const retval = scalarBox("i64", 0n);
  const result_len = [0];
  if (lo_initialize(conn) < 0) {
    return -1n;
  }
  if (conn.lobjfuncs.fn_lo_lseek64 === 0) {
    libpq_append_conn_error(conn, "cannot determine OID of function %s", "lo_lseek64");
    return -1n;
  }
  const argv = allocArray(PQArgBlock, 3);
  argv[0].isint = 1;
  argv[0].len = 4;
  argv[0].u.integer = fd;
  offset[0] = lo_hton64(offset[0]);
  argv[1].isint = 0;
  argv[1].len = 8;
  argv[1].u.ptr = recast(offset, "i32");
  argv[2].isint = 1;
  argv[2].len = 4;
  argv[2].u.integer = whence;
  res = PQnfn(conn, conn.lobjfuncs.fn_lo_lseek64 | 0, recast(retval, "i32"), 8, result_len, 0, firstOf(argv), 3);
  if (PQresultStatus(res) === PGRES_COMMAND_OK && result_len[0] === 8) {
    PQclear(res);
    return lo_ntoh64(retval[0]);
  } else {
    PQclear(res);
    return -1n;
  }
}

/**
 * lo_creat
 *   create a new large object
 * the mode is ignored (once upon a time it had a use)
 *
 * returns the oid of the large object created or
 * InvalidOid upon failure
 */
export function lo_creat(conn: PGconn, mode: number): Oid {
  let res: PGresult = null;
  const retval = [0];
  const result_len = [0];
  if (lo_initialize(conn) < 0) {
    return InvalidOid;
  }
  const argv = allocArray(PQArgBlock, 1);
  argv[0].isint = 1;
  argv[0].len = 4;
  argv[0].u.integer = mode;
  res = PQfn(conn, conn.lobjfuncs.fn_lo_creat | 0, retval, result_len, 1, firstOf(argv), 1);
  if (PQresultStatus(res) === PGRES_COMMAND_OK) {
    PQclear(res);
    return retval[0] >>> 0;
  } else {
    PQclear(res);
    return InvalidOid;
  }
}

/**
 * lo_create
 *   create a new large object
 * if lobjId isn't InvalidOid, it specifies the OID to (attempt to) create
 *
 * returns the oid of the large object created or
 * InvalidOid upon failure
 */
export function lo_create(conn: PGconn, lobjId: Oid): Oid {
  let res: PGresult = null;
  const retval = [0];
  const result_len = [0];
  if (lo_initialize(conn) < 0) {
    return InvalidOid;
  }
  // Must check this on-the-fly because it's not there pre-8.1
  if (conn.lobjfuncs.fn_lo_create === 0) {
    libpq_append_conn_error(conn, "cannot determine OID of function %s", "lo_create");
    return InvalidOid;
  }
  const argv = allocArray(PQArgBlock, 1);
  argv[0].isint = 1;
  argv[0].len = 4;
  argv[0].u.integer = lobjId | 0;
  res = PQfn(conn, conn.lobjfuncs.fn_lo_create | 0, retval, result_len, 1, firstOf(argv), 1);
  if (PQresultStatus(res) === PGRES_COMMAND_OK) {
    PQclear(res);
    return retval[0] >>> 0;
  } else {
    PQclear(res);
    return InvalidOid;
  }
}

/**
 * lo_tell
 *   returns the current seek location of the large object
 */
export function lo_tell(conn: PGconn, fd: number): number {
  const retval = [0];
  let res: PGresult = null;
  const result_len = [0];
  if (lo_initialize(conn) < 0) {
    return -1;
  }
  const argv = allocArray(PQArgBlock, 1);
  argv[0].isint = 1;
  argv[0].len = 4;
  argv[0].u.integer = fd;
  res = PQfn(conn, conn.lobjfuncs.fn_lo_tell | 0, retval, result_len, 1, firstOf(argv), 1);
  if (PQresultStatus(res) === PGRES_COMMAND_OK) {
    PQclear(res);
    return retval[0];
  } else {
    PQclear(res);
    return -1;
  }
}

/**
 * lo_tell64
 *   returns the current seek location of the large object
 */
export function lo_tell64(conn: PGconn, fd: number): bigint {
  const retval = scalarBox("i64", 0n);
  let res: PGresult = null;
  const result_len = [0];
  if (lo_initialize(conn) < 0) {
    return -1n;
  }
  if (conn.lobjfuncs.fn_lo_tell64 === 0) {
    libpq_append_conn_error(conn, "cannot determine OID of function %s", "lo_tell64");
    return -1n;
  }
  const argv = allocArray(PQArgBlock, 1);
  argv[0].isint = 1;
  argv[0].len = 4;
  argv[0].u.integer = fd;
  res = PQnfn(conn, conn.lobjfuncs.fn_lo_tell64 | 0, recast(retval, "i32"), 8, result_len, 0, firstOf(argv), 1);
  if (PQresultStatus(res) === PGRES_COMMAND_OK && result_len[0] === 8) {
    PQclear(res);
    return lo_ntoh64(retval[0]);
  } else {
    PQclear(res);
    return -1n;
  }
}

/**
 * lo_unlink
 *   delete a file
 */
export function lo_unlink(conn: PGconn, lobjId: Oid): number {
  let res: PGresult = null;
  const result_len = [0];
  const retval = [0];
  if (lo_initialize(conn) < 0) {
    return -1;
  }
  const argv = allocArray(PQArgBlock, 1);
  argv[0].isint = 1;
  argv[0].len = 4;
  argv[0].u.integer = lobjId | 0;
  res = PQfn(conn, conn.lobjfuncs.fn_lo_unlink | 0, retval, result_len, 1, firstOf(argv), 1);
  if (PQresultStatus(res) === PGRES_COMMAND_OK) {
    PQclear(res);
    return retval[0];
  } else {
    PQclear(res);
    return -1;
  }
}

/**
 * lo_import -
 *   imports a file as an (inversion) large object.
 *
 * returns the oid of that object upon success,
 * returns InvalidOid upon failure
 */
export function lo_import(conn: PGconn, filename: Ptr): Oid {
  return lo_import_internal(conn, filename, InvalidOid);
}

/**
 * lo_import_with_oid -
 *   imports a file as an (inversion) large object.
 *   large object id can be specified.
 *
 * returns the oid of that object upon success,
 * returns InvalidOid upon failure
 */
export function lo_import_with_oid(conn: PGconn, filename: Ptr, lobjId: Oid): Oid {
  return lo_import_internal(conn, filename, lobjId);
}

export function lo_import_internal(conn: PGconn, filename: Ptr, oid: Oid): Oid {
  let fd: number = 0;
  let nbytes: number = 0;
  let tmp: number = 0;
  let lobjOid: Oid = 0;
  let lobj: number = 0;
  if (conn === null) {
    return InvalidOid;
  }
  // Since this is the beginning of a query cycle, reset the error state
  resetPQExpBuffer(conn.errorMessage), conn.errorReported = 0;
  // open the file to be read in
  fd = open(filename, O_RDONLY | PG_BINARY, 438);
  const sebuf = newBytes(256);
  if (fd < 0) {
    // error
    libpq_append_conn_error(conn, "could not open file \"%s\": %s", filename, pg_strerror_r(errno, sebuf, 256));
    return InvalidOid;
  }
  // create an inversion object
  if (oid === InvalidOid) {
    lobjOid = lo_creat(conn, INV_READ | INV_WRITE);
  } else {
    lobjOid = lo_create(conn, oid);
  }
  if (lobjOid === InvalidOid) {
    // we assume lo_create() already set a suitable error message
    close(fd);
    return InvalidOid;
  }
  lobj = lo_open(conn, lobjOid, INV_WRITE);
  if (lobj === -1) {
    // we assume lo_open() already set a suitable error message
    close(fd);
    return InvalidOid;
  }
  const buf = newBytes(8192);
  // read in from the file and write to the large object
  while ((nbytes = read(fd, buf, LO_BUFSIZE) | 0) > 0) {
    tmp = pq_lo_write(conn, lobj, buf, nbytes);
    if (tmp !== nbytes) {
      // If lo_write() failed, we are now in an aborted transaction so
      // there's no need for lo_close(); furthermore, if we tried it
      // we'd overwrite the useful error result with a useless one. So
      // just nail the doors shut and get out of town.
      close(fd);
      return InvalidOid;
    }
  }
  if (nbytes < 0) {
    // We must do lo_close before setting the errorMessage
    const save_errno: number = errno;
    lo_close(conn, lobj);
    close(fd);
    // deliberately overwrite any error from lo_close
    resetPQExpBuffer(conn.errorMessage), conn.errorReported = 0;
    libpq_append_conn_error(conn, "could not read from file \"%s\": %s", filename, pg_strerror_r(save_errno, sebuf, 256));
    return InvalidOid;
  }
  close(fd);
  if (lo_close(conn, lobj) !== 0) {
    // we assume lo_close() already set a suitable error message
    return InvalidOid;
  }
  return lobjOid;
}

/**
 * lo_export -
 *   exports an (inversion) large object.
 * returns -1 upon failure, 1 if OK
 */
export function lo_export(conn: PGconn, lobjId: Oid, filename: Ptr): number {
  let result: number = 1;
  let fd: number = 0;
  let nbytes: number = 0;
  let tmp: number = 0;
  let lobj: number = 0;
  // open the large object.
  lobj = lo_open(conn, lobjId, INV_READ);
  if (lobj === -1) {
    // we assume lo_open() already set a suitable error message
    return -1;
  }
  // create the file to be written to
  fd = open(filename, O_CREAT | O_WRONLY | O_TRUNC | PG_BINARY, 438);
  const sebuf = newBytes(256);
  if (fd < 0) {
    // We must do lo_close before setting the errorMessage
    const save_errno: number = errno;
    lo_close(conn, lobj);
    // deliberately overwrite any error from lo_close
    resetPQExpBuffer(conn.errorMessage), conn.errorReported = 0;
    libpq_append_conn_error(conn, "could not open file \"%s\": %s", filename, pg_strerror_r(save_errno, sebuf, 256));
    return -1;
  }
  const buf = newBytes(8192);
  // read in from the large object and write to the file
  while ((nbytes = pq_lo_read(conn, lobj, buf, LO_BUFSIZE)) > 0) {
    tmp = write(fd, buf, nbytes) | 0;
    if (tmp !== nbytes) {
      // We must do lo_close before setting the errorMessage
      const save_errno: number = errno;
      lo_close(conn, lobj);
      close(fd);
      // deliberately overwrite any error from lo_close
      resetPQExpBuffer(conn.errorMessage), conn.errorReported = 0;
      libpq_append_conn_error(conn, "could not write to file \"%s\": %s", filename, pg_strerror_r(save_errno, sebuf, 256));
      return -1;
    }
  }
  // If lo_read() failed, we are now in an aborted transaction so there's no
  // need for lo_close(); furthermore, if we tried it we'd overwrite the
  // useful error result with a useless one. So skip lo_close() if we got a
  // failure result.
  if (nbytes < 0 || lo_close(conn, lobj) !== 0) {
    // assume lo_read() or lo_close() left a suitable error message
    result = -1;
  }
  // if we already failed, don't overwrite that msg with a close error
  if (close(fd) !== 0 && result >= 0) {
    libpq_append_conn_error(conn, "could not write to file \"%s\": %s", filename, pg_strerror_r(errno, sebuf, 256));
    result = -1;
  }
  return result;
}

/**
 * lo_initialize
 *
 * Initialize for a new large-object operation on an existing connection.
 * Return 0 if OK, -1 on failure.
 *
 * If we haven't previously done so, we collect the function OIDs from
 * pg_proc for all functions that are required for large object operations.
 */
export function lo_initialize(conn: PGconn): number {
  let res: PGresult = null;
  let lobjfuncs: PGlobjfuncs = null;
  let n: number = 0;
  let query: Ptr = null;
  let fname: Ptr = null;
  let foid: Oid = 0;
  // Nothing we can do with no connection
  if (conn === null) {
    return -1;
  }
  // Since this is the beginning of a query cycle, reset the error state
  resetPQExpBuffer(conn.errorMessage), conn.errorReported = 0;
  // Nothing else to do if we already collected info
  if (conn.lobjfuncs !== null) {
    return 0;
  }
  // Allocate the structure to hold the function OIDs.  We don't store it
  // into the PGconn until it's successfully filled.
  lobjfuncs = new PGlobjfuncs();
  if (lobjfuncs === null) {
    libpq_append_conn_error(conn, "out of memory");
    return -1;
  }
  lobjfuncs.$zero();
  // Execute the query to get all the functions at once.  (Not all of them
  // may exist in older server versions.)
  query = $("select proname, oid from pg_catalog.pg_proc where proname in ('lo_open', 'lo_close', 'lo_creat', 'lo_create', 'lo_unlink', 'lo_lseek', 'lo_lseek64', 'lo_tell', 'lo_tell64', 'lo_truncate', 'lo_truncate64', 'loread', 'lowrite') and pronamespace = (select oid from pg_catalog.pg_namespace where nspname = 'pg_catalog')");
  res = PQexec(conn, query);
  if (res === null) {
    free(lobjfuncs);
    return -1;
  }
  if (res.resultStatus !== PGRES_TUPLES_OK) {
    free(lobjfuncs);
    PQclear(res);
    libpq_append_conn_error(conn, "query to initialize large object functions did not return data");
    return -1;
  }
  // Examine the result and put the OID's into the struct
  for (n = 0; n < PQntuples(res); n++) {
    fname = PQgetvalue(res, n, 0);
    foid = atoi(PQgetvalue(res, n, 1)) >>> 0;
    if (strcmp(fname, $("lo_open")) === 0) {
      lobjfuncs.fn_lo_open = foid;
    } else if (strcmp(fname, $("lo_close")) === 0) {
      lobjfuncs.fn_lo_close = foid;
    } else if (strcmp(fname, $("lo_creat")) === 0) {
      lobjfuncs.fn_lo_creat = foid;
    } else if (strcmp(fname, $("lo_create")) === 0) {
      lobjfuncs.fn_lo_create = foid;
    } else if (strcmp(fname, $("lo_unlink")) === 0) {
      lobjfuncs.fn_lo_unlink = foid;
    } else if (strcmp(fname, $("lo_lseek")) === 0) {
      lobjfuncs.fn_lo_lseek = foid;
    } else if (strcmp(fname, $("lo_lseek64")) === 0) {
      lobjfuncs.fn_lo_lseek64 = foid;
    } else if (strcmp(fname, $("lo_tell")) === 0) {
      lobjfuncs.fn_lo_tell = foid;
    } else if (strcmp(fname, $("lo_tell64")) === 0) {
      lobjfuncs.fn_lo_tell64 = foid;
    } else if (strcmp(fname, $("lo_truncate")) === 0) {
      lobjfuncs.fn_lo_truncate = foid;
    } else if (strcmp(fname, $("lo_truncate64")) === 0) {
      lobjfuncs.fn_lo_truncate64 = foid;
    } else if (strcmp(fname, $("loread")) === 0) {
      lobjfuncs.fn_lo_read = foid;
    } else if (strcmp(fname, $("lowrite")) === 0) {
      lobjfuncs.fn_lo_write = foid;
    }
  }
  PQclear(res);
  // Finally check that we got all required large object interface functions
  // (ones that have been added later than the stone age are instead checked
  // only if used)
  if (lobjfuncs.fn_lo_open === 0) {
    libpq_append_conn_error(conn, "cannot determine OID of function %s", "lo_open");
    free(lobjfuncs);
    return -1;
  }
  if (lobjfuncs.fn_lo_close === 0) {
    libpq_append_conn_error(conn, "cannot determine OID of function %s", "lo_close");
    free(lobjfuncs);
    return -1;
  }
  if (lobjfuncs.fn_lo_creat === 0) {
    libpq_append_conn_error(conn, "cannot determine OID of function %s", "lo_creat");
    free(lobjfuncs);
    return -1;
  }
  if (lobjfuncs.fn_lo_unlink === 0) {
    libpq_append_conn_error(conn, "cannot determine OID of function %s", "lo_unlink");
    free(lobjfuncs);
    return -1;
  }
  if (lobjfuncs.fn_lo_lseek === 0) {
    libpq_append_conn_error(conn, "cannot determine OID of function %s", "lo_lseek");
    free(lobjfuncs);
    return -1;
  }
  if (lobjfuncs.fn_lo_tell === 0) {
    libpq_append_conn_error(conn, "cannot determine OID of function %s", "lo_tell");
    free(lobjfuncs);
    return -1;
  }
  if (lobjfuncs.fn_lo_read === 0) {
    libpq_append_conn_error(conn, "cannot determine OID of function %s", "loread");
    free(lobjfuncs);
    return -1;
  }
  if (lobjfuncs.fn_lo_write === 0) {
    libpq_append_conn_error(conn, "cannot determine OID of function %s", "lowrite");
    free(lobjfuncs);
    return -1;
  }
  // Put the structure into the connection control
  conn.lobjfuncs = lobjfuncs;
  return 0;
}

/**
 * lo_hton64
 *   converts a 64-bit integer from host byte order to network byte order
 */
export function lo_hton64(host64: bigint): bigint {
  let t: number = 0;
  // High order half first, since we're doing MSB-first
  t = Number(BigInt.asUintN(32, host64 >> 32n));
  const swap = Anon_fe_lobj_c_1025.alloc();
  swap.i32$put(0, pg_bswap32(t));
  // Now the low order half
  t = Number(BigInt.asUintN(32, host64));
  swap.i32$put(1, pg_bswap32(t));
  return swap.i64;
}

/**
 * lo_ntoh64
 *   converts a 64-bit integer from network byte order to host byte order
 */
export function lo_ntoh64(net64: bigint): bigint {
  let result: bigint = 0n;
  const swap = Anon_fe_lobj_c_1050.alloc();
  swap.i64 = net64;
  result = BigInt(pg_bswap32(swap.i32$at(0)));
  result = BigInt.asIntN(64, result << 32n);
  result = result | BigInt(pg_bswap32(swap.i32$at(1)));
  return result;
}
