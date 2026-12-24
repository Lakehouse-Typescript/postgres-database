import { Layout, Struct, elemAt } from '../runtime/c.ts';

export const ZSTD_CLEVEL_DEFAULT = 3;
export const ZSTD_c_compressionLevel: number = 100;
export const ZSTD_c_enableLongDistanceMatching: number = 160;
export const ZSTD_c_nbWorkers: number = 400;
export const ZSTD_reset_session_only: number = 1;
export const ZSTD_e_continue: number = 0;
export const ZSTD_e_flush: number = 1;
export const ZSTD_e_end: number = 2;
export type ZSTD_cParameter = number;
export type ZSTD_ResetDirective = number;
export type ZSTD_EndDirective = number;

export class ZSTD_inBuffer extends Struct {
  src: any = null;
  size: number = 0;
  pos: number = 0;
  $copy(s: any): void { this.src = s.src; this.size = s.size; this.pos = s.pos; }
  $clear(): void { this.src = null; this.size = 0; this.pos = 0; }
  static at(p: ZSTD_inBuffer, i: number): ZSTD_inBuffer { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["src", 0, "ptr", 0], ["size", 8, "un64", 0], ["pos", 16, "un64", 0]];
}

export class ZSTD_outBuffer extends Struct {
  dst: any = null;
  size: number = 0;
  pos: number = 0;
  $copy(s: any): void { this.dst = s.dst; this.size = s.size; this.pos = s.pos; }
  $clear(): void { this.dst = null; this.size = 0; this.pos = 0; }
  static at(p: ZSTD_outBuffer, i: number): ZSTD_outBuffer { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["dst", 0, "ptr", 0], ["size", 8, "un64", 0], ["pos", 16, "un64", 0]];
}
