import { Layout, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { Arr } from '../../runtime/c.ts';

export const FH_SIZEOF_ACCUM = 8;

export class fasthash_state extends Struct {
  accum$v: bigint = 0n;
  accum$p: Arr<bigint> = null;
  get accum(): bigint { const p = this.accum$p; return p === null ? this.accum$v : p[0]; }
  set accum(v: bigint) { const p = this.accum$p; if (p === null) this.accum$v = v; else p[0] = v; }
  get accum$(): Arr<bigint> { return (this.accum$p ??= fieldBox(this.accum$v, "u64")); }
  hash: bigint = 0n;
  $copy(s: any): void { this.accum = s.accum; this.hash = s.hash; }
  $clear(): void { this.accum = 0n; this.hash = 0n; }
  static at(p: fasthash_state, i: number): fasthash_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["accum", 0, "u64", 0], ["hash", 8, "u64", 0]];
}
