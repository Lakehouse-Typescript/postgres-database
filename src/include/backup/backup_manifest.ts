import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { BufFile } from '../../backend/storage/file/buffile.ts';
import type { pg_cryptohash_ctx } from '../../common/cryptohash.ts';
import type { pg_checksum_type } from '../common/checksum_helper.ts';

export type manifest_option = number;
export const MANIFEST_OPTION_YES: number = 0;
export const MANIFEST_OPTION_NO: number = 1;
export const MANIFEST_OPTION_FORCE_ENCODE: number = 2;
export type backup_manifest_option = number;

export class backup_manifest_info extends Struct {
  buffile: BufFile = null;
  checksum_type: pg_checksum_type = 0;
  manifest_ctx: pg_cryptohash_ctx = null;
  manifest_size: bigint = 0n;
  force_encode: boolean = false;
  first_file: boolean = false;
  still_checksumming: boolean = false;
  $copy(s: any): void { this.buffile = s.buffile; this.checksum_type = s.checksum_type; this.manifest_ctx = s.manifest_ctx; this.manifest_size = s.manifest_size; this.force_encode = s.force_encode; this.first_file = s.first_file; this.still_checksumming = s.still_checksumming; }
  $clear(): void { this.buffile = null; this.checksum_type = 0; this.manifest_ctx = null; this.manifest_size = 0n; this.force_encode = false; this.first_file = false; this.still_checksumming = false; }
  static at(p: backup_manifest_info, i: number): backup_manifest_info { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["buffile", 0, "ptr", 0], ["checksum_type", 8, "e32", 0], ["manifest_ctx", 16, "ptr", 0], ["manifest_size", 24, "u64", 0], ["force_encode", 32, "bool", 0], ["first_file", 33, "bool", 0], ["still_checksumming", 34, "bool", 0]];
}
