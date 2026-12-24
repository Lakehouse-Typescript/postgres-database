import { instr_time, instr_time$V } from '../portability/instr_time.ts';
import { Layout, Mem, Ptr, Struct, View, allocator, asView, bare, elemAt, memset, reserve, reserved } from '../../runtime/c.ts';
import type { PgStat_Counter } from '../pgstat.ts';

/** Flag bits included in InstrAlloc's instrument_options bitmask */

export type InstrumentOption = number;
export const INSTRUMENT_TIMER: number = 1;
export const INSTRUMENT_BUFFERS: number = 2;
export const INSTRUMENT_ROWS: number = 4;
export const INSTRUMENT_WAL: number = 8;
export const INSTRUMENT_IO: number = 16;
export const INSTRUMENT_ALL: number = 2147483647;

/**
 * BufferUsage and WalUsage counters keep being incremented infinitely,
 * i.e., must never be reset to zero, so that we can calculate how much
 * the counters are incremented in an arbitrary period.
 */
export class BufferUsage extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** # of shared buffer hits */
  get shared_blks_hit(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set shared_blks_hit(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  /** # of shared disk blocks read */
  get shared_blks_read(): PgStat_Counter { return this.$m.getN64(this.$o + 8); }
  set shared_blks_read(v: PgStat_Counter) { this.$m.setN64(this.$o + 8, v); }
  /** # of shared blocks dirtied */
  get shared_blks_dirtied(): PgStat_Counter { return this.$m.getN64(this.$o + 16); }
  set shared_blks_dirtied(v: PgStat_Counter) { this.$m.setN64(this.$o + 16, v); }
  /** # of shared disk blocks written */
  get shared_blks_written(): PgStat_Counter { return this.$m.getN64(this.$o + 24); }
  set shared_blks_written(v: PgStat_Counter) { this.$m.setN64(this.$o + 24, v); }
  /** # of local buffer hits */
  get local_blks_hit(): PgStat_Counter { return this.$m.getN64(this.$o + 32); }
  set local_blks_hit(v: PgStat_Counter) { this.$m.setN64(this.$o + 32, v); }
  /** # of local disk blocks read */
  get local_blks_read(): PgStat_Counter { return this.$m.getN64(this.$o + 40); }
  set local_blks_read(v: PgStat_Counter) { this.$m.setN64(this.$o + 40, v); }
  /** # of local blocks dirtied */
  get local_blks_dirtied(): PgStat_Counter { return this.$m.getN64(this.$o + 48); }
  set local_blks_dirtied(v: PgStat_Counter) { this.$m.setN64(this.$o + 48, v); }
  /** # of local disk blocks written */
  get local_blks_written(): PgStat_Counter { return this.$m.getN64(this.$o + 56); }
  set local_blks_written(v: PgStat_Counter) { this.$m.setN64(this.$o + 56, v); }
  /** # of temp blocks read */
  get temp_blks_read(): PgStat_Counter { return this.$m.getN64(this.$o + 64); }
  set temp_blks_read(v: PgStat_Counter) { this.$m.setN64(this.$o + 64, v); }
  /** # of temp blocks written */
  get temp_blks_written(): PgStat_Counter { return this.$m.getN64(this.$o + 72); }
  set temp_blks_written(v: PgStat_Counter) { this.$m.setN64(this.$o + 72, v); }
  /** time spent reading shared blocks */
  get shared_blk_read_time(): instr_time { return new instr_time$V(this.$m, this.$o + 80) as any as instr_time; }
  set shared_blk_read_time(v: instr_time) { this.shared_blk_read_time.$set(v); }
  /** time spent writing shared blocks */
  get shared_blk_write_time(): instr_time { return new instr_time$V(this.$m, this.$o + 88) as any as instr_time; }
  set shared_blk_write_time(v: instr_time) { this.shared_blk_write_time.$set(v); }
  /** time spent reading local blocks */
  get local_blk_read_time(): instr_time { return new instr_time$V(this.$m, this.$o + 96) as any as instr_time; }
  set local_blk_read_time(v: instr_time) { this.local_blk_read_time.$set(v); }
  /** time spent writing local blocks */
  get local_blk_write_time(): instr_time { return new instr_time$V(this.$m, this.$o + 104) as any as instr_time; }
  set local_blk_write_time(v: instr_time) { this.local_blk_write_time.$set(v); }
  /** time spent reading temp blocks */
  get temp_blk_read_time(): instr_time { return new instr_time$V(this.$m, this.$o + 112) as any as instr_time; }
  set temp_blk_read_time(v: instr_time) { this.temp_blk_read_time.$set(v); }
  /** time spent writing temp blocks */
  get temp_blk_write_time(): instr_time { return new instr_time$V(this.$m, this.$o + 120) as any as instr_time; }
  set temp_blk_write_time(v: instr_time) { this.temp_blk_write_time.$set(v); }
  static of(p: any): BufferUsage { return p === null || p.constructor === BufferUsage ? p : p.$m !== undefined ? new BufferUsage(p.$m, p.$o) : asView(BufferUsage, p); }
  static at(p: Ptr, i: number): BufferUsage { return new BufferUsage(p.$m, p.$o + i * 128); }
  static from(p: Ptr, n: number): BufferUsage { return new BufferUsage(p.$m, p.$o + n); }
  static alloc(n: number = 128): BufferUsage { const o = reserve(n); return new BufferUsage(reserved, o); }
  static palloc(n: number = 128): BufferUsage { const o = allocator.take(allocator.current(), n); return new BufferUsage(reserved, o); }
  static $size = 128;
}

/**
 * WalUsage tracks only WAL activity like WAL records generation that
 * can be measured per query and is displayed by EXPLAIN command,
 * pg_stat_statements extension, etc. It does not track other WAL activity
 * like WAL writes that it's not worth measuring per query. That's tracked
 * by WAL global statistics counters in WalStats, instead.
 */
export class WalUsage extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** # of WAL records produced */
  get wal_records(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set wal_records(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  /** # of WAL full page images produced */
  get wal_fpi(): PgStat_Counter { return this.$m.getN64(this.$o + 8); }
  set wal_fpi(v: PgStat_Counter) { this.$m.setN64(this.$o + 8, v); }
  /** size of WAL records produced */
  get wal_bytes(): PgStat_Counter { return this.$m.getUn64(this.$o + 16); }
  set wal_bytes(v: PgStat_Counter) { this.$m.setUn64(this.$o + 16, v); }
  /** size of WAL full page images produced */
  get wal_fpi_bytes(): PgStat_Counter { return this.$m.getUn64(this.$o + 24); }
  set wal_fpi_bytes(v: PgStat_Counter) { this.$m.setUn64(this.$o + 24, v); }
  /** # of times the WAL buffers became full */
  get wal_buffers_full(): PgStat_Counter { return this.$m.getN64(this.$o + 32); }
  set wal_buffers_full(v: PgStat_Counter) { this.$m.setN64(this.$o + 32, v); }
  static of(p: any): WalUsage { return p === null || p.constructor === WalUsage ? p : p.$m !== undefined ? new WalUsage(p.$m, p.$o) : asView(WalUsage, p); }
  static at(p: Ptr, i: number): WalUsage { return new WalUsage(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): WalUsage { return new WalUsage(p.$m, p.$o + n); }
  static alloc(n: number = 40): WalUsage { const o = reserve(n); return new WalUsage(reserved, o); }
  static palloc(n: number = 40): WalUsage { const o = allocator.take(allocator.current(), n); return new WalUsage(reserved, o); }
  static $size = 40;
}

/**
 * General purpose instrumentation that can capture time and WAL/buffer usage
 *
 * Initialized through InstrAlloc, followed by one or more calls to a pair of
 * InstrStart/InstrStop (activity is measured in between).
 */
export class Instrumentation extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** true if we need timer data */
  get need_timer(): boolean { return this.$m.getBool(this.$o); }
  set need_timer(v: boolean) { this.$m.setBool(this.$o, v); }
  /** true if we need buffer usage data */
  get need_bufusage(): boolean { return this.$m.getBool(this.$o + 1); }
  set need_bufusage(v: boolean) { this.$m.setBool(this.$o + 1, v); }
  /** true if we need WAL usage data */
  get need_walusage(): boolean { return this.$m.getBool(this.$o + 2); }
  set need_walusage(v: boolean) { this.$m.setBool(this.$o + 2, v); }
  /** start time of last InstrStart */
  get starttime(): instr_time { return new instr_time$V(this.$m, this.$o + 8) as any as instr_time; }
  set starttime(v: instr_time) { this.starttime.$set(v); }
  /** buffer usage at start */
  get bufusage_start(): BufferUsage { return new BufferUsage(this.$m, this.$o + 16); }
  set bufusage_start(v: BufferUsage) { this.bufusage_start.$set(v); }
  /** WAL usage at start */
  get walusage_start(): WalUsage { return new WalUsage(this.$m, this.$o + 144); }
  set walusage_start(v: WalUsage) { this.walusage_start.$set(v); }
  /** total runtime */
  get total(): instr_time { return new instr_time$V(this.$m, this.$o + 184) as any as instr_time; }
  set total(v: instr_time) { this.total.$set(v); }
  /** total buffer usage */
  get bufusage(): BufferUsage { return new BufferUsage(this.$m, this.$o + 192); }
  set bufusage(v: BufferUsage) { this.bufusage.$set(v); }
  /** total WAL usage */
  get walusage(): WalUsage { return new WalUsage(this.$m, this.$o + 320); }
  set walusage(v: WalUsage) { this.walusage.$set(v); }
  static of(p: any): Instrumentation { return p === null || p.constructor === Instrumentation ? p : p.$m !== undefined ? new Instrumentation(p.$m, p.$o) : asView(Instrumentation, p); }
  static at(p: Ptr, i: number): Instrumentation { return new Instrumentation(p.$m, p.$o + i * 360); }
  static from(p: Ptr, n: number): Instrumentation { return new Instrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 360): Instrumentation { const o = reserve(n); return new Instrumentation(reserved, o); }
  static palloc(n: number = 360): Instrumentation { const o = allocator.take(allocator.current(), n); return new Instrumentation(reserved, o); }
  static $size = 360;
}

/** Specialized instrumentation for per-node execution statistics */
export class NodeInstrumentation extends bare(Instrumentation) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** true if node is in async mode */
  get async_mode(): boolean { return this.$m.getBool(this.$o + 360); }
  set async_mode(v: boolean) { this.$m.setBool(this.$o + 360, v); }
  /** true if we've completed first tuple */
  get running(): boolean { return this.$m.getBool(this.$o + 361); }
  set running(v: boolean) { this.$m.setBool(this.$o + 361, v); }
  /** accumulated runtime for this node */
  get counter(): instr_time { return new instr_time$V(this.$m, this.$o + 368) as any as instr_time; }
  set counter(v: instr_time) { this.counter.$set(v); }
  /** time for first tuple of this cycle */
  get firsttuple(): instr_time { return new instr_time$V(this.$m, this.$o + 376) as any as instr_time; }
  set firsttuple(v: instr_time) { this.firsttuple.$set(v); }
  /** # of tuples emitted so far this cycle */
  get tuplecount(): number { return this.$m.getF64(this.$o + 384); }
  set tuplecount(v: number) { this.$m.setF64(this.$o + 384, v); }
  /** total startup time */
  get startup(): instr_time { return new instr_time$V(this.$m, this.$o + 392) as any as instr_time; }
  set startup(v: instr_time) { this.startup.$set(v); }
  /** total tuples produced */
  get ntuples(): number { return this.$m.getF64(this.$o + 400); }
  set ntuples(v: number) { this.$m.setF64(this.$o + 400, v); }
  /** secondary node-specific tuple counter */
  get ntuples2(): number { return this.$m.getF64(this.$o + 408); }
  set ntuples2(v: number) { this.$m.setF64(this.$o + 408, v); }
  /** # of run cycles for this node */
  get nloops(): number { return this.$m.getF64(this.$o + 416); }
  set nloops(v: number) { this.$m.setF64(this.$o + 416, v); }
  /** # of tuples removed by scanqual or joinqual */
  get nfiltered1(): number { return this.$m.getF64(this.$o + 424); }
  set nfiltered1(v: number) { this.$m.setF64(this.$o + 424, v); }
  /** # of tuples removed by "other" quals */
  get nfiltered2(): number { return this.$m.getF64(this.$o + 432); }
  set nfiltered2(v: number) { this.$m.setF64(this.$o + 432, v); }
  static of(p: any): NodeInstrumentation { return p === null || p.constructor === NodeInstrumentation ? p : p.$m !== undefined ? new NodeInstrumentation(p.$m, p.$o) : asView(NodeInstrumentation, p); }
  static at(p: Ptr, i: number): NodeInstrumentation { return new NodeInstrumentation(p.$m, p.$o + i * 440); }
  static from(p: Ptr, n: number): NodeInstrumentation { return new NodeInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 440): NodeInstrumentation { const o = reserve(n); return new NodeInstrumentation(reserved, o); }
  static palloc(n: number = 440): NodeInstrumentation { const o = allocator.take(allocator.current(), n); return new NodeInstrumentation(reserved, o); }
  static $size = 440;
}

export class WorkerNodeInstrumentation extends Struct {
  /** # of structures that follow */
  num_workers: number = 0;
  instrument: NodeInstrumentation = null;
  $copy(s: any): void { this.num_workers = s.num_workers; }
  $clear(): void { this.num_workers = 0; }
  static at(p: WorkerNodeInstrumentation, i: number): WorkerNodeInstrumentation { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["num_workers", 0, "i32", 0], ["instrument", 8, "mem[]", -1, () => NodeInstrumentation]];
}

export class TriggerInstrumentation extends Struct {
  instr: Instrumentation = Instrumentation.alloc();
  firings: bigint = 0n;
  $copy(s: any): void { this.instr.$set(s.instr); this.firings = s.firings; }
  $clear(): void { memset(this.instr, 0, Instrumentation.$size); this.firings = 0n; }
  static at(p: TriggerInstrumentation, i: number): TriggerInstrumentation { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 368;
  static $layout: Layout = [["instr", 0, "mem", 0, () => Instrumentation], ["firings", 360, "i64", 0]];
}
