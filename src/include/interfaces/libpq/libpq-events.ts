import { Layout, Struct, elemAt } from '../../../runtime/c.ts';
import type { PGconn, PGresult } from '../../../interfaces/libpq/libpq-int.ts';

/** Callback Event Ids */

export const PGEVT_REGISTER: number = 0;
export const PGEVT_CONNRESET: number = 1;
export const PGEVT_CONNDESTROY: number = 2;
export const PGEVT_RESULTCREATE: number = 3;
export const PGEVT_RESULTCOPY: number = 4;
export const PGEVT_RESULTDESTROY: number = 5;
export type PGEventProc = (a0: PGEventId, a1: any, a2: any) => number;
export type PGEventId = number;

export class PGEventRegister extends Struct {
  conn: PGconn = null;
  $copy(s: any): void { this.conn = s.conn; }
  $clear(): void { this.conn = null; }
  static at(p: PGEventRegister, i: number): PGEventRegister { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["conn", 0, "ptr", 0]];
}

export class PGEventConnReset extends Struct {
  conn: PGconn = null;
  $copy(s: any): void { this.conn = s.conn; }
  $clear(): void { this.conn = null; }
  static at(p: PGEventConnReset, i: number): PGEventConnReset { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["conn", 0, "ptr", 0]];
}

export class PGEventConnDestroy extends Struct {
  conn: PGconn = null;
  $copy(s: any): void { this.conn = s.conn; }
  $clear(): void { this.conn = null; }
  static at(p: PGEventConnDestroy, i: number): PGEventConnDestroy { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["conn", 0, "ptr", 0]];
}

export class PGEventResultCreate extends Struct {
  conn: PGconn = null;
  result: PGresult = null;
  $copy(s: any): void { this.conn = s.conn; this.result = s.result; }
  $clear(): void { this.conn = null; this.result = null; }
  static at(p: PGEventResultCreate, i: number): PGEventResultCreate { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["conn", 0, "ptr", 0], ["result", 8, "ptr", 0]];
}

export class PGEventResultCopy extends Struct {
  src: PGresult = null;
  dest: PGresult = null;
  $copy(s: any): void { this.src = s.src; this.dest = s.dest; }
  $clear(): void { this.src = null; this.dest = null; }
  static at(p: PGEventResultCopy, i: number): PGEventResultCopy { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["src", 0, "ptr", 0], ["dest", 8, "ptr", 0]];
}

export class PGEventResultDestroy extends Struct {
  result: PGresult = null;
  $copy(s: any): void { this.result = s.result; }
  $clear(): void { this.result = null; }
  static at(p: PGEventResultDestroy, i: number): PGEventResultDestroy { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["result", 0, "ptr", 0]];
}
