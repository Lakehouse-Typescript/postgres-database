import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { dshash_table, dshash_table_item } from '../../backend/lib/dshash.ts';
import type { dsa_pointer } from '../utils/dsa.ts';

export const DSHASH_HANDLE_INVALID = 0;
export const DSHASH_INSERT_NO_OOM = 1;
export type dshash_table_handle = number;
export type dshash_hash = number;
export type dshash_compare_function = (a0: any, a1: any, a2: number, a3: any) => number;
export type dshash_hash_function = (a0: any, a1: number, a2: any) => dshash_hash;
export type dshash_copy_function = (a0: any, a1: any, a2: number, a3: any) => void;

/**
 * The set of parameters needed to create or attach to a hash table.  The
 * tranche_id member does not need to be initialized when attaching to an
 * existing hash table.
 *
 * Compare, hash, and copy functions must be supplied even when attaching,
 * because we can't safely share function pointers between backends in general.
 * The user data pointer supplied to the create and attach functions will be
 * passed to these functions.
 */
export class dshash_parameters extends Struct {
  /** Size of the key (initial bytes of entry) */
  key_size: number = 0;
  /** Total size of entry */
  entry_size: number = 0;
  /** Compare function */
  compare_function: dshash_compare_function = null;
  /** Hash function */
  hash_function: dshash_hash_function = null;
  /** Copy function */
  copy_function: dshash_copy_function = null;
  /** The tranche ID to use for locks */
  tranche_id: number = 0;
  $copy(s: any): void { this.key_size = s.key_size; this.entry_size = s.entry_size; this.compare_function = s.compare_function; this.hash_function = s.hash_function; this.copy_function = s.copy_function; this.tranche_id = s.tranche_id; }
  $clear(): void { this.key_size = 0; this.entry_size = 0; this.compare_function = null; this.hash_function = null; this.copy_function = null; this.tranche_id = 0; }
  static at(p: dshash_parameters, i: number): dshash_parameters { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["key_size", 0, "un64", 0], ["entry_size", 8, "un64", 0], ["compare_function", 16, "ptr", 0], ["hash_function", 24, "ptr", 0], ["copy_function", 32, "ptr", 0], ["tranche_id", 40, "i32", 0]];
}

/**
 * Sequential scan state. The detail is exposed to let users know the storage
 * size but it should be considered as an opaque type by callers.
 */
export class dshash_seq_status extends Struct {
  /** dshash table working on */
  hash_table: dshash_table = null;
  /** bucket number we are at */
  curbucket: number = 0;
  /** total number of buckets in the dshash */
  nbuckets: number = 0;
  /** item we are currently at */
  curitem: dshash_table_item = null;
  /** dsa-pointer to the next item */
  pnextitem: dsa_pointer = 0;
  /** partition number we are at */
  curpartition: number = 0;
  /** locking mode */
  exclusive: boolean = false;
  $copy(s: any): void { this.hash_table = s.hash_table; this.curbucket = s.curbucket; this.nbuckets = s.nbuckets; this.curitem = s.curitem; this.pnextitem = s.pnextitem; this.curpartition = s.curpartition; this.exclusive = s.exclusive; }
  $clear(): void { this.hash_table = null; this.curbucket = 0; this.nbuckets = 0; this.curitem = null; this.pnextitem = 0; this.curpartition = 0; this.exclusive = false; }
  static at(p: dshash_seq_status, i: number): dshash_seq_status { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["hash_table", 0, "ptr", 0], ["curbucket", 8, "i32", 0], ["nbuckets", 12, "i32", 0], ["curitem", 16, "ptr", 0], ["pnextitem", 24, "u32", 0], ["curpartition", 28, "i32", 0], ["exclusive", 32, "bool", 0]];
}
