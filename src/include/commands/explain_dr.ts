import { BufferUsage } from '../executor/instrument.ts';
import { instr_time } from '../portability/instr_time.ts';
import { Layout, Struct, elemAt, memset } from '../../runtime/c.ts';

/** Instrumentation data for EXPLAIN's SERIALIZE option */
export class SerializeMetrics extends Struct {
  /** # of bytes serialized */
  bytesSent: bigint = 0n;
  /** time spent serializing */
  timeSpent: instr_time = new instr_time();
  /** buffers accessed during serialization */
  bufferUsage: BufferUsage = BufferUsage.alloc();
  $copy(s: any): void { this.bytesSent = s.bytesSent; this.timeSpent.$set(s.timeSpent); this.bufferUsage.$set(s.bufferUsage); }
  $clear(): void { this.bytesSent = 0n; this.timeSpent.$zero(); memset(this.bufferUsage, 0, BufferUsage.$size); }
  static at(p: SerializeMetrics, i: number): SerializeMetrics { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["bytesSent", 0, "u64", 0], ["timeSpent", 8, "obj", 0, () => instr_time], ["bufferUsage", 16, "mem", 0, () => BufferUsage]];
}
