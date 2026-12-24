import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { TimeLineID, XLogRecPtr } from '../access/xlogdefs.ts';
import type { pg_checksum_type } from './checksum_helper.ts';

export type json_manifest_version_callback = (a0: JsonManifestParseContext, a1: number) => void;
export type json_manifest_system_identifier_callback = (a0: JsonManifestParseContext, a1: bigint) => void;
export type json_manifest_per_file_callback = (a0: JsonManifestParseContext, a1: Ptr, a2: bigint, a3: pg_checksum_type, a4: number, a5: Ptr) => void;
export type json_manifest_per_wal_range_callback = (a0: JsonManifestParseContext, a1: TimeLineID, a2: XLogRecPtr, a3: XLogRecPtr) => void;
export type json_manifest_error_callback = (a0: JsonManifestParseContext, a1: Ptr | string, ...args: any[]) => void;

export class JsonManifestParseContext extends Struct {
  private_data: any = null;
  version_cb: json_manifest_version_callback = null;
  system_identifier_cb: json_manifest_system_identifier_callback = null;
  per_file_cb: json_manifest_per_file_callback = null;
  per_wal_range_cb: json_manifest_per_wal_range_callback = null;
  error_cb: json_manifest_error_callback = null;
  $copy(s: any): void { this.private_data = s.private_data; this.version_cb = s.version_cb; this.system_identifier_cb = s.system_identifier_cb; this.per_file_cb = s.per_file_cb; this.per_wal_range_cb = s.per_wal_range_cb; this.error_cb = s.error_cb; }
  $clear(): void { this.private_data = null; this.version_cb = null; this.system_identifier_cb = null; this.per_file_cb = null; this.per_wal_range_cb = null; this.error_cb = null; }
  static at(p: JsonManifestParseContext, i: number): JsonManifestParseContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["private_data", 0, "ptr", 0], ["version_cb", 8, "ptr", 0], ["system_identifier_cb", 16, "ptr", 0], ["per_file_cb", 24, "ptr", 0], ["per_wal_range_cb", 32, "ptr", 0], ["error_cb", 40, "ptr", 0]];
}
