// A slot that a relation keeps for the checks that need one for every row,
// such as those of unique indexes and foreign keys.
import type { RelationData } from '../include/utils/rel.ts';
import type { TupleTableSlot } from '../include/executor/tuptable.ts';
import { TopMemoryContext } from '../backend/utils/mmgr/mcxt.ts';
import { MemoryContextSwitchTo } from '../include/utils/palloc.inline.ts';
import { ExecClearTuple } from '../include/executor/tuptable.inline.ts';
import { DecrTupleDescRefCount } from '../backend/access/common/tupdesc.ts';
import { table_slot_create } from '../backend/access/table/tableam.ts';

/** Nobody else gets the slot until it is given back; after an error it is not. */
export function takeSlot(rel: RelationData): TupleTableSlot {
  const kept = rel.checkSlot$; rel.checkSlot$ = null; if (kept !== null && kept.tts_tupleDescriptor === rel.rd_att) return kept;
  const context = MemoryContextSwitchTo(TopMemoryContext), slot = table_slot_create(rel, null); MemoryContextSwitchTo(context);
  // it lasts as long as the relation, so it does not count as a use of the descriptor
  if (rel.rd_att.tdrefcount >= 0) DecrTupleDescRefCount(rel.rd_att); return slot;
}
export function giveSlot(rel: RelationData, slot: TupleTableSlot): void { ExecClearTuple(slot); if (slot.tts_tupleDescriptor === rel.rd_att) rel.checkSlot$ = slot; }
