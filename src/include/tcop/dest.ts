import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { TupleTableSlot } from '../executor/tuptable.ts';

/**
 *   CommandDest is a simplistic means of identifying the desired
 *   destination.  Someday this will probably need to be improved.
 *
 * Note: only the values DestNone, DestDebug, DestRemote are legal for the
 * global variable whereToSendOutput.   The other values may be used
 * as the destination for individual commands.
 */

export const DestNone: number = 0;
export const DestDebug: number = 1;
export const DestRemote: number = 2;
export const DestRemoteExecute: number = 3;
export const DestRemoteSimple: number = 4;
export const DestSPI: number = 5;
export const DestTuplestore: number = 6;
export const DestIntoRel: number = 7;
export const DestCopyOut: number = 8;
export const DestSQLFunction: number = 9;
export const DestTransientRel: number = 10;
export const DestTupleQueue: number = 11;
export const DestExplainSerialize: number = 12;
export type CommandDest = number;

export class DestReceiver extends Struct {
  receiveSlot: (a0: TupleTableSlot, a1: DestReceiver) => boolean = null;
  rStartup: (a0: DestReceiver, a1: number, a2: TupleDescData) => void = null;
  rShutdown: (a0: DestReceiver) => void = null;
  rDestroy: (a0: DestReceiver) => void = null;
  mydest: CommandDest = 0;
  $copy(s: any): void { this.receiveSlot = s.receiveSlot; this.rStartup = s.rStartup; this.rShutdown = s.rShutdown; this.rDestroy = s.rDestroy; this.mydest = s.mydest; }
  $clear(): void { this.receiveSlot = null; this.rStartup = null; this.rShutdown = null; this.rDestroy = null; this.mydest = 0; }
  static at(p: DestReceiver, i: number): DestReceiver { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["receiveSlot", 0, "ptr", 0], ["rStartup", 8, "ptr", 0], ["rShutdown", 16, "ptr", 0], ["rDestroy", 24, "ptr", 0], ["mydest", 32, "e32", 0]];
}
