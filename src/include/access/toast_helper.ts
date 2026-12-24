import { Arr, Datum, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { RelationData } from '../utils/rel.ts';

export const TOAST_HAS_NULLS = 4;
export const TOASTCOL_INCOMPRESSIBLE = 32;
export const TOAST_NEEDS_CHANGE = 8;
export const TOASTCOL_NEEDS_DELETE_OLD = 1;
export const TOAST_NEEDS_DELETE_OLD = 1;
export const TOASTCOL_IGNORE = 16;
export const TOASTCOL_NEEDS_FREE = 2;
export const TOAST_NEEDS_FREE = 2;

/**
 * Information about one column of a tuple being toasted.
 *
 * NOTE: toast_action[i] can have these values:
 *   ' '            default handling
 *   TYPSTORAGE_PLAIN    already processed --- don't touch it
 *   TYPSTORAGE_EXTENDED    incompressible, but OK to move off
 *
 * NOTE: toast_attr[i].tai_size is only made valid for varlena attributes with
 * toast_action[i] different from TYPSTORAGE_PLAIN.
 */
export class ToastAttrInfo extends Struct {
  tai_oldexternal: Ptr = null;
  tai_size: number = 0;
  tai_colflags: number = 0;
  tai_compression: number = 0;
  $copy(s: any): void { this.tai_oldexternal = s.tai_oldexternal; this.tai_size = s.tai_size; this.tai_colflags = s.tai_colflags; this.tai_compression = s.tai_compression; }
  $clear(): void { this.tai_oldexternal = null; this.tai_size = 0; this.tai_colflags = 0; this.tai_compression = 0; }
  static at(p: ToastAttrInfo, i: number): ToastAttrInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["tai_oldexternal", 0, "ptr", 0], ["tai_size", 8, "i32", 0], ["tai_colflags", 12, "u8", 0], ["tai_compression", 13, "i8", 0]];
}

/** Information about one tuple being toasted. */
export class ToastTupleContext extends Struct {
  /** the relation that contains the tuple */
  ttc_rel: RelationData = null;
  /** values from the tuple columns */
  ttc_values: Arr<Datum> = null;
  /** null flags for the tuple columns */
  ttc_isnull: Arr<boolean> = null;
  /** values from previous tuple */
  ttc_oldvalues: Arr<Datum> = null;
  /** null flags from previous tuple */
  ttc_oldisnull: Arr<boolean> = null;
  ttc_flags: number = 0;
  ttc_attr: ToastAttrInfo = null;
  $copy(s: any): void { this.ttc_rel = s.ttc_rel; this.ttc_values = s.ttc_values; this.ttc_isnull = s.ttc_isnull; this.ttc_oldvalues = s.ttc_oldvalues; this.ttc_oldisnull = s.ttc_oldisnull; this.ttc_flags = s.ttc_flags; this.ttc_attr = s.ttc_attr; }
  $clear(): void { this.ttc_rel = null; this.ttc_values = null; this.ttc_isnull = null; this.ttc_oldvalues = null; this.ttc_oldisnull = null; this.ttc_flags = 0; this.ttc_attr = null; }
  static at(p: ToastTupleContext, i: number): ToastTupleContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["ttc_rel", 0, "ptr", 0], ["ttc_values", 8, "ptr", 0], ["ttc_isnull", 16, "ptr", 0], ["ttc_oldvalues", 24, "ptr", 0], ["ttc_oldisnull", 32, "ptr", 0], ["ttc_flags", 40, "u8", 0], ["ttc_attr", 48, "ptr", 0]];
}
