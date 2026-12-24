import { FullTransactionId } from '../access/transam.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { TimeLineID, XLogRecPtr } from '../access/xlogdefs.ts';
import type { MultiXactId, MultiXactOffset, TransactionId } from '../c.ts';
import type { pg_time_t } from '../pgtime.ts';
import type { pg_crc32c } from '../port/pg_crc32c.ts';
import type { Oid } from '../postgres_ext.ts';

export const XLOG_CHECKPOINT_SHUTDOWN = 0;
export const XLOG_CHECKPOINT_ONLINE = 16;
export const XLOG_NEXTOID = 48;
export const XLOG_RESTORE_POINT = 112;
export const XLOG_FPI = 176;
export const XLOG_FPI_FOR_HINT = 160;
export const XLOG_BACKUP_END = 80;
export const XLOG_PARAMETER_CHANGE = 96;
export const XLOG_FPW_CHANGE = 128;
export const XLOG_END_OF_RECOVERY = 144;
export const XLOG_OVERWRITE_CONTRECORD = 208;
export const XLOG_CHECKPOINT_REDO = 224;
export const XLOG_LOGICAL_DECODING_STATUS_CHANGE = 240;
export const XLOG_ASSIGN_LSN = 192;
export const XLOG_NOOP = 32;
export const XLOG_SWITCH = 64;
export const MOCK_AUTH_NONCE_LEN = 32;
export const PG_CONTROL_VERSION = 1905;
export const FLOATFORMAT_VALUE = 1234567;
export const PG_CONTROL_FILE_SIZE = 8192;

/**
 * System status indicator.  Note this is stored in pg_control; if you change
 * it, you must bump PG_CONTROL_VERSION
 */

export const DB_STARTUP: number = 0;
export const DB_SHUTDOWNED: number = 1;
export const DB_SHUTDOWNED_IN_RECOVERY: number = 2;
export const DB_SHUTDOWNING: number = 3;
export const DB_IN_CRASH_RECOVERY: number = 4;
export const DB_IN_ARCHIVE_RECOVERY: number = 5;
export const DB_IN_PRODUCTION: number = 6;
export type DBState = number;

/**
 * Body of CheckPoint XLOG records.  This is declared here because we keep
 * a copy of the latest one in pg_control for possible disaster recovery.
 * Changing this struct requires a PG_CONTROL_VERSION bump.
 */
export class CheckPoint extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get redo(): XLogRecPtr { return this.$m.getUn64(this.$o); }
  set redo(v: XLogRecPtr) { this.$m.setUn64(this.$o, v); }
  /** current TLI */
  get ThisTimeLineID(): TimeLineID { return this.$m.getU32(this.$o + 8); }
  set ThisTimeLineID(v: TimeLineID) { this.$m.setU32(this.$o + 8, v); }
  get PrevTimeLineID(): TimeLineID { return this.$m.getU32(this.$o + 12); }
  set PrevTimeLineID(v: TimeLineID) { this.$m.setU32(this.$o + 12, v); }
  /** current full_page_writes */
  get fullPageWrites(): boolean { return this.$m.getBool(this.$o + 16); }
  set fullPageWrites(v: boolean) { this.$m.setBool(this.$o + 16, v); }
  /** current wal_level */
  get wal_level(): number { return this.$m.getI32(this.$o + 20); }
  set wal_level(v: number) { this.$m.setI32(this.$o + 20, v); }
  /** current logical decoding status */
  get logicalDecodingEnabled(): boolean { return this.$m.getBool(this.$o + 24); }
  set logicalDecodingEnabled(v: boolean) { this.$m.setBool(this.$o + 24, v); }
  /** next free transaction ID */
  get nextXid(): FullTransactionId { return new FullTransactionId(this.$m, this.$o + 32); }
  set nextXid(v: FullTransactionId) { this.nextXid.$set(v); }
  /** next free OID */
  get nextOid(): Oid { return this.$m.getU32(this.$o + 40); }
  set nextOid(v: Oid) { this.$m.setU32(this.$o + 40, v); }
  /** next free MultiXactId */
  get nextMulti(): MultiXactId { return this.$m.getU32(this.$o + 44); }
  set nextMulti(v: MultiXactId) { this.$m.setU32(this.$o + 44, v); }
  /** next free MultiXact offset */
  get nextMultiOffset(): MultiXactOffset { return this.$m.getUn64(this.$o + 48); }
  set nextMultiOffset(v: MultiXactOffset) { this.$m.setUn64(this.$o + 48, v); }
  /** cluster-wide minimum datfrozenxid */
  get oldestXid(): TransactionId { return this.$m.getU32(this.$o + 56); }
  set oldestXid(v: TransactionId) { this.$m.setU32(this.$o + 56, v); }
  /** database with minimum datfrozenxid */
  get oldestXidDB(): Oid { return this.$m.getU32(this.$o + 60); }
  set oldestXidDB(v: Oid) { this.$m.setU32(this.$o + 60, v); }
  /** cluster-wide minimum datminmxid */
  get oldestMulti(): MultiXactId { return this.$m.getU32(this.$o + 64); }
  set oldestMulti(v: MultiXactId) { this.$m.setU32(this.$o + 64, v); }
  /** database with minimum datminmxid */
  get oldestMultiDB(): Oid { return this.$m.getU32(this.$o + 68); }
  set oldestMultiDB(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  /** time stamp of checkpoint */
  get time(): pg_time_t { return this.$m.getN64(this.$o + 72); }
  set time(v: pg_time_t) { this.$m.setN64(this.$o + 72, v); }
  get oldestCommitTsXid(): TransactionId { return this.$m.getU32(this.$o + 80); }
  set oldestCommitTsXid(v: TransactionId) { this.$m.setU32(this.$o + 80, v); }
  get newestCommitTsXid(): TransactionId { return this.$m.getU32(this.$o + 84); }
  set newestCommitTsXid(v: TransactionId) { this.$m.setU32(this.$o + 84, v); }
  get oldestActiveXid(): TransactionId { return this.$m.getU32(this.$o + 88); }
  set oldestActiveXid(v: TransactionId) { this.$m.setU32(this.$o + 88, v); }
  static of(p: any): CheckPoint { return p === null || p.constructor === CheckPoint ? p : p.$m !== undefined ? new CheckPoint(p.$m, p.$o) : asView(CheckPoint, p); }
  static at(p: Ptr, i: number): CheckPoint { return new CheckPoint(p.$m, p.$o + i * 96); }
  static from(p: Ptr, n: number): CheckPoint { return new CheckPoint(p.$m, p.$o + n); }
  static alloc(n: number = 96): CheckPoint { const o = reserve(n); return new CheckPoint(reserved, o); }
  static palloc(n: number = 96): CheckPoint { const o = allocator.take(allocator.current(), n); return new CheckPoint(reserved, o); }
  static $size = 96;
}

export class ControlFileData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get system_identifier(): bigint { return this.$m.getU64(this.$o); }
  set system_identifier(v: bigint) { this.$m.setU64(this.$o, v); }
  /** PG_CONTROL_VERSION */
  get pg_control_version(): number { return this.$m.getU32(this.$o + 8); }
  set pg_control_version(v: number) { this.$m.setU32(this.$o + 8, v); }
  /** see catversion.h */
  get catalog_version_no(): number { return this.$m.getU32(this.$o + 12); }
  set catalog_version_no(v: number) { this.$m.setU32(this.$o + 12, v); }
  /** see enum above */
  get state(): DBState { return this.$m.getI32(this.$o + 16); }
  set state(v: DBState) { this.$m.setI32(this.$o + 16, v); }
  /** time stamp of last pg_control update */
  get time(): pg_time_t { return this.$m.getN64(this.$o + 24); }
  set time(v: pg_time_t) { this.$m.setN64(this.$o + 24, v); }
  /** last check point record ptr */
  get checkPoint(): XLogRecPtr { return this.$m.getUn64(this.$o + 32); }
  set checkPoint(v: XLogRecPtr) { this.$m.setUn64(this.$o + 32, v); }
  /** copy of last check point record */
  get checkPointCopy(): CheckPoint { return new CheckPoint(this.$m, this.$o + 40); }
  set checkPointCopy(v: CheckPoint) { this.checkPointCopy.$set(v); }
  /** current fake LSN value, for unlogged rels */
  get unloggedLSN(): XLogRecPtr { return this.$m.getUn64(this.$o + 136); }
  set unloggedLSN(v: XLogRecPtr) { this.$m.setUn64(this.$o + 136, v); }
  get minRecoveryPoint(): XLogRecPtr { return this.$m.getUn64(this.$o + 144); }
  set minRecoveryPoint(v: XLogRecPtr) { this.$m.setUn64(this.$o + 144, v); }
  get minRecoveryPointTLI(): TimeLineID { return this.$m.getU32(this.$o + 152); }
  set minRecoveryPointTLI(v: TimeLineID) { this.$m.setU32(this.$o + 152, v); }
  get backupStartPoint(): XLogRecPtr { return this.$m.getUn64(this.$o + 160); }
  set backupStartPoint(v: XLogRecPtr) { this.$m.setUn64(this.$o + 160, v); }
  get backupEndPoint(): XLogRecPtr { return this.$m.getUn64(this.$o + 168); }
  set backupEndPoint(v: XLogRecPtr) { this.$m.setUn64(this.$o + 168, v); }
  get backupEndRequired(): boolean { return this.$m.getBool(this.$o + 176); }
  set backupEndRequired(v: boolean) { this.$m.setBool(this.$o + 176, v); }
  get wal_level(): number { return this.$m.getI32(this.$o + 180); }
  set wal_level(v: number) { this.$m.setI32(this.$o + 180, v); }
  get wal_log_hints(): boolean { return this.$m.getBool(this.$o + 184); }
  set wal_log_hints(v: boolean) { this.$m.setBool(this.$o + 184, v); }
  get MaxConnections(): number { return this.$m.getI32(this.$o + 188); }
  set MaxConnections(v: number) { this.$m.setI32(this.$o + 188, v); }
  get max_worker_processes(): number { return this.$m.getI32(this.$o + 192); }
  set max_worker_processes(v: number) { this.$m.setI32(this.$o + 192, v); }
  get max_wal_senders(): number { return this.$m.getI32(this.$o + 196); }
  set max_wal_senders(v: number) { this.$m.setI32(this.$o + 196, v); }
  get max_prepared_xacts(): number { return this.$m.getI32(this.$o + 200); }
  set max_prepared_xacts(v: number) { this.$m.setI32(this.$o + 200, v); }
  get max_locks_per_xact(): number { return this.$m.getI32(this.$o + 204); }
  set max_locks_per_xact(v: number) { this.$m.setI32(this.$o + 204, v); }
  get track_commit_timestamp(): boolean { return this.$m.getBool(this.$o + 208); }
  set track_commit_timestamp(v: boolean) { this.$m.setBool(this.$o + 208, v); }
  /** alignment requirement for tuples */
  get maxAlign(): number { return this.$m.getU32(this.$o + 212); }
  set maxAlign(v: number) { this.$m.setU32(this.$o + 212, v); }
  /** constant 1234567.0 */
  get floatFormat(): number { return this.$m.getF64(this.$o + 216); }
  set floatFormat(v: number) { this.$m.setF64(this.$o + 216, v); }
  /** data block size for this DB */
  get blcksz(): number { return this.$m.getU32(this.$o + 224); }
  set blcksz(v: number) { this.$m.setU32(this.$o + 224, v); }
  /** blocks per segment of large relation */
  get relseg_size(): number { return this.$m.getU32(this.$o + 228); }
  set relseg_size(v: number) { this.$m.setU32(this.$o + 228, v); }
  /** size of each SLRU segment */
  get slru_pages_per_segment(): number { return this.$m.getU32(this.$o + 232); }
  set slru_pages_per_segment(v: number) { this.$m.setU32(this.$o + 232, v); }
  /** block size within WAL files */
  get xlog_blcksz(): number { return this.$m.getU32(this.$o + 236); }
  set xlog_blcksz(v: number) { this.$m.setU32(this.$o + 236, v); }
  /** size of each WAL segment */
  get xlog_seg_size(): number { return this.$m.getU32(this.$o + 240); }
  set xlog_seg_size(v: number) { this.$m.setU32(this.$o + 240, v); }
  /** catalog name field width */
  get nameDataLen(): number { return this.$m.getU32(this.$o + 244); }
  set nameDataLen(v: number) { this.$m.setU32(this.$o + 244, v); }
  /** max number of columns in an index */
  get indexMaxKeys(): number { return this.$m.getU32(this.$o + 248); }
  set indexMaxKeys(v: number) { this.$m.setU32(this.$o + 248, v); }
  /** chunk size in TOAST tables */
  get toast_max_chunk_size(): number { return this.$m.getU32(this.$o + 252); }
  set toast_max_chunk_size(v: number) { this.$m.setU32(this.$o + 252, v); }
  /** chunk size in pg_largeobject */
  get loblksize(): number { return this.$m.getU32(this.$o + 256); }
  set loblksize(v: number) { this.$m.setU32(this.$o + 256, v); }
  /** float8, int8, etc pass-by-value? */
  get float8ByVal(): boolean { return this.$m.getBool(this.$o + 260); }
  set float8ByVal(v: boolean) { this.$m.setBool(this.$o + 260, v); }
  get data_checksum_version_init(): number { return this.$m.getU32(this.$o + 264); }
  set data_checksum_version_init(v: number) { this.$m.setU32(this.$o + 264, v); }
  get data_checksum_version(): number { return this.$m.getU32(this.$o + 268); }
  set data_checksum_version(v: number) { this.$m.setU32(this.$o + 268, v); }
  get default_char_signedness(): boolean { return this.$m.getBool(this.$o + 272); }
  set default_char_signedness(v: boolean) { this.$m.setBool(this.$o + 272, v); }
  mock_authentication_nonce$at(i: number): number { return this.$m.getI8(this.$o + 273 + i); }
  mock_authentication_nonce$put(i: number, v: number): number { this.$m.setI8(this.$o + 273 + i, v); return v; }
  get mock_authentication_nonce(): Ptr { return new Ptr(this.$m, this.$o + 273); }
  set mock_authentication_nonce(v: Ptr) { setArr(this.mock_authentication_nonce, v, 32); }
  get crc(): pg_crc32c { return this.$m.getU32(this.$o + 308); }
  set crc(v: pg_crc32c) { this.$m.setU32(this.$o + 308, v); }
  static of(p: any): ControlFileData { return p === null || p.constructor === ControlFileData ? p : p.$m !== undefined ? new ControlFileData(p.$m, p.$o) : asView(ControlFileData, p); }
  static at(p: Ptr, i: number): ControlFileData { return new ControlFileData(p.$m, p.$o + i * 312); }
  static from(p: Ptr, n: number): ControlFileData { return new ControlFileData(p.$m, p.$o + n); }
  static alloc(n: number = 312): ControlFileData { const o = reserve(n); return new ControlFileData(reserved, o); }
  static palloc(n: number = 312): ControlFileData { const o = allocator.take(allocator.current(), n); return new ControlFileData(reserved, o); }
  static $size = 312;
}
