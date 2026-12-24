import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';

export type ArchiveStartupCB = (a0: ArchiveModuleState) => void;
export type ArchiveCheckConfiguredCB = (a0: ArchiveModuleState) => boolean;
export type ArchiveFileCB = (a0: ArchiveModuleState, a1: Ptr, a2: Ptr) => boolean;
export type ArchiveShutdownCB = (a0: ArchiveModuleState) => void;
export type ArchiveModuleInit = () => ArchiveModuleCallbacks;

export class ArchiveModuleState extends Struct {
  private_data: any = null;
  $copy(s: any): void { this.private_data = s.private_data; }
  $clear(): void { this.private_data = null; }
  static at(p: ArchiveModuleState, i: number): ArchiveModuleState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["private_data", 0, "ptr", 0]];
}

export class ArchiveModuleCallbacks extends Struct {
  startup_cb: ArchiveStartupCB = null;
  check_configured_cb: ArchiveCheckConfiguredCB = null;
  archive_file_cb: ArchiveFileCB = null;
  shutdown_cb: ArchiveShutdownCB = null;
  $copy(s: any): void { this.startup_cb = s.startup_cb; this.check_configured_cb = s.check_configured_cb; this.archive_file_cb = s.archive_file_cb; this.shutdown_cb = s.shutdown_cb; }
  $clear(): void { this.startup_cb = null; this.check_configured_cb = null; this.archive_file_cb = null; this.shutdown_cb = null; }
  static at(p: ArchiveModuleCallbacks, i: number): ArchiveModuleCallbacks { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["startup_cb", 0, "ptr", 0], ["check_configured_cb", 8, "ptr", 0], ["archive_file_cb", 16, "ptr", 0], ["shutdown_cb", 24, "ptr", 0]];
}
