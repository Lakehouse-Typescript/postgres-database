import { XLogRecord } from './xlogrecord.ts';
import { RelFileLocator } from '../storage/relfilelocator.ts';
import { Arr, Layout, Ptr, Struct, bare, elemAt, fieldBox, memset, newBytes, setArr, zeroArr } from '../../runtime/c.ts';
import type { ReplOriginId, TimeLineID, XLogRecPtr, XLogSegNo } from './xlogdefs.ts';
import type { TransactionId } from '../c.ts';
import type { ForkNumber } from '../common/relpath.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { Buffer } from '../storage/buf.ts';

/** Return values from XLogPageReadCB. */

export const XLREAD_SUCCESS: number = 0;
export const XLREAD_FAIL: number = -1;
export const XLREAD_WOULDBLOCK: number = -2;
export type XLogPageReadCB = (a0: XLogReaderState, a1: XLogRecPtr, a2: number, a3: XLogRecPtr, a4: Ptr) => number;
export type WALSegmentOpenCB = (a0: XLogReaderState, a1: XLogSegNo, a2: Arr<TimeLineID>) => void;
export type WALSegmentCloseCB = (a0: XLogReaderState) => void;
export type XLogPageReadResult = number;

/** WALOpenSegment represents a WAL segment being read. */
export class WALOpenSegment extends Struct {
  /** segment file descriptor */
  ws_file: number = 0;
  /** segment number */
  ws_segno: XLogSegNo = 0;
  /** timeline ID of the currently open file */
  ws_tli: TimeLineID = 0;
  $copy(s: any): void { this.ws_file = s.ws_file; this.ws_segno = s.ws_segno; this.ws_tli = s.ws_tli; }
  $clear(): void { this.ws_file = 0; this.ws_segno = 0; this.ws_tli = 0; }
  static at(p: WALOpenSegment, i: number): WALOpenSegment { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["ws_file", 0, "i32", 0], ["ws_segno", 8, "un64", 0], ["ws_tli", 16, "u32", 0]];
}

/** WALSegmentContext carries context information about WAL segments to read */
export class WALSegmentContext extends Struct {
  ws_dir: Ptr = newBytes(1024);
  ws_segsize: number = 0;
  $copy(s: any): void { setArr(this.ws_dir, s.ws_dir, 1024); this.ws_segsize = s.ws_segsize; }
  $clear(): void { zeroArr(this.ws_dir, "mem", 1024, null); this.ws_segsize = 0; }
  static at(p: WALSegmentContext, i: number): WALSegmentContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1028;
  static $layout: Layout = [["ws_dir", 0, "mem[]", 1024], ["ws_segsize", 1024, "i32", 0]];
}

export class XLogReaderRoutine extends Struct {
  page_read: XLogPageReadCB = null;
  segment_open: WALSegmentOpenCB = null;
  segment_close: WALSegmentCloseCB = null;
  $copy(s: any): void { this.page_read = s.page_read; this.segment_open = s.segment_open; this.segment_close = s.segment_close; }
  $clear(): void { this.page_read = null; this.segment_open = null; this.segment_close = null; }
  static at(p: XLogReaderRoutine, i: number): XLogReaderRoutine { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["page_read", 0, "ptr", 0], ["segment_open", 8, "ptr", 0], ["segment_close", 16, "ptr", 0]];
}

export class DecodedBkpBlock extends Struct {
  in_use: boolean = false;
  rlocator: RelFileLocator = RelFileLocator.alloc();
  forknum: ForkNumber = 0;
  blkno$v: BlockNumber = 0;
  blkno$p: Arr<BlockNumber> = null;
  get blkno(): BlockNumber { const p = this.blkno$p; return p === null ? this.blkno$v : p[0]; }
  set blkno(v: BlockNumber) { const p = this.blkno$p; if (p === null) this.blkno$v = v; else p[0] = v; }
  get blkno$(): Arr<BlockNumber> { return (this.blkno$p ??= fieldBox(this.blkno$v, "u32")); }
  prefetch_buffer: Buffer = 0;
  flags: number = 0;
  /** has image, even for consistency checking */
  has_image: boolean = false;
  /** has image that should be restored */
  apply_image: boolean = false;
  bkp_image: Ptr = null;
  hole_offset$v: number = 0;
  hole_offset$p: Arr<number> = null;
  get hole_offset(): number { const p = this.hole_offset$p; return p === null ? this.hole_offset$v : p[0]; }
  set hole_offset(v: number) { const p = this.hole_offset$p; if (p === null) this.hole_offset$v = v; else p[0] = v; }
  get hole_offset$(): Arr<number> { return (this.hole_offset$p ??= fieldBox(this.hole_offset$v, "u16")); }
  hole_length$v: number = 0;
  hole_length$p: Arr<number> = null;
  get hole_length(): number { const p = this.hole_length$p; return p === null ? this.hole_length$v : p[0]; }
  set hole_length(v: number) { const p = this.hole_length$p; if (p === null) this.hole_length$v = v; else p[0] = v; }
  get hole_length$(): Arr<number> { return (this.hole_length$p ??= fieldBox(this.hole_length$v, "u16")); }
  bimg_len$v: number = 0;
  bimg_len$p: Arr<number> = null;
  get bimg_len(): number { const p = this.bimg_len$p; return p === null ? this.bimg_len$v : p[0]; }
  set bimg_len(v: number) { const p = this.bimg_len$p; if (p === null) this.bimg_len$v = v; else p[0] = v; }
  get bimg_len$(): Arr<number> { return (this.bimg_len$p ??= fieldBox(this.bimg_len$v, "u16")); }
  bimg_info: number = 0;
  has_data: boolean = false;
  data: Ptr = null;
  data_len$v: number = 0;
  data_len$p: Arr<number> = null;
  get data_len(): number { const p = this.data_len$p; return p === null ? this.data_len$v : p[0]; }
  set data_len(v: number) { const p = this.data_len$p; if (p === null) this.data_len$v = v; else p[0] = v; }
  get data_len$(): Arr<number> { return (this.data_len$p ??= fieldBox(this.data_len$v, "u16")); }
  $copy(s: any): void { this.in_use = s.in_use; this.rlocator.$set(s.rlocator); this.forknum = s.forknum; this.blkno = s.blkno; this.prefetch_buffer = s.prefetch_buffer; this.flags = s.flags; this.has_image = s.has_image; this.apply_image = s.apply_image; this.bkp_image = s.bkp_image; this.hole_offset = s.hole_offset; this.hole_length = s.hole_length; this.bimg_len = s.bimg_len; this.bimg_info = s.bimg_info; this.has_data = s.has_data; this.data = s.data; this.data_len = s.data_len; }
  $clear(): void { this.in_use = false; memset(this.rlocator, 0, RelFileLocator.$size); this.forknum = 0; this.blkno = 0; this.prefetch_buffer = 0; this.flags = 0; this.has_image = false; this.apply_image = false; this.bkp_image = null; this.hole_offset = 0; this.hole_length = 0; this.bimg_len = 0; this.bimg_info = 0; this.has_data = false; this.data = null; this.data_len = 0; }
  static at(p: DecodedBkpBlock, i: number): DecodedBkpBlock { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["in_use", 0, "bool", 0], ["rlocator", 4, "mem", 0, () => RelFileLocator], ["forknum", 16, "e32", 0], ["blkno", 20, "u32", 0], ["prefetch_buffer", 24, "i32", 0], ["flags", 28, "u8", 0], ["has_image", 29, "bool", 0], ["apply_image", 30, "bool", 0], ["bkp_image", 32, "ptr", 0], ["hole_offset", 40, "u16", 0], ["hole_length", 42, "u16", 0], ["bimg_len", 44, "u16", 0], ["bimg_info", 46, "u8", 0], ["has_data", 47, "bool", 0], ["data", 48, "ptr", 0], ["data_len", 56, "u16", 0]];
}

/**
 * The decoded contents of a record.  This occupies a contiguous region of
 * memory, with main_data and blocks[n].data pointing to memory after the
 * members declared here.
 */
export class DecodedXLogRecord extends Struct {
  /** total size of decoded record */
  size: number = 0;
  /** outside the regular decode buffer? */
  oversized: boolean = false;
  /** decoded record queue link */
  next: DecodedXLogRecord = null;
  /** location */
  lsn: XLogRecPtr = 0;
  /** location of next record */
  next_lsn: XLogRecPtr = 0;
  /** header */
  header: XLogRecord = XLogRecord.alloc();
  record_origin$v: ReplOriginId = 0;
  record_origin$p: Arr<ReplOriginId> = null;
  get record_origin(): ReplOriginId { const p = this.record_origin$p; return p === null ? this.record_origin$v : p[0]; }
  set record_origin(v: ReplOriginId) { const p = this.record_origin$p; if (p === null) this.record_origin$v = v; else p[0] = v; }
  get record_origin$(): Arr<ReplOriginId> { return (this.record_origin$p ??= fieldBox(this.record_origin$v, "u16")); }
  /** XID of top-level transaction */
  toplevel_xid$v: TransactionId = 0;
  toplevel_xid$p: Arr<TransactionId> = null;
  get toplevel_xid(): TransactionId { const p = this.toplevel_xid$p; return p === null ? this.toplevel_xid$v : p[0]; }
  set toplevel_xid(v: TransactionId) { const p = this.toplevel_xid$p; if (p === null) this.toplevel_xid$v = v; else p[0] = v; }
  get toplevel_xid$(): Arr<TransactionId> { return (this.toplevel_xid$p ??= fieldBox(this.toplevel_xid$v, "u32")); }
  /** record's main data portion */
  main_data: Ptr = null;
  /** main data portion's length */
  main_data_len: number = 0;
  /** highest block_id in use (-1 if none) */
  max_block_id: number = 0;
  blocks: DecodedBkpBlock[] = null;
  $copy(s: any): void { this.size = s.size; this.oversized = s.oversized; this.next = s.next; this.lsn = s.lsn; this.next_lsn = s.next_lsn; this.header.$set(s.header); this.record_origin = s.record_origin; this.toplevel_xid = s.toplevel_xid; this.main_data = s.main_data; this.main_data_len = s.main_data_len; this.max_block_id = s.max_block_id; }
  $clear(): void { this.size = 0; this.oversized = false; this.next = null; this.lsn = 0; this.next_lsn = 0; memset(this.header, 0, XLogRecord.$size); this.record_origin = 0; this.toplevel_xid = 0; this.main_data = null; this.main_data_len = 0; this.max_block_id = 0; }
  static at(p: DecodedXLogRecord, i: number): DecodedXLogRecord { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["size", 0, "un64", 0], ["oversized", 8, "bool", 0], ["next", 16, "ptr", 0], ["lsn", 24, "un64", 0], ["next_lsn", 32, "un64", 0], ["header", 40, "mem", 0, () => XLogRecord], ["record_origin", 64, "u16", 0], ["toplevel_xid", 68, "u32", 0], ["main_data", 72, "ptr", 0], ["main_data_len", 80, "u32", 0], ["max_block_id", 84, "i32", 0], ["blocks", 88, "obj[]", -1, () => DecodedBkpBlock]];
}

export class XLogReaderState extends bare(XLogReaderRoutine) {
  system_identifier: bigint = 0n;
  private_data: any = null;
  /** start of last record read */
  ReadRecPtr: XLogRecPtr = 0;
  /** end+1 of last record read */
  EndRecPtr: XLogRecPtr = 0;
  abortedRecPtr: XLogRecPtr = 0;
  missingContrecPtr: XLogRecPtr = 0;
  overwrittenRecPtr: XLogRecPtr = 0;
  /** start of last record decoded */
  DecodeRecPtr: XLogRecPtr = 0;
  /** end+1 of last record decoded */
  NextRecPtr: XLogRecPtr = 0;
  /** start of previous record decoded */
  PrevRecPtr: XLogRecPtr = 0;
  record: DecodedXLogRecord = null;
  decode_buffer: Ptr = null;
  decode_buffer_size: number = 0;
  /** need to free? */
  free_decode_buffer: boolean = false;
  /** data is read from the head */
  decode_buffer_head: Ptr = null;
  /** new data is written at the tail */
  decode_buffer_tail: Ptr = null;
  /** oldest decoded record */
  decode_queue_head: DecodedXLogRecord = null;
  /** newest decoded record */
  decode_queue_tail: DecodedXLogRecord = null;
  readBuf: Ptr = null;
  readLen: number = 0;
  segcxt: WALSegmentContext = new WALSegmentContext();
  seg: WALOpenSegment = new WALOpenSegment();
  segoff: number = 0;
  latestPagePtr: XLogRecPtr = 0;
  latestPageTLI: TimeLineID = 0;
  currRecPtr: XLogRecPtr = 0;
  currTLI: TimeLineID = 0;
  currTLIValidUntil: XLogRecPtr = 0;
  nextTLI$v: TimeLineID = 0;
  nextTLI$p: Arr<TimeLineID> = null;
  get nextTLI(): TimeLineID { const p = this.nextTLI$p; return p === null ? this.nextTLI$v : p[0]; }
  set nextTLI(v: TimeLineID) { const p = this.nextTLI$p; if (p === null) this.nextTLI$v = v; else p[0] = v; }
  get nextTLI$(): Arr<TimeLineID> { return (this.nextTLI$p ??= fieldBox(this.nextTLI$v, "u32")); }
  readRecordBuf: Ptr = null;
  readRecordBufSize: number = 0;
  errormsg_buf: Ptr = null;
  errormsg_deferred: boolean = false;
  nonblocking: boolean = false;
  constructor() { super(); this.page_read = null; this.segment_open = null; this.segment_close = null; }
  $copy(s: any): void { super.$copy(s); this.system_identifier = s.system_identifier; this.private_data = s.private_data; this.ReadRecPtr = s.ReadRecPtr; this.EndRecPtr = s.EndRecPtr; this.abortedRecPtr = s.abortedRecPtr; this.missingContrecPtr = s.missingContrecPtr; this.overwrittenRecPtr = s.overwrittenRecPtr; this.DecodeRecPtr = s.DecodeRecPtr; this.NextRecPtr = s.NextRecPtr; this.PrevRecPtr = s.PrevRecPtr; this.record = s.record; this.decode_buffer = s.decode_buffer; this.decode_buffer_size = s.decode_buffer_size; this.free_decode_buffer = s.free_decode_buffer; this.decode_buffer_head = s.decode_buffer_head; this.decode_buffer_tail = s.decode_buffer_tail; this.decode_queue_head = s.decode_queue_head; this.decode_queue_tail = s.decode_queue_tail; this.readBuf = s.readBuf; this.readLen = s.readLen; this.segcxt.$set(s.segcxt); this.seg.$set(s.seg); this.segoff = s.segoff; this.latestPagePtr = s.latestPagePtr; this.latestPageTLI = s.latestPageTLI; this.currRecPtr = s.currRecPtr; this.currTLI = s.currTLI; this.currTLIValidUntil = s.currTLIValidUntil; this.nextTLI = s.nextTLI; this.readRecordBuf = s.readRecordBuf; this.readRecordBufSize = s.readRecordBufSize; this.errormsg_buf = s.errormsg_buf; this.errormsg_deferred = s.errormsg_deferred; this.nonblocking = s.nonblocking; }
  $clear(): void { super.$clear(); this.system_identifier = 0n; this.private_data = null; this.ReadRecPtr = 0; this.EndRecPtr = 0; this.abortedRecPtr = 0; this.missingContrecPtr = 0; this.overwrittenRecPtr = 0; this.DecodeRecPtr = 0; this.NextRecPtr = 0; this.PrevRecPtr = 0; this.record = null; this.decode_buffer = null; this.decode_buffer_size = 0; this.free_decode_buffer = false; this.decode_buffer_head = null; this.decode_buffer_tail = null; this.decode_queue_head = null; this.decode_queue_tail = null; this.readBuf = null; this.readLen = 0; this.segcxt.$zero(); this.seg.$zero(); this.segoff = 0; this.latestPagePtr = 0; this.latestPageTLI = 0; this.currRecPtr = 0; this.currTLI = 0; this.currTLIValidUntil = 0; this.nextTLI = 0; this.readRecordBuf = null; this.readRecordBufSize = 0; this.errormsg_buf = null; this.errormsg_deferred = false; this.nonblocking = false; }
  static at(p: XLogReaderState, i: number): XLogReaderState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1320;
  static $layout: Layout = [["system_identifier", 24, "u64", 0], ["private_data", 32, "ptr", 0], ["ReadRecPtr", 40, "un64", 0], ["EndRecPtr", 48, "un64", 0], ["abortedRecPtr", 56, "un64", 0], ["missingContrecPtr", 64, "un64", 0], ["overwrittenRecPtr", 72, "un64", 0], ["DecodeRecPtr", 80, "un64", 0], ["NextRecPtr", 88, "un64", 0], ["PrevRecPtr", 96, "un64", 0], ["record", 104, "ptr", 0], ["decode_buffer", 112, "ptr", 0], ["decode_buffer_size", 120, "un64", 0], ["free_decode_buffer", 128, "bool", 0], ["decode_buffer_head", 136, "ptr", 0], ["decode_buffer_tail", 144, "ptr", 0], ["decode_queue_head", 152, "ptr", 0], ["decode_queue_tail", 160, "ptr", 0], ["readBuf", 168, "ptr", 0], ["readLen", 176, "u32", 0], ["segcxt", 180, "obj", 0, () => WALSegmentContext], ["seg", 1208, "obj", 0, () => WALOpenSegment], ["segoff", 1232, "u32", 0], ["latestPagePtr", 1240, "un64", 0], ["latestPageTLI", 1248, "u32", 0], ["currRecPtr", 1256, "un64", 0], ["currTLI", 1264, "u32", 0], ["currTLIValidUntil", 1272, "un64", 0], ["nextTLI", 1280, "u32", 0], ["readRecordBuf", 1288, "ptr", 0], ["readRecordBufSize", 1296, "u32", 0], ["errormsg_buf", 1304, "ptr", 0], ["errormsg_deferred", 1312, "bool", 0], ["nonblocking", 1313, "bool", 0]];
}

/**
 * Error information from WALRead that both backend and frontend caller can
 * process.  Currently only errors from pg_pread can be reported.
 */
export class WALReadError extends Struct {
  /** errno set by the last pg_pread() */
  wre_errno: number = 0;
  /** Offset we tried to read from. */
  wre_off: number = 0;
  /** Bytes requested to be read. */
  wre_req: number = 0;
  /** Bytes read by the last read(). */
  wre_read: number = 0;
  /** Segment we tried to read from. */
  wre_seg: WALOpenSegment = new WALOpenSegment();
  $copy(s: any): void { this.wre_errno = s.wre_errno; this.wre_off = s.wre_off; this.wre_req = s.wre_req; this.wre_read = s.wre_read; this.wre_seg.$set(s.wre_seg); }
  $clear(): void { this.wre_errno = 0; this.wre_off = 0; this.wre_req = 0; this.wre_read = 0; this.wre_seg.$zero(); }
  static at(p: WALReadError, i: number): WALReadError { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["wre_errno", 0, "i32", 0], ["wre_off", 4, "i32", 0], ["wre_req", 8, "i32", 0], ["wre_read", 12, "i32", 0], ["wre_seg", 16, "obj", 0, () => WALOpenSegment]];
}
