import { Datum, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { LogicalTape } from '../../backend/utils/sort/logtape.ts';
import type { Sharedsort, Tuplesortstate } from '../../backend/utils/sort/tuplesort.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { SortSupportData } from './sortsupport.ts';

export const TUPLESORT_NONE = 0;
export const TUPLESORT_ALLOWBOUNDED = 2;
export const TUPLESORT_RANDOMACCESS = 1;
export type SortTupleComparator = (a0: SortTuple, a1: SortTuple, a2: Tuplesortstate) => number;

/**
 * Tuplesort parallel coordination state, allocated by each participant in
 * local memory.  Participant caller initializes everything.  See usage notes
 * below.
 */
export class SortCoordinateData extends Struct {
  isWorker: boolean = false;
  nParticipants: number = 0;
  sharedsort: Sharedsort = null;
  $copy(s: any): void { this.isWorker = s.isWorker; this.nParticipants = s.nParticipants; this.sharedsort = s.sharedsort; }
  $clear(): void { this.isWorker = false; this.nParticipants = 0; this.sharedsort = null; }
  static at(p: SortCoordinateData, i: number): SortCoordinateData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["isWorker", 0, "bool", 0], ["nParticipants", 4, "i32", 0], ["sharedsort", 8, "ptr", 0]];
}

/**
 * The objects we actually sort are SortTuple structs.  These contain
 * a pointer to the tuple proper (might be a MinimalTuple or IndexTuple),
 * which is a separate palloc chunk --- we assume it is just one chunk and
 * can be freed by a simple pfree() (except during merge, where we use a
 * simple slab allocator, and during a non-bounded sort where we use a bump
 * allocator).  SortTuples also contain the tuple's first key column in
 * Datum/nullflag format, and a source/input tape number that tracks which
 * tape each heap element/slot belongs to during merging.
 *
 * Storing the first key column lets us save heap_getattr or index_getattr
 * calls during tuple comparisons.  We could extract and save all the key
 * columns not just the first, but this would increase code complexity and
 * overhead, and wouldn't actually save any comparison cycles in the common
 * case where the first key determines the comparison result.  Note that
 * for a pass-by-reference datatype, datum1 points into the "tuple" storage.
 *
 * There is one special case: when the sort support infrastructure provides an
 * "abbreviated key" representation, where the key is (typically) a pass by
 * value proxy for a pass by reference type.  In this case, the abbreviated key
 * is stored in datum1 in place of the actual first key column.
 *
 * When sorting single Datums, the data value is represented directly by
 * datum1/isnull1 for pass by value types (or null values).  If the datatype is
 * pass-by-reference and isnull1 is false, then "tuple" points to a separately
 * palloc'd data value, otherwise "tuple" is NULL.  The value of datum1 is then
 * either the same pointer as "tuple", or is an abbreviated key value as
 * described above.  Accordingly, "tuple" is always used in preference to
 * datum1 as the authoritative value for pass-by-reference cases.
 */
export class SortTuple extends Struct {
  /** the tuple itself */
  tuple: any = null;
  /** value of first key column */
  datum1: Datum = 0;
  /** is first key column NULL? */
  isnull1: boolean = false;
  /** chunk of datum1 for current radix sort pass */
  curbyte: number = 0;
  /** source tape number */
  srctape: number = 0;
  /** value of the second key column, null for NULL, undefined until it is needed */
  datum2: Datum = undefined;
  $copy(s: any): void { this.tuple = s.tuple; this.datum1 = s.datum1; this.isnull1 = s.isnull1; this.curbyte = s.curbyte; this.srctape = s.srctape; this.datum2 = s.datum2; }
  $clear(): void { this.tuple = null; this.datum1 = 0; this.isnull1 = false; this.curbyte = 0; this.srctape = 0; this.datum2 = undefined; }
  static at(p: SortTuple, i: number): SortTuple { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["tuple", 0, "ptr", 0], ["datum1", 8, "datum", 0], ["isnull1", 16, "bool", 0], ["curbyte", 17, "u8", 0], ["srctape", 20, "i32", 0]];
}

/**
 * The public part of a Tuple sort operation state.  This data structure
 * contains the definition of sort-variant-specific interface methods and
 * the part of Tuple sort operation state required by their implementations.
 */
export class TuplesortPublic extends Struct {
  comparetup: SortTupleComparator = null;
  comparetup_tiebreak: SortTupleComparator = null;
  removeabbrev: (a0: Tuplesortstate, a1: SortTuple, a2: number) => void = null;
  writetup: (a0: Tuplesortstate, a1: LogicalTape, a2: SortTuple) => void = null;
  readtup: (a0: Tuplesortstate, a1: SortTuple, a2: LogicalTape, a3: number) => void = null;
  freestate: (a0: Tuplesortstate) => void = null;
  maincontext: MemoryContextData = null;
  /** memory context holding most sort data */
  sortcontext: MemoryContextData = null;
  /** sub-context of sortcontext for tuple data */
  tuplecontext: MemoryContextData = null;
  haveDatum1: boolean = false;
  /** number of columns in sort key */
  nKeys: number = 0;
  /** array of length nKeys */
  sortKeys: SortSupportData = null;
  onlyKey: SortSupportData = null;
  /** Bitmask of flags used to setup sort */
  sortopt: number = 0;
  /** Can SortTuple.tuple ever be set? */
  tuples: boolean = false;
  /** Specific information for the sort variant */
  arg: any = null;
  $copy(s: any): void { this.comparetup = s.comparetup; this.comparetup_tiebreak = s.comparetup_tiebreak; this.removeabbrev = s.removeabbrev; this.writetup = s.writetup; this.readtup = s.readtup; this.freestate = s.freestate; this.maincontext = s.maincontext; this.sortcontext = s.sortcontext; this.tuplecontext = s.tuplecontext; this.haveDatum1 = s.haveDatum1; this.nKeys = s.nKeys; this.sortKeys = s.sortKeys; this.onlyKey = s.onlyKey; this.sortopt = s.sortopt; this.tuples = s.tuples; this.arg = s.arg; }
  $clear(): void { this.comparetup = null; this.comparetup_tiebreak = null; this.removeabbrev = null; this.writetup = null; this.readtup = null; this.freestate = null; this.maincontext = null; this.sortcontext = null; this.tuplecontext = null; this.haveDatum1 = false; this.nKeys = 0; this.sortKeys = null; this.onlyKey = null; this.sortopt = 0; this.tuples = false; this.arg = null; }
  static at(p: TuplesortPublic, i: number): TuplesortPublic { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["comparetup", 0, "ptr", 0], ["comparetup_tiebreak", 8, "ptr", 0], ["removeabbrev", 16, "ptr", 0], ["writetup", 24, "ptr", 0], ["readtup", 32, "ptr", 0], ["freestate", 40, "ptr", 0], ["maincontext", 48, "ptr", 0], ["sortcontext", 56, "ptr", 0], ["tuplecontext", 64, "ptr", 0], ["haveDatum1", 72, "bool", 0], ["nKeys", 76, "i32", 0], ["sortKeys", 80, "ptr", 0], ["onlyKey", 88, "ptr", 0], ["sortopt", 96, "i32", 0], ["tuples", 100, "bool", 0], ["arg", 104, "ptr", 0]];
}
