import { Layout, Struct, bare, elemAt } from '../runtime/c.ts';

export const LZ4F_max256KB = 5;
export const LZ4F_VERSION = 100;
export type LZ4F_errorCode_t = number;

export class LZ4F_frameInfo_t extends Struct {
  blockSizeID: number = 0;
  $copy(s: any): void { this.blockSizeID = s.blockSizeID; }
  $clear(): void { this.blockSizeID = 0; }
  static at(p: LZ4F_frameInfo_t, i: number): LZ4F_frameInfo_t { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["blockSizeID", 0, "i32", 0]];
}

export class LZ4F_preferences_t extends bare(LZ4F_frameInfo_t) {
  compressionLevel: number = 0;
  constructor() { super(); this.blockSizeID = 0; }
  $copy(s: any): void { super.$copy(s); this.compressionLevel = s.compressionLevel; }
  $clear(): void { super.$clear(); this.compressionLevel = 0; }
  static at(p: LZ4F_preferences_t, i: number): LZ4F_preferences_t { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["compressionLevel", 4, "i32", 0]];
}
