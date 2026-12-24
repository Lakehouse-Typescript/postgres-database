import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { TimeLineID, XLogRecPtr } from '../access/xlogdefs.ts';
import type { NodeTag } from './nodes.ts';
import type { List } from './pg_list.ts';

export const REPLICATION_KIND_PHYSICAL: number = 0;
export const REPLICATION_KIND_LOGICAL: number = 1;
export type ReplicationKind = number;

/** IDENTIFY_SYSTEM command */
export class IdentifySystemCmd extends Struct {
  type: NodeTag = 0;
  $copy(s: any): void { this.type = s.type; }
  $clear(): void { this.type = 0; }
  static at(p: IdentifySystemCmd, i: number): IdentifySystemCmd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["type", 0, "e32", 0]];
}

/** BASE_BACKUP command */
export class BaseBackupCmd extends Struct {
  type: NodeTag = 0;
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.options = s.options; }
  $clear(): void { this.type = 0; this.options = null; }
  static at(p: BaseBackupCmd, i: number): BaseBackupCmd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["options", 8, "ptr", 0]];
}

/** CREATE_REPLICATION_SLOT command */
export class CreateReplicationSlotCmd extends Struct {
  type: NodeTag = 0;
  slotname: Ptr = null;
  kind: ReplicationKind = 0;
  plugin: Ptr = null;
  temporary: boolean = false;
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.slotname = s.slotname; this.kind = s.kind; this.plugin = s.plugin; this.temporary = s.temporary; this.options = s.options; }
  $clear(): void { this.type = 0; this.slotname = null; this.kind = 0; this.plugin = null; this.temporary = false; this.options = null; }
  static at(p: CreateReplicationSlotCmd, i: number): CreateReplicationSlotCmd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["slotname", 8, "ptr", 0], ["kind", 16, "e32", 0], ["plugin", 24, "ptr", 0], ["temporary", 32, "bool", 0], ["options", 40, "ptr", 0]];
}

/** DROP_REPLICATION_SLOT command */
export class DropReplicationSlotCmd extends Struct {
  type: NodeTag = 0;
  slotname: Ptr = null;
  wait: boolean = false;
  $copy(s: any): void { this.type = s.type; this.slotname = s.slotname; this.wait = s.wait; }
  $clear(): void { this.type = 0; this.slotname = null; this.wait = false; }
  static at(p: DropReplicationSlotCmd, i: number): DropReplicationSlotCmd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["slotname", 8, "ptr", 0], ["wait", 16, "bool", 0]];
}

/** ALTER_REPLICATION_SLOT command */
export class AlterReplicationSlotCmd extends Struct {
  type: NodeTag = 0;
  slotname: Ptr = null;
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.slotname = s.slotname; this.options = s.options; }
  $clear(): void { this.type = 0; this.slotname = null; this.options = null; }
  static at(p: AlterReplicationSlotCmd, i: number): AlterReplicationSlotCmd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["slotname", 8, "ptr", 0], ["options", 16, "ptr", 0]];
}

/** START_REPLICATION command */
export class StartReplicationCmd extends Struct {
  type: NodeTag = 0;
  kind: ReplicationKind = 0;
  slotname: Ptr = null;
  timeline: TimeLineID = 0;
  startpoint: XLogRecPtr = 0;
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.kind = s.kind; this.slotname = s.slotname; this.timeline = s.timeline; this.startpoint = s.startpoint; this.options = s.options; }
  $clear(): void { this.type = 0; this.kind = 0; this.slotname = null; this.timeline = 0; this.startpoint = 0; this.options = null; }
  static at(p: StartReplicationCmd, i: number): StartReplicationCmd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["kind", 4, "e32", 0], ["slotname", 8, "ptr", 0], ["timeline", 16, "u32", 0], ["startpoint", 24, "un64", 0], ["options", 32, "ptr", 0]];
}

/** READ_REPLICATION_SLOT command */
export class ReadReplicationSlotCmd extends Struct {
  type: NodeTag = 0;
  slotname: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.slotname = s.slotname; }
  $clear(): void { this.type = 0; this.slotname = null; }
  static at(p: ReadReplicationSlotCmd, i: number): ReadReplicationSlotCmd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["slotname", 8, "ptr", 0]];
}

/** TIMELINE_HISTORY command */
export class TimeLineHistoryCmd extends Struct {
  type: NodeTag = 0;
  timeline: TimeLineID = 0;
  $copy(s: any): void { this.type = s.type; this.timeline = s.timeline; }
  $clear(): void { this.type = 0; this.timeline = 0; }
  static at(p: TimeLineHistoryCmd, i: number): TimeLineHistoryCmd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["type", 0, "e32", 0], ["timeline", 4, "u32", 0]];
}

/** UPLOAD_MANIFEST command */
export class UploadManifestCmd extends Struct {
  type: NodeTag = 0;
  $copy(s: any): void { this.type = s.type; }
  $clear(): void { this.type = 0; }
  static at(p: UploadManifestCmd, i: number): UploadManifestCmd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["type", 0, "e32", 0]];
}
