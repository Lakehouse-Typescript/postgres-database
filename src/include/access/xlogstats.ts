import { Arr, Layout, Struct, allocArray, copyNested, elemAt, newArrays, setArr, zeroArr } from '../../runtime/c.ts';

export const MAX_XLINFO_TYPES = 16;

export class XLogRecStats extends Struct {
  count: bigint = 0n;
  rec_len: bigint = 0n;
  fpi_len: bigint = 0n;
  $copy(s: any): void { this.count = s.count; this.rec_len = s.rec_len; this.fpi_len = s.fpi_len; }
  $clear(): void { this.count = 0n; this.rec_len = 0n; this.fpi_len = 0n; }
  static at(p: XLogRecStats, i: number): XLogRecStats { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["count", 0, "u64", 0], ["rec_len", 8, "u64", 0], ["fpi_len", 16, "u64", 0]];
}

export class XLogStats extends Struct {
  count: bigint = 0n;
  rmgr_stats: XLogRecStats[] = allocArray(XLogRecStats, 256);
  record_stats: Arr<XLogRecStats[]> = newArrays(256, () => allocArray(XLogRecStats, 16));
  $copy(s: any): void { this.count = s.count; setArr(this.rmgr_stats, s.rmgr_stats, 256); copyNested(this.record_stats, s.record_stats); }
  $clear(): void { this.count = 0n; zeroArr(this.rmgr_stats, "obj", 256, null); zeroArr(this.record_stats, "arr", 256, null); }
  static at(p: XLogStats, i: number): XLogStats { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104456;
  static $layout: Layout = [["count", 0, "u64", 0], ["rmgr_stats", 8, "obj[]", 256, () => XLogRecStats], ["record_stats", 6152, "arr[]", 256, () => [[256,16], XLogRecStats]]];
}
