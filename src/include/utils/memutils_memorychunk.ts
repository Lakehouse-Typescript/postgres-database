import { Layout, Struct, elemAt } from '../../runtime/c.ts';

export const MEMORYCHUNK_MAGIC = 12801723307472121760n;
export const MEMORYCHUNK_EXTERNAL_BASEBIT = 4;
export const MEMORYCHUNK_BLOCKOFFSET_BASEBIT = 34;
export const MEMORYCHUNK_VALUE_BASEBIT = 5;

export class MemoryChunk extends Struct {
  /** must be last */
  hdrmask: bigint = 0n;
  $copy(s: any): void { this.hdrmask = s.hdrmask; }
  $clear(): void { this.hdrmask = 0n; }
  static at(p: MemoryChunk, i: number): MemoryChunk { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["hdrmask", 0, "u64", 0]];
}
