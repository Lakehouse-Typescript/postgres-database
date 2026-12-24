import { Arr, Datum, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { TableFuncScanState } from '../nodes/execnodes.ts';
import type { Oid } from '../postgres_ext.ts';

/**
 * TableFuncRoutine holds function pointers used for generating content of
 * table-producer functions, such as XMLTABLE.
 *
 * InitOpaque initializes table builder private objects.  The output tuple
 * descriptor, input functions for the columns, and typioparams are passed
 * from executor state.
 *
 * SetDocument is called to define the input document.  The table builder may
 * apply additional transformations not exposed outside the table builder
 * context.
 *
 * SetNamespace is called to pass namespace declarations from the table
 * expression.  This function may be NULL if namespaces are not supported by
 * the table builder.  Namespaces must be given before setting the row and
 * column filters.  If the name is given as NULL, the entry shall be for the
 * default namespace.
 *
 * SetRowFilter is called do define the row-generating filter, which shall be
 * used to extract each row from the input document.
 *
 * SetColumnFilter is called once for each column, to define the column-
 * generating filter for the given column.
 *
 * FetchRow shall be called repeatedly until it returns that no more rows are
 * found in the document.  On each invocation it shall set state in the table
 * builder context such that each subsequent GetValue call returns the values
 * for the indicated column for the row being processed.
 *
 * DestroyOpaque shall release all resources associated with a table builder
 * context.  It may be called either because all rows have been consumed, or
 * because an error occurred while processing the table expression.
 */
export class TableFuncRoutine extends Struct {
  InitOpaque: (a0: TableFuncScanState, a1: number) => void = null;
  SetDocument: (a0: TableFuncScanState, a1: Datum) => void = null;
  SetNamespace: (a0: TableFuncScanState, a1: Ptr, a2: Ptr) => void = null;
  SetRowFilter: (a0: TableFuncScanState, a1: Ptr) => void = null;
  SetColumnFilter: (a0: TableFuncScanState, a1: Ptr, a2: number) => void = null;
  FetchRow: (a0: TableFuncScanState) => boolean = null;
  GetValue: (a0: TableFuncScanState, a1: number, a2: Oid, a3: number, a4: Arr<boolean>) => Datum = null;
  DestroyOpaque: (a0: TableFuncScanState) => void = null;
  $copy(s: any): void { this.InitOpaque = s.InitOpaque; this.SetDocument = s.SetDocument; this.SetNamespace = s.SetNamespace; this.SetRowFilter = s.SetRowFilter; this.SetColumnFilter = s.SetColumnFilter; this.FetchRow = s.FetchRow; this.GetValue = s.GetValue; this.DestroyOpaque = s.DestroyOpaque; }
  $clear(): void { this.InitOpaque = null; this.SetDocument = null; this.SetNamespace = null; this.SetRowFilter = null; this.SetColumnFilter = null; this.FetchRow = null; this.GetValue = null; this.DestroyOpaque = null; }
  static at(p: TableFuncRoutine, i: number): TableFuncRoutine { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["InitOpaque", 0, "ptr", 0], ["SetDocument", 8, "ptr", 0], ["SetNamespace", 16, "ptr", 0], ["SetRowFilter", 24, "ptr", 0], ["SetColumnFilter", 32, "ptr", 0], ["FetchRow", 40, "ptr", 0], ["GetValue", 48, "ptr", 0], ["DestroyOpaque", 56, "ptr", 0]];
}
