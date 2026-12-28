// The hash table of groups: simplehash.h with the slots taken apart. The hash
// values lie next to each other, and a slot gets its entry with its first group.
// Groups have the same places as in C, so they also come out in the same order.
import { lookup_hash_entries, select_current_set } from '../backend/executor/nodeAgg.ts';
import type { AggStatePerGroupData } from '../include/executor/nodeAgg.ts';
import { slot_getsomeattrs } from '../include/executor/tuptable.inline.ts';
import type { AggState, TupleHashEntryData } from '../include/nodes/execnodes.ts';

// Built-in equality and hash function OIDs for keys stored as integers.
// Other operators can require collation, coercion or a user-defined function.
const HASH_BY_EQUALITY = new Map([
  [63, 449], [65, 450], [467, 949], // int2, int4, int8
  [60, 6417], [1086, 6415], // bool, date
  [2052, 2039], [1152, 6425], // timestamp, timestamptz
]);

/** Cache aggregate states for repeated keys during one hash table fill.
 * The executor still creates every group and determines the iteration order. */
export function groupLookup(state: AggState): () => void {
  const fallback = () => lookup_hash_entries(state);
  const h = state.perhash;
  if (state.num_hashes !== 1 || h.numCols !== 1) return fallback;
  if (HASH_BY_EQUALITY.get(h.eqfuncoids[0]) !== h.hashfunctions.fn_oid) return fallback;

  const table = h.hashtable.hashtab, column = h.hashGrpColIdxInput[0] - 1;
  // At most one cached group per KiB of hash memory, even with a bad estimate.
  const limit = Math.min(1024, Math.floor(state.hash_mem_limit / 1024));
  const groups = new Map<number | bigint | null, AggStatePerGroupData | null>();
  return () => {
    // The executor checks for growth even on hits. Spilled rows may have no group.
    if (state.hash_spill_mode || table.members > limit || table.members >= table.grow_threshold) return fallback();
    const slot = state.tmpcontext.ecxt_outertuple;
    slot_getsomeattrs(slot, h.largestGrpColIdx);
    const key = slot.tts_isnull[column] ? null : slot.tts_values[column];
    const group = groups.get(key);
    // DISTINCT has no transition state, so null is a valid hit.
    if (group !== undefined) {
      select_current_set(state, 0, true);
      state.hash_pergroup[0] = group;
    } else {
      fallback();
      if (!state.hash_spill_mode && groups.size < limit) groups.set(key, state.hash_pergroup[0]);
    }
  };
}

/** A table grows early when an entry ends up this far from its place, or so many have to move for it. */
export const MAX_DISTANCE = 25, MAX_MOVE = 150;

export class GroupTable {
  mask: number;
  used: Uint8Array;
  hashes: Uint32Array;
  entries: (TupleHashEntryData | null)[];
  constructor(size: number) {
    this.mask = size - 1; this.used = new Uint8Array(size); this.hashes = new Uint32Array(size);
    this.entries = new Array(size); for (let i = 0; i < size; i++) this.entries[i] = null;
  }
  put(at: number, hash: number, entry: TupleHashEntryData): void { this.used[at] = 1; this.hashes[at] = hash; this.entries[at] = entry; }
  /** Makes room at a slot: everything up to the next free one moves on by one. */
  shift(at: number, free: number): void {
    const { mask, used, hashes, entries } = this; used[free] = 1;
    while (free !== at) { const before = ((free - 1) & mask) >>> 0; hashes[free] = hashes[before]; entries[free] = entries[before]; free = before; }
  }
  /** Fills this table with the entries of a smaller one. */
  take(old: GroupTable): void {
    const size = old.mask + 1; let start = 0;
    // from an entry that is where it belongs on, all of them find their place without another one moving
    for (let i = 0; i < size; i++) if (old.used[i] === 0 || (old.hashes[i] & old.mask) >>> 0 === i) { start = i; break; }
    for (let i = 0, from = start; i < size; i++, from = from + 1 === size ? 0 : from + 1) {
      if (old.used[from] === 0) continue;
      const hash = old.hashes[from]; let at = (hash & this.mask) >>> 0;
      while (this.used[at] !== 0) at = ((at + 1) & this.mask) >>> 0;
      this.put(at, hash, old.entries[from]!);
    }
  }
  clear(): void { this.used.fill(0); this.entries.fill(null); }
}
