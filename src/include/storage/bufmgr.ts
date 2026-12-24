import { PgAioReturn, PgAioWaitRef } from './aio_types.ts';
import { Arr, Layout, Struct, elemAt, memset } from '../../runtime/c.ts';
import type { BufferAccessStrategyData } from '../../backend/storage/buffer/freelist.ts';
import type { ForkNumber } from '../common/relpath.ts';
import type { BlockNumber } from './block.ts';
import type { Buffer } from './buf.ts';
import type { SMgrRelationData } from './smgr.ts';
import type { RelationData } from '../utils/rel.ts';

export const P_NEW = 4294967295;
export const MAX_IO_CONCURRENCY = 1000;
export const READ_BUFFERS_ISSUE_ADVICE = 2;
export const READ_BUFFERS_SYNCHRONOUSLY = 8;
export const DEFAULT_EFFECTIVE_IO_CONCURRENCY = 16;
export const DEFAULT_MAINTENANCE_IO_CONCURRENCY = 16;
export const DEFAULT_IO_COMBINE_LIMIT = 16;
export const READ_BUFFERS_ZERO_ON_ERROR = 1;
export const READ_BUFFERS_IGNORE_CHECKSUM_FAILURES = 4;
export const MAX_IO_COMBINE_LIMIT = 128;

/** Buffer content lock modes (mode argument for LockBuffer()) */

export const BUFFER_LOCK_UNLOCK: number = 0;
export const BUFFER_LOCK_SHARE: number = 1;
export const BUFFER_LOCK_SHARE_EXCLUSIVE: number = 2;
export const BUFFER_LOCK_EXCLUSIVE: number = 3;

/** Flags influencing the behaviour of ExtendBufferedRel* */

export type ExtendBufferedFlags = number;
export const EB_SKIP_EXTENSION_LOCK: number = 1;
export const EB_PERFORMING_RECOVERY: number = 2;
export const EB_CREATE_FORK_IF_NEEDED: number = 4;
export const EB_LOCK_FIRST: number = 8;
export const EB_CLEAR_SIZE_CACHE: number = 16;
export const EB_LOCK_TARGET: number = 32;

/** Possible modes for ReadBufferExtended() */

export const RBM_NORMAL: number = 0;
export const RBM_ZERO_AND_LOCK: number = 1;
export const RBM_ZERO_AND_CLEANUP_LOCK: number = 2;
export const RBM_ZERO_ON_ERROR: number = 3;
export const RBM_NORMAL_NO_LOG: number = 4;

/**
 * Possible arguments for GetAccessStrategy().
 *
 * If adding a new BufferAccessStrategyType, also add a new IOContext so
 * IO statistics using this strategy are tracked.
 */

export const BAS_NORMAL: number = 0;
export const BAS_BULKREAD: number = 1;
export const BAS_BULKWRITE: number = 2;
export const BAS_VACUUM: number = 3;
export type BufferLockMode = number;
export type ReadBufferMode = number;
export type BufferAccessStrategyType = number;

/** Type returned by PrefetchBuffer(). */
export class PrefetchBufferResult extends Struct {
  /** If valid, a hit (recheck needed!) */
  recent_buffer: Buffer = 0;
  /** If true, a miss resulting in async I/O */
  initiated_io: boolean = false;
  $copy(s: any): void { this.recent_buffer = s.recent_buffer; this.initiated_io = s.initiated_io; }
  $clear(): void { this.recent_buffer = 0; this.initiated_io = false; }
  static at(p: PrefetchBufferResult, i: number): PrefetchBufferResult { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["recent_buffer", 0, "i32", 0], ["initiated_io", 4, "bool", 0]];
}

/**
 * Some functions identify relations either by relation or smgr +
 * relpersistence, initialized via the BMR_REL()/BMR_SMGR() macros below.
 * This allows us to use the same function for both recovery and normal
 * operation.  When BMR_REL is used, it's not valid to cache its rd_smgr here,
 * because our pointer would be obsolete in case of relcache invalidation.
 * For simplicity, use BMR_GET_SMGR to read the smgr.
 */
export class BufferManagerRelation extends Struct {
  rel: RelationData = null;
  smgr: SMgrRelationData = null;
  relpersistence: number = 0;
  $copy(s: any): void { this.rel = s.rel; this.smgr = s.smgr; this.relpersistence = s.relpersistence; }
  $clear(): void { this.rel = null; this.smgr = null; this.relpersistence = 0; }
  static at(p: BufferManagerRelation, i: number): BufferManagerRelation { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["rel", 0, "ptr", 0], ["smgr", 8, "ptr", 0], ["relpersistence", 16, "i8", 0]];
}

export class ReadBuffersOperation extends Struct {
  /** optional */
  rel: RelationData = null;
  smgr: SMgrRelationData = null;
  persistence: number = 0;
  forknum: ForkNumber = 0;
  strategy: BufferAccessStrategyData = null;
  buffers: Arr<Buffer> = null;
  blocknum: BlockNumber = 0;
  flags: number = 0;
  nblocks: number = 0;
  nblocks_done: number = 0;
  foreign_io: boolean = false;
  io_wref: PgAioWaitRef = PgAioWaitRef.alloc();
  io_return: PgAioReturn = new PgAioReturn();
  $copy(s: any): void { this.rel = s.rel; this.smgr = s.smgr; this.persistence = s.persistence; this.forknum = s.forknum; this.strategy = s.strategy; this.buffers = s.buffers; this.blocknum = s.blocknum; this.flags = s.flags; this.nblocks = s.nblocks; this.nblocks_done = s.nblocks_done; this.foreign_io = s.foreign_io; this.io_wref.$set(s.io_wref); this.io_return.$set(s.io_return); }
  $clear(): void { this.rel = null; this.smgr = null; this.persistence = 0; this.forknum = 0; this.strategy = null; this.buffers = null; this.blocknum = 0; this.flags = 0; this.nblocks = 0; this.nblocks_done = 0; this.foreign_io = false; memset(this.io_wref, 0, PgAioWaitRef.$size); this.io_return.$zero(); }
  static at(p: ReadBuffersOperation, i: number): ReadBuffersOperation { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["rel", 0, "ptr", 0], ["smgr", 8, "ptr", 0], ["persistence", 16, "i8", 0], ["forknum", 20, "e32", 0], ["strategy", 24, "ptr", 0], ["buffers", 32, "ptr", 0], ["blocknum", 40, "u32", 0], ["flags", 44, "u16", 0], ["nblocks", 46, "i16", 0], ["nblocks_done", 48, "i16", 0], ["foreign_io", 50, "bool", 0], ["io_wref", 52, "mem", 0, () => PgAioWaitRef], ["io_return", 64, "obj", 0, () => PgAioReturn]];
}
