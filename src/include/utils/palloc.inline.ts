import { CurrentMemoryContext, set_CurrentMemoryContext } from '../../backend/utils/mmgr/mcxt.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';

export function MemoryContextSwitchTo(context: MemoryContextData): MemoryContextData {
  const old: MemoryContextData = CurrentMemoryContext;
  set_CurrentMemoryContext(context);
  return old;
}
