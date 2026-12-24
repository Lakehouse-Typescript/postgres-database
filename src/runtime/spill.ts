// Changes of large transactions wait in a file until logical decoding gets to
// them. Only the process that wrote such a file reads it, so its layout is our
// own: plain fields, then the member of the union that the action uses.
import { Ptr, loadObj, storeObj, type Struct } from './c.ts';
import {
  REORDER_BUFFER_CHANGE_DELETE, REORDER_BUFFER_CHANGE_INSERT, REORDER_BUFFER_CHANGE_INTERNAL_SPEC_INSERT, REORDER_BUFFER_CHANGE_INTERNAL_TUPLECID,
  REORDER_BUFFER_CHANGE_INVALIDATION, REORDER_BUFFER_CHANGE_MESSAGE, REORDER_BUFFER_CHANGE_TRUNCATE, REORDER_BUFFER_CHANGE_UPDATE, type ReorderBufferChange,
} from '../include/replication/reorderbuffer.ts';

const SIZE = 0, LSN = 8, ACTION = 16, ORIGIN = 20, COMMAND = 24, HAS_OLD = 28, HAS_NEW = 29, MEMBER = 32;
function member(c: ReorderBufferChange): Struct | null {
  switch (c.action) {
    case REORDER_BUFFER_CHANGE_INSERT: case REORDER_BUFFER_CHANGE_UPDATE: case REORDER_BUFFER_CHANGE_DELETE: case REORDER_BUFFER_CHANGE_INTERNAL_SPEC_INSERT: return c.data.tp;
    case REORDER_BUFFER_CHANGE_TRUNCATE: return c.data.truncate;
    case REORDER_BUFFER_CHANGE_MESSAGE: return c.data.msg;
    case REORDER_BUFFER_CHANGE_INVALIDATION: return c.data.inval;
    case REORDER_BUFFER_CHANGE_INTERNAL_TUPLECID: return c.data.tuplecid;
    default: return null;
  }
}
/** Write the fixed part of a change that takes up `size` bytes in all. */
export function spilled_change_save(to: Ptr, size: number, c: ReorderBufferChange): void {
  const m = to.$m, o = to.$o, u = member(c); m.setN64(o + SIZE, size); m.setUn64(o + LSN, c.lsn); m.setI32(o + ACTION, c.action); m.setU16(o + ORIGIN, c.origin_id); m.setU32(o + COMMAND, c.data.command_id);
  m.setBool(o + HAS_OLD, u === c.data.$tp && c.data.tp.oldtuple !== null); m.setBool(o + HAS_NEW, u === c.data.$tp && c.data.tp.newtuple !== null); if (u !== null) storeObj(to.$add(MEMBER), u, (u.constructor as any).$size);
}
export function spilled_change_size(from: Ptr): number { return from.$m.getN64(from.$o + SIZE); }
export function spilled_change_has_old(from: Ptr): boolean { return from.$m.getBool(from.$o + HAS_OLD); }
export function spilled_change_has_new(from: Ptr): boolean { return from.$m.getBool(from.$o + HAS_NEW); }
export function spilled_change_load(c: ReorderBufferChange, from: Ptr): void {
  const m = from.$m, o = from.$o; c.lsn = m.getUn64(o + LSN); c.action = m.getI32(o + ACTION); c.origin_id = m.getU16(o + ORIGIN); c.data.command_id = m.getU32(o + COMMAND); const u = member(c); if (u !== null) loadObj(u, from.$add(MEMBER), (u.constructor as any).$size);
}
