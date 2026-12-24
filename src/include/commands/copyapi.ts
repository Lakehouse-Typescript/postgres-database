import { Arr, Datum, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { CopyToStateData } from '../../backend/commands/copyto.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { CopyFromStateData } from './copyfrom_internal.ts';
import type { TupleTableSlot } from '../executor/tuptable.ts';
import type { FmgrInfo } from '../fmgr.ts';
import type { ExprContext } from '../nodes/execnodes.ts';
import type { Oid } from '../postgres_ext.ts';

/**
 * API structure for a COPY TO format implementation. Note this must be
 * allocated in a server-lifetime manner, typically as a static const struct.
 */
export class CopyToRoutine extends Struct {
  CopyToOutFunc: (a0: CopyToStateData, a1: Oid, a2: FmgrInfo) => void = null;
  CopyToStart: (a0: CopyToStateData, a1: TupleDescData) => void = null;
  CopyToOneRow: (a0: CopyToStateData, a1: TupleTableSlot) => void = null;
  CopyToEnd: (a0: CopyToStateData) => void = null;
  $copy(s: any): void { this.CopyToOutFunc = s.CopyToOutFunc; this.CopyToStart = s.CopyToStart; this.CopyToOneRow = s.CopyToOneRow; this.CopyToEnd = s.CopyToEnd; }
  $clear(): void { this.CopyToOutFunc = null; this.CopyToStart = null; this.CopyToOneRow = null; this.CopyToEnd = null; }
  static at(p: CopyToRoutine, i: number): CopyToRoutine { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["CopyToOutFunc", 0, "ptr", 0], ["CopyToStart", 8, "ptr", 0], ["CopyToOneRow", 16, "ptr", 0], ["CopyToEnd", 24, "ptr", 0]];
}

/**
 * API structure for a COPY FROM format implementation. Note this must be
 * allocated in a server-lifetime manner, typically as a static const struct.
 */
export class CopyFromRoutine extends Struct {
  CopyFromInFunc: (a0: CopyFromStateData, a1: Oid, a2: FmgrInfo, a3: Arr<Oid>) => void = null;
  CopyFromStart: (a0: CopyFromStateData, a1: TupleDescData) => void = null;
  CopyFromOneRow: (a0: CopyFromStateData, a1: ExprContext, a2: Arr<Datum>, a3: Arr<boolean>) => boolean = null;
  CopyFromEnd: (a0: CopyFromStateData) => void = null;
  $copy(s: any): void { this.CopyFromInFunc = s.CopyFromInFunc; this.CopyFromStart = s.CopyFromStart; this.CopyFromOneRow = s.CopyFromOneRow; this.CopyFromEnd = s.CopyFromEnd; }
  $clear(): void { this.CopyFromInFunc = null; this.CopyFromStart = null; this.CopyFromOneRow = null; this.CopyFromEnd = null; }
  static at(p: CopyFromRoutine, i: number): CopyFromRoutine { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["CopyFromInFunc", 0, "ptr", 0], ["CopyFromStart", 8, "ptr", 0], ["CopyFromOneRow", 16, "ptr", 0], ["CopyFromEnd", 24, "ptr", 0]];
}
