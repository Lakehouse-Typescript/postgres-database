// test_aio.c
//   Helpers to write tests for AIO
//
// This module provides interface functions for C functionality to SQL, to
// make it possible to test AIO related behavior in a targeted way from SQL.
// It'd not generally be safe to export these functions to SQL, but for a test
// that's fine.
//
// Copyright (c) 2020-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_aio/test_aio.c
import { relation_close, relation_open } from '../../backend/access/common/relation.ts';
import { pgaio_ctl, pgaio_enter_batchmode, pgaio_exit_batchmode, pgaio_io_acquire, pgaio_io_get_owner, pgaio_io_get_wref, pgaio_io_release, pgaio_io_set_flag, pgaio_wref_wait } from '../../backend/storage/aio/aio.ts';
import { pgaio_io_register_callbacks, pgaio_io_set_handle_data_32, pgaio_result_report } from '../../backend/storage/aio/aio_callback.ts';
import { pgaio_io_get_target_data } from '../../backend/storage/aio/aio_target.ts';
import { read_stream_begin_relation, read_stream_end, read_stream_next_buffer } from '../../backend/storage/aio/read_stream.ts';
import { DebugPrintBufferRefcount, EvictRelUnpinnedBuffers, EvictUnpinnedBuffer, ExtendBufferedRelBy, FlushOneBuffer, LockBufHdr, PrefetchBuffer, ReadBufferExtended, ReadRecentBuffer, ReleaseBuffer, StartReadBuffers, StartSharedBufferIO, TerminateBufferIO, UnlockReleaseBuffer, WaitReadBuffers, io_combine_limit, zero_damaged_pages } from '../../backend/storage/buffer/bufmgr.ts';
import { FlushLocalBuffer, InvalidateLocalBuffer, StartLocalBufferIO, TerminateLocalBufferIO } from '../../backend/storage/buffer/localbuf.ts';
import { RegisterShmemCallbacks, ShmemRequestStructWithOpts } from '../../backend/storage/ipc/shmem.ts';
import { ConditionVariableBroadcast, ConditionVariableCancelSleep, ConditionVariableInit, ConditionVariablePrepareToSleep, ConditionVariableSleep } from '../../backend/storage/lmgr/condition_variable.ts';
import { ProcGlobal } from '../../backend/storage/lmgr/proc.ts';
import { PageInit, PageSetChecksum, ignore_checksum_failure } from '../../backend/storage/page/bufpage.ts';
import { smgrexists, smgrnblocks, smgrreleaseall, smgrstartreadv } from '../../backend/storage/smgr/smgr.ts';
import { pgstat_prepare_report_checksum_failure } from '../../backend/utils/activity/pgstat_database.ts';
import { WaitEventInjectionPointNew } from '../../backend/utils/activity/wait_event.ts';
import { construct_array_builtin } from '../../backend/utils/adt/arrayfuncs.ts';
import { text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { errcode, errhidecontext, errhidestmt, errmsg, errmsg_internal } from '../../backend/utils/error/elog.ts';
import { pg_detoast_datum, pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { InitMaterializedSRF } from '../../backend/utils/fmgr/funcapi.ts';
import { process_shared_preload_libraries_in_progress } from '../../backend/utils/init/miscinit.ts';
import { InjectionPointAttach, InjectionPointLoad } from '../../backend/utils/misc/injection_point.ts';
import { CurrentResourceOwner } from '../../backend/utils/resowner/resowner.ts';
import { tuplestore_putvalues } from '../../backend/utils/sort/tuplestore.ts';
import { INT4OID } from '../../include/catalog/pg_type_d.ts';
import { MAIN_FORKNUM, MAX_FORKNUM } from '../../include/common/relpath.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { InvalidPid } from '../../include/miscadmin.ts';
import { BLCKSZ } from '../../include/pg_config.ts';
import { PG_IO_ALIGN_SIZE } from '../../include/pg_config_manual.ts';
import { PG_IOV_MAX } from '../../include/port/pg_iovec.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { PGAIO_HCB_LOCAL_BUFFER_READV, PGAIO_HCB_SHARED_BUFFER_READV, PGAIO_HF_REFERENCES_LOCAL } from '../../include/storage/aio.ts';
import { PgAioHandle } from '../../include/storage/aio_internal.ts';
import { PGAIO_RS_ERROR, PGAIO_RS_OK, PgAioResult, PgAioReturn, PgAioWaitRef } from '../../include/storage/aio_types.ts';
import { InvalidBlockNumber } from '../../include/storage/block.ts';
import { InvalidBuffer } from '../../include/storage/buf.ts';
import { BM_DIRTY, BM_IO_ERROR, BM_VALID, BUFFER_IO_READY_FOR_IO } from '../../include/storage/buf_internals.ts';
import { GetBufferDescriptor, GetLocalBufferDescriptor, ResourceOwnerForgetBufferIO, UnlockBufHdrExt } from '../../include/storage/buf_internals.inline.ts';
import { BUFFER_LOCK_EXCLUSIVE, BUFFER_LOCK_UNLOCK, BufferManagerRelation, PrefetchBufferResult, RBM_ZERO_AND_LOCK, RBM_ZERO_ON_ERROR, READ_BUFFERS_IGNORE_CHECKSUM_FAILURES, READ_BUFFERS_ZERO_ON_ERROR, ReadBuffersOperation } from '../../include/storage/bufmgr.ts';
import { BufferGetBlock, BufferGetPage, BufferGetPageSize, BufferIsValid, LockBuffer } from '../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../include/storage/bufpage.ts';
import { PageIsEmpty } from '../../include/storage/bufpage.inline.ts';
import { ConditionVariable } from '../../include/storage/condition_variable.ts';
import { AccessExclusiveLock, AccessShareLock, NoLock } from '../../include/storage/lockdefs.ts';
import { PGPROC } from '../../include/storage/proc.ts';
import { READ_STREAM_FULL } from '../../include/storage/read_stream.ts';
import { RelFileLocator } from '../../include/storage/relfilelocator.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../include/storage/shmem.ts';
import { smgrwrite } from '../../include/storage/smgr.inline.ts';
import { iovec } from '../../include/system.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { ERROR, WARNING } from '../../include/utils/elog.ts';
import { RelationGetSmgr } from '../../include/utils/rel.inline.ts';
import { pg_atomic_read_u64, pg_atomic_unlocked_write_u64 } from '../../runtime/atomics.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, alignDown, allocObjs, allocator, arrAt, asView, bare, charArray, elemAt, globalRef, memcpy, memset, newArray, numbers, or64, padArray, readI32, recast, reserve, reserved, setPlain, sizeof, struct, subArr, typed, viewRef } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetInt32, DatumGetObjectId, DatumGetPointer, DatumGetUInt32, Int32GetDatum, UInt32GetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { palloc_aligned, pfree } from '../../runtime/memory.ts';
import { pg_checksum_page } from '../../runtime/sys.ts';
import type { ReadStream } from '../../backend/storage/aio/read_stream.ts';
import type { ForkNumber } from '../../include/common/relpath.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { PgAioTargetData } from '../../include/storage/aio_types.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { Buffer } from '../../include/storage/buf.ts';
import type { BufferDesc, StartBufferIOResult } from '../../include/storage/buf_internals.ts';
import type { SMgrRelationData } from '../../include/storage/smgr.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** In shared memory */
export class InjIoErrorState extends bare(ConditionVariable) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get enabled_short_read(): boolean { return this.$m.getBool(this.$o + 12); }
  set enabled_short_read(v: boolean) { this.$m.setBool(this.$o + 12, v); }
  get enabled_reopen(): boolean { return this.$m.getBool(this.$o + 13); }
  set enabled_reopen(v: boolean) { this.$m.setBool(this.$o + 13, v); }
  get enabled_completion_wait(): boolean { return this.$m.getBool(this.$o + 14); }
  set enabled_completion_wait(v: boolean) { this.$m.setBool(this.$o + 14, v); }
  get completion_wait_relfilenode(): Oid { return this.$m.getU32(this.$o + 16); }
  set completion_wait_relfilenode(v: Oid) { this.$m.setU32(this.$o + 16, v); }
  get completion_wait_blockno(): BlockNumber { return this.$m.getU32(this.$o + 20); }
  set completion_wait_blockno(v: BlockNumber) { this.$m.setU32(this.$o + 20, v); }
  get completion_wait_pid(): number { return this.$m.getI32(this.$o + 24); }
  set completion_wait_pid(v: number) { this.$m.setI32(this.$o + 24, v); }
  get completion_wait_event(): number { return this.$m.getU32(this.$o + 28); }
  set completion_wait_event(v: number) { this.$m.setU32(this.$o + 28, v); }
  get short_read_result_set(): boolean { return this.$m.getBool(this.$o + 32); }
  set short_read_result_set(v: boolean) { this.$m.setBool(this.$o + 32, v); }
  get short_read_relfilenode(): Oid { return this.$m.getU32(this.$o + 36); }
  set short_read_relfilenode(v: Oid) { this.$m.setU32(this.$o + 36, v); }
  get short_read_pid(): number { return this.$m.getI32(this.$o + 40); }
  set short_read_pid(v: number) { this.$m.setI32(this.$o + 40, v); }
  get short_read_result(): number { return this.$m.getI32(this.$o + 44); }
  set short_read_result(v: number) { this.$m.setI32(this.$o + 44, v); }
  static of(p: any): InjIoErrorState { return p === null || p.constructor === InjIoErrorState ? p : p.$m !== undefined ? new InjIoErrorState(p.$m, p.$o) : asView(InjIoErrorState, p); }
  static at(p: Ptr, i: number): InjIoErrorState { return new InjIoErrorState(p.$m, p.$o + i * 48); }
  static from(p: Ptr, n: number): InjIoErrorState { return new InjIoErrorState(p.$m, p.$o + n); }
  static alloc(n: number = 48): InjIoErrorState { const o = reserve(n); return new InjIoErrorState(reserved, o); }
  static palloc(n: number = 48): InjIoErrorState { const o = allocator.take(allocator.current(), n); return new InjIoErrorState(reserved, o); }
  static $size = 48;
}

export class BlocksReadStreamData extends Struct {
  nblocks: number = 0;
  curblock: number = 0;
  blocks: Arr<number> = null;
  $copy(s: any): void { this.nblocks = s.nblocks; this.curblock = s.curblock; this.blocks = s.blocks; }
  $clear(): void { this.nblocks = 0; this.curblock = 0; this.blocks = null; }
  static at(p: BlocksReadStreamData, i: number): BlocksReadStreamData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["nblocks", 0, "i32", 0], ["curblock", 4, "i32", 0], ["blocks", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'test_aio.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// In shared memory
export let inj_io_error_state: InjIoErrorState = null;
export function set_inj_io_error_state(v: InjIoErrorState): InjIoErrorState { return (inj_io_error_state = v); }

// Shared memory init callbacks
export const inj_io_shmem_callbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: test_aio_shmem_request, init_fn: test_aio_shmem_init, attach_fn: test_aio_shmem_attach });

export let last_handle: PgAioHandle = null;
export function set_last_handle(v: PgAioHandle): PgAioHandle { return (last_handle = v); }

export function test_aio_shmem_request(arg: any): void {
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("test_aio injection points"), size: sizeof(InjIoErrorState), ptr: viewRef(globalRef(() => inj_io_error_state, (v) => { inj_io_error_state = v; }, "ptr"), InjIoErrorState) }));
}

export function test_aio_shmem_init(arg: any): void {
  // First time through, initialize
  inj_io_error_state.enabled_short_read = false;
  inj_io_error_state.enabled_reopen = false;
  inj_io_error_state.enabled_completion_wait = false;
  ConditionVariableInit(inj_io_error_state);
  inj_io_error_state.completion_wait_event = WaitEventInjectionPointNew($("completion_wait"));
  InjectionPointAttach($("aio-process-completion-before-shared"), $("test_aio"), $("inj_io_completion_hook"), null, 0);
  InjectionPointLoad($("aio-process-completion-before-shared"));
  InjectionPointAttach($("aio-worker-after-reopen"), $("test_aio"), $("inj_io_reopen"), null, 0);
  InjectionPointLoad($("aio-worker-after-reopen"));
}

export function test_aio_shmem_attach(arg: any): void {
  // Pre-load the injection points now, so we can call them in a critical
  // section.
  InjectionPointLoad($("aio-process-completion-before-shared"));
  InjectionPointLoad($("aio-worker-after-reopen"));
  elog(15, $c, 140, 'test_aio_shmem_attach')?.("injection point loaded");
}

export function _PG_init(): void {
  if (!process_shared_preload_libraries_in_progress) {
    return;
  }
  RegisterShmemCallbacks(inj_io_shmem_callbacks);
}

let pg_finfo_errno_from_string$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_errno_from_string(): Pg_finfo_record {
  return pg_finfo_errno_from_string$my_finfo;
}

export function errno_from_string(fcinfo: FunctionCallInfoBaseData): Datum {
  const sym: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  if (strcmp(sym, $("EIO")) === 0) {
    return Int32GetDatum(5);
  } else if (strcmp(sym, $("EAGAIN")) === 0) {
    return Int32GetDatum(11);
  } else if (strcmp(sym, $("EINTR")) === 0) {
    return Int32GetDatum(4);
  } else if (strcmp(sym, $("ENOSPC")) === 0) {
    return Int32GetDatum(28);
  } else if (strcmp(sym, $("EROFS")) === 0) {
    return Int32GetDatum(30);
  }
  throw ereport(21, $c, 171, 'errno_from_string')(errcode(50856066), errmsg_internal("%s is not a supported errno value", sym));
  return Int32GetDatum(0);
}

let pg_finfo_grow_rel$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_grow_rel(): Pg_finfo_record {
  return pg_finfo_grow_rel$my_finfo;
}

export function grow_rel(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let nblocks: number = DatumGetUInt32(fcinfo.args[1].value);
  let rel: RelationData = null;
  rel = relation_open(relid, AccessExclusiveLock);
  const victim_buffers = numbers(Int32Array, 64);
  while (nblocks > 0) {
    const extend_by_pages = [0];
    extend_by_pages[0] = nblocks < 64 ? nblocks : 64;
    ExtendBufferedRelBy(struct(BufferManagerRelation, { rel: rel }), MAIN_FORKNUM, null, 0, extend_by_pages[0], victim_buffers, extend_by_pages);
    nblocks = (nblocks - extend_by_pages[0]) >>> 0;
    for (let i: number = 0; i < extend_by_pages[0]; i++) {
      ReleaseBuffer(victim_buffers[i]);
    }
  }
  relation_close(rel, NoLock);
  return 0;
}

let pg_finfo_modify_rel_block$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_modify_rel_block(): Pg_finfo_record {
  return pg_finfo_modify_rel_block$my_finfo;
}

export function modify_rel_block(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const blkno: BlockNumber = DatumGetUInt32(fcinfo.args[1].value);
  const zero: boolean = DatumGetBool(fcinfo.args[2].value);
  const corrupt_header: boolean = DatumGetBool(fcinfo.args[3].value);
  const corrupt_checksum: boolean = DatumGetBool(fcinfo.args[4].value);
  const page: Ptr = palloc_aligned(BLCKSZ, PG_IO_ALIGN_SIZE, 0);
  const flushed = [false];
  let rel: RelationData = null;
  let buf: Buffer = 0;
  let ph: PageHeaderData = null;
  rel = relation_open(relid, AccessExclusiveLock);
  buf = ReadBufferExtended(rel, MAIN_FORKNUM, blkno, RBM_ZERO_ON_ERROR, null);
  LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
  // copy the page to local memory, seems nicer than to directly modify in
  // the buffer pool.
  memcpy(page, BufferGetPage(buf), BLCKSZ);
  UnlockReleaseBuffer(buf);
  // Don't want to have a buffer in-memory that's marked valid where the
  // on-disk contents are invalid. Particularly not if the in-memory buffer
  // could be dirty...
  //
  // While we hold an AEL on the relation nobody else should be able to read
  // the buffer in.
  //
  // NB: This is probably racy, better don't copy this to non-test code.
  if (buf < 0) {
    InvalidateLocalBuffer(GetLocalBufferDescriptor(-buf - 1 >>> 0), true);
  } else {
    EvictUnpinnedBuffer(buf, flushed);
  }
  // Now modify the page as asked for by the caller.
  if (zero) {
    memset(page, 0, BufferGetPageSize(buf));
  }
  if (PageIsEmpty(page) && (corrupt_header || corrupt_checksum)) {
    PageInit(page, BufferGetPageSize(buf), 0);
  }
  ph = PageHeaderData.of(page);
  if (corrupt_header) {
    ph.pd_special = BLCKSZ + 1;
  }
  if (corrupt_checksum) {
    let successfully_corrupted: boolean = false;
    // Any single modification of the checksum could just end up being
    // valid again, due to e.g. corrupt_header changing the data in a way
    // that'd result in the "corrupted" checksum, or the checksum already
    // being invalid. Retry in that, unlikely, case.
    for (let i: number = 0; i < 100; i++) {
      let verify_checksum: number = 0;
      let old_checksum: number = 0;
      old_checksum = ph.pd_checksum;
      ph.pd_checksum = old_checksum + 1 & 0xffff;
      elog(15, $c, 293, 'modify_rel_block')?.("corrupting checksum of blk %u from %u to %u", blkno, old_checksum, ph.pd_checksum);
      verify_checksum = pg_checksum_page(page, blkno);
      if (verify_checksum !== ph.pd_checksum) {
        successfully_corrupted = true;
        break;
      }
    }
    if (!successfully_corrupted) {
      throw elog(21, $c, 305, 'modify_rel_block')("could not corrupt checksum, what's going on?");
    }
  } else {
    PageSetChecksum(page, blkno);
  }
  smgrwrite(RelationGetSmgr(rel), MAIN_FORKNUM, blkno, page, true);
  relation_close(rel, NoLock);
  return 0;
}

/**
 * Ensures a buffer for rel & blkno is in shared buffers, without actually
 * caring about the buffer contents. Used to set up test scenarios.
 */
export function create_toy_buffer(rel: RelationData, blkno: BlockNumber): Buffer {
  let buf: Buffer = 0;
  let buf_hdr: BufferDesc = null;
  let buf_state: bigint = 0n;
  let was_pinned: boolean = false;
  let unset_bits: bigint = 0n;
  // place buffer in shared buffers without erroring out
  buf = ReadBufferExtended(rel, MAIN_FORKNUM, blkno, RBM_ZERO_AND_LOCK, null);
  LockBuffer(buf, BUFFER_LOCK_UNLOCK);
  if (rel.rd_rel.relpersistence === 116 /* 't' */) {
    buf_hdr = GetLocalBufferDescriptor(-buf - 1 >>> 0);
    buf_state = pg_atomic_read_u64(buf_hdr.state);
  } else {
    buf_hdr = GetBufferDescriptor(buf - 1 >>> 0);
    buf_state = LockBufHdr(buf_hdr);
  }
  // We should be the only backend accessing this buffer. This is just a
  // small bit of belt-and-suspenders defense, none of this code should ever
  // run in a cluster with real data.
  if (Number(BigInt.asUintN(32, buf_state & 262143n)) > 1) {
    was_pinned = true;
  } else {
    unset_bits = unset_bits | 25165824n;
  }
  if (rel.rd_rel.relpersistence === 116 /* 't' */) {
    buf_state = buf_state & BigInt.asUintN(64, ~unset_bits);
    pg_atomic_unlocked_write_u64(buf_hdr.state, buf_state);
  } else {
    UnlockBufHdrExt(buf_hdr, buf_state, 0n, unset_bits, 0);
  }
  if (was_pinned) {
    throw elog(21, $c, 369, 'create_toy_buffer')("toy buffer %d was already pinned", buf);
  }
  return buf;
}

/**
 * A "low level" read. This does similar things to what
 * StartReadBuffers()/WaitReadBuffers() do, but provides more control (and
 * less sanity).
 */
let pg_finfo_read_rel_block_ll$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_read_rel_block_ll(): Pg_finfo_record {
  return pg_finfo_read_rel_block_ll$my_finfo;
}

export function read_rel_block_ll(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const blkno: BlockNumber = DatumGetUInt32(fcinfo.args[1].value);
  const nblocks: number = DatumGetInt32(fcinfo.args[2].value);
  const wait_complete: boolean = DatumGetBool(fcinfo.args[3].value);
  const batchmode_enter: boolean = DatumGetBool(fcinfo.args[4].value);
  const call_smgrreleaseall: boolean = DatumGetBool(fcinfo.args[5].value);
  const batchmode_exit: boolean = DatumGetBool(fcinfo.args[6].value);
  const zero_on_error: boolean = DatumGetBool(fcinfo.args[7].value);
  let rel: RelationData = null;
  let srb_flags: number = 0;
  let ioh: PgAioHandle = null;
  let smgr: SMgrRelationData = null;
  if (nblocks <= 0 || nblocks > PG_IOV_MAX) {
    throw elog(21, $c, 403, 'read_rel_block_ll')("nblocks is out of range");
  }
  rel = relation_open(relid, AccessShareLock);
  const pages: Arr<Ptr> = newArray(128, null);
  const buf_hdrs: Arr<BufferDesc> = newArray(128, null);
  const bufs = numbers(Int32Array, 128);
  for (let i: number = 0; i < nblocks; i++) {
    bufs[i] = create_toy_buffer(rel, (blkno + (i >>> 0)) >>> 0);
    pages[i] = BufferGetBlock(bufs[i]);
    buf_hdrs[i] = bufs[i] < 0 ? GetLocalBufferDescriptor(-bufs[i] - 1 >>> 0) : GetBufferDescriptor(bufs[i] - 1 >>> 0);
  }
  smgr = RelationGetSmgr(rel);
  pgstat_prepare_report_checksum_failure(smgr.smgr_rlocator.dbOid);
  const ior = new PgAioReturn();
  ioh = pgaio_io_acquire(CurrentResourceOwner, ior);
  const iow = PgAioWaitRef.alloc();
  pgaio_io_get_wref(ioh, iow);
  if (rel.rd_rel.relpersistence === 116 /* 't' */) {
    for (let i: number = 0; i < nblocks; i++) {
      StartLocalBufferIO(buf_hdrs[i], true, true, null);
    }
    pgaio_io_set_flag(ioh, PGAIO_HF_REFERENCES_LOCAL);
  } else {
    for (let i: number = 0; i < nblocks; i++) {
      StartSharedBufferIO(buf_hdrs[i], true, true, null);
    }
  }
  pgaio_io_set_handle_data_32(ioh, recast(bufs, "u32"), nblocks & 0xff);
  if (+zero_on_error | +zero_damaged_pages) {
    srb_flags |= READ_BUFFERS_ZERO_ON_ERROR;
  }
  if (ignore_checksum_failure) {
    srb_flags |= READ_BUFFERS_IGNORE_CHECKSUM_FAILURES;
  }
  pgaio_io_register_callbacks(ioh, (rel.rd_rel.relpersistence === 116 /* 't' */ ? PGAIO_HCB_LOCAL_BUFFER_READV : PGAIO_HCB_SHARED_BUFFER_READV) >>> 0, srb_flags);
  if (batchmode_enter) {
    pgaio_enter_batchmode();
  }
  smgrstartreadv(ioh, smgr, MAIN_FORKNUM, blkno, pages, nblocks >>> 0);
  if (call_smgrreleaseall) {
    smgrreleaseall();
  }
  if (batchmode_exit) {
    pgaio_exit_batchmode();
  }
  for (let i: number = 0; i < nblocks; i++) {
    ReleaseBuffer(bufs[i]);
  }
  if (wait_complete) {
    pgaio_wref_wait(iow);
    if ((ior.result.status | 0) !== PGAIO_RS_OK) {
      pgaio_result_report(setPlain(PgAioResult.alloc(), ior.result, 8), ior.target_data, (ior.result.status | 0) === PGAIO_RS_ERROR ? ERROR : WARNING);
    }
  }
  relation_close(rel, NoLock);
  return 0;
}

/** helper for invalidate_rel_block() and evict_rel() */
export function invalidate_one_block(rel: RelationData, forknum: ForkNumber, blkno: BlockNumber): void {
  let buf: Buffer = 0;
  let pr = new PrefetchBufferResult();
  // This is a gross hack, but there's no other API exposed that allows to
  // get a buffer ID without actually reading the block in.
  pr.$set(PrefetchBuffer(rel, forknum, blkno));
  buf = pr.recent_buffer;
  if (BufferIsValid(buf)) {
    // if the buffer contents aren't valid, this'll return false
    if (ReadRecentBuffer(setPlain(RelFileLocator.alloc(), rel.rd_locator, 12), forknum, blkno, buf)) {
      const buf_hdr: BufferDesc = buf < 0 ? GetLocalBufferDescriptor(-buf - 1 >>> 0) : GetBufferDescriptor(buf - 1 >>> 0);
      const flushed = [false];
      LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
      if (pg_atomic_read_u64(buf_hdr.state) & 8388608n) {
        if (buf < 0) {
          FlushLocalBuffer(buf_hdr, null);
        } else {
          FlushOneBuffer(buf);
        }
      }
      UnlockReleaseBuffer(buf);
      if (buf < 0) {
        InvalidateLocalBuffer(GetLocalBufferDescriptor(-buf - 1 >>> 0), true);
      } else if (!EvictUnpinnedBuffer(buf, flushed)) {
        throw elog(21, $c, 517, 'invalidate_one_block')("couldn't evict");
      }
    }
  }
}

let pg_finfo_invalidate_rel_block$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_invalidate_rel_block(): Pg_finfo_record {
  return pg_finfo_invalidate_rel_block$my_finfo;
}

export function invalidate_rel_block(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const blkno: BlockNumber = DatumGetUInt32(fcinfo.args[1].value);
  let rel: RelationData = null;
  rel = relation_open(relid, AccessExclusiveLock);
  invalidate_one_block(rel, MAIN_FORKNUM, blkno);
  relation_close(rel, AccessExclusiveLock);
  return 0;
}

let pg_finfo_evict_rel$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_evict_rel(): Pg_finfo_record {
  return pg_finfo_evict_rel$my_finfo;
}

export function evict_rel(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let rel: RelationData = null;
  rel = relation_open(relid, AccessExclusiveLock);
  // EvictRelUnpinnedBuffers() doesn't support temp tables, so for temp
  // tables we have to do it the expensive way and evict every possible
  // buffer.
  if (rel.rd_rel.relpersistence === 116 /* 't' */) {
    const smgr: SMgrRelationData = RelationGetSmgr(rel);
    for (let forknum: number = MAIN_FORKNUM; forknum <= MAX_FORKNUM; forknum++) {
      let nblocks: BlockNumber = 0;
      if (!smgrexists(smgr, forknum >>> 0)) {
        continue;
      }
      nblocks = smgrnblocks(smgr, forknum >>> 0);
      for (let blkno: number = 0; blkno >>> 0 < nblocks; blkno++) {
        invalidate_one_block(rel, forknum >>> 0, blkno >>> 0);
      }
    }
  } else {
    const buffers_evicted = [0];
    const buffers_flushed = [0];
    const buffers_skipped = [0];
    EvictRelUnpinnedBuffers(rel, buffers_evicted, buffers_flushed, buffers_skipped);
  }
  relation_close(rel, AccessExclusiveLock);
  return 0;
}

let pg_finfo_buffer_create_toy$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_buffer_create_toy(): Pg_finfo_record {
  return pg_finfo_buffer_create_toy$my_finfo;
}

export function buffer_create_toy(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const blkno: BlockNumber = DatumGetUInt32(fcinfo.args[1].value);
  let rel: RelationData = null;
  let buf: Buffer = 0;
  rel = relation_open(relid, AccessExclusiveLock);
  buf = create_toy_buffer(rel, blkno);
  ReleaseBuffer(buf);
  relation_close(rel, NoLock);
  return Int32GetDatum(buf);
}

let pg_finfo_buffer_call_start_io$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_buffer_call_start_io(): Pg_finfo_record {
  return pg_finfo_buffer_call_start_io$my_finfo;
}

export function buffer_call_start_io(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: Buffer = DatumGetInt32(fcinfo.args[0].value);
  const for_input: boolean = DatumGetBool(fcinfo.args[1].value);
  const wait: boolean = DatumGetBool(fcinfo.args[2].value);
  let result: StartBufferIOResult = 0;
  let can_start: boolean = false;
  if (buf < 0) {
    result = StartLocalBufferIO(GetLocalBufferDescriptor(-buf - 1 >>> 0), for_input, wait, null);
  } else {
    result = StartSharedBufferIO(GetBufferDescriptor(buf - 1 >>> 0), for_input, wait, null);
  }
  can_start = result === BUFFER_IO_READY_FOR_IO;
  // For tests we don't want the resowner release preventing us from
  // orchestrating odd scenarios.
  if (can_start && !(buf < 0)) {
    ResourceOwnerForgetBufferIO(CurrentResourceOwner, buf);
  }
  ereport(15, $c, 635, 'buffer_call_start_io')?.(errmsg("buffer %d after StartBufferIO: %s", buf, DebugPrintBufferRefcount(buf)), errhidestmt(true), errhidecontext(true));
  return BoolGetDatum(can_start);
}

let pg_finfo_buffer_call_terminate_io$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_buffer_call_terminate_io(): Pg_finfo_record {
  return pg_finfo_buffer_call_terminate_io$my_finfo;
}

export function buffer_call_terminate_io(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: Buffer = DatumGetInt32(fcinfo.args[0].value);
  const for_input: boolean = DatumGetBool(fcinfo.args[1].value);
  const succeed: boolean = DatumGetBool(fcinfo.args[2].value);
  const io_error: boolean = DatumGetBool(fcinfo.args[3].value);
  const release_aio: boolean = DatumGetBool(fcinfo.args[4].value);
  let clear_dirty: boolean = false;
  let set_flag_bits: bigint = 0n;
  if (io_error) {
    set_flag_bits = set_flag_bits | 134217728n;
  }
  if (for_input) {
    clear_dirty = false;
    if (succeed) {
      set_flag_bits = set_flag_bits | 16777216n;
    }
  } else {
    if (succeed) {
      clear_dirty = true;
    }
  }
  ereport(15, $c, 671, 'buffer_call_terminate_io')?.(errmsg("buffer %d before Terminate[Local]BufferIO: %s", buf, DebugPrintBufferRefcount(buf)), errhidestmt(true), errhidecontext(true));
  if (buf < 0) {
    TerminateLocalBufferIO(GetLocalBufferDescriptor(-buf - 1 >>> 0), clear_dirty, set_flag_bits, release_aio);
  } else {
    TerminateBufferIO(GetBufferDescriptor(buf - 1 >>> 0), clear_dirty, set_flag_bits, false, release_aio);
  }
  ereport(15, $c, 683, 'buffer_call_terminate_io')?.(errmsg("buffer %d after Terminate[Local]BufferIO: %s", buf, DebugPrintBufferRefcount(buf)), errhidestmt(true), errhidecontext(true));
  return 0;
}

let pg_finfo_read_buffers$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_read_buffers(): Pg_finfo_record {
  return pg_finfo_read_buffers$my_finfo;
}

/** Infrastructure to test StartReadBuffers() */
export function read_buffers(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const startblock: BlockNumber = DatumGetUInt32(fcinfo.args[1].value);
  const nblocks: number = DatumGetInt32(fcinfo.args[2].value);
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let rel: RelationData = null;
  let smgr: SMgrRelationData = null;
  let nblocks_done: number = 0;
  let nblocks_disp: number = 0;
  let nios: number = 0;
  let operations: ReadBuffersOperation = null;
  let buffers: Arr<Buffer> = null;
  let buffers_datum: Arr<Datum> = null;
  let io_reqds: Arr<boolean> = null;
  let nblocks_per_io: Arr<number> = null;
  InitMaterializedSRF(fcinfo, 0);
  // at worst each block gets its own IO
  operations = allocObjs(ReadBuffersOperation, nblocks);
  buffers = numbers(Int32Array, nblocks);
  buffers_datum = newArray<Datum>(nblocks, 0);
  io_reqds = newArray(nblocks, false);
  nblocks_per_io = numbers(Int32Array, nblocks);
  rel = relation_open(relid, AccessShareLock);
  smgr = RelationGetSmgr(rel);
  // Do StartReadBuffers() until IO for all the required blocks has been
  // started (if required).
  while (nblocks_done < nblocks) {
    const operation: ReadBuffersOperation = ReadBuffersOperation.at(operations, nios);
    const nblocks_this_io = [nblocks - nblocks_done < io_combine_limit ? nblocks - nblocks_done : io_combine_limit];
    operation.rel = rel;
    operation.smgr = smgr;
    operation.persistence = rel.rd_rel.relpersistence;
    operation.strategy = null;
    operation.forknum = MAIN_FORKNUM;
    io_reqds[nios] = StartReadBuffers(operation, subArr(buffers, nblocks_done), (startblock + (nblocks_done >>> 0)) >>> 0, nblocks_this_io, 0);
    nblocks_per_io[nios] = nblocks_this_io[0];
    nios++;
    nblocks_done += nblocks_this_io[0];
  }
  // Now wait for all operations that required IO. This is done at the end,
  // as otherwise waiting for IO in progress in other backends could
  // influence the result for subsequent buffers / blocks.
  for (let nio: number = 0; nio < nios; nio++) {
    const operation: ReadBuffersOperation = ReadBuffersOperation.at(operations, nio);
    if (io_reqds[nio]) {
      WaitReadBuffers(operation);
    }
  }
  // Convert what has been done into SQL SRF return value.
  for (let nio: number = 0; nio < nios; nio++) {
    const operation: ReadBuffersOperation = ReadBuffersOperation.at(operations, nio);
    const nblocks_this_io: number = nblocks_per_io[nio];
    let buffers_arr: ArrayType = null;
    // convert buffer array to datum array
    for (let i: number = 0; i < nblocks_this_io; i++) {
      const buf: Buffer = buffers[nblocks_disp + i];
      buffers_datum[nblocks_disp + i] = Int32GetDatum(buf);
    }
    buffers_arr = construct_array_builtin(subArr(buffers_datum, nblocks_disp), nblocks_this_io, INT4OID);
    const values = padArray(newArray<Datum>(6, 0), [0]);
    // blockoff
    values[0] = Int32GetDatum(nblocks_disp);
    const nulls = padArray(newArray(6, false), [false]);
    nulls[0] = false;
    // blocknum
    values[1] = UInt32GetDatum((startblock + (nblocks_disp >>> 0)) >>> 0);
    nulls[1] = false;
    // io_reqd
    values[2] = BoolGetDatum(io_reqds[nio]);
    nulls[2] = false;
    // foreign IO - only valid when IO was required
    values[3] = BoolGetDatum(io_reqds[nio] ? operation.foreign_io : false);
    nulls[3] = false;
    // nblocks
    values[4] = Int32GetDatum(nblocks_this_io);
    nulls[4] = false;
    // array of buffers
    values[5] = buffers_arr ?? 0;
    nulls[5] = false;
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
    nblocks_disp += nblocks_this_io;
  }
  // release pins on all the buffers
  for (let i: number = 0; i < nblocks_done; i++) {
    ReleaseBuffer(buffers[i]);
  }
  // Free explicitly, to have a chance to detect potential issues with too
  // long lived references to the operation.
  pfree(operations);
  pfree(typed(buffers, "i32"));
  pfree(buffers_datum);
  pfree(typed(io_reqds, "bool"));
  pfree(typed(nblocks_per_io, "i32"));
  relation_close(rel, NoLock);
  return 0;
}

export function read_stream_for_blocks_cb(stream: ReadStream, callback_private_data: any, per_buffer_data: any): BlockNumber {
  const stream_data: BlocksReadStreamData = callback_private_data;
  if (stream_data.curblock >= stream_data.nblocks) {
    return InvalidBlockNumber;
  }
  return stream_data.blocks[stream_data.curblock++];
}

let pg_finfo_read_stream_for_blocks$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_read_stream_for_blocks(): Pg_finfo_record {
  return pg_finfo_read_stream_for_blocks$my_finfo;
}

export function read_stream_for_blocks(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const blocksarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let rel: RelationData = null;
  let stream: ReadStream = null;
  InitMaterializedSRF(fcinfo, 0);
  // We expect the input to be an N-element int4 array; verify that. We
  // don't need to use deconstruct_array() since the array data is just
  // going to look like a C array of N int4 values.
  if (blocksarray.ndim !== 1 || blocksarray.dataoffset !== 0 || blocksarray.elemtype !== INT4OID) {
    throw elog(21, $c, 873, 'read_stream_for_blocks')("expected 1 dimensional int4 array");
  }
  const stream_data = new BlocksReadStreamData();
  stream_data.curblock = 0;
  stream_data.nblocks = readI32(blocksarray.$add(ArrayType.$size));
  stream_data.blocks = arrAt(blocksarray.$add(blocksarray.dataoffset !== 0 ? blocksarray.dataoffset : alignDown(ArrayType.$size + 8 * blocksarray.ndim + 7, 8)), "u32");
  rel = relation_open(relid, AccessShareLock);
  stream = read_stream_begin_relation(READ_STREAM_FULL, null, rel, MAIN_FORKNUM, read_stream_for_blocks_cb, stream_data, 0);
  for (let i: number = 0; i < stream_data.nblocks; i++) {
    const buf: Buffer = read_stream_next_buffer(stream, null);
    if (!BufferIsValid(buf)) {
      throw elog(21, $c, 896, 'read_stream_for_blocks')("read_stream_next_buffer() call %d is unexpectedly invalid", i);
    }
    const values = padArray(newArray<Datum>(3, 0), [0]);
    values[0] = Int32GetDatum(i);
    values[1] = UInt32GetDatum(stream_data.blocks[i]);
    values[2] = UInt32GetDatum(buf >>> 0);
    const nulls = padArray(newArray(3, false), [false]);
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
    ReleaseBuffer(buf);
  }
  if (read_stream_next_buffer(stream, null) !== InvalidBuffer) {
    throw elog(21, $c, 908, 'read_stream_for_blocks')("read_stream_next_buffer() call %d is unexpectedly valid", stream_data.nblocks);
  }
  read_stream_end(stream);
  relation_close(rel, NoLock);
  return 0;
}

let pg_finfo_handle_get$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_handle_get(): Pg_finfo_record {
  return pg_finfo_handle_get$my_finfo;
}

export function handle_get(fcinfo: FunctionCallInfoBaseData): Datum {
  last_handle = pgaio_io_acquire(CurrentResourceOwner, null);
  return 0;
}

let pg_finfo_handle_release_last$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_handle_release_last(): Pg_finfo_record {
  return pg_finfo_handle_release_last$my_finfo;
}

export function handle_release_last(fcinfo: FunctionCallInfoBaseData): Datum {
  if (last_handle === null) {
    throw elog(21, $c, 933, 'handle_release_last')("no handle");
  }
  pgaio_io_release(last_handle);
  return 0;
}

let pg_finfo_handle_get_and_error$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_handle_get_and_error(): Pg_finfo_record {
  return pg_finfo_handle_get_and_error$my_finfo;
}

export function handle_get_and_error(fcinfo: FunctionCallInfoBaseData): Datum {
  pgaio_io_acquire(CurrentResourceOwner, null);
  throw elog(21, $c, 946, 'handle_get_and_error')("as you command");
  return 0;
}

let pg_finfo_handle_get_twice$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_handle_get_twice(): Pg_finfo_record {
  return pg_finfo_handle_get_twice$my_finfo;
}

export function handle_get_twice(fcinfo: FunctionCallInfoBaseData): Datum {
  pgaio_io_acquire(CurrentResourceOwner, null);
  pgaio_io_acquire(CurrentResourceOwner, null);
  return 0;
}

let pg_finfo_handle_get_release$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_handle_get_release(): Pg_finfo_record {
  return pg_finfo_handle_get_release$my_finfo;
}

export function handle_get_release(fcinfo: FunctionCallInfoBaseData): Datum {
  let handle: PgAioHandle = null;
  handle = pgaio_io_acquire(CurrentResourceOwner, null);
  pgaio_io_release(handle);
  return 0;
}

let pg_finfo_batch_start$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_batch_start(): Pg_finfo_record {
  return pg_finfo_batch_start$my_finfo;
}

export function batch_start(fcinfo: FunctionCallInfoBaseData): Datum {
  pgaio_enter_batchmode();
  return 0;
}

let pg_finfo_batch_end$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_batch_end(): Pg_finfo_record {
  return pg_finfo_batch_end$my_finfo;
}

export function batch_end(fcinfo: FunctionCallInfoBaseData): Datum {
  pgaio_exit_batchmode();
  return 0;
}

export function inj_io_short_read_matches(ioh: PgAioHandle): boolean {
  let io_proc: PGPROC = null;
  let io_pid: number = 0;
  let inj_pid: number = 0;
  let td: PgAioTargetData = null;
  if (!inj_io_error_state.enabled_short_read) {
    return false;
  }
  if (!inj_io_error_state.short_read_result_set) {
    return false;
  }
  io_proc = PGPROC.at(ProcGlobal.allProcs, pgaio_io_get_owner(ioh));
  io_pid = io_proc.pid;
  inj_pid = inj_io_error_state.short_read_pid;
  if (inj_pid !== InvalidPid && inj_pid !== io_pid) {
    return false;
  }
  td = pgaio_io_get_target_data(ioh);
  if (inj_io_error_state.short_read_relfilenode !== InvalidOid && td.$m.getU32(td.$o + 8 /* smgr.rlocator.relNumber */) !== inj_io_error_state.short_read_relfilenode) {
    return false;
  }
  // Only shorten reads that are actually longer than the target size,
  // otherwise we can trigger over-reads.
  if (inj_io_error_state.short_read_result >= ioh.result) {
    return false;
  }
  return true;
}

export function inj_io_completion_wait_matches(ioh: PgAioHandle): boolean {
  let io_proc: PGPROC = null;
  let io_pid: number = 0;
  let td: PgAioTargetData = null;
  let inj_pid: number = 0;
  let io_blockno: BlockNumber = 0;
  let inj_blockno: BlockNumber = 0;
  let inj_relfilenode: Oid = 0;
  if (!inj_io_error_state.enabled_completion_wait) {
    return false;
  }
  io_proc = PGPROC.at(ProcGlobal.allProcs, pgaio_io_get_owner(ioh));
  io_pid = io_proc.pid;
  inj_pid = inj_io_error_state.completion_wait_pid;
  if (inj_pid !== InvalidPid && inj_pid !== io_pid) {
    return false;
  }
  td = pgaio_io_get_target_data(ioh);
  inj_relfilenode = inj_io_error_state.completion_wait_relfilenode;
  if (inj_relfilenode !== InvalidOid && td.$m.getU32(td.$o + 8 /* smgr.rlocator.relNumber */) !== inj_relfilenode) {
    return false;
  }
  inj_blockno = inj_io_error_state.completion_wait_blockno;
  io_blockno = td.$m.getU32(td.$o + 12 /* smgr.blockNum */);
  if (inj_blockno !== InvalidBlockNumber && !(inj_blockno >= io_blockno && inj_blockno < (io_blockno + td.$m.getU32(td.$o + 16 /* smgr.nblocks */)) >>> 0)) {
    return false;
  }
  return true;
}

export function inj_io_completion_wait_hook(name: Ptr, private_data: any, arg: any): void {
  const ioh: PgAioHandle = PgAioHandle.of(arg);
  if (!inj_io_completion_wait_matches(ioh)) {
    return;
  }
  ConditionVariablePrepareToSleep(inj_io_error_state);
  while (true) {
    if (!inj_io_completion_wait_matches(ioh)) {
      break;
    }
    ConditionVariableSleep(inj_io_error_state, inj_io_error_state.completion_wait_event);
  }
  ConditionVariableCancelSleep();
}

export function inj_io_short_read_hook(name: Ptr, private_data: any, arg: any): void {
  const ioh: PgAioHandle = PgAioHandle.of(arg);
  ereport(15, $c, 1097, 'inj_io_short_read_hook')?.(errmsg("short read injection point called, is enabled: %d", inj_io_error_state.enabled_short_read), errhidestmt(true), errhidecontext(true));
  if (inj_io_short_read_matches(ioh)) {
    const iov: iovec = iovec.at(pgaio_ctl.iovecs, ioh.iovec_off);
    const old_result: number = ioh.result;
    const new_result: number = inj_io_error_state.short_read_result;
    let processed: number = 0;
    ereport(15, $c, 1109, 'inj_io_short_read_hook')?.(errmsg("short read inject point, changing result from %d to %d", old_result, new_result), errhidestmt(true), errhidecontext(true));
    // The underlying IO actually completed OK, and thus the "invalid"
    // portion of the IOV actually contains valid data. That can hide a
    // lot of problems, e.g. if we were to wrongly mark a buffer, that
    // wasn't read according to the shortened-read, IO as valid, the
    // contents would look valid and we might miss a bug.
    //
    // To avoid that, iterate through the IOV and zero out the "failed"
    // portion of the IO.
    for (let i: number = 0; i < ioh.$m.getU16(ioh.$o + 108 /* op_data.read.iov_length */); i++) {
      if (processed + iovec.at(iov, i).iov_len <= new_result) {
        processed = processed + iovec.at(iov, i).iov_len | 0;
      } else if (processed <= new_result) {
        const ok_part: number = new_result - processed >>> 0;
        memset(iovec.at(iov, i).iov_base.$add(ok_part), 0, iovec.at(iov, i).iov_len - ok_part);
        processed = processed + iovec.at(iov, i).iov_len | 0;
      } else {
        memset(iovec.at(iov, i).iov_base, 0, iovec.at(iov, i).iov_len);
      }
    }
    ioh.result = new_result;
  }
}

export function inj_io_completion_hook(name: Ptr, private_data: any, arg: any): void {
  inj_io_completion_wait_hook(name, private_data, arg);
  inj_io_short_read_hook(name, private_data, arg);
}

export function inj_io_reopen(name: Ptr, private_data: any, arg: any): void {
  ereport(15, $c, 1155, 'inj_io_reopen')?.(errmsg("reopen injection point called, is enabled: %d", inj_io_error_state.enabled_reopen), errhidestmt(true), errhidecontext(true));
  if (inj_io_error_state.enabled_reopen) {
    throw elog(21, $c, 1161, 'inj_io_reopen')("injection point triggering failure to reopen ");
  }
}

let pg_finfo_inj_io_completion_wait$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_inj_io_completion_wait(): Pg_finfo_record {
  return pg_finfo_inj_io_completion_wait$my_finfo;
}

export function inj_io_completion_wait(fcinfo: FunctionCallInfoBaseData): Datum {
  inj_io_error_state.enabled_completion_wait = true;
  inj_io_error_state.completion_wait_pid = fcinfo.args[0].isnull ? InvalidPid : DatumGetInt32(fcinfo.args[0].value);
  inj_io_error_state.completion_wait_relfilenode = fcinfo.args[1].isnull ? InvalidOid : DatumGetObjectId(fcinfo.args[1].value);
  inj_io_error_state.completion_wait_blockno = fcinfo.args[2].isnull ? InvalidBlockNumber : DatumGetUInt32(fcinfo.args[2].value);
  return 0;
}

let pg_finfo_inj_io_completion_continue$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_inj_io_completion_continue(): Pg_finfo_record {
  return pg_finfo_inj_io_completion_continue$my_finfo;
}

export function inj_io_completion_continue(fcinfo: FunctionCallInfoBaseData): Datum {
  inj_io_error_state.enabled_completion_wait = false;
  inj_io_error_state.completion_wait_pid = InvalidPid;
  inj_io_error_state.completion_wait_relfilenode = InvalidOid;
  inj_io_error_state.completion_wait_blockno = InvalidBlockNumber;
  ConditionVariableBroadcast(inj_io_error_state);
  return 0;
}

let pg_finfo_inj_io_short_read_attach$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_inj_io_short_read_attach(): Pg_finfo_record {
  return pg_finfo_inj_io_short_read_attach$my_finfo;
}

export function inj_io_short_read_attach(fcinfo: FunctionCallInfoBaseData): Datum {
  inj_io_error_state.enabled_short_read = true;
  inj_io_error_state.short_read_result_set = !fcinfo.args[0].isnull;
  if (inj_io_error_state.short_read_result_set) {
    inj_io_error_state.short_read_result = DatumGetInt32(fcinfo.args[0].value);
  }
  inj_io_error_state.short_read_pid = fcinfo.args[1].isnull ? InvalidPid : DatumGetInt32(fcinfo.args[1].value);
  inj_io_error_state.short_read_relfilenode = fcinfo.args[2].isnull ? InvalidOid : DatumGetObjectId(fcinfo.args[2].value);
  return 0;
}

let pg_finfo_inj_io_short_read_detach$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_inj_io_short_read_detach(): Pg_finfo_record {
  return pg_finfo_inj_io_short_read_detach$my_finfo;
}

export function inj_io_short_read_detach(fcinfo: FunctionCallInfoBaseData): Datum {
  inj_io_error_state.enabled_short_read = false;
  return 0;
}

let pg_finfo_inj_io_reopen_attach$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_inj_io_reopen_attach(): Pg_finfo_record {
  return pg_finfo_inj_io_reopen_attach$my_finfo;
}

export function inj_io_reopen_attach(fcinfo: FunctionCallInfoBaseData): Datum {
  inj_io_error_state.enabled_reopen = true;
  return 0;
}

let pg_finfo_inj_io_reopen_detach$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_inj_io_reopen_detach(): Pg_finfo_record {
  return pg_finfo_inj_io_reopen_detach$my_finfo;
}

export function inj_io_reopen_detach(fcinfo: FunctionCallInfoBaseData): Datum {
  inj_io_error_state.enabled_reopen = false;
  return 0;
}
