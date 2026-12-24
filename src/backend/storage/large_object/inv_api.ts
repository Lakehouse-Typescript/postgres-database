// inv_api.c
//   routines for manipulating inversion fs large objects. This file
//   contains the user-level large object application interface routines.
//
//
// Note: we access pg_largeobject.data using its C struct declaration.
// This is safe because it immediately follows pageno which is an int4 field,
// and therefore the data field will always be 4-byte aligned, even if it
// is in the short 1-byte-header format.  We have to detoast it since it's
// quite likely to be in compressed or short format.  We also need to check
// for NULLs, since initdb will mark loid and pageno but not data as NOT NULL.
//
// Note: many of these routines leak memory in CurrentMemoryContext, as indeed
// does most of the backend code.  We expect that CurrentMemoryContext will
// be a short-lived context.  Data that must persist across function calls
// is kept either in CacheMemoryContext (the Relation structs) or in the
// memory context given to inv_open (for LargeObjectDesc structs).
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/large_object/inv_api.c
import { detoast_attr } from '../../access/common/detoast.ts';
import { heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../../access/common/heaptuple.ts';
import { ScanKeyInit } from '../../access/common/scankey.ts';
import { systable_beginscan_ordered, systable_endscan_ordered, systable_getnext_ordered } from '../../access/index/genam.ts';
import { index_close, index_open } from '../../access/index/indexam.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { CommandCounterIncrement } from '../../access/transam/xact.ts';
import { pg_largeobject_aclcheck_snapshot } from '../../catalog/aclchk.ts';
import { performDeletion } from '../../catalog/dependency.ts';
import { CatalogCloseIndexes, CatalogOpenIndexes, CatalogTupleDelete, CatalogTupleInsertWithInfo, CatalogTupleUpdateWithInfo } from '../../catalog/indexing.ts';
import { RunObjectPostCreateHook, object_access_hook } from '../../catalog/objectaccess.ts';
import { LargeObjectCreate, LargeObjectExistsWithSnapshot } from '../../catalog/pg_largeobject.ts';
import { recordDependencyOnOwner } from '../../catalog/pg_shdepend.ts';
import { errcode, errmsg, errmsg_internal } from '../../utils/error/elog.ts';
import { GetUserId } from '../../utils/init/miscinit.ts';
import { CurrentResourceOwner, TopTransactionResourceOwner, set_CurrentResourceOwner } from '../../utils/resowner/resowner.ts';
import { GetActiveSnapshot } from '../../utils/time/snapmgr.ts';
import { GETSTRUCT, HeapTupleHasNulls } from '../../../include/access/htup_details.inline.ts';
import { BackwardScanDirection, ForwardScanDirection } from '../../../include/access/sdir.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber, BTGreaterEqualStrategyNumber } from '../../../include/access/stratnum.ts';
import { InvalidSubTransactionId, VARHDRSZ } from '../../../include/c.ts';
import { ObjectAddress } from '../../../include/catalog/objectaddress.ts';
import { FormData_pg_largeobject } from '../../../include/catalog/pg_largeobject.ts';
import { Anum_pg_largeobject_data, Anum_pg_largeobject_loid, Anum_pg_largeobject_pageno, LargeObjectLOidPNIndexId, LargeObjectRelationId } from '../../../include/catalog/pg_largeobject_d.ts';
import { INV_READ, INV_WRITE } from '../../../include/libpq/libpq-fs.ts';
import { ACL_SELECT, ACL_UPDATE, DROP_CASCADE } from '../../../include/nodes/parsenodes.ts';
import { IFS_RDLOCK, IFS_WRLOCK, LOBLKSIZE, LargeObjectDesc, MAX_LARGE_OBJECT_SIZE } from '../../../include/storage/large_object.ts';
import { NoLock, RowExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { SEEK_CUR, SEEK_END, SEEK_SET } from '../../../include/system.ts';
import { ACLCHECK_OK } from '../../../include/utils/acl.ts';
import { F_INT4GE, F_OIDEQ } from '../../../include/utils/fmgroids.ts';
import { Arr, Datum, Mem, Ptr, View, allocArray, allocator, asView, fillAs, firstOf, memcpy, memset, newArray, newBytes, reserve, reserved, setArr, struct } from '../../../runtime/c.ts';
import { Int32GetDatum, ObjectIdGetDatum, SET_VARSIZE, VARATT_IS_EXTENDED, VARDATA, VARSIZE } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysScanDescData } from '../../../include/access/relscan.ts';
import type { ResultRelInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';

export class Anon_inv_api_c_557 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get hdr(): Ptr { return new Ptr(this.$m, this.$o); }
  data$at(i: number): number { return this.$m.getI8(this.$o + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o); }
  set data(v: Ptr) { setArr(this.data, v, 2052); }
  static of(p: any): Anon_inv_api_c_557 { return p === null || p.constructor === Anon_inv_api_c_557 ? p : p.$m !== undefined ? new Anon_inv_api_c_557(p.$m, p.$o) : asView(Anon_inv_api_c_557, p); }
  static at(p: Ptr, i: number): Anon_inv_api_c_557 { return new Anon_inv_api_c_557(p.$m, p.$o + i * 2052); }
  static from(p: Ptr, n: number): Anon_inv_api_c_557 { return new Anon_inv_api_c_557(p.$m, p.$o + n); }
  static alloc(n: number = 2052): Anon_inv_api_c_557 { const o = reserve(n); return new Anon_inv_api_c_557(reserved, o); }
  static palloc(n: number = 2052): Anon_inv_api_c_557 { const o = allocator.take(allocator.current(), n); return new Anon_inv_api_c_557(reserved, o); }
  static $size = 2052;
}

export class Anon_inv_api_c_746 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get hdr(): Ptr { return new Ptr(this.$m, this.$o); }
  data$at(i: number): number { return this.$m.getI8(this.$o + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o); }
  set data(v: Ptr) { setArr(this.data, v, 2052); }
  static of(p: any): Anon_inv_api_c_746 { return p === null || p.constructor === Anon_inv_api_c_746 ? p : p.$m !== undefined ? new Anon_inv_api_c_746(p.$m, p.$o) : asView(Anon_inv_api_c_746, p); }
  static at(p: Ptr, i: number): Anon_inv_api_c_746 { return new Anon_inv_api_c_746(p.$m, p.$o + i * 2052); }
  static from(p: Ptr, n: number): Anon_inv_api_c_746 { return new Anon_inv_api_c_746(p.$m, p.$o + n); }
  static alloc(n: number = 2052): Anon_inv_api_c_746 { const o = reserve(n); return new Anon_inv_api_c_746(reserved, o); }
  static palloc(n: number = 2052): Anon_inv_api_c_746 { const o = allocator.take(allocator.current(), n); return new Anon_inv_api_c_746(reserved, o); }
  static $size = 2052;
}

/** For error reports. */
const $c = 'inv_api.c';

// GUC: backwards-compatibility flag to suppress LO permission checks
export let lo_compat_privileges: boolean = false;
export function set_lo_compat_privileges(v: boolean): boolean { return (lo_compat_privileges = v); }

// All accesses to pg_largeobject and its index make use of a single
// Relation reference.  To guarantee that the relcache entry remains
// in the cache, on the first reference inside a subtransaction, we
// execute a slightly klugy maneuver to assign ownership of the
// Relation reference to TopTransactionResourceOwner.
export let lo_heap_r: RelationData = null;
export function set_lo_heap_r(v: RelationData): RelationData { return (lo_heap_r = v); }

export let lo_index_r: RelationData = null;
export function set_lo_index_r(v: RelationData): RelationData { return (lo_index_r = v); }

/** Open pg_largeobject and its index, if not already done in current xact */
export function open_lo_relation(): void {
  let currentOwner: ResourceOwnerData = null;
  if (lo_heap_r !== null && lo_index_r !== null) {
    return; // already open in current xact
  }
  // Arrange for the top xact to own these relation references
  currentOwner = CurrentResourceOwner;
  set_CurrentResourceOwner(TopTransactionResourceOwner);
  // Use RowExclusiveLock since we might either read or write
  if (lo_heap_r === null) {
    lo_heap_r = table_open(LargeObjectRelationId, RowExclusiveLock);
  }
  if (lo_index_r === null) {
    lo_index_r = index_open(LargeObjectLOidPNIndexId, RowExclusiveLock);
  }
  set_CurrentResourceOwner(currentOwner);
}

/** Clean up at main transaction end */
export function close_lo_relation(isCommit: boolean): void {
  if (lo_heap_r !== null || lo_index_r !== null) {
    // Only bother to close if committing; else abort cleanup will handle
    // it
    if (isCommit) {
      let currentOwner: ResourceOwnerData = null;
      currentOwner = CurrentResourceOwner;
      set_CurrentResourceOwner(TopTransactionResourceOwner);
      if (lo_index_r) {
        index_close(lo_index_r, NoLock);
      }
      if (lo_heap_r) {
        table_close(lo_heap_r, NoLock);
      }
      set_CurrentResourceOwner(currentOwner);
    }
    lo_heap_r = null;
    lo_index_r = null;
  }
}

/**
 * Extract data field from a pg_largeobject tuple, detoasting if needed
 * and verifying that the length is sane.  Returns data pointer (a bytea *),
 * data length, and an indication of whether to pfree the data pointer.
 */
export function getdatafield(tuple: FormData_pg_largeobject, pdatafield: Arr<Ptr>, plen: Arr<number>, pfreeit: Arr<boolean>): void {
  let datafield: Ptr = null;
  let len: number = 0;
  let freeit: boolean = false;
  datafield = tuple.data; // see note at top of file
  freeit = false;
  if (VARATT_IS_EXTENDED(datafield)) {
    datafield = detoast_attr(datafield);
    freeit = true;
  }
  len = VARSIZE(datafield) - VARHDRSZ | 0;
  if (len < 0 || len > LOBLKSIZE) {
    throw ereport(21, $c, 150, 'getdatafield')(errcode(16779816), errmsg("pg_largeobject entry for OID %u, page %d has invalid data field size %d", tuple.loid, tuple.pageno, len));
  }
  pdatafield[0] = datafield;
  plen[0] = len;
  pfreeit[0] = freeit;
}

/**
 * inv_create -- create a new large object
 *
 * Arguments:
 *   lobjId - OID to use for new large object, or InvalidOid to pick one
 *
 * Returns:
 *   OID of new object
 *
 * If lobjId is not InvalidOid, then an error occurs if the OID is already
 * in use.
 */
export function inv_create(lobjId: Oid): Oid {
  let lobjId_new: Oid = 0;
  // Create a new largeobject with empty data pages
  lobjId_new = LargeObjectCreate(lobjId);
  // dependency on the owner of largeobject
  //
  // Note that LO dependencies are recorded using classId
  // LargeObjectRelationId for backwards-compatibility reasons.  Using
  // LargeObjectMetadataRelationId instead would simplify matters for the
  // backend, but it'd complicate pg_dump and possibly break other clients.
  recordDependencyOnOwner(LargeObjectRelationId, lobjId_new, GetUserId());
  // Post creation hook for new large object
  if (object_access_hook) {
    RunObjectPostCreateHook(2613, lobjId_new, 0, false);
  }
  // Advance command counter to make new tuple visible to later operations.
  CommandCounterIncrement();
  return lobjId_new;
}

/**
 * inv_open -- access an existing large object.
 *
 * Returns a large object descriptor, appropriately filled in.
 * The descriptor and subsidiary data are allocated in the specified
 * memory context, which must be suitably long-lived for the caller's
 * purposes.  If the returned descriptor has a snapshot associated
 * with it, the caller must ensure that it also lives long enough,
 * e.g. by calling RegisterSnapshotOnOwner
 */
export function inv_open(lobjId: Oid, flags: number, mcxt: MemoryContextData): LargeObjectDesc {
  let retval: LargeObjectDesc = null;
  let snapshot: SnapshotData = null;
  let descflags: number = 0;
  // Historically, no difference is made between (INV_WRITE) and (INV_WRITE
  // | INV_READ), the caller being allowed to read the large object
  // descriptor in either case.
  if (flags & INV_WRITE) {
    descflags |= IFS_WRLOCK | IFS_RDLOCK;
  }
  if (flags & INV_READ) {
    descflags |= IFS_RDLOCK;
  }
  if (descflags === 0) {
    throw ereport(21, $c, 232, 'inv_open')(errcode(50856066), errmsg("invalid flags for opening a large object: %d", flags));
  }
  // Get snapshot.  If write is requested, use an instantaneous snapshot.
  if (descflags & IFS_WRLOCK) {
    snapshot = null;
  } else {
    snapshot = GetActiveSnapshot();
  }
  // Can't use LargeObjectExists here because we need to specify snapshot
  if (!LargeObjectExistsWithSnapshot(lobjId, snapshot)) {
    throw ereport(21, $c, 245, 'inv_open')(errcode(67137668), errmsg("large object %u does not exist", lobjId));
  }
  // Apply permission checks, again specifying snapshot
  if ((descflags & IFS_RDLOCK) !== 0) {
    if (!lo_compat_privileges && pg_largeobject_aclcheck_snapshot(lobjId, GetUserId(), 2n, snapshot) !== ACLCHECK_OK) {
      throw ereport(21, $c, 257, 'inv_open')(errcode(16797828), errmsg("permission denied for large object %u", lobjId));
    }
  }
  if ((descflags & IFS_WRLOCK) !== 0) {
    if (!lo_compat_privileges && pg_largeobject_aclcheck_snapshot(lobjId, GetUserId(), 4n, snapshot) !== ACLCHECK_OK) {
      throw ereport(21, $c, 269, 'inv_open')(errcode(16797828), errmsg("permission denied for large object %u", lobjId));
    }
  }
  // OK to create a descriptor
  retval = new LargeObjectDesc();
  retval.id = lobjId;
  retval.offset = 0n;
  retval.flags = descflags;
  // caller sets if needed, not used by the functions in this file
  retval.subid = InvalidSubTransactionId;
  // The snapshot (if any) is just the currently active snapshot.  The
  // caller will replace it with a longer-lived copy if needed.
  retval.snapshot = snapshot;
  return retval;
}

/**
 * Closes a large object descriptor previously made by inv_open(), and
 * releases the long-term memory used by it.
 */
export function inv_close(obj_desc: LargeObjectDesc): void {
  pfree(obj_desc);
}

/**
 * Destroys an existing large object (not to be confused with a descriptor!)
 *
 * Note we expect caller to have done any required permissions check.
 */
export function inv_drop(lobjId: Oid): number {
  const object = new ObjectAddress();
  // Delete any comments and dependencies on the large object
  object.classId = LargeObjectRelationId;
  object.objectId = lobjId;
  object.objectSubId = 0;
  performDeletion(object, DROP_CASCADE, 0);
  // Advance command counter so that tuple removal will be seen by later
  // large-object operations in this transaction.
  CommandCounterIncrement();
  // For historical reasons, we always return 1 on success.
  return 1;
}

/**
 * Determine size of a large object
 *
 * NOTE: LOs can contain gaps, just like Unix files.  We actually return
 * the offset of the last byte + 1.
 */
export function inv_getsize(obj_desc: LargeObjectDesc): bigint {
  let lastbyte: bigint = 0n;
  let sd: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  open_lo_relation();
  const skey = allocArray(ScanKeyData, 1);
  ScanKeyInit(skey[0], Anum_pg_largeobject_loid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(obj_desc.id));
  sd = systable_beginscan_ordered(lo_heap_r, lo_index_r, obj_desc.snapshot, 1, firstOf(skey));
  // Because the pg_largeobject index is on both loid and pageno, but we
  // constrain only loid, a backwards scan should visit all pages of the
  // large object in reverse pageno order.  So, it's sufficient to examine
  // the first valid tuple (== last valid page).
  tuple = systable_getnext_ordered(sd, 4294967295);
  if (tuple !== null) {
    let data: FormData_pg_largeobject = null;
    const datafield = [null] as Arr<Ptr>;
    const len = [0];
    const pfreeit = [false];
    if (HeapTupleHasNulls(tuple)) { // paranoia
      throw elog(21, $c, 374, 'inv_getsize')("null field found in pg_largeobject");
    }
    data = FormData_pg_largeobject.of(GETSTRUCT(tuple));
    getdatafield(data, datafield, len, pfreeit);
    lastbyte = BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt(data.pageno)) * 2048n) + BigInt.asUintN(64, BigInt(len[0])));
    if (pfreeit[0]) {
      pfree(datafield[0]);
    }
  }
  systable_endscan_ordered(sd);
  return lastbyte;
}

export function inv_seek(obj_desc: LargeObjectDesc, offset: bigint, whence: number): bigint {
  let newoffset: bigint = 0n;
  // We allow seek/tell if you have either read or write permission, so no
  // need for a permission check here.
  // Note: overflow in the additions is possible, but since we will reject
  // negative results, we don't need any extra test for that.
  switch (whence) {
    case SEEK_SET:
      newoffset = offset;
      break;
    case SEEK_CUR:
      newoffset = BigInt.asIntN(64, BigInt.asUintN(64, obj_desc.offset + BigInt.asUintN(64, offset)));
      break;
    case SEEK_END:
      newoffset = BigInt.asIntN(64, BigInt.asUintN(64, inv_getsize(obj_desc) + BigInt.asUintN(64, offset)));
      break;
    default:
      throw ereport(21, $c, 415, 'inv_seek')(errcode(50856066), errmsg("invalid whence setting: %d", whence));
      newoffset = 0n; // keep compiler quiet
      break;
  }
  // use errmsg_internal here because we don't want to expose INT64_FORMAT
  // in translatable strings; doing better is not worth the trouble
  if (newoffset < 0n || newoffset > 4398046509056n) {
    throw ereport(21, $c, 427, 'inv_seek')(errcode(50856066), errmsg_internal("invalid large object seek target: %ld", newoffset));
  }
  obj_desc.offset = BigInt.asUintN(64, newoffset);
  return newoffset;
}

export function inv_tell(obj_desc: LargeObjectDesc): bigint {
  // We allow seek/tell if you have either read or write permission, so no
  // need for a permission check here.
  return BigInt.asIntN(64, obj_desc.offset);
}

export function inv_read(obj_desc: LargeObjectDesc, buf: Ptr, nbytes: number): number {
  let nread: number = 0;
  let n: bigint = 0n;
  let off: bigint = 0n;
  const len = [0];
  const pageno: number = Number(BigInt.asIntN(32, obj_desc.offset / 2048n));
  let pageoff: bigint = 0n;
  let sd: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  if ((obj_desc.flags & IFS_RDLOCK) === 0) {
    throw ereport(21, $c, 466, 'inv_read')(errcode(16797828), errmsg("permission denied for large object %u", obj_desc.id));
  }
  if (nbytes <= 0) {
    return 0;
  }
  open_lo_relation();
  const skey = allocArray(ScanKeyData, 2);
  ScanKeyInit(skey[0], Anum_pg_largeobject_loid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(obj_desc.id));
  ScanKeyInit(skey[1], Anum_pg_largeobject_pageno, BTGreaterEqualStrategyNumber, F_INT4GE, Int32GetDatum(pageno));
  sd = systable_beginscan_ordered(lo_heap_r, lo_index_r, obj_desc.snapshot, 2, firstOf(skey));
  while ((tuple = systable_getnext_ordered(sd, ForwardScanDirection)) !== null) {
    let data: FormData_pg_largeobject = null;
    const datafield = [null] as Arr<Ptr>;
    const pfreeit = [false];
    if (HeapTupleHasNulls(tuple)) { // paranoia
      throw elog(21, $c, 496, 'inv_read')("null field found in pg_largeobject");
    }
    data = FormData_pg_largeobject.of(GETSTRUCT(tuple));
    // We expect the indexscan will deliver pages in order.  However,
    // there may be missing pages if the LO contains unwritten "holes". We
    // want missing sections to read out as zeroes.
    pageoff = BigInt.asUintN(64, BigInt.asUintN(64, BigInt(data.pageno)) * 2048n);
    if (pageoff > obj_desc.offset) {
      n = BigInt.asIntN(64, BigInt.asUintN(64, pageoff - obj_desc.offset));
      n = n <= BigInt(nbytes - nread) ? n : BigInt(nbytes - nread);
      memset(buf.$add(nread), 0, Number(n));
      nread = Number(BigInt.asIntN(32, BigInt.asIntN(64, BigInt(nread) + n)));
      obj_desc.offset = BigInt.asUintN(64, obj_desc.offset + BigInt.asUintN(64, n));
    }
    if (nread < nbytes) {
      off = BigInt(Number(BigInt.asIntN(32, BigInt.asUintN(64, obj_desc.offset - pageoff))));
      getdatafield(data, datafield, len, pfreeit);
      if (BigInt(len[0]) > off) {
        n = BigInt.asIntN(64, BigInt(len[0]) - off);
        n = n <= BigInt(nbytes - nread) ? n : BigInt(nbytes - nread);
        memcpy(buf.$add(nread), VARDATA(datafield[0]).$add(Number(off)), Number(n));
        nread = Number(BigInt.asIntN(32, BigInt.asIntN(64, BigInt(nread) + n)));
        obj_desc.offset = BigInt.asUintN(64, obj_desc.offset + BigInt.asUintN(64, n));
      }
      if (pfreeit[0]) {
        pfree(datafield[0]);
      }
    }
    if (nread >= nbytes) {
      break;
    }
  }
  systable_endscan_ordered(sd);
  return nread;
}

export function inv_write(obj_desc: LargeObjectDesc, buf: Ptr, nbytes: number): number {
  let nwritten: number = 0;
  let n: number = 0;
  let off: number = 0;
  const len = [0];
  let pageno: number = Number(BigInt.asIntN(32, obj_desc.offset / 2048n));
  let sd: SysScanDescData = null;
  let oldtuple: HeapTupleData = null;
  let olddata: FormData_pg_largeobject = null;
  let neednextpage: boolean = false;
  const datafield = [null] as Arr<Ptr>;
  const pfreeit = [false];
  const workbuf = struct(Anon_inv_api_c_557, { hdr: newBytes(4) });
  // this is to make the union big enough for a LO data chunk:
  const workb: Ptr = VARDATA(workbuf.hdr);
  let newtup: HeapTupleData = null;
  let indstate: ResultRelInfo = null;
  // enforce writability because snapshot is probably wrong otherwise
  if ((obj_desc.flags & IFS_WRLOCK) === 0) {
    throw ereport(21, $c, 575, 'inv_write')(errcode(16797828), errmsg("permission denied for large object %u", obj_desc.id));
  }
  if (nbytes <= 0) {
    return 0;
  }
  // this addition can't overflow because nbytes is only int32
  if (BigInt.asUintN(64, BigInt.asUintN(64, BigInt(nbytes)) + obj_desc.offset) > 4398046509056n) {
    throw ereport(21, $c, 585, 'inv_write')(errcode(50856066), errmsg("invalid large object write request size: %d", nbytes));
  }
  open_lo_relation();
  indstate = CatalogOpenIndexes(lo_heap_r);
  const skey = allocArray(ScanKeyData, 2);
  ScanKeyInit(skey[0], Anum_pg_largeobject_loid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(obj_desc.id));
  ScanKeyInit(skey[1], Anum_pg_largeobject_pageno, BTGreaterEqualStrategyNumber, F_INT4GE, Int32GetDatum(pageno));
  sd = systable_beginscan_ordered(lo_heap_r, lo_index_r, obj_desc.snapshot, 2, firstOf(skey));
  oldtuple = null;
  olddata = null;
  neednextpage = true;
  const replace = newArray(3, false);
  const nulls = newArray(3, false);
  const values = newArray<Datum>(3, 0);
  while (nwritten < nbytes) {
    // If possible, get next pre-existing page of the LO.  We expect the
    // indexscan will deliver these in order --- but there may be holes.
    if (neednextpage) {
      if ((oldtuple = systable_getnext_ordered(sd, ForwardScanDirection)) !== null) {
        if (HeapTupleHasNulls(oldtuple)) { // paranoia
          throw elog(21, $c, 622, 'inv_write')("null field found in pg_largeobject");
        }
        olddata = FormData_pg_largeobject.of(GETSTRUCT(oldtuple));
      }
      neednextpage = false;
    }
    // If we have a pre-existing page, see if it is the page we want to
    // write, or a later one.
    if (olddata !== null && olddata.pageno === pageno) {
      // Update an existing page with fresh data.
      //
      // First, load old data into workbuf
      getdatafield(olddata, datafield, len, pfreeit);
      memcpy(workb, VARDATA(datafield[0]), len[0]);
      if (pfreeit[0]) {
        pfree(datafield[0]);
      }
      // Fill any hole
      off = Number(BigInt.asIntN(32, obj_desc.offset % 2048n));
      if (off > len[0]) {
        memset(workb.$add(len[0]), 0, off - len[0]);
      }
      // Insert appropriate portion of new data
      n = LOBLKSIZE - off;
      n = n <= nbytes - nwritten ? n : nbytes - nwritten;
      memcpy(workb.$add(off), buf.$add(nwritten), n);
      nwritten += n;
      obj_desc.offset = BigInt.asUintN(64, obj_desc.offset + BigInt.asUintN(64, BigInt(n)));
      off += n;
      // compute valid length of new page
      len[0] = len[0] >= off ? len[0] : off;
      SET_VARSIZE(workbuf.hdr, len[0] + VARHDRSZ);
      // Form and insert updated tuple
      fillAs(values, "datum", 0, 24);
      fillAs(nulls, "bool", 0, 3);
      fillAs(replace, "bool", 0, 3);
      values[Anum_pg_largeobject_data - 1] = workbuf ?? 0;
      replace[Anum_pg_largeobject_data - 1] = true;
      newtup = heap_modify_tuple(oldtuple, lo_heap_r.rd_att, values, nulls, replace);
      CatalogTupleUpdateWithInfo(lo_heap_r, newtup.t_self, newtup, indstate);
      heap_freetuple(newtup);
      // We're done with this old page.
      oldtuple = null;
      olddata = null;
      neednextpage = true;
    } else {
      // Write a brand new page.
      //
      // First, fill any hole
      off = Number(BigInt.asIntN(32, obj_desc.offset % 2048n));
      if (off > 0) {
        memset(workb, 0, off);
      }
      // Insert appropriate portion of new data
      n = LOBLKSIZE - off;
      n = n <= nbytes - nwritten ? n : nbytes - nwritten;
      memcpy(workb.$add(off), buf.$add(nwritten), n);
      nwritten += n;
      obj_desc.offset = BigInt.asUintN(64, obj_desc.offset + BigInt.asUintN(64, BigInt(n)));
      // compute valid length of new page
      len[0] = off + n;
      SET_VARSIZE(workbuf.hdr, len[0] + VARHDRSZ);
      // Form and insert updated tuple
      fillAs(values, "datum", 0, 24);
      fillAs(nulls, "bool", 0, 3);
      values[Anum_pg_largeobject_loid - 1] = ObjectIdGetDatum(obj_desc.id);
      values[Anum_pg_largeobject_pageno - 1] = Int32GetDatum(pageno);
      values[Anum_pg_largeobject_data - 1] = workbuf ?? 0;
      newtup = heap_form_tuple(lo_heap_r.rd_att, values, nulls);
      CatalogTupleInsertWithInfo(lo_heap_r, newtup, indstate);
      heap_freetuple(newtup);
    }
    pageno++;
  }
  systable_endscan_ordered(sd);
  CatalogCloseIndexes(indstate);
  // Advance command counter so that my tuple updates will be seen by later
  // large-object operations in this transaction.
  CommandCounterIncrement();
  return nwritten;
}

export function inv_truncate(obj_desc: LargeObjectDesc, len: bigint): void {
  const pageno: number = Number(BigInt.asIntN(32, len / 2048n));
  let off: number = 0;
  let sd: SysScanDescData = null;
  let oldtuple: HeapTupleData = null;
  let olddata: FormData_pg_largeobject = null;
  const workbuf = struct(Anon_inv_api_c_746, { hdr: newBytes(4) });
  // this is to make the union big enough for a LO data chunk:
  const workb: Ptr = VARDATA(workbuf.hdr);
  let newtup: HeapTupleData = null;
  let indstate: ResultRelInfo = null;
  // enforce writability because snapshot is probably wrong otherwise
  if ((obj_desc.flags & IFS_WRLOCK) === 0) {
    throw ereport(21, $c, 763, 'inv_truncate')(errcode(16797828), errmsg("permission denied for large object %u", obj_desc.id));
  }
  // use errmsg_internal here because we don't want to expose INT64_FORMAT
  // in translatable strings; doing better is not worth the trouble
  if (len < 0n || len > 4398046509056n) {
    throw ereport(21, $c, 773, 'inv_truncate')(errcode(50856066), errmsg_internal("invalid large object truncation target: %ld", len));
  }
  open_lo_relation();
  indstate = CatalogOpenIndexes(lo_heap_r);
  const skey = allocArray(ScanKeyData, 2);
  // Set up to find all pages with desired loid and pageno >= target
  ScanKeyInit(skey[0], Anum_pg_largeobject_loid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(obj_desc.id));
  ScanKeyInit(skey[1], Anum_pg_largeobject_pageno, BTGreaterEqualStrategyNumber, F_INT4GE, Int32GetDatum(pageno));
  sd = systable_beginscan_ordered(lo_heap_r, lo_index_r, obj_desc.snapshot, 2, firstOf(skey));
  // If possible, get the page the truncation point is in. The truncation
  // point may be beyond the end of the LO or in a hole.
  olddata = null;
  if ((oldtuple = systable_getnext_ordered(sd, ForwardScanDirection)) !== null) {
    if (HeapTupleHasNulls(oldtuple)) { // paranoia
      throw elog(21, $c, 806, 'inv_truncate')("null field found in pg_largeobject");
    }
    olddata = FormData_pg_largeobject.of(GETSTRUCT(oldtuple));
  }
  const nulls = newArray(3, false);
  const values = newArray<Datum>(3, 0);
  // If we found the page of the truncation point we need to truncate the
  // data in it.  Otherwise if we're in a hole, we need to create a page to
  // mark the end of data.
  if (olddata !== null && olddata.pageno === pageno) {
    // First, load old data into workbuf
    const datafield = [null] as Arr<Ptr>;
    const pagelen = [0];
    const pfreeit = [false];
    getdatafield(olddata, datafield, pagelen, pfreeit);
    memcpy(workb, VARDATA(datafield[0]), pagelen[0]);
    if (pfreeit[0]) {
      pfree(datafield[0]);
    }
    // Fill any hole
    off = Number(BigInt.asIntN(32, len % 2048n));
    if (off > pagelen[0]) {
      memset(workb.$add(pagelen[0]), 0, off - pagelen[0]);
    }
    // compute length of new page
    SET_VARSIZE(workbuf.hdr, off + VARHDRSZ);
    // Form and insert updated tuple
    fillAs(values, "datum", 0, 24);
    fillAs(nulls, "bool", 0, 3);
    const replace = newArray(3, false);
    fillAs(replace, "bool", 0, 3);
    values[Anum_pg_largeobject_data - 1] = workbuf ?? 0;
    replace[Anum_pg_largeobject_data - 1] = true;
    newtup = heap_modify_tuple(oldtuple, lo_heap_r.rd_att, values, nulls, replace);
    CatalogTupleUpdateWithInfo(lo_heap_r, newtup.t_self, newtup, indstate);
    heap_freetuple(newtup);
  } else {
    // If the first page we found was after the truncation point, we're in
    // a hole that we'll fill, but we need to delete the later page
    // because the loop below won't visit it again.
    if (olddata !== null) {
      CatalogTupleDelete(lo_heap_r, oldtuple.t_self);
    }
    // Write a brand new page.
    //
    // Fill the hole up to the truncation point
    off = Number(BigInt.asIntN(32, len % 2048n));
    if (off > 0) {
      memset(workb, 0, off);
    }
    // compute length of new page
    SET_VARSIZE(workbuf.hdr, off + VARHDRSZ);
    // Form and insert new tuple
    fillAs(values, "datum", 0, 24);
    fillAs(nulls, "bool", 0, 3);
    values[Anum_pg_largeobject_loid - 1] = ObjectIdGetDatum(obj_desc.id);
    values[Anum_pg_largeobject_pageno - 1] = Int32GetDatum(pageno);
    values[Anum_pg_largeobject_data - 1] = workbuf ?? 0;
    newtup = heap_form_tuple(lo_heap_r.rd_att, values, nulls);
    CatalogTupleInsertWithInfo(lo_heap_r, newtup, indstate);
    heap_freetuple(newtup);
  }
  // Delete any pages after the truncation point.  If the initial search
  // didn't find a page, then of course there's nothing more to do.
  if (olddata !== null) {
    while ((oldtuple = systable_getnext_ordered(sd, ForwardScanDirection)) !== null) {
      CatalogTupleDelete(lo_heap_r, oldtuple.t_self);
    }
  }
  systable_endscan_ordered(sd);
  CatalogCloseIndexes(indstate);
  // Advance command counter so that tuple updates will be seen by later
  // large-object operations in this transaction.
  CommandCounterIncrement();
}
