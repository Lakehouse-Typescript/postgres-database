import { MemoryContextSizeFailure } from '../../backend/utils/mmgr/mcxt.ts';
import { MCXT_ALLOC_HUGE } from './palloc.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';

export function MemoryContextCheckSize(context: MemoryContextData, size: number, flags: number): void {
  if (!(size <= 0x3fffffff)) {
    if ((flags & MCXT_ALLOC_HUGE) === 0 || !(size <= 9223372036854775807)) {
      MemoryContextSizeFailure(context, size, flags);
    }
  }
}
