import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { Tuplesortstate } from '../../backend/utils/sort/tuplesort.ts';
import type { Oid } from '../postgres_ext.ts';

export const INDEX_CREATE_IS_PRIMARY = 1;
export const INDEX_CREATE_INVALID = 64;
export const INDEX_CREATE_CONCURRENT = 8;
export const INDEX_CREATE_PARTITIONED = 32;
export const INDEX_CREATE_SUPPRESS_PROGRESS = 128;
export const INDEX_CREATE_IF_NOT_EXISTS = 16;
export const INDEX_CREATE_ADD_CONSTRAINT = 2;
export const INDEX_CONSTR_CREATE_DEFERRABLE = 2;
export const INDEX_CREATE_DEFERRABLE = 256;
export const INDEX_CREATE_SKIP_BUILD = 4;
export const INDEX_CONSTR_CREATE_INIT_DEFERRED = 4;
export const INDEX_CONSTR_CREATE_MARK_AS_PRIMARY = 1;
export const INDEX_CONSTR_CREATE_WITHOUT_OVERLAPS = 32;
export const INDEX_CONSTR_CREATE_REMOVE_OLD_DEPS = 16;
export const INDEX_CONSTR_CREATE_UPDATE_INDEX = 8;
export const REINDEXOPT_REPORT_PROGRESS = 2;
export const REINDEXOPT_MISSING_OK = 4;
export const REINDEXOPT_VERBOSE = 1;
export const REINDEX_REL_SUPPRESS_INDEX_USE = 2;
export const REINDEX_REL_PROCESS_TOAST = 1;
export const REINDEX_REL_FORCE_INDEXES_UNLOGGED = 8;
export const REINDEX_REL_FORCE_INDEXES_PERMANENT = 16;
export const REINDEX_REL_CHECK_CONSTRAINTS = 4;
export const REINDEXOPT_CONCURRENTLY = 8;

/** Action code for index_set_state_flags */

export const INDEX_CREATE_SET_READY: number = 0;
export const INDEX_CREATE_SET_VALID: number = 1;
export const INDEX_DROP_CLEAR_VALID: number = 2;
export const INDEX_DROP_SET_DEAD: number = 3;
export type IndexStateFlagsAction = number;

/** options for REINDEX */
export class ReindexParams extends Struct {
  /** bitmask of REINDEXOPT_* */
  options: number = 0;
  tablespaceOid: Oid = 0;
  $copy(s: any): void { this.options = s.options; this.tablespaceOid = s.tablespaceOid; }
  $clear(): void { this.options = 0; this.tablespaceOid = 0; }
  static at(p: ReindexParams, i: number): ReindexParams { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["options", 0, "u32", 0], ["tablespaceOid", 4, "u32", 0]];
}

/** state info for validate_index bulkdelete callback */
export class ValidateIndexState extends Struct {
  /** for sorting the index TIDs */
  tuplesort: Tuplesortstate = null;
  htups: number = 0;
  itups: number = 0;
  tups_inserted: number = 0;
  $copy(s: any): void { this.tuplesort = s.tuplesort; this.htups = s.htups; this.itups = s.itups; this.tups_inserted = s.tups_inserted; }
  $clear(): void { this.tuplesort = null; this.htups = 0; this.itups = 0; this.tups_inserted = 0; }
  static at(p: ValidateIndexState, i: number): ValidateIndexState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["tuplesort", 0, "ptr", 0], ["htups", 8, "f64", 0], ["itups", 16, "f64", 0], ["tups_inserted", 24, "f64", 0]];
}
