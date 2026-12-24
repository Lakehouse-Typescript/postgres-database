// pg_prewarm.c
//     prewarming utilities
//
// Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//     contrib/pg_prewarm/pg_prewarm.c
import { relation_close, relation_open } from '../../backend/access/common/relation.ts';
import { aclcheck_error, pg_class_aclcheck } from '../../backend/catalog/aclchk.ts';
import { IndexGetRelation } from '../../backend/catalog/index.ts';
import { get_relkind_objtype } from '../../backend/catalog/objectaddress.ts';
import { errdetail_relkind_not_supported } from '../../backend/catalog/pg_class.ts';
import { block_range_read_stream_cb, read_stream_begin_relation, read_stream_end, read_stream_next_buffer } from '../../backend/storage/aio/read_stream.ts';
import { RelationGetNumberOfBlocksInFork, ReleaseBuffer } from '../../backend/storage/buffer/bufmgr.ts';
import { LockRelationOid, UnlockRelationOid } from '../../backend/storage/lmgr/lmgr.ts';
import { smgrexists } from '../../backend/storage/smgr/smgr.ts';
import { text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { get_rel_name, get_rel_relkind } from '../../backend/utils/cache/lsyscache.ts';
import { errcode, errhint, errmsg } from '../../backend/utils/error/elog.ts';
import { pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { GetUserId } from '../../backend/utils/init/miscinit.ts';
import { forkname_to_number } from '../../common/relpath.ts';
import { PGIOAlignedBlock } from '../../include/c.ts';
import { RELKIND_INDEX, RELKIND_PARTITIONED_INDEX } from '../../include/catalog/pg_class_d.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { ACL_SELECT } from '../../include/nodes/parsenodes.ts';
import { AccessShareLock } from '../../include/storage/lockdefs.ts';
import { BlockRangeReadStreamPrivate, READ_STREAM_FULL, READ_STREAM_MAINTENANCE, READ_STREAM_USE_BATCHING } from '../../include/storage/read_stream.ts';
import { smgrread } from '../../include/storage/smgr.inline.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { RelationGetSmgr } from '../../include/utils/rel.inline.ts';
import { $, Datum, Ptr, charArray, struct } from '../../runtime/c.ts';
import { DatumGetInt64, DatumGetObjectId, DatumGetPointer, Int64GetDatum } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { ReadStream } from '../../backend/storage/aio/read_stream.ts';
import type { ForkNumber } from '../../include/common/relpath.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { Buffer } from '../../include/storage/buf.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const PREWARM_PREFETCH: number = 0;
export const PREWARM_READ: number = 1;
export const PREWARM_BUFFER: number = 2;

export type PrewarmType = number;

/** For error reports. */
const $c = 'pg_prewarm.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("pg_prewarm"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_pg_prewarm$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_prewarm(): Pg_finfo_record {
  return pg_finfo_pg_prewarm$my_finfo;
}

export const blockbuffer: PGIOAlignedBlock = PGIOAlignedBlock.alloc();

/**
 * pg_prewarm(regclass, mode text, fork text,
 *       first_block int8, last_block int8)
 *
 * The first argument is the relation to be prewarmed; the second controls
 * how prewarming is done; legal options are 'prefetch', 'read', and 'buffer'.
 * The third is the name of the relation fork to be prewarmed.  The fourth
 * and fifth arguments specify the first and last block to be prewarmed.
 * If the fourth argument is NULL, it will be taken as 0; if the fifth argument
 * is NULL, it will be taken as the number of blocks in the relation.  The
 * return value is the number of blocks successfully prewarmed.
 */
export function pg_prewarm(fcinfo: FunctionCallInfoBaseData): Datum {
  let relOid: Oid = 0;
  let forkName: Ptr = null;
  let type: Ptr = null;
  let first_block: bigint = 0n;
  let last_block: bigint = 0n;
  let nblocks: bigint = 0n;
  let blocks_done: bigint = 0n;
  let block: bigint = 0n;
  let rel: RelationData = null;
  let forkNumber: ForkNumber = 0;
  let forkString: Ptr = null;
  let ttype: Ptr = null;
  let ptype: number = 0;
  let aclresult: AclResult = 0;
  let relkind: number = 0;
  let privOid: Oid = 0;
  // Basic sanity checking.
  if (fcinfo.args[0].isnull) {
    throw ereport(21, $c, 81, 'pg_prewarm')(errcode(50856066), errmsg("relation cannot be null"));
  }
  relOid = DatumGetObjectId(fcinfo.args[0].value);
  if (fcinfo.args[1].isnull) {
    throw ereport(21, $c, 86, 'pg_prewarm')(errcode(50856066), errmsg("prewarm type cannot be null"));
  }
  type = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  ttype = text_to_cstring(type);
  if (strcmp(ttype, $("prefetch")) === 0) {
    ptype = PREWARM_PREFETCH;
  } else if (strcmp(ttype, $("read")) === 0) {
    ptype = PREWARM_READ;
  } else if (strcmp(ttype, $("buffer")) === 0) {
    ptype = PREWARM_BUFFER;
  } else {
    throw ereport(21, $c, 99, 'pg_prewarm')(errcode(50856066), errmsg("invalid prewarm type"), errhint("Valid prewarm types are \"prefetch\", \"read\", and \"buffer\"."));
    return Int64GetDatum(0n); // Placate compiler.
  }
  if (fcinfo.args[2].isnull) {
    throw ereport(21, $c, 106, 'pg_prewarm')(errcode(50856066), errmsg("relation fork cannot be null"));
  }
  forkName = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  forkString = text_to_cstring(forkName);
  forkNumber = forkname_to_number(forkString);
  // Open relation and check privileges.  If the relation is an index, we
  // must check the privileges on its parent table instead.
  relkind = get_rel_relkind(relOid);
  if (relkind === RELKIND_INDEX || relkind === RELKIND_PARTITIONED_INDEX) {
    privOid = IndexGetRelation(relOid, true);
    // Lock table before index to avoid deadlock.
    if (privOid !== 0) {
      LockRelationOid(privOid, AccessShareLock);
    }
  } else {
    privOid = relOid;
  }
  rel = relation_open(relOid, AccessShareLock);
  // It's possible that the relation with OID "privOid" was dropped and the
  // OID was reused before we locked it.  If that happens, we could be left
  // with the wrong parent table OID, in which case we must ERROR.  It's
  // possible that such a race would change the outcome of
  // get_rel_relkind(), too, but the worst case scenario there is that we'll
  // check privileges on the index instead of its parent table, which isn't
  // too terrible.
  if (privOid === 0 || privOid !== relOid && privOid !== IndexGetRelation(relOid, true)) {
    throw ereport(21, $c, 144, 'pg_prewarm')(errcode(16908420), errmsg("could not find parent table of index \"%s\"", rel.rd_rel.relname.data));
  }
  aclresult = pg_class_aclcheck(privOid, GetUserId(), 2n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, get_relkind_objtype(rel.rd_rel.relkind), get_rel_name(relOid));
  }
  // Check that the relation has storage.
  if (!(rel.rd_rel.relkind === 114 /* 'r' */ || rel.rd_rel.relkind === 105 /* 'i' */ || rel.rd_rel.relkind === 83 /* 'S' */ || rel.rd_rel.relkind === 116 /* 't' */ || rel.rd_rel.relkind === 109 /* 'm' */)) {
    throw ereport(21, $c, 155, 'pg_prewarm')(errcode(151027844), errmsg("relation \"%s\" does not have storage", rel.rd_rel.relname.data), errdetail_relkind_not_supported(rel.rd_rel.relkind));
  }
  // Check that the fork exists.
  if (!smgrexists(RelationGetSmgr(rel), forkNumber)) {
    throw ereport(21, $c, 163, 'pg_prewarm')(errcode(50856066), errmsg("fork \"%s\" does not exist for this relation", forkString));
  }
  // Validate block numbers, or handle nulls.
  nblocks = BigInt(RelationGetNumberOfBlocksInFork(rel, forkNumber));
  if (fcinfo.args[3].isnull) {
    first_block = 0n;
  } else {
    first_block = DatumGetInt64(fcinfo.args[3].value);
    if (first_block < 0n || first_block >= nblocks) {
      throw ereport(21, $c, 176, 'pg_prewarm')(errcode(50856066), errmsg("starting block number must be between 0 and %ld", BigInt.asIntN(64, nblocks - 1n)));
    }
  }
  if (fcinfo.args[4].isnull) {
    last_block = BigInt.asIntN(64, nblocks - 1n);
  } else {
    last_block = DatumGetInt64(fcinfo.args[4].value);
    if (last_block < 0n || last_block >= nblocks) {
      throw ereport(21, $c, 187, 'pg_prewarm')(errcode(50856066), errmsg("ending block number must be between 0 and %ld", BigInt.asIntN(64, nblocks - 1n)));
    }
  }
  // Now we're ready to do the real work.
  if (ptype === PREWARM_PREFETCH) {
    throw ereport(21, $c, 215, 'pg_prewarm')(errcode(1088), errmsg("prefetch is not supported by this build"));
  } else if (ptype === PREWARM_READ) {
    // In read mode, we actually read the blocks, but not into shared
    // buffers.  This is more portable than prefetch mode (it works
    // everywhere) and is synchronous.
    for (block = first_block; block <= last_block; ++block) {
      CHECK_FOR_INTERRUPTS();
      smgrread(RelationGetSmgr(rel), forkNumber, Number(BigInt.asUintN(32, block)), blockbuffer.data);
      ++blocks_done;
    }
  } else if (ptype === PREWARM_BUFFER) {
    let stream: ReadStream = null;
    const p = new BlockRangeReadStreamPrivate();
    // In buffer mode, we actually pull the data into shared_buffers.
    // Set up the private state for our streaming buffer read callback.
    p.current_blocknum = Number(BigInt.asUintN(32, first_block));
    p.last_exclusive = Number(BigInt.asUintN(32, BigInt.asIntN(64, last_block + 1n)));
    // It is safe to use batchmode as block_range_read_stream_cb takes no
    // locks.
    stream = read_stream_begin_relation(READ_STREAM_MAINTENANCE | READ_STREAM_FULL | READ_STREAM_USE_BATCHING, null, rel, forkNumber, block_range_read_stream_cb, p, 0);
    for (block = first_block; block <= last_block; ++block) {
      let buf: Buffer = 0;
      CHECK_FOR_INTERRUPTS();
      buf = read_stream_next_buffer(stream, null);
      ReleaseBuffer(buf);
      ++blocks_done;
    }
    read_stream_end(stream);
  }
  // Close relation, release locks.
  relation_close(rel, AccessShareLock);
  if (privOid !== relOid) {
    UnlockRelationOid(privOid, AccessShareLock);
  }
  return Int64GetDatum(blocks_done);
}
