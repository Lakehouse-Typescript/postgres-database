// The hash table of groups: simplehash.h with the slots taken apart. The hash
// values lie next to each other, and a slot gets its entry with its first group.
// Groups have the same places as in C, so they also come out in the same order.
import type { TupleHashEntryData } from '../include/nodes/execnodes.ts';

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
