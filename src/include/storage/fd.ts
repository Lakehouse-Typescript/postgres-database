import { Layout, Struct, elemAt } from '../../runtime/c.ts';

export const IO_DIRECT_WAL_INIT = 4;
export const PG_O_DIRECT = 0;
export const IO_DIRECT_WAL = 2;
export const IO_DIRECT_DATA = 1;
export const DEFAULT_FILE_EXTEND_METHOD = 0;
export type FileExtendMethod = number;
export const FILE_EXTEND_METHOD_WRITE_ZEROS: number = 0;
export type File = number;

export class Anon_fd_h_241 extends Struct {
  a: number = 0;
  $copy(s: any): void { this.a = s.a; }
  $clear(): void { this.a = 0; }
  static at(p: Anon_fd_h_241, i: number): Anon_fd_h_241 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1;
  static $layout: Layout = [["a", 0, "i8", 0]];
}
