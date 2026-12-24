import { ConditionVariable } from '../storage/condition_variable.ts';
import { Latch } from '../storage/latch.ts';
import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, reserve, reserved } from '../../runtime/c.ts';
import type { TimeLineID, XLogRecPtr } from './xlogdefs.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { slock_t } from '../storage/s_lock.ts';

/** Recovery pause states */

export const RECOVERY_NOT_PAUSED: number = 0;
export const RECOVERY_PAUSE_REQUESTED: number = 1;
export const RECOVERY_PAUSED: number = 2;

/** Recovery target action. */

export type RecoveryTargetAction = number;
export const RECOVERY_TARGET_ACTION_PAUSE: number = 0;
export const RECOVERY_TARGET_ACTION_PROMOTE: number = 1;
export const RECOVERY_TARGET_ACTION_SHUTDOWN: number = 2;

/**
 * Recovery target type.
 * Only set during a Point in Time recovery, not when in standby mode.
 */

export const RECOVERY_TARGET_UNSET: number = 0;
export const RECOVERY_TARGET_XID: number = 1;
export const RECOVERY_TARGET_TIME: number = 2;
export const RECOVERY_TARGET_NAME: number = 3;
export const RECOVERY_TARGET_LSN: number = 4;
export const RECOVERY_TARGET_IMMEDIATE: number = 5;

/** Recovery target TimeLine goal */

export const RECOVERY_TARGET_TIMELINE_CONTROLFILE: number = 0;
export const RECOVERY_TARGET_TIMELINE_LATEST: number = 1;
export const RECOVERY_TARGET_TIMELINE_NUMERIC: number = 2;
export type RecoveryPauseState = number;
export type RecoveryTargetType = number;
export type RecoveryTargetTimeLineGoal = number;

/** Shared-memory state for WAL recovery. */
export class XLogRecoveryCtlData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get SharedHotStandbyActive(): boolean { return this.$m.getBool(this.$o); }
  set SharedHotStandbyActive(v: boolean) { this.$m.setBool(this.$o, v); }
  get SharedPromoteIsTriggered(): boolean { return this.$m.getBool(this.$o + 1); }
  set SharedPromoteIsTriggered(v: boolean) { this.$m.setBool(this.$o + 1, v); }
  get SharedRecoverySubtransInitialized(): boolean { return this.$m.getBool(this.$o + 2); }
  set SharedRecoverySubtransInitialized(v: boolean) { this.$m.setBool(this.$o + 2, v); }
  get recoveryWakeupLatch(): Latch { return new Latch(this.$m, this.$o + 4); }
  set recoveryWakeupLatch(v: Latch) { this.recoveryWakeupLatch.$set(v); }
  /** start position */
  get lastReplayedReadRecPtr(): XLogRecPtr { return this.$m.getUn64(this.$o + 24); }
  set lastReplayedReadRecPtr(v: XLogRecPtr) { this.$m.setUn64(this.$o + 24, v); }
  /** end+1 position */
  get lastReplayedEndRecPtr(): XLogRecPtr { return this.$m.getUn64(this.$o + 32); }
  set lastReplayedEndRecPtr(v: XLogRecPtr) { this.$m.setUn64(this.$o + 32, v); }
  /** timeline */
  get lastReplayedTLI(): TimeLineID { return this.$m.getU32(this.$o + 40); }
  set lastReplayedTLI(v: TimeLineID) { this.$m.setU32(this.$o + 40, v); }
  get replayEndRecPtr(): XLogRecPtr { return this.$m.getUn64(this.$o + 48); }
  set replayEndRecPtr(v: XLogRecPtr) { this.$m.setUn64(this.$o + 48, v); }
  get replayEndTLI(): TimeLineID { return this.$m.getU32(this.$o + 56); }
  set replayEndTLI(v: TimeLineID) { this.$m.setU32(this.$o + 56, v); }
  get recoveryLastXTime(): TimestampTz { return this.$m.getI64(this.$o + 64); }
  set recoveryLastXTime(v: TimestampTz) { this.$m.setI64(this.$o + 64, v); }
  get currentChunkStartTime(): TimestampTz { return this.$m.getI64(this.$o + 72); }
  set currentChunkStartTime(v: TimestampTz) { this.$m.setI64(this.$o + 72, v); }
  get recoveryPauseState(): RecoveryPauseState { return this.$m.getI32(this.$o + 80); }
  set recoveryPauseState(v: RecoveryPauseState) { this.$m.setI32(this.$o + 80, v); }
  get recoveryNotPausedCV(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 84); }
  set recoveryNotPausedCV(v: ConditionVariable) { this.recoveryNotPausedCV.$set(v); }
  /** locks shared variables shown above */
  get info_lck(): slock_t { return this.$m.getI32(this.$o + 96); }
  set info_lck(v: slock_t) { this.$m.setI32(this.$o + 96, v); }
  static of(p: any): XLogRecoveryCtlData { return p === null || p.constructor === XLogRecoveryCtlData ? p : p.$m !== undefined ? new XLogRecoveryCtlData(p.$m, p.$o) : asView(XLogRecoveryCtlData, p); }
  static at(p: Ptr, i: number): XLogRecoveryCtlData { return new XLogRecoveryCtlData(p.$m, p.$o + i * 104); }
  static from(p: Ptr, n: number): XLogRecoveryCtlData { return new XLogRecoveryCtlData(p.$m, p.$o + n); }
  static alloc(n: number = 104): XLogRecoveryCtlData { const o = reserve(n); return new XLogRecoveryCtlData(reserved, o); }
  static palloc(n: number = 104): XLogRecoveryCtlData { const o = allocator.take(allocator.current(), n); return new XLogRecoveryCtlData(reserved, o); }
  static $size = 104;
}

/**
 * FinishWalRecovery() returns this.  It contains information about the point
 * where recovery ended, and why it ended.
 */
export class EndOfWalRecoveryInfo extends Struct {
  /** start of last valid or applied record */
  lastRec: XLogRecPtr = 0;
  lastRecTLI: TimeLineID = 0;
  /** end of last valid or applied record */
  endOfLog: XLogRecPtr = 0;
  endOfLogTLI: TimeLineID = 0;
  /** LSN of page that contains endOfLog */
  lastPageBeginPtr: XLogRecPtr = 0;
  /** copy of the last page, up to endOfLog */
  lastPage: Ptr = null;
  abortedRecPtr: XLogRecPtr = 0;
  missingContrecPtr: XLogRecPtr = 0;
  recoveryStopReason: Ptr = null;
  standby_signal_file_found: boolean = false;
  recovery_signal_file_found: boolean = false;
  $copy(s: any): void { this.lastRec = s.lastRec; this.lastRecTLI = s.lastRecTLI; this.endOfLog = s.endOfLog; this.endOfLogTLI = s.endOfLogTLI; this.lastPageBeginPtr = s.lastPageBeginPtr; this.lastPage = s.lastPage; this.abortedRecPtr = s.abortedRecPtr; this.missingContrecPtr = s.missingContrecPtr; this.recoveryStopReason = s.recoveryStopReason; this.standby_signal_file_found = s.standby_signal_file_found; this.recovery_signal_file_found = s.recovery_signal_file_found; }
  $clear(): void { this.lastRec = 0; this.lastRecTLI = 0; this.endOfLog = 0; this.endOfLogTLI = 0; this.lastPageBeginPtr = 0; this.lastPage = null; this.abortedRecPtr = 0; this.missingContrecPtr = 0; this.recoveryStopReason = null; this.standby_signal_file_found = false; this.recovery_signal_file_found = false; }
  static at(p: EndOfWalRecoveryInfo, i: number): EndOfWalRecoveryInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["lastRec", 0, "un64", 0], ["lastRecTLI", 8, "u32", 0], ["endOfLog", 16, "un64", 0], ["endOfLogTLI", 24, "u32", 0], ["lastPageBeginPtr", 32, "un64", 0], ["lastPage", 40, "ptr", 0], ["abortedRecPtr", 48, "un64", 0], ["missingContrecPtr", 56, "un64", 0], ["recoveryStopReason", 64, "ptr", 0], ["standby_signal_file_found", 72, "bool", 0], ["recovery_signal_file_found", 73, "bool", 0]];
}
