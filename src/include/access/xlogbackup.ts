import { Layout, Ptr, Struct, elemAt, fieldBox, newBytes, setArr, zeroArr } from '../../runtime/c.ts';
import type { TimeLineID, XLogRecPtr } from './xlogdefs.ts';
import type { pg_time_t } from '../pgtime.ts';
import type { Arr } from '../../runtime/c.ts';

/** Structure to hold backup state. */
export class BackupState extends Struct {
  name: Ptr = newBytes(1025);
  /** backup start WAL location */
  startpoint$v: XLogRecPtr = 0;
  startpoint$p: Arr<XLogRecPtr> = null;
  get startpoint(): XLogRecPtr { const p = this.startpoint$p; return p === null ? this.startpoint$v : p[0]; }
  set startpoint(v: XLogRecPtr) { const p = this.startpoint$p; if (p === null) this.startpoint$v = v; else p[0] = v; }
  get startpoint$(): Arr<XLogRecPtr> { return (this.startpoint$p ??= fieldBox(this.startpoint$v, "un64")); }
  /** backup start TLI */
  starttli: TimeLineID = 0;
  /** last checkpoint location */
  checkpointloc: XLogRecPtr = 0;
  /** backup start time */
  starttime$v: pg_time_t = 0;
  starttime$p: Arr<pg_time_t> = null;
  get starttime(): pg_time_t { const p = this.starttime$p; return p === null ? this.starttime$v : p[0]; }
  set starttime(v: pg_time_t) { const p = this.starttime$p; if (p === null) this.starttime$v = v; else p[0] = v; }
  get starttime$(): Arr<pg_time_t> { return (this.starttime$p ??= fieldBox(this.starttime$v, "n64")); }
  /** backup started in recovery? */
  started_in_recovery: boolean = false;
  /** incremental based on backup at this LSN */
  istartpoint: XLogRecPtr = 0;
  /** incremental based on backup on this TLI */
  istarttli: TimeLineID = 0;
  /** backup stop WAL location */
  stoppoint: XLogRecPtr = 0;
  /** backup stop TLI */
  stoptli: TimeLineID = 0;
  /** backup stop time */
  stoptime$v: pg_time_t = 0;
  stoptime$p: Arr<pg_time_t> = null;
  get stoptime(): pg_time_t { const p = this.stoptime$p; return p === null ? this.stoptime$v : p[0]; }
  set stoptime(v: pg_time_t) { const p = this.stoptime$p; if (p === null) this.stoptime$v = v; else p[0] = v; }
  get stoptime$(): Arr<pg_time_t> { return (this.stoptime$p ??= fieldBox(this.stoptime$v, "n64")); }
  $copy(s: any): void { setArr(this.name, s.name, 1025); this.startpoint = s.startpoint; this.starttli = s.starttli; this.checkpointloc = s.checkpointloc; this.starttime = s.starttime; this.started_in_recovery = s.started_in_recovery; this.istartpoint = s.istartpoint; this.istarttli = s.istarttli; this.stoppoint = s.stoppoint; this.stoptli = s.stoptli; this.stoptime = s.stoptime; }
  $clear(): void { zeroArr(this.name, "mem", 1025, null); this.startpoint = 0; this.starttli = 0; this.checkpointloc = 0; this.starttime = 0; this.started_in_recovery = false; this.istartpoint = 0; this.istarttli = 0; this.stoppoint = 0; this.stoptli = 0; this.stoptime = 0; }
  static at(p: BackupState, i: number): BackupState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1112;
  static $layout: Layout = [["name", 0, "mem[]", 1025], ["startpoint", 1032, "un64", 0], ["starttli", 1040, "u32", 0], ["checkpointloc", 1048, "un64", 0], ["starttime", 1056, "n64", 0], ["started_in_recovery", 1064, "bool", 0], ["istartpoint", 1072, "un64", 0], ["istarttli", 1080, "u32", 0], ["stoppoint", 1088, "un64", 0], ["stoptli", 1096, "u32", 0], ["stoptime", 1104, "n64", 0]];
}
