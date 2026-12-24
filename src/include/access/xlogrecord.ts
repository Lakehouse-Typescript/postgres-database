import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { RmgrId } from './rmgr.ts';
import type { XLogRecPtr } from './xlogdefs.ts';
import type { TransactionId } from '../c.ts';
import type { pg_crc32c } from '../port/pg_crc32c.ts';

export const XLR_INFO_MASK = 15;
export const BKPIMAGE_COMPRESS_PGLZ = 4;
export const BKPIMAGE_COMPRESS_LZ4 = 8;
export const BKPIMAGE_COMPRESS_ZSTD = 16;
export const XLR_SPECIAL_REL_UPDATE = 1;
export const SizeOfXLogRecord = 24;
export const SizeOfXLogRecordDataHeaderShort = 2;
export const XLR_BLOCK_ID_DATA_SHORT = 255;
export const XLR_MAX_BLOCK_ID = 32;
export const XLR_RMGR_INFO_MASK = 240;
export const XLR_CHECK_CONSISTENCY = 2;
export const BKPBLOCK_WILL_INIT = 64;
export const BKPBLOCK_HAS_IMAGE = 16;
export const BKPIMAGE_HAS_HOLE = 1;
export const BKPIMAGE_APPLY = 2;
export const BKPBLOCK_HAS_DATA = 32;
export const BKPBLOCK_SAME_REL = 128;
export const SizeOfXLogRecordBlockHeader = 4;
export const SizeOfXLogRecordBlockImageHeader = 5;
export const SizeOfXLogRecordBlockCompressHeader = 2;
export const XLR_BLOCK_ID_ORIGIN = 253;
export const XLR_BLOCK_ID_TOPLEVEL_XID = 252;
export const XLR_BLOCK_ID_DATA_LONG = 254;
export const XLogRecordMaxSize = 1069547520;
export const BKPBLOCK_FORK_MASK = 15;

/**
 * The overall layout of an XLOG record is:
 *   Fixed-size header (XLogRecord struct)
 *   XLogRecordBlockHeader struct
 *   XLogRecordBlockHeader struct
 *   ...
 *   XLogRecordDataHeader[Short|Long] struct
 *   block data
 *   block data
 *   ...
 *   main data
 *
 * There can be zero or more XLogRecordBlockHeaders, and 0 or more bytes of
 * rmgr-specific data not associated with a block.  XLogRecord structs
 * always start on MAXALIGN boundaries in the WAL files, but the rest of
 * the fields are not aligned.
 *
 * The XLogRecordBlockHeader, XLogRecordDataHeaderShort and
 * XLogRecordDataHeaderLong structs all begin with a single 'id' byte. It's
 * used to distinguish between block references, and the main data structs.
 */
export class XLogRecord extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** total len of entire record */
  get xl_tot_len(): number { return this.$m.getU32(this.$o); }
  set xl_tot_len(v: number) { this.$m.setU32(this.$o, v); }
  /** xact id */
  get xl_xid(): TransactionId { return this.$m.getU32(this.$o + 4); }
  set xl_xid(v: TransactionId) { this.$m.setU32(this.$o + 4, v); }
  /** ptr to previous record in log */
  get xl_prev(): XLogRecPtr { return this.$m.getUn64(this.$o + 8); }
  set xl_prev(v: XLogRecPtr) { this.$m.setUn64(this.$o + 8, v); }
  /** flag bits, see below */
  get xl_info(): number { return this.$m.getU8(this.$o + 16); }
  set xl_info(v: number) { this.$m.setU8(this.$o + 16, v); }
  /** resource manager for this record */
  get xl_rmid(): RmgrId { return this.$m.getU8(this.$o + 17); }
  set xl_rmid(v: RmgrId) { this.$m.setU8(this.$o + 17, v); }
  /** CRC for this record */
  get xl_crc(): pg_crc32c { return this.$m.getU32(this.$o + 20); }
  set xl_crc(v: pg_crc32c) { this.$m.setU32(this.$o + 20, v); }
  static of(p: any): XLogRecord { return p === null || p.constructor === XLogRecord ? p : p.$m !== undefined ? new XLogRecord(p.$m, p.$o) : asView(XLogRecord, p); }
  static at(p: Ptr, i: number): XLogRecord { return new XLogRecord(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): XLogRecord { return new XLogRecord(p.$m, p.$o + n); }
  static alloc(n: number = 24): XLogRecord { const o = reserve(n); return new XLogRecord(reserved, o); }
  static palloc(n: number = 24): XLogRecord { const o = allocator.take(allocator.current(), n); return new XLogRecord(reserved, o); }
  static $size = 24;
}

/**
 * Header info for block data appended to an XLOG record.
 *
 * 'data_length' is the length of the rmgr-specific payload data associated
 * with this block. It does not include the possible full page image, nor
 * XLogRecordBlockHeader struct itself.
 *
 * Note that we don't attempt to align the XLogRecordBlockHeader struct!
 * So, the struct must be copied to aligned local storage before use.
 */
export class XLogRecordBlockHeader extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** block reference ID */
  get id(): number { return this.$m.getU8(this.$o); }
  set id(v: number) { this.$m.setU8(this.$o, v); }
  /** fork within the relation, and flags */
  get fork_flags(): number { return this.$m.getU8(this.$o + 1); }
  set fork_flags(v: number) { this.$m.setU8(this.$o + 1, v); }
  get data_length(): number { return this.$m.getU16(this.$o + 2); }
  set data_length(v: number) { this.$m.setU16(this.$o + 2, v); }
  static of(p: any): XLogRecordBlockHeader { return p === null || p.constructor === XLogRecordBlockHeader ? p : p.$m !== undefined ? new XLogRecordBlockHeader(p.$m, p.$o) : asView(XLogRecordBlockHeader, p); }
  static at(p: Ptr, i: number): XLogRecordBlockHeader { return new XLogRecordBlockHeader(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): XLogRecordBlockHeader { return new XLogRecordBlockHeader(p.$m, p.$o + n); }
  static alloc(n: number = 4): XLogRecordBlockHeader { const o = reserve(n); return new XLogRecordBlockHeader(reserved, o); }
  static palloc(n: number = 4): XLogRecordBlockHeader { const o = allocator.take(allocator.current(), n); return new XLogRecordBlockHeader(reserved, o); }
  static $size = 4;
}

/**
 * Additional header information when a full-page image is included
 * (i.e. when BKPBLOCK_HAS_IMAGE is set).
 *
 * The XLOG code is aware that PG data pages usually contain an unused "hole"
 * in the middle, which contains only zero bytes.  Since we know that the
 * "hole" is all zeros, we remove it from the stored data (and it's not counted
 * in the XLOG record's CRC, either).  Hence, the amount of block data actually
 * present is (BLCKSZ - <length of "hole" bytes>).
 *
 * Additionally, when wal_compression is enabled, we will try to compress full
 * page images using one of the supported algorithms, after removing the
 * "hole". This can reduce the WAL volume, but at some extra cost of CPU spent
 * on the compression during WAL logging. In this case, since the "hole"
 * length cannot be calculated by subtracting the number of page image bytes
 * from BLCKSZ, basically it needs to be stored as an extra information.
 * But when no "hole" exists, we can assume that the "hole" length is zero
 * and no such an extra information needs to be stored. Note that
 * the original version of page image is stored in WAL instead of the
 * compressed one if the number of bytes saved by compression is less than
 * the length of extra information. Hence, when a page image is successfully
 * compressed, the amount of block data actually present is less than
 * BLCKSZ - the length of "hole" bytes - the length of extra information.
 */
export class XLogRecordBlockImageHeader extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** number of page image bytes */
  get length(): number { return this.$m.getU16(this.$o); }
  set length(v: number) { this.$m.setU16(this.$o, v); }
  /** number of bytes before "hole" */
  get hole_offset(): number { return this.$m.getU16(this.$o + 2); }
  set hole_offset(v: number) { this.$m.setU16(this.$o + 2, v); }
  /** flag bits, see below */
  get bimg_info(): number { return this.$m.getU8(this.$o + 4); }
  set bimg_info(v: number) { this.$m.setU8(this.$o + 4, v); }
  static of(p: any): XLogRecordBlockImageHeader { return p === null || p.constructor === XLogRecordBlockImageHeader ? p : p.$m !== undefined ? new XLogRecordBlockImageHeader(p.$m, p.$o) : asView(XLogRecordBlockImageHeader, p); }
  static at(p: Ptr, i: number): XLogRecordBlockImageHeader { return new XLogRecordBlockImageHeader(p.$m, p.$o + i * 6); }
  static from(p: Ptr, n: number): XLogRecordBlockImageHeader { return new XLogRecordBlockImageHeader(p.$m, p.$o + n); }
  static alloc(n: number = 6): XLogRecordBlockImageHeader { const o = reserve(n); return new XLogRecordBlockImageHeader(reserved, o); }
  static palloc(n: number = 6): XLogRecordBlockImageHeader { const o = allocator.take(allocator.current(), n); return new XLogRecordBlockImageHeader(reserved, o); }
  static $size = 6;
}

/**
 * Extra header information used when page image has "hole" and
 * is compressed.
 */
export class XLogRecordBlockCompressHeader extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** number of bytes in "hole" */
  get hole_length(): number { return this.$m.getU16(this.$o); }
  set hole_length(v: number) { this.$m.setU16(this.$o, v); }
  static of(p: any): XLogRecordBlockCompressHeader { return p === null || p.constructor === XLogRecordBlockCompressHeader ? p : p.$m !== undefined ? new XLogRecordBlockCompressHeader(p.$m, p.$o) : asView(XLogRecordBlockCompressHeader, p); }
  static at(p: Ptr, i: number): XLogRecordBlockCompressHeader { return new XLogRecordBlockCompressHeader(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): XLogRecordBlockCompressHeader { return new XLogRecordBlockCompressHeader(p.$m, p.$o + n); }
  static alloc(n: number = 2): XLogRecordBlockCompressHeader { const o = reserve(n); return new XLogRecordBlockCompressHeader(reserved, o); }
  static palloc(n: number = 2): XLogRecordBlockCompressHeader { const o = allocator.take(allocator.current(), n); return new XLogRecordBlockCompressHeader(reserved, o); }
  static $size = 2;
}
