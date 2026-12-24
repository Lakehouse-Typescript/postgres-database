import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../../runtime/c.ts';

export const PIPE_PROTO_DEST_STDERR = 16;
export const PIPE_PROTO_DEST_CSVLOG = 32;
export const PIPE_PROTO_DEST_JSONLOG = 64;
export const PIPE_MAX_PAYLOAD = 4087;
export const PIPE_HEADER_SIZE = 9;
export const PIPE_PROTO_IS_LAST = 1;

export class PipeProtoHeader extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** always \0\0 */
  nuls$at(i: number): number { return this.$m.getI8(this.$o + i); }
  nuls$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get nuls(): Ptr { return new Ptr(this.$m, this.$o); }
  set nuls(v: Ptr) { setArr(this.nuls, v, 2); }
  /** size of this chunk (counts data only) */
  get len(): number { return this.$m.getU16(this.$o + 2); }
  set len(v: number) { this.$m.setU16(this.$o + 2, v); }
  /** writer's pid */
  get pid(): number { return this.$m.getI32(this.$o + 4); }
  set pid(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** bitmask of PIPE_PROTO_* */
  get flags(): number { return this.$m.getU8(this.$o + 8); }
  set flags(v: number) { this.$m.setU8(this.$o + 8, v); }
  /** data payload starts here */
  data$at(i: number): number { return this.$m.getI8(this.$o + 9 + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + 9 + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o + 9); }
  set data(v: Ptr) { setArr(this.data, v, -1); }
  static of(p: any): PipeProtoHeader { return p === null || p.constructor === PipeProtoHeader ? p : p.$m !== undefined ? new PipeProtoHeader(p.$m, p.$o) : asView(PipeProtoHeader, p); }
  static at(p: Ptr, i: number): PipeProtoHeader { return new PipeProtoHeader(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): PipeProtoHeader { return new PipeProtoHeader(p.$m, p.$o + n); }
  static alloc(n: number = 12): PipeProtoHeader { const o = reserve(n); return new PipeProtoHeader(reserved, o); }
  static palloc(n: number = 12): PipeProtoHeader { const o = allocator.take(allocator.current(), n); return new PipeProtoHeader(reserved, o); }
  static $size = 12;
}

export class PipeProtoChunk extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get proto(): PipeProtoHeader { return new PipeProtoHeader(this.$m, this.$o); }
  set proto(v: PipeProtoHeader) { this.proto.$set(v); }
  filler$at(i: number): number { return this.$m.getI8(this.$o + i); }
  filler$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get filler(): Ptr { return new Ptr(this.$m, this.$o); }
  set filler(v: Ptr) { setArr(this.filler, v, 4096); }
  static of(p: any): PipeProtoChunk { return p === null || p.constructor === PipeProtoChunk ? p : p.$m !== undefined ? new PipeProtoChunk(p.$m, p.$o) : asView(PipeProtoChunk, p); }
  static at(p: Ptr, i: number): PipeProtoChunk { return new PipeProtoChunk(p.$m, p.$o + i * 4096); }
  static from(p: Ptr, n: number): PipeProtoChunk { return new PipeProtoChunk(p.$m, p.$o + n); }
  static alloc(n: number = 4096): PipeProtoChunk { const o = reserve(n); return new PipeProtoChunk(reserved, o); }
  static palloc(n: number = 4096): PipeProtoChunk { const o = allocator.take(allocator.current(), n); return new PipeProtoChunk(reserved, o); }
  static $size = 4096;
}
