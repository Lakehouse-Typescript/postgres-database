// be-fsstubs.c
//   Builtin functions for open/close/read/write operations on large objects
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/libpq/be-fsstubs.c
//
// NOTES
//   This should be moved to a more appropriate place.  It is here
//   for lack of a better place.
//
//   These functions store LargeObjectDesc structs in a private MemoryContext,
//   which means that large object descriptors hang around until we destroy
//   the context at transaction end.  It'd be possible to prolong the lifetime
//   of the context so that LO FDs are good across transactions (for example,
//   we could release the context only if we see that no FDs remain open).
//   But we'd need additional state in order to do the right thing at the
//   end of an aborted transaction.  FDs opened during an aborted xact would
//   still need to be closed, since they might not be pointing at valid
//   relations at all.  Locking semantics are also an interesting problem
//   if LOs stay open across transactions.  For now, we'll stick with the
//   existing documented semantics of LO FDs: they're only good within a
//   transaction.
//
//   As of PostgreSQL 8.0, much of the angst expressed above is no longer
//   relevant, and in fact it'd be pretty easy to allow LO FDs to stay
//   open across transactions.  (Snapshot relevancy would still be an issue.)
//   However backwards compatibility suggests that we should stick to the
//   status quo.
import { GetCurrentSubTransactionId } from '../access/transam/xact.ts';
import { object_ownercheck } from '../catalog/aclchk.ts';
import { LargeObjectExists } from '../catalog/pg_largeobject.ts';
import { CloseTransientFile, OpenTransientFile, OpenTransientFilePerm } from '../storage/file/fd.ts';
import { close_lo_relation, inv_close, inv_create, inv_drop, inv_open, inv_read, inv_seek, inv_tell, inv_truncate, inv_write, lo_compat_privileges } from '../storage/large_object/inv_api.ts';
import { PreventCommandIfReadOnly } from '../tcop/utility.ts';
import { text_to_cstring_buffer } from '../utils/adt/varlena.ts';
import { errcode, errcode_for_file_access, errmsg } from '../utils/error/elog.ts';
import { pg_detoast_datum_packed } from '../utils/fmgr/fmgr.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { CurrentMemoryContext, MemoryContextDelete, TopMemoryContext, mul_size } from '../utils/mmgr/mcxt.ts';
import { TopTransactionResourceOwner } from '../utils/resowner/resowner.ts';
import { RegisterSnapshotOnOwner, UnregisterSnapshotFromOwner } from '../utils/time/snapmgr.ts';
import { PG_BINARY, VARHDRSZ } from '../../include/c.ts';
import { LargeObjectRelationId } from '../../include/catalog/pg_largeobject_d.ts';
import { INV_READ, INV_WRITE } from '../../include/libpq/libpq-fs.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { IFS_RDLOCK, IFS_WRLOCK } from '../../include/storage/large_object.ts';
import { O_CREAT, O_RDONLY, O_TRUNC, O_WRONLY, SEEK_END, SEEK_SET, S_IRGRP, S_IROTH, S_IRUSR, S_IWGRP, S_IWOTH, S_IWUSR } from '../../include/system.ts';
import { MaxAllocSize } from '../../include/utils/memutils.ts';
import { $, Arr, Datum, Ptr, newArray, newBytes, reallocArr } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetInt64, DatumGetObjectId, DatumGetPointer, Int32GetDatum, Int64GetDatum, ObjectIdGetDatum, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { ereport, finallyError, tryStart } from '../../runtime/error.ts';
import { read, umask, write } from '../../runtime/io.ts';
import { AllocSetContextCreateInternal, palloc } from '../../runtime/memory.ts';
import type { SubTransactionId } from '../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LargeObjectDesc } from '../../include/storage/large_object.ts';

export const BUFSIZE = 8192;

/** For error reports. */
const $c = 'be-fsstubs.c';

// define this to enable debug logging
// #define FSDB 1
// chunk size for lo_import/lo_export transfers
// LO "FD"s are indexes into the cookies array.
//
// A non-null entry is a pointer to a LargeObjectDesc allocated in the
// LO private memory context "fscxt".  The cookies array itself is also
// dynamically allocated in that context.  Its current allocated size is
// cookies_size entries, of which any unused entries will be NULL.
export let cookies: Arr<LargeObjectDesc> = null;
export function set_cookies(v: Arr<LargeObjectDesc>): Arr<LargeObjectDesc> { return (cookies = v); }

export let cookies_size: number = 0;
export function set_cookies_size(v: number): number { return (cookies_size = v); }

export let lo_cleanup_needed: boolean = false;
export function set_lo_cleanup_needed(v: boolean): boolean { return (lo_cleanup_needed = v); }

export let fscxt: MemoryContextData = null;
export function set_fscxt(v: MemoryContextData): MemoryContextData { return (fscxt = v); }

/** File Interfaces for Large Objects */
export function be_lo_open(fcinfo: FunctionCallInfoBaseData): Datum {
  const lobjId: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const mode: number = DatumGetInt32(fcinfo.args[1].value);
  let lobjDesc: LargeObjectDesc = null;
  let fd: number = 0;
  if (mode & INV_WRITE) {
    PreventCommandIfReadOnly($("lo_open(INV_WRITE)"));
  }
  // Allocate a large object descriptor first.  This will also create
  // 'fscxt' if this is the first LO opened in this transaction.
  fd = newLOfd();
  lobjDesc = inv_open(lobjId, mode, fscxt);
  lobjDesc.subid = GetCurrentSubTransactionId();
  // We must register the snapshot in TopTransaction's resowner so that it
  // stays alive until the LO is closed rather than until the current portal
  // shuts down.
  if (lobjDesc.snapshot) {
    lobjDesc.snapshot = RegisterSnapshotOnOwner(lobjDesc.snapshot, TopTransactionResourceOwner);
  }
  cookies[fd] = lobjDesc;
  return Int32GetDatum(fd);
}

export function be_lo_close(fcinfo: FunctionCallInfoBaseData): Datum {
  const fd: number = DatumGetInt32(fcinfo.args[0].value);
  if (fd < 0 || fd >= cookies_size || cookies[fd] === null) {
    throw ereport(21, $c, 131, 'be_lo_close')(errcode(67137668), errmsg("invalid large-object descriptor: %d", fd));
  }
  closeLOfd(fd);
  return Int32GetDatum(0);
}

/**
 * Bare Read/Write operations --- these are not fmgr-callable!
 *
 * We assume the large object supports byte oriented reads and seeks so
 * that our work is easier.
 */
export function lo_read(fd: number, buf: Ptr, len: number): number {
  let status: number = 0;
  let lobj: LargeObjectDesc = null;
  if (fd < 0 || fd >= cookies_size || cookies[fd] === null) {
    throw ereport(21, $c, 160, 'lo_read')(errcode(67137668), errmsg("invalid large-object descriptor: %d", fd));
  }
  lobj = cookies[fd];
  // Check state.  inv_read() would throw an error anyway, but we want the
  // error to be about the FD's state not the underlying privilege; it might
  // be that the privilege exists but user forgot to ask for read mode.
  if ((lobj.flags & IFS_RDLOCK) === 0) {
    throw ereport(21, $c, 171, 'lo_read')(errcode(325), errmsg("large object descriptor %d was not opened for reading", fd));
  }
  status = inv_read(lobj, buf, len);
  return status;
}

export function lo_write(fd: number, buf: Ptr, len: number): number {
  let status: number = 0;
  let lobj: LargeObjectDesc = null;
  if (fd < 0 || fd >= cookies_size || cookies[fd] === null) {
    throw ereport(21, $c, 188, 'lo_write')(errcode(67137668), errmsg("invalid large-object descriptor: %d", fd));
  }
  lobj = cookies[fd];
  // see comment in lo_read()
  if ((lobj.flags & IFS_WRLOCK) === 0) {
    throw ereport(21, $c, 195, 'lo_write')(errcode(325), errmsg("large object descriptor %d was not opened for writing", fd));
  }
  status = inv_write(lobj, buf, len);
  return status;
}

export function be_lo_lseek(fcinfo: FunctionCallInfoBaseData): Datum {
  const fd: number = DatumGetInt32(fcinfo.args[0].value);
  const offset: number = DatumGetInt32(fcinfo.args[1].value);
  const whence: number = DatumGetInt32(fcinfo.args[2].value);
  let status: bigint = 0n;
  if (fd < 0 || fd >= cookies_size || cookies[fd] === null) {
    throw ereport(21, $c, 214, 'be_lo_lseek')(errcode(67137668), errmsg("invalid large-object descriptor: %d", fd));
  }
  status = inv_seek(cookies[fd], BigInt(offset), whence);
  // guard against result overflow
  if (status !== BigInt(Number(BigInt.asIntN(32, status)))) {
    throw ereport(21, $c, 222, 'be_lo_lseek')(errcode(50331778), errmsg("lo_lseek result out of range for large-object descriptor %d", fd));
  }
  return Int32GetDatum(Number(BigInt.asIntN(32, status)));
}

export function be_lo_lseek64(fcinfo: FunctionCallInfoBaseData): Datum {
  const fd: number = DatumGetInt32(fcinfo.args[0].value);
  const offset: bigint = DatumGetInt64(fcinfo.args[1].value);
  const whence: number = DatumGetInt32(fcinfo.args[2].value);
  let status: bigint = 0n;
  if (fd < 0 || fd >= cookies_size || cookies[fd] === null) {
    throw ereport(21, $c, 239, 'be_lo_lseek64')(errcode(67137668), errmsg("invalid large-object descriptor: %d", fd));
  }
  status = inv_seek(cookies[fd], offset, whence);
  return Int64GetDatum(status);
}

export function be_lo_creat(fcinfo: FunctionCallInfoBaseData): Datum {
  let lobjId: Oid = 0;
  PreventCommandIfReadOnly($("lo_creat()"));
  lo_cleanup_needed = true;
  lobjId = inv_create(InvalidOid);
  return ObjectIdGetDatum(lobjId);
}

export function be_lo_create(fcinfo: FunctionCallInfoBaseData): Datum {
  let lobjId: Oid = DatumGetObjectId(fcinfo.args[0].value);
  PreventCommandIfReadOnly($("lo_create()"));
  lo_cleanup_needed = true;
  lobjId = inv_create(lobjId);
  return ObjectIdGetDatum(lobjId);
}

export function be_lo_tell(fcinfo: FunctionCallInfoBaseData): Datum {
  const fd: number = DatumGetInt32(fcinfo.args[0].value);
  let offset: bigint = 0n;
  if (fd < 0 || fd >= cookies_size || cookies[fd] === null) {
    throw ereport(21, $c, 281, 'be_lo_tell')(errcode(67137668), errmsg("invalid large-object descriptor: %d", fd));
  }
  offset = inv_tell(cookies[fd]);
  // guard against result overflow
  if (offset !== BigInt(Number(BigInt.asIntN(32, offset)))) {
    throw ereport(21, $c, 289, 'be_lo_tell')(errcode(50331778), errmsg("lo_tell result out of range for large-object descriptor %d", fd));
  }
  return Int32GetDatum(Number(BigInt.asIntN(32, offset)));
}

export function be_lo_tell64(fcinfo: FunctionCallInfoBaseData): Datum {
  const fd: number = DatumGetInt32(fcinfo.args[0].value);
  let offset: bigint = 0n;
  if (fd < 0 || fd >= cookies_size || cookies[fd] === null) {
    throw ereport(21, $c, 304, 'be_lo_tell64')(errcode(67137668), errmsg("invalid large-object descriptor: %d", fd));
  }
  offset = inv_tell(cookies[fd]);
  return Int64GetDatum(offset);
}

export function be_lo_unlink(fcinfo: FunctionCallInfoBaseData): Datum {
  const lobjId: Oid = DatumGetObjectId(fcinfo.args[0].value);
  PreventCommandIfReadOnly($("lo_unlink()"));
  if (!LargeObjectExists(lobjId)) {
    throw ereport(21, $c, 321, 'be_lo_unlink')(errcode(67137668), errmsg("large object %u does not exist", lobjId));
  }
  // Must be owner of the large object.  It would be cleaner to check this
  // in inv_drop(), but we want to throw the error before not after closing
  // relevant FDs.
  if (!lo_compat_privileges && !object_ownercheck(LargeObjectRelationId, lobjId, GetUserId())) {
    throw ereport(21, $c, 332, 'be_lo_unlink')(errcode(16797828), errmsg("must be owner of large object %u", lobjId));
  }
  // If there are any open LO FDs referencing that ID, close 'em.
  if (fscxt !== null) {
    let i: number = 0;
    for (i = 0; i < cookies_size; i++) {
      if (cookies[i] !== null && cookies[i].id === lobjId) {
        closeLOfd(i);
      }
    }
  }
  // inv_drop does not create a need for end-of-transaction cleanup and
  // hence we don't need to set lo_cleanup_needed.
  return Int32GetDatum(inv_drop(lobjId));
}

/** Read/Write using bytea */
export function be_loread(fcinfo: FunctionCallInfoBaseData): Datum {
  const fd: number = DatumGetInt32(fcinfo.args[0].value);
  let len: number = DatumGetInt32(fcinfo.args[1].value);
  let retval: Ptr = null;
  let totalread: number = 0;
  if (len < 0) {
    len = 0;
  }
  retval = palloc(VARHDRSZ + len);
  totalread = lo_read(fd, VARDATA(retval), len);
  SET_VARSIZE(retval, totalread + VARHDRSZ);
  return retval ?? 0;
}

export function be_lowrite(fcinfo: FunctionCallInfoBaseData): Datum {
  const fd: number = DatumGetInt32(fcinfo.args[0].value);
  const wbuf: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let bytestowrite: number = 0;
  let totalwritten: number = 0;
  PreventCommandIfReadOnly($("lowrite()"));
  bytestowrite = VARSIZE_ANY_EXHDR(wbuf) | 0;
  totalwritten = lo_write(fd, VARDATA_ANY(wbuf), bytestowrite);
  return Int32GetDatum(totalwritten);
}

// Import/Export of Large Object

/**
 * lo_import -
 *   imports a file as an (inversion) large object.
 */
export function be_lo_import(fcinfo: FunctionCallInfoBaseData): Datum {
  const filename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  return ObjectIdGetDatum(lo_import_internal(filename, 0));
}

/**
 * lo_import_with_oid -
 *   imports a file as an (inversion) large object specifying oid.
 */
export function be_lo_import_with_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const filename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const oid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return ObjectIdGetDatum(lo_import_internal(filename, oid));
}

export function lo_import_internal(filename: Ptr, lobjOid: Oid): Oid {
  let fd: number = 0;
  let nbytes: number = 0;
  let tmp: number = 0;
  let lobj: LargeObjectDesc = null;
  let oid: Oid = 0;
  PreventCommandIfReadOnly($("lo_import()"));
  const fnamebuf = newBytes(1024);
  // open the file to be read in
  text_to_cstring_buffer(filename, fnamebuf, 1024);
  fd = OpenTransientFile(fnamebuf, O_RDONLY | PG_BINARY);
  if (fd < 0) {
    throw ereport(21, $c, 442, 'lo_import_internal')(errcode_for_file_access(), errmsg("could not open server file \"%s\": %m", fnamebuf));
  }
  // create an inversion object
  lo_cleanup_needed = true;
  oid = inv_create(lobjOid);
  // read in from the filesystem and write to the inversion object
  lobj = inv_open(oid, INV_WRITE, CurrentMemoryContext);
  const buf = newBytes(8192);
  while ((nbytes = read(fd, buf, BUFSIZE) | 0) > 0) {
    tmp = inv_write(lobj, buf, nbytes);
  }
  if (nbytes < 0) {
    throw ereport(21, $c, 465, 'lo_import_internal')(errcode_for_file_access(), errmsg("could not read server file \"%s\": %m", fnamebuf));
  }
  inv_close(lobj);
  if (CloseTransientFile(fd) !== 0) {
    throw ereport(21, $c, 473, 'lo_import_internal')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", fnamebuf));
  }
  return oid;
}

/**
 * lo_export -
 *   exports an (inversion) large object.
 */
export function be_lo_export(fcinfo: FunctionCallInfoBaseData): Datum {
  const lobjId: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const filename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let fd: number = 0;
  let nbytes: number = 0;
  let tmp: number = 0;
  let lobj: LargeObjectDesc = null;
  let oumask: number = 0;
  // open the inversion object (no need to test for failure)
  lo_cleanup_needed = true;
  lobj = inv_open(lobjId, INV_READ, CurrentMemoryContext);
  const fnamebuf = newBytes(1024);
  // open the file to be written to
  //
  // Note: we reduce backend's normal 077 umask to the slightly friendlier
  // 022. This code used to drop it all the way to 0, but creating
  // world-writable export files doesn't seem wise.
  text_to_cstring_buffer(filename, fnamebuf, 1024);
  oumask = umask(S_IWGRP | S_IWOTH);
  const $ctx1 = tryStart();
  try {
    {
      fd = OpenTransientFilePerm(fnamebuf, O_CREAT | O_WRONLY | O_TRUNC | PG_BINARY, S_IRUSR | S_IWUSR | S_IRGRP | S_IROTH);
    }
  } finally {
    finallyError($ctx1);
    {
      umask(oumask);
    }
  }
  if (fd < 0) {
    throw ereport(21, $c, 524, 'be_lo_export')(errcode_for_file_access(), errmsg("could not create server file \"%s\": %m", fnamebuf));
  }
  const buf = newBytes(8192);
  // read in from the inversion file and write to the filesystem
  while ((nbytes = inv_read(lobj, buf, BUFSIZE)) > 0) {
    tmp = write(fd, buf, nbytes) | 0;
    if (tmp !== nbytes) {
      throw ereport(21, $c, 536, 'be_lo_export')(errcode_for_file_access(), errmsg("could not write server file \"%s\": %m", fnamebuf));
    }
  }
  if (CloseTransientFile(fd) !== 0) {
    throw ereport(21, $c, 543, 'be_lo_export')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", fnamebuf));
  }
  inv_close(lobj);
  return Int32GetDatum(1);
}

/**
 * lo_truncate -
 *   truncate a large object to a specified length
 */
export function lo_truncate_internal(fd: number, len: bigint): void {
  let lobj: LargeObjectDesc = null;
  if (fd < 0 || fd >= cookies_size || cookies[fd] === null) {
    throw ereport(21, $c, 563, 'lo_truncate_internal')(errcode(67137668), errmsg("invalid large-object descriptor: %d", fd));
  }
  lobj = cookies[fd];
  // see comment in lo_read()
  if ((lobj.flags & IFS_WRLOCK) === 0) {
    throw ereport(21, $c, 570, 'lo_truncate_internal')(errcode(325), errmsg("large object descriptor %d was not opened for writing", fd));
  }
  inv_truncate(lobj, len);
}

export function be_lo_truncate(fcinfo: FunctionCallInfoBaseData): Datum {
  const fd: number = DatumGetInt32(fcinfo.args[0].value);
  const len: number = DatumGetInt32(fcinfo.args[1].value);
  PreventCommandIfReadOnly($("lo_truncate()"));
  lo_truncate_internal(fd, BigInt(len));
  return Int32GetDatum(0);
}

export function be_lo_truncate64(fcinfo: FunctionCallInfoBaseData): Datum {
  const fd: number = DatumGetInt32(fcinfo.args[0].value);
  const len: bigint = DatumGetInt64(fcinfo.args[1].value);
  PreventCommandIfReadOnly($("lo_truncate64()"));
  lo_truncate_internal(fd, len);
  return Int32GetDatum(0);
}

/**
 * AtEOXact_LargeObject -
 *    prepares large objects for transaction commit
 */
export function AtEOXact_LargeObject(isCommit: boolean): void {
  let i: number = 0;
  if (!lo_cleanup_needed) {
    return; // no LO operations in this xact
  }
  // Close LO fds and clear cookies array so that LO fds are no longer good.
  // The memory context and resource owner holding them are going away at
  // the end-of-transaction anyway, but on commit, we need to close them to
  // avoid warnings about leaked resources at commit.  On abort we can skip
  // this step.
  if (isCommit) {
    for (i = 0; i < cookies_size; i++) {
      if (cookies[i] !== null) {
        closeLOfd(i);
      }
    }
  }
  // Needn't actually pfree since we're about to zap context
  cookies = null;
  cookies_size = 0;
  // Release the LO memory context to prevent permanent memory leaks.
  if (fscxt) {
    MemoryContextDelete(fscxt);
  }
  fscxt = null;
  // Give inv_api.c a chance to clean up, too
  close_lo_relation(isCommit);
  lo_cleanup_needed = false;
}

/**
 * AtEOSubXact_LargeObject
 *   Take care of large objects at subtransaction commit/abort
 *
 * Reassign LOs created/opened during a committing subtransaction
 * to the parent subtransaction.  On abort, just close them.
 */
export function AtEOSubXact_LargeObject(isCommit: boolean, mySubid: SubTransactionId, parentSubid: SubTransactionId): void {
  let i: number = 0;
  if (fscxt === null) {
    // no LO operations in this xact
    return;
  }
  for (i = 0; i < cookies_size; i++) {
    const lo: LargeObjectDesc = cookies[i];
    if (lo !== null && lo.subid === mySubid) {
      if (isCommit) {
        lo.subid = parentSubid;
      } else {
        closeLOfd(i);
      }
    }
  }
}

/** Support routines for this file */
export function newLOfd(): number {
  let i: number = 0;
  let newsize: number = 0;
  lo_cleanup_needed = true;
  if (fscxt === null) {
    fscxt = AllocSetContextCreateInternal(TopMemoryContext, $("Filesystem"), 0, 8192, 8388608);
  }
  // Try to find a free slot
  for (i = 0; i < cookies_size; i++) {
    if (cookies[i] === null) {
      return i;
    }
  }
  // No free slot, so make the array bigger
  if (cookies_size <= 0) {
    // First time through, arbitrarily make 64-element array
    i = 0;
    newsize = 64;
    cookies = newArray(newsize, null);
  } else {
    // Double size of array
    i = cookies_size;
    newsize = cookies_size * 2;
    cookies = reallocArr(cookies, "ptr", mul_size(8, newsize));
  }
  cookies_size = newsize;
  return i;
}

export function closeLOfd(fd: number): void {
  let lobj: LargeObjectDesc = null;
  // Make sure we do not try to free twice if this errors out for some
  // reason.  Better a leak than a crash.
  lobj = cookies[fd];
  cookies[fd] = null;
  if (lobj.snapshot) {
    UnregisterSnapshotFromOwner(lobj.snapshot, TopTransactionResourceOwner);
  }
  inv_close(lobj);
}

// Wrappers oriented toward SQL callers

/** Read [offset, offset+nbytes) within LO; when nbytes is -1, read to end. */
export function lo_get_fragment_internal(loOid: Oid, offset: bigint, nbytes: number): Ptr {
  let loDesc: LargeObjectDesc = null;
  let loSize: bigint = 0n;
  let result_length: bigint = 0n;
  let total_read: number = 0;
  let result: Ptr = null;
  lo_cleanup_needed = true;
  loDesc = inv_open(loOid, INV_READ, CurrentMemoryContext);
  // Compute number of bytes we'll actually read, accommodating nbytes == -1
  // and reads beyond the end of the LO.
  loSize = inv_seek(loDesc, 0n, SEEK_END);
  if (loSize > offset) {
    if (nbytes >= 0 && BigInt(nbytes) <= BigInt.asIntN(64, loSize - offset)) {
      result_length = BigInt(nbytes); // request is wholly inside LO
    } else {
      result_length = BigInt.asIntN(64, loSize - offset); // adjust to end of LO
    }
  } else {
    result_length = 0n; // request is wholly outside LO
  }
  // A result_length calculated from loSize may not fit in a size_t.  Check
  // that the size will satisfy this and subsequently-enforced size limits.
  if (Number(result_length) > MaxAllocSize - VARHDRSZ) {
    throw ereport(21, $c, 777, 'lo_get_fragment_internal')(errcode(261), errmsg("large object read request is too large"));
  }
  result = palloc(Number(BigInt.asIntN(64, 4n + result_length)));
  inv_seek(loDesc, offset, SEEK_SET);
  total_read = inv_read(loDesc, VARDATA(result), Number(BigInt.asIntN(32, result_length)));
  SET_VARSIZE(result, Number(BigInt.asIntN(64, result_length + 4n)));
  inv_close(loDesc);
  return result;
}

/** Read entire LO */
export function be_lo_get(fcinfo: FunctionCallInfoBaseData): Datum {
  const loOid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: Ptr = null;
  result = lo_get_fragment_internal(loOid, 0n, -1);
  return result ?? 0;
}

/** Read range within LO */
export function be_lo_get_fragment(fcinfo: FunctionCallInfoBaseData): Datum {
  const loOid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const offset: bigint = DatumGetInt64(fcinfo.args[1].value);
  const nbytes: number = DatumGetInt32(fcinfo.args[2].value);
  let result: Ptr = null;
  if (nbytes < 0) {
    throw ereport(21, $c, 819, 'be_lo_get_fragment')(errcode(50856066), errmsg("requested length cannot be negative"));
  }
  result = lo_get_fragment_internal(loOid, offset, nbytes);
  return result ?? 0;
}

/** Create LO with initial contents given by a bytea argument */
export function be_lo_from_bytea(fcinfo: FunctionCallInfoBaseData): Datum {
  let loOid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let loDesc: LargeObjectDesc = null;
  let written: number = 0;
  PreventCommandIfReadOnly($("lo_from_bytea()"));
  lo_cleanup_needed = true;
  loOid = inv_create(loOid);
  loDesc = inv_open(loOid, INV_WRITE, CurrentMemoryContext);
  written = inv_write(loDesc, VARDATA_ANY(str), VARSIZE_ANY_EXHDR(str) | 0);
  inv_close(loDesc);
  return ObjectIdGetDatum(loOid);
}

/** Update range within LO */
export function be_lo_put(fcinfo: FunctionCallInfoBaseData): Datum {
  const loOid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const offset: bigint = DatumGetInt64(fcinfo.args[1].value);
  const str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let loDesc: LargeObjectDesc = null;
  let written: number = 0;
  PreventCommandIfReadOnly($("lo_put()"));
  lo_cleanup_needed = true;
  loDesc = inv_open(loOid, INV_WRITE, CurrentMemoryContext);
  inv_seek(loDesc, offset, SEEK_SET);
  written = inv_write(loDesc, VARDATA_ANY(str), VARSIZE_ANY_EXHDR(str) | 0);
  inv_close(loDesc);
  return 0;
}
