import { ItemIdData } from './itemid.ts';
import { Mem, Ptr, View, allocator, asView, bare, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { TransactionId } from '../c.ts';

export const SizeOfPageHeaderData = 24;
export const PD_PAGE_FULL = 2;
export const PD_HAS_FREE_LINES = 1;
export const PD_ALL_VISIBLE = 4;
export const PIV_LOG_WARNING = 1;
export const PIV_IGNORE_CHECKSUM_FAILURE = 4;
export const PIV_LOG_LOG = 2;
export const PIV_ZERO_BUFFERS_ON_ERROR = 8;
export const PG_PAGE_LAYOUT_VERSION = 4;
export const PD_VALID_FLAG_BITS = 7;
export const PAI_OVERWRITE = 1;
export const PAI_IS_HEAP = 2;
export type PageData = number;
export type LocationIndex = number;

/**
 * Store the LSN as a single 64-bit value, to allow atomic loads/stores.
 *
 * For historical reasons, the storage of 64-bit LSN values depends on CPU
 * endianness; PageXLogRecPtr used to be a struct consisting of two 32-bit
 * values.  When reading (and writing) the pd_lsn field from page headers, the
 * caller must convert from (and convert to) the platform's native endianness.
 */
export class PageXLogRecPtr extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get lsn(): bigint { return this.$m.getU64(this.$o); }
  set lsn(v: bigint) { this.$m.setU64(this.$o, v); }
  static of(p: any): PageXLogRecPtr { return p === null || p.constructor === PageXLogRecPtr ? p : p.$m !== undefined ? new PageXLogRecPtr(p.$m, p.$o) : asView(PageXLogRecPtr, p); }
  static at(p: Ptr, i: number): PageXLogRecPtr { return new PageXLogRecPtr(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): PageXLogRecPtr { return new PageXLogRecPtr(p.$m, p.$o + n); }
  static alloc(n: number = 8): PageXLogRecPtr { const o = reserve(n); return new PageXLogRecPtr(reserved, o); }
  static palloc(n: number = 8): PageXLogRecPtr { const o = allocator.take(allocator.current(), n); return new PageXLogRecPtr(reserved, o); }
  static $size = 8;
}

export class PageHeaderData extends bare(PageXLogRecPtr) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** checksum */
  get pd_checksum(): number { return this.$m.getU16(this.$o + 8); }
  set pd_checksum(v: number) { this.$m.setU16(this.$o + 8, v); }
  /** flag bits, see below */
  get pd_flags(): number { return this.$m.getU16(this.$o + 10); }
  set pd_flags(v: number) { this.$m.setU16(this.$o + 10, v); }
  /** offset to start of free space */
  get pd_lower(): LocationIndex { return this.$m.getU16(this.$o + 12); }
  set pd_lower(v: LocationIndex) { this.$m.setU16(this.$o + 12, v); }
  /** offset to end of free space */
  get pd_upper(): LocationIndex { return this.$m.getU16(this.$o + 14); }
  set pd_upper(v: LocationIndex) { this.$m.setU16(this.$o + 14, v); }
  /** offset to start of special space */
  get pd_special(): LocationIndex { return this.$m.getU16(this.$o + 16); }
  set pd_special(v: LocationIndex) { this.$m.setU16(this.$o + 16, v); }
  get pd_pagesize_version(): number { return this.$m.getU16(this.$o + 18); }
  set pd_pagesize_version(v: number) { this.$m.setU16(this.$o + 18, v); }
  /** oldest prunable XID, or zero if none */
  get pd_prune_xid(): TransactionId { return this.$m.getU32(this.$o + 20); }
  set pd_prune_xid(v: TransactionId) { this.$m.setU32(this.$o + 20, v); }
  /** line pointer array */
  get pd_linp(): ItemIdData { return new ItemIdData(this.$m, this.$o + 24); }
  set pd_linp(v: ItemIdData) { setArr(this.pd_linp, v, -1); }
  static of(p: any): PageHeaderData { return p === null || p.constructor === PageHeaderData ? p : p.$m !== undefined ? new PageHeaderData(p.$m, p.$o) : asView(PageHeaderData, p); }
  static at(p: Ptr, i: number): PageHeaderData { return new PageHeaderData(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): PageHeaderData { return new PageHeaderData(p.$m, p.$o + n); }
  static alloc(n: number = 24): PageHeaderData { const o = reserve(n); return new PageHeaderData(reserved, o); }
  static palloc(n: number = 24): PageHeaderData { const o = allocator.take(allocator.current(), n); return new PageHeaderData(reserved, o); }
  static $size = 24;
}
