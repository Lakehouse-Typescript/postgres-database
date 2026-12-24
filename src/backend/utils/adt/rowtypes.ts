// rowtypes.c
//   I/O and comparison functions for generic composite types.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/rowtypes.c
import { toast_raw_datum_size } from '../../access/common/detoast.ts';
import { DatumGetHeapTupleHeader, heap_deform_tuple, heap_form_tuple, heap_freetuple } from '../../access/common/heaptuple.ts';
import { DecrTupleDescRefCount } from '../../access/common/tupdesc.ts';
import { HeapTupleHeaderGetDatum } from '../../executor/execTuples.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgint, pq_sendbytes } from '../../libpq/pqformat.ts';
import { datum_image_eq } from './datum.ts';
import { format_type_be, format_type_extended } from './format_type.ts';
import { getTypeBinaryInputInfo, getTypeBinaryOutputInfo, getTypeInputInfo, getTypeOutputInfo } from '../cache/lsyscache.ts';
import { lookup_rowtype_tupdesc, lookup_type_cache } from '../cache/typcache.ts';
import { errcode, errdetail, errmsg } from '../error/elog.ts';
import { InputFunctionCallSafe, OutputFunctionCall, ReceiveFunctionCall, SendFunctionCall, fmgr_info_cxt, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { appendStringInfoChar, initStringInfo, resetStringInfo } from '../../../common/stringinfo.ts';
import { HeapTupleData } from '../../../include/access/htup.ts';
import { HeapTupleHeaderData } from '../../../include/access/htup_details.ts';
import { HeapTupleHeaderGetDatumLength, HeapTupleHeaderGetTypMod, HeapTupleHeaderGetTypeId } from '../../../include/access/htup_details.inline.ts';
import { FirstGenbkiObjectId } from '../../../include/access/transam.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { RECORDOID } from '../../../include/catalog/pg_type_d.ts';
import { FmgrInfo, FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { initReadOnlyStringInfo } from '../../../include/lib/stringinfo.inline.ts';
import { pq_sendint32 } from '../../../include/libpq/pqformat.inline.ts';
import { NullableDatum } from '../../../include/postgres.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ItemPointerSetInvalid } from '../../../include/storage/itemptr.inline.ts';
import { _ISspace } from '../../../include/system.ts';
import { TYPECACHE_CMP_PROC_FINFO, TYPECACHE_EQ_OPR_FINFO, TYPECACHE_HASH_EXTENDED_PROC_FINFO, TYPECACHE_HASH_PROC_FINFO } from '../../../include/utils/typcache.ts';
import { Arr, Datum, Layout, Mem, Ptr, Struct, allocOf, compareAs, elemAt, fieldBox, fillAs, firstOf, memOf, memcmp, memcpy, newArray, offOf, ptrTo, samePtr, subArr, typed } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetInt32, DatumGetInt64, DatumGetObjectId, DatumGetPointer, DatumGetUInt32, DatumGetUInt64, Int32GetDatum, Int64GetDatum, UInt32GetDatum, UInt64GetDatum, VARDATA, VARDATA_ANY, VARSIZE, callInfo, datumOrder } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

/** structure to cache metadata needed for record I/O */
export class ColumnIOData extends Struct {
  column_type: Oid = 0;
  typiofunc$v: Oid = 0;
  typiofunc$p: Arr<Oid> = null;
  get typiofunc(): Oid { const p = this.typiofunc$p; return p === null ? this.typiofunc$v : p[0]; }
  set typiofunc(v: Oid) { const p = this.typiofunc$p; if (p === null) this.typiofunc$v = v; else p[0] = v; }
  get typiofunc$(): Arr<Oid> { return (this.typiofunc$p ??= fieldBox(this.typiofunc$v, "u32")); }
  typioparam$v: Oid = 0;
  typioparam$p: Arr<Oid> = null;
  get typioparam(): Oid { const p = this.typioparam$p; return p === null ? this.typioparam$v : p[0]; }
  set typioparam(v: Oid) { const p = this.typioparam$p; if (p === null) this.typioparam$v = v; else p[0] = v; }
  get typioparam$(): Arr<Oid> { return (this.typioparam$p ??= fieldBox(this.typioparam$v, "u32")); }
  typisvarlena$v: boolean = false;
  typisvarlena$p: Arr<boolean> = null;
  get typisvarlena(): boolean { const p = this.typisvarlena$p; return p === null ? this.typisvarlena$v : p[0]; }
  set typisvarlena(v: boolean) { const p = this.typisvarlena$p; if (p === null) this.typisvarlena$v = v; else p[0] = v; }
  get typisvarlena$(): Arr<boolean> { return (this.typisvarlena$p ??= fieldBox(this.typisvarlena$v, "bool")); }
  proc: FmgrInfo = new FmgrInfo();
  $copy(s: any): void { this.column_type = s.column_type; this.typiofunc = s.typiofunc; this.typioparam = s.typioparam; this.typisvarlena = s.typisvarlena; this.proc.$set(s.proc); }
  $clear(): void { this.column_type = 0; this.typiofunc = 0; this.typioparam = 0; this.typisvarlena = false; this.proc.$zero(); }
  static at(p: ColumnIOData, i: number): ColumnIOData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["column_type", 0, "u32", 0], ["typiofunc", 4, "u32", 0], ["typioparam", 8, "u32", 0], ["typisvarlena", 12, "bool", 0], ["proc", 16, "obj", 0, () => FmgrInfo]];
}

export class RecordIOData extends Struct {
  record_type: Oid = 0;
  record_typmod: number = 0;
  ncolumns: number = 0;
  columns: ColumnIOData[] = null;
  $copy(s: any): void { this.record_type = s.record_type; this.record_typmod = s.record_typmod; this.ncolumns = s.ncolumns; }
  $clear(): void { this.record_type = 0; this.record_typmod = 0; this.ncolumns = 0; }
  static at(p: RecordIOData, i: number): RecordIOData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["record_type", 0, "u32", 0], ["record_typmod", 4, "i32", 0], ["ncolumns", 8, "i32", 0], ["columns", 16, "obj[]", -1, () => ColumnIOData]];
}

/** structure to cache metadata needed for record comparison */
export class ColumnCompareData extends Struct {
  /** has everything we need, actually */
  typentry: TypeCacheEntry = null;
  $copy(s: any): void { this.typentry = s.typentry; }
  $clear(): void { this.typentry = null; }
  static at(p: ColumnCompareData, i: number): ColumnCompareData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["typentry", 0, "ptr", 0]];
}

export class RecordCompareData extends Struct {
  /** allocated length of columns[] */
  ncolumns: number = 0;
  record1_type: Oid = 0;
  record1_typmod: number = 0;
  record2_type: Oid = 0;
  record2_typmod: number = 0;
  columns: ColumnCompareData[] = null;
  $copy(s: any): void { this.ncolumns = s.ncolumns; this.record1_type = s.record1_type; this.record1_typmod = s.record1_typmod; this.record2_type = s.record2_type; this.record2_typmod = s.record2_typmod; }
  $clear(): void { this.ncolumns = 0; this.record1_type = 0; this.record1_typmod = 0; this.record2_type = 0; this.record2_typmod = 0; }
  static at(p: RecordCompareData, i: number): RecordCompareData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["ncolumns", 0, "i32", 0], ["record1_type", 4, "u32", 0], ["record1_typmod", 8, "i32", 0], ["record2_type", 12, "u32", 0], ["record2_typmod", 16, "i32", 0], ["columns", 24, "obj[]", -1, () => ColumnCompareData]];
}

/** For error reports. */
const $c = 'rowtypes.c';

// structure to cache metadata needed for record I/O

// structure to cache metadata needed for record comparison

// has everything we need, actually

// allocated length of columns[]

/** record_in    - input routine for any composite type. */
export function record_in(fcinfo: FunctionCallInfoBaseData): Datum {
  let string: Ptr = null;
  let tupType: Oid = 0;
  let tupTypmod: number = 0;
  let escontext: Node = null;
  let result: HeapTupleHeaderData = null;
  let tupdesc: TupleDescData = null;
  let tuple: HeapTupleData = null;
  let my_extra: RecordIOData = null;
  let needComma: boolean = false;
  let ncolumns: number = 0;
  let i: number = 0;
  let ptr$: Mem = null, ptr = 0;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  let buf: StringInfoData;
  fail: {
    string = DatumGetCString(fcinfo.args[0].value);
    tupType = DatumGetObjectId(fcinfo.args[1].value);
    tupTypmod = DatumGetInt32(fcinfo.args[2].value);
    escontext = fcinfo.context;
    needComma = false;
    buf = new StringInfoData();
    check_stack_depth(); // recurses for record-type columns
    // Give a friendly error message if we did not get enough info to identify
    // the target record type.  (lookup_rowtype_tupdesc would fail anyway, but
    // with a non-user-friendly message.)  In ordinary SQL usage, we'll get -1
    // for typmod, since composite types and RECORD have no type modifiers at
    // the SQL level, and thus must fail for RECORD.  However some callers can
    // supply a valid typmod, and then we can do something useful for RECORD.
    if (tupType === RECORDOID && tupTypmod < 0) {
      errsave(escontext, $c, 103, 'record_in')?.(errcode(1088), errmsg("input of anonymous composite types is not implemented"));
      return 0;
    }
    // This comes from the composite type's pg_type.oid and stores system oids
    // in user tables, specifically DatumTupleFields. This oid must be
    // preserved by binary upgrades.
    tupdesc = lookup_rowtype_tupdesc(tupType, tupTypmod);
    ncolumns = tupdesc.natts;
    // We arrange to look up the needed I/O info just once per series of
    // calls, assuming the record type doesn't change underneath us.
    my_extra = fcinfo.flinfo.fn_extra;
    if (my_extra === null || my_extra.ncolumns !== ncolumns) {
      fcinfo.flinfo.fn_extra = allocOf(RecordIOData, 16 /* columns */ + ncolumns * ColumnIOData.$size);
      my_extra = fcinfo.flinfo.fn_extra;
      my_extra.record_type = InvalidOid;
      my_extra.record_typmod = 0;
    }
    if (my_extra.record_type !== tupType || my_extra.record_typmod !== tupTypmod) {
      fillAs(my_extra, "obj", 0, 16 /* columns */ + ncolumns * ColumnIOData.$size);
      my_extra.record_type = tupType;
      my_extra.record_typmod = tupTypmod;
      my_extra.ncolumns = ncolumns;
    }
    values = newArray<Datum>(ncolumns, 0);
    nulls = newArray(ncolumns, false);
    // Scan the string.  We use "buf" to accumulate the de-quoted data for
    // each column, which is then fed to the appropriate input converter.
    ptr$ = memOf(string), ptr = offOf(string);
    // Allow leading whitespace
    while (ptr$.i8[ptr] !== 0 && (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) !== 0) {
      ptr++;
    }
    if (ptr$.i8[ptr++] !== 40 /* '(' */) {
      errsave(escontext, $c, 156, 'record_in')?.(errcode(33685634), errmsg("malformed record literal: \"%s\"", string), errdetail("Missing left parenthesis."));
      break fail;
    }
    initStringInfo(buf);
    for (i = 0; i < ncolumns; i++) {
      const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
      const column_info: ColumnIOData = my_extra.columns[i];
      const column_type: Oid = att.atttypid;
      let column_data: Ptr = null;
      // Ignore dropped columns in datatype, but fill with nulls
      if (att.attisdropped) {
        values[i] = 0;
        nulls[i] = true;
        continue;
      }
      if (needComma) {
        // Skip comma that separates prior field from this one
        if (ptr$.i8[ptr] === 44 /* ',' */) {
          ptr++;
        } else {
          // ptr must be ')'
          errsave(escontext, $c, 188, 'record_in')?.(errcode(33685634), errmsg("malformed record literal: \"%s\"", string), errdetail("Too few columns."));
          break fail;
        }
      }
      // Check for null: completely empty input means null
      if (ptr$.i8[ptr] === 44 /* ',' */ || ptr$.i8[ptr] === 41 /* ')' */) {
        column_data = null;
        nulls[i] = true;
      } else {
        // Extract string for this column
        let inquote: boolean = false;
        resetStringInfo(buf);
        while (inquote || !(ptr$.i8[ptr] === 44 /* ',' */ || ptr$.i8[ptr] === 41 /* ')' */)) {
          const ch: number = ptr$.i8[ptr++];
          if (ch === 0 /* \x0 */) {
            errsave(escontext, $c, 214, 'record_in')?.(errcode(33685634), errmsg("malformed record literal: \"%s\"", string), errdetail("Unexpected end of input."));
            break fail;
          }
          if (ch === 92 /* '\' */) {
            if (ptr$.i8[ptr] === 0 /* \x0 */) {
              errsave(escontext, $c, 225, 'record_in')?.(errcode(33685634), errmsg("malformed record literal: \"%s\"", string), errdetail("Unexpected end of input."));
              break fail;
            }
            appendStringInfoChar(buf, ptr$.i8[ptr++]);
          } else if (ch === 34 /* '"' */) {
            if (!inquote) {
              inquote = true;
            } else if (ptr$.i8[ptr] === 34 /* '"' */) {
              // doubled quote within quote sequence
              appendStringInfoChar(buf, ptr$.i8[ptr++]);
            } else {
              inquote = false;
            }
          } else {
            appendStringInfoChar(buf, ch);
          }
        }
        column_data = buf.data;
        nulls[i] = false;
      }
      // Convert the column value
      if (column_info.column_type !== column_type) {
        getTypeInputInfo(column_type, column_info.typiofunc$, column_info.typioparam$);
        fmgr_info_cxt(column_info.typiofunc, column_info.proc, fcinfo.flinfo.fn_mcxt);
        column_info.column_type = column_type;
      }
      if (!InputFunctionCallSafe(column_info.proc, column_data, column_info.typioparam, att.atttypmod, escontext, subArr(values, i))) {
        break fail;
      }
      // Prep for next column
      needComma = true;
    }
    if (ptr$.i8[ptr++] !== 41 /* ')' */) {
      errsave(escontext, $c, 283, 'record_in')?.(errcode(33685634), errmsg("malformed record literal: \"%s\"", string), errdetail("Too many columns."));
      break fail;
    }
    // Allow trailing whitespace
    while (ptr$.i8[ptr] !== 0 && (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) !== 0) {
      ptr++;
    }
    if (ptr$.i8[ptr]) {
      errsave(escontext, $c, 294, 'record_in')?.(errcode(33685634), errmsg("malformed record literal: \"%s\"", string), errdetail("Junk after right parenthesis."));
      break fail;
    }
    tuple = heap_form_tuple(tupdesc, values, nulls);
    // We cannot return tuple->t_data because heap_form_tuple allocates it as
    // part of a larger chunk, and our caller may expect to be able to pfree
    // our result.  So must copy the info into a new palloc chunk.
    result = HeapTupleHeaderData.palloc(tuple.t_len);
    memcpy(result, tuple.t_data, tuple.t_len);
    heap_freetuple(tuple);
    pfree(buf.data);
    pfree(values);
    pfree(typed(nulls, "bool"));
    if (tupdesc.tdrefcount >= 0) {
      DecrTupleDescRefCount(tupdesc);
    }
    return HeapTupleHeaderGetDatum(result);
  }
  // exit here once we've done lookup_rowtype_tupdesc
  if (tupdesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc);
  }
  fcinfo.isnull = true;
  return 0;
}

/** record_out    - output routine for any composite type. */
export function record_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const rec: HeapTupleHeaderData = DatumGetHeapTupleHeader(fcinfo.args[0].value);
  let tupType: Oid = 0;
  let tupTypmod: number = 0;
  let tupdesc: TupleDescData = null;
  let my_extra: RecordIOData = null;
  let needComma: boolean = false;
  let ncolumns: number = 0;
  let i: number = 0;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  check_stack_depth(); // recurses for record-type columns
  // Extract type info from the tuple itself
  tupType = HeapTupleHeaderGetTypeId(rec);
  tupTypmod = HeapTupleHeaderGetTypMod(rec);
  tupdesc = lookup_rowtype_tupdesc(tupType, tupTypmod);
  ncolumns = tupdesc.natts;
  const tuple = new HeapTupleData();
  // Build a temporary HeapTuple control structure
  tuple.t_len = HeapTupleHeaderGetDatumLength(rec);
  ItemPointerSetInvalid(tuple.t_self);
  tuple.t_tableOid = InvalidOid;
  tuple.t_data = rec;
  // We arrange to look up the needed I/O info just once per series of
  // calls, assuming the record type doesn't change underneath us.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null || my_extra.ncolumns !== ncolumns) {
    fcinfo.flinfo.fn_extra = allocOf(RecordIOData, 16 /* columns */ + ncolumns * ColumnIOData.$size);
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.record_type = InvalidOid;
    my_extra.record_typmod = 0;
  }
  if (my_extra.record_type !== tupType || my_extra.record_typmod !== tupTypmod) {
    fillAs(my_extra, "obj", 0, 16 /* columns */ + ncolumns * ColumnIOData.$size);
    my_extra.record_type = tupType;
    my_extra.record_typmod = tupTypmod;
    my_extra.ncolumns = ncolumns;
  }
  values = newArray<Datum>(ncolumns, 0);
  nulls = newArray(ncolumns, false);
  // Break down the tuple into fields
  heap_deform_tuple(tuple, tupdesc, values, nulls);
  const buf = new StringInfoData();
  // And build the result string
  initStringInfo(buf);
  appendStringInfoChar(buf, 40 /* '(' */);
  for (i = 0; i < ncolumns; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    const column_info: ColumnIOData = my_extra.columns[i];
    const column_type: Oid = att.atttypid;
    let attr: Datum = 0;
    let value: Ptr = null;
    let tmp$: Mem = null, tmp = 0;
    let nq: boolean = false;
    // Ignore dropped columns in datatype
    if (att.attisdropped) {
      continue;
    }
    if (needComma) {
      appendStringInfoChar(buf, 44 /* ',' */);
    }
    needComma = true;
    if (nulls[i]) {
      // emit nothing...
      continue;
    }
    // Convert the column value to text
    if (column_info.column_type !== column_type) {
      getTypeOutputInfo(column_type, column_info.typiofunc$, column_info.typisvarlena$);
      fmgr_info_cxt(column_info.typiofunc, column_info.proc, fcinfo.flinfo.fn_mcxt);
      column_info.column_type = column_type;
    }
    attr = values[i];
    value = OutputFunctionCall(column_info.proc, attr);
    // Detect whether we need double quotes for this value
    nq = value.$m.i8[value.$o] === 0 /* \x0 */; // force quotes for empty string
    for (tmp$ = memOf(value), tmp = offOf(value); tmp$.i8[tmp]; ptrTo(tmp$, tmp++)) {
      const ch: number = tmp$.i8[tmp];
      if (ch === 34 /* '"' */ || ch === 92 /* '\' */ || ch === 40 /* '(' */ || ch === 41 /* ')' */ || ch === 44 /* ',' */ || (__ctype_b_loc()[0][ch & 0xff] & _ISspace) !== 0) {
        nq = true;
        break;
      }
    }
    // And emit the string
    if (nq) {
      buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, 34 /* '"' */) : (buf.data.$put(buf.len, 34 /* '"' */), buf.data.$put(++buf.len, 0 /* \x0 */));
    }
    for (tmp$ = memOf(value), tmp = offOf(value); tmp$.i8[tmp]; ptrTo(tmp$, tmp++)) {
      const ch: number = tmp$.i8[tmp];
      if (ch === 34 /* '"' */ || ch === 92 /* '\' */) {
        buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, ch) : (buf.data.$put(buf.len, ch), buf.data.$put(++buf.len, 0 /* \x0 */));
      }
      buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, ch) : (buf.data.$put(buf.len, ch), buf.data.$put(++buf.len, 0 /* \x0 */));
    }
    if (nq) {
      buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, 34 /* '"' */) : (buf.data.$put(buf.len, 34 /* '"' */), buf.data.$put(++buf.len, 0 /* \x0 */));
    }
  }
  appendStringInfoChar(buf, 41 /* ')' */);
  pfree(values);
  pfree(typed(nulls, "bool"));
  if (tupdesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc);
  }
  return CStringGetDatum(buf.data);
}

/** record_recv    - binary input routine for any composite type. */
export function record_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const tupType: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const tupTypmod: number = DatumGetInt32(fcinfo.args[2].value);
  let result: HeapTupleHeaderData = null;
  let tupdesc: TupleDescData = null;
  let tuple: HeapTupleData = null;
  let my_extra: RecordIOData = null;
  let ncolumns: number = 0;
  let usercols: number = 0;
  let validcols: number = 0;
  let i: number = 0;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  check_stack_depth(); // recurses for record-type columns
  // Give a friendly error message if we did not get enough info to identify
  // the target record type.  (lookup_rowtype_tupdesc would fail anyway, but
  // with a non-user-friendly message.)  In ordinary SQL usage, we'll get -1
  // for typmod, since composite types and RECORD have no type modifiers at
  // the SQL level, and thus must fail for RECORD.  However some callers can
  // supply a valid typmod, and then we can do something useful for RECORD.
  if (tupType === RECORDOID && tupTypmod < 0) {
    throw ereport(21, $c, 507, 'record_recv')(errcode(1088), errmsg("input of anonymous composite types is not implemented"));
  }
  tupdesc = lookup_rowtype_tupdesc(tupType, tupTypmod);
  ncolumns = tupdesc.natts;
  // We arrange to look up the needed I/O info just once per series of
  // calls, assuming the record type doesn't change underneath us.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null || my_extra.ncolumns !== ncolumns) {
    fcinfo.flinfo.fn_extra = allocOf(RecordIOData, 16 /* columns */ + ncolumns * ColumnIOData.$size);
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.record_type = InvalidOid;
    my_extra.record_typmod = 0;
  }
  if (my_extra.record_type !== tupType || my_extra.record_typmod !== tupTypmod) {
    fillAs(my_extra, "obj", 0, 16 /* columns */ + ncolumns * ColumnIOData.$size);
    my_extra.record_type = tupType;
    my_extra.record_typmod = tupTypmod;
    my_extra.ncolumns = ncolumns;
  }
  values = newArray<Datum>(ncolumns, 0);
  nulls = newArray(ncolumns, false);
  // Fetch number of columns user thinks it has
  usercols = pq_getmsgint(buf, 4) | 0;
  // Need to scan to count nondeleted columns
  validcols = 0;
  for (i = 0; i < ncolumns; i++) {
    if (!TupleDescAttr(tupdesc, i).attisdropped) {
      validcols++;
    }
  }
  if (usercols !== validcols) {
    throw ereport(21, $c, 556, 'record_recv')(errcode(67141764), errmsg("wrong number of columns: %d, expected %d", usercols, validcols));
  }
  // Process each column
  for (i = 0; i < ncolumns; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    const column_info: ColumnIOData = my_extra.columns[i];
    const column_type: Oid = att.atttypid;
    let coltypoid: Oid = 0;
    let itemlen: number = 0;
    let bufptr: StringInfoData = null;
    // Ignore dropped columns in datatype, but fill with nulls
    if (att.attisdropped) {
      values[i] = 0;
      nulls[i] = true;
      continue;
    }
    // Check column type recorded in the data
    coltypoid = pq_getmsgint(buf, 4);
    // From a security standpoint, it doesn't matter whether the input's
    // column type matches what we expect: the column type's receive
    // function has to be robust enough to cope with invalid data.
    // However, from a user-friendliness standpoint, it's nicer to
    // complain about type mismatches than to throw "improper binary
    // format" errors.  But there's a problem: only built-in types have
    // OIDs that are stable enough to believe that a mismatch is a real
    // issue.  So complain only if both OIDs are in the built-in range.
    // Otherwise, carry on with the column type we "should" be getting.
    if (coltypoid !== column_type && coltypoid < FirstGenbkiObjectId && column_type < FirstGenbkiObjectId) {
      throw ereport(21, $c, 597, 'record_recv')(errcode(67141764), errmsg("binary data has type %u (%s) instead of expected %u (%s) in record column %d", coltypoid, format_type_extended(coltypoid, -1, 0x2), column_type, format_type_extended(column_type, -1, 0x2), i + 1));
    }
    // Get and check the item length
    itemlen = pq_getmsgint(buf, 4) | 0;
    if (itemlen < -1 || itemlen > buf.len - buf.cursor) {
      throw ereport(21, $c, 611, 'record_recv')(errcode(50462850), errmsg("insufficient data left in message"));
    }
    const item_buf = new StringInfoData();
    if (itemlen === -1) {
      // -1 length means NULL
      bufptr = null;
      nulls[i] = true;
    } else {
      let strbuff: Ptr = null;
      // Rather than copying data around, we just initialize a
      // StringInfo pointing to the correct portion of the message
      // buffer.
      strbuff = buf.data.$add(buf.cursor);
      buf.cursor += itemlen;
      initReadOnlyStringInfo(item_buf, strbuff, itemlen);
      bufptr = item_buf;
      nulls[i] = false;
    }
    // Now call the column's receiveproc
    if (column_info.column_type !== column_type) {
      getTypeBinaryInputInfo(column_type, column_info.typiofunc$, column_info.typioparam$);
      fmgr_info_cxt(column_info.typiofunc, column_info.proc, fcinfo.flinfo.fn_mcxt);
      column_info.column_type = column_type;
    }
    values[i] = ReceiveFunctionCall(column_info.proc, bufptr, column_info.typioparam, att.atttypmod);
    if (bufptr) {
      // Trouble if it didn't eat the whole buffer
      if (item_buf.cursor !== itemlen) {
        throw ereport(21, $c, 658, 'record_recv')(errcode(50462850), errmsg("improper binary format in record column %d", i + 1));
      }
    }
  }
  tuple = heap_form_tuple(tupdesc, values, nulls);
  // We cannot return tuple->t_data because heap_form_tuple allocates it as
  // part of a larger chunk, and our caller may expect to be able to pfree
  // our result.  So must copy the info into a new palloc chunk.
  result = HeapTupleHeaderData.palloc(tuple.t_len);
  memcpy(result, tuple.t_data, tuple.t_len);
  heap_freetuple(tuple);
  pfree(values);
  pfree(typed(nulls, "bool"));
  if (tupdesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc);
  }
  return HeapTupleHeaderGetDatum(result);
}

/** record_send    - binary output routine for any composite type. */
export function record_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const rec: HeapTupleHeaderData = DatumGetHeapTupleHeader(fcinfo.args[0].value);
  let tupType: Oid = 0;
  let tupTypmod: number = 0;
  let tupdesc: TupleDescData = null;
  let my_extra: RecordIOData = null;
  let ncolumns: number = 0;
  let validcols: number = 0;
  let i: number = 0;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  check_stack_depth(); // recurses for record-type columns
  // Extract type info from the tuple itself
  tupType = HeapTupleHeaderGetTypeId(rec);
  tupTypmod = HeapTupleHeaderGetTypMod(rec);
  tupdesc = lookup_rowtype_tupdesc(tupType, tupTypmod);
  ncolumns = tupdesc.natts;
  const tuple = new HeapTupleData();
  // Build a temporary HeapTuple control structure
  tuple.t_len = HeapTupleHeaderGetDatumLength(rec);
  ItemPointerSetInvalid(tuple.t_self);
  tuple.t_tableOid = InvalidOid;
  tuple.t_data = rec;
  // We arrange to look up the needed I/O info just once per series of
  // calls, assuming the record type doesn't change underneath us.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null || my_extra.ncolumns !== ncolumns) {
    fcinfo.flinfo.fn_extra = allocOf(RecordIOData, 16 /* columns */ + ncolumns * ColumnIOData.$size);
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.record_type = InvalidOid;
    my_extra.record_typmod = 0;
  }
  if (my_extra.record_type !== tupType || my_extra.record_typmod !== tupTypmod) {
    fillAs(my_extra, "obj", 0, 16 /* columns */ + ncolumns * ColumnIOData.$size);
    my_extra.record_type = tupType;
    my_extra.record_typmod = tupTypmod;
    my_extra.ncolumns = ncolumns;
  }
  values = newArray<Datum>(ncolumns, 0);
  nulls = newArray(ncolumns, false);
  // Break down the tuple into fields
  heap_deform_tuple(tuple, tupdesc, values, nulls);
  const buf = new StringInfoData();
  // And build the result string
  pq_begintypsend(buf);
  // Need to scan to count nondeleted columns
  validcols = 0;
  for (i = 0; i < ncolumns; i++) {
    if (!TupleDescAttr(tupdesc, i).attisdropped) {
      validcols++;
    }
  }
  pq_sendint32(buf, validcols >>> 0);
  for (i = 0; i < ncolumns; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    const column_info: ColumnIOData = my_extra.columns[i];
    const column_type: Oid = att.atttypid;
    let attr: Datum = 0;
    let outputbytes: Ptr = null;
    // Ignore dropped columns in datatype
    if (att.attisdropped) {
      continue;
    }
    pq_sendint32(buf, column_type);
    if (nulls[i]) {
      // emit -1 data length to signify a NULL
      pq_sendint32(buf, 4294967295);
      continue;
    }
    // Convert the column value to binary
    if (column_info.column_type !== column_type) {
      getTypeBinaryOutputInfo(column_type, column_info.typiofunc$, column_info.typisvarlena$);
      fmgr_info_cxt(column_info.typiofunc, column_info.proc, fcinfo.flinfo.fn_mcxt);
      column_info.column_type = column_type;
    }
    attr = values[i];
    outputbytes = SendFunctionCall(column_info.proc, attr);
    pq_sendint32(buf, VARSIZE(outputbytes) - VARHDRSZ >>> 0);
    pq_sendbytes(buf, VARDATA(outputbytes), VARSIZE(outputbytes) - VARHDRSZ | 0);
  }
  pfree(values);
  pfree(typed(nulls, "bool"));
  if (tupdesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc);
  }
  return pq_endtypsend(buf) ?? 0;
}

/**
 * record_cmp()
 * Internal comparison function for records.
 *
 * Returns -1, 0 or 1
 *
 * Do not assume that the two inputs are exactly the same record type;
 * for instance we might be comparing an anonymous ROW() construct against a
 * named composite type.  We will compare as long as they have the same number
 * of non-dropped columns of the same types.
 */
export function record_cmp(fcinfo: FunctionCallInfoBaseData): number {
  const record1: HeapTupleHeaderData = DatumGetHeapTupleHeader(fcinfo.args[0].value);
  const record2: HeapTupleHeaderData = DatumGetHeapTupleHeader(fcinfo.args[1].value);
  let result: number = 0;
  let tupType1: Oid = 0;
  let tupType2: Oid = 0;
  let tupTypmod1: number = 0;
  let tupTypmod2: number = 0;
  let tupdesc1: TupleDescData = null;
  let tupdesc2: TupleDescData = null;
  let ncolumns1: number = 0;
  let ncolumns2: number = 0;
  let my_extra: RecordCompareData = null;
  let ncols: number = 0;
  let values1: Arr<Datum> = null;
  let values2: Arr<Datum> = null;
  let nulls1: Arr<boolean> = null;
  let nulls2: Arr<boolean> = null;
  let i1: number = 0;
  let i2: number = 0;
  let j: number = 0;
  check_stack_depth(); // recurses for record-type columns
  // Extract type info from the tuples
  tupType1 = HeapTupleHeaderGetTypeId(record1);
  tupTypmod1 = HeapTupleHeaderGetTypMod(record1);
  tupdesc1 = lookup_rowtype_tupdesc(tupType1, tupTypmod1);
  ncolumns1 = tupdesc1.natts;
  tupType2 = HeapTupleHeaderGetTypeId(record2);
  tupTypmod2 = HeapTupleHeaderGetTypMod(record2);
  tupdesc2 = lookup_rowtype_tupdesc(tupType2, tupTypmod2);
  ncolumns2 = tupdesc2.natts;
  const tuple1 = new HeapTupleData();
  // Build temporary HeapTuple control structures
  tuple1.t_len = HeapTupleHeaderGetDatumLength(record1);
  ItemPointerSetInvalid(tuple1.t_self);
  tuple1.t_tableOid = InvalidOid;
  tuple1.t_data = record1;
  const tuple2 = new HeapTupleData();
  tuple2.t_len = HeapTupleHeaderGetDatumLength(record2);
  ItemPointerSetInvalid(tuple2.t_self);
  tuple2.t_tableOid = InvalidOid;
  tuple2.t_data = record2;
  // We arrange to look up the needed comparison info just once per series
  // of calls, assuming the record types don't change underneath us.
  ncols = ncolumns1 > ncolumns2 ? ncolumns1 : ncolumns2;
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null || my_extra.ncolumns < ncols) {
    fcinfo.flinfo.fn_extra = allocOf(RecordCompareData, 24 /* columns */ + ncols * ColumnCompareData.$size);
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.ncolumns = ncols;
    my_extra.record1_type = InvalidOid;
    my_extra.record1_typmod = 0;
    my_extra.record2_type = InvalidOid;
    my_extra.record2_typmod = 0;
  }
  if (my_extra.record1_type !== tupType1 || my_extra.record1_typmod !== tupTypmod1 || my_extra.record2_type !== tupType2 || my_extra.record2_typmod !== tupTypmod2) {
    fillAs(firstOf(my_extra.columns), "obj", 0, ncols * ColumnCompareData.$size);
    my_extra.record1_type = tupType1;
    my_extra.record1_typmod = tupTypmod1;
    my_extra.record2_type = tupType2;
    my_extra.record2_typmod = tupTypmod2;
  }
  // Break down the tuples into fields
  values1 = newArray<Datum>(ncolumns1, 0);
  nulls1 = newArray(ncolumns1, false);
  heap_deform_tuple(tuple1, tupdesc1, values1, nulls1);
  values2 = newArray<Datum>(ncolumns2, 0);
  nulls2 = newArray(ncolumns2, false);
  heap_deform_tuple(tuple2, tupdesc2, values2, nulls2);
  // Scan corresponding columns, allowing for dropped columns in different
  // places in the two rows.  i1 and i2 are physical column indexes, j is
  // the logical column index.
  i1 = i2 = j = 0;
  while (i1 < ncolumns1 || i2 < ncolumns2) {
    let att1: FormData_pg_attribute = null;
    let att2: FormData_pg_attribute = null;
    let typentry: TypeCacheEntry = null;
    let collation: Oid = 0;
    // Skip dropped columns
    if (i1 < ncolumns1 && TupleDescAttr(tupdesc1, i1).attisdropped) {
      i1++;
      continue;
    }
    if (i2 < ncolumns2 && TupleDescAttr(tupdesc2, i2).attisdropped) {
      i2++;
      continue;
    }
    if (i1 >= ncolumns1 || i2 >= ncolumns2) {
      break;
    }
    // we'll deal with mismatch below loop
    att1 = TupleDescAttr(tupdesc1, i1);
    att2 = TupleDescAttr(tupdesc2, i2);
    // Have two matching columns, they must be same type
    if (att1.atttypid !== att2.atttypid) {
      throw ereport(21, $c, 947, 'record_cmp')(errcode(67141764), errmsg("cannot compare dissimilar column types %s and %s at record column %d", format_type_be(att1.atttypid), format_type_be(att2.atttypid), j + 1));
    }
    // If they're not same collation, we don't complain here, but the
    // comparison function might.
    collation = att1.attcollation;
    if (collation !== att2.attcollation) {
      collation = InvalidOid;
    }
    // Lookup the comparison function if not done already
    typentry = my_extra.columns[j].typentry;
    if (typentry === null || typentry.type_id !== att1.atttypid) {
      typentry = lookup_type_cache(att1.atttypid, TYPECACHE_CMP_PROC_FINFO);
      if (typentry.cmp_proc_finfo.fn_oid === 0) {
        throw ereport(21, $c, 972, 'record_cmp')(errcode(52461700), errmsg("could not identify a comparison function for type %s", format_type_be(typentry.type_id)));
      }
      my_extra.columns[j].typentry = typentry;
    }
    // We consider two NULLs equal; NULL > not-NULL.
    if (!nulls1[i1] || !nulls2[i2]) {
      const locfcinfo: FunctionCallInfoBaseData = callInfo(2);
      let cmpresult: number = 0;
      if (nulls1[i1]) {
        // arg1 is greater than arg2
        result = 1;
        break;
      }
      if (nulls2[i2]) {
        // arg1 is less than arg2
        result = -1;
        break;
      }
      // Compare the pair of elements
      locfcinfo.flinfo = typentry.cmp_proc_finfo;
      locfcinfo.context = null;
      locfcinfo.resultinfo = null;
      locfcinfo.fncollation = collation;
      locfcinfo.isnull = false;
      locfcinfo.nargs = 2;
      locfcinfo.args[0].value = values1[i1];
      locfcinfo.args[0].isnull = false;
      locfcinfo.args[1].value = values2[i2];
      locfcinfo.args[1].isnull = false;
      cmpresult = DatumGetInt32(locfcinfo.flinfo.fn_addr(locfcinfo));
      // We don't expect comparison support functions to return null
      if (cmpresult < 0) {
        // arg1 is less than arg2
        result = -1;
        break;
      } else if (cmpresult > 0) {
        // arg1 is greater than arg2
        result = 1;
        break;
      }
    }
    // equal, so continue to next column
    i1++, i2++, j++;
  }
  // If we didn't break out of the loop early, check for column count
  // mismatch.  (We do not report such mismatch if we found unequal column
  // values; is that a feature or a bug?)
  if (result === 0) {
    if (i1 !== ncolumns1 || i2 !== ncolumns2) {
      throw ereport(21, $c, 1038, 'record_cmp')(errcode(67141764), errmsg("cannot compare record types with different numbers of columns"));
    }
  }
  pfree(values1);
  pfree(typed(nulls1, "bool"));
  pfree(values2);
  pfree(typed(nulls2, "bool"));
  if (tupdesc1.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc1);
  }
  if (tupdesc2.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc2);
  }
  // Avoid leaking memory when handed toasted input.
  if (!samePtr(record1, HeapTupleHeaderData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(record1);
  }
  if (!samePtr(record2, HeapTupleHeaderData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(record2);
  }
  return result;
}

/**
 * record_eq :
 *     compares two records for equality
 * result :
 *     returns true if the records are equal, false otherwise.
 *
 * Note: we do not use record_cmp here, since equality may be meaningful in
 * datatypes that don't have a total ordering (and hence no btree support).
 */
export function record_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const record1: HeapTupleHeaderData = DatumGetHeapTupleHeader(fcinfo.args[0].value);
  const record2: HeapTupleHeaderData = DatumGetHeapTupleHeader(fcinfo.args[1].value);
  let result: boolean = true;
  let tupType1: Oid = 0;
  let tupType2: Oid = 0;
  let tupTypmod1: number = 0;
  let tupTypmod2: number = 0;
  let tupdesc1: TupleDescData = null;
  let tupdesc2: TupleDescData = null;
  let ncolumns1: number = 0;
  let ncolumns2: number = 0;
  let my_extra: RecordCompareData = null;
  let ncols: number = 0;
  let values1: Arr<Datum> = null;
  let values2: Arr<Datum> = null;
  let nulls1: Arr<boolean> = null;
  let nulls2: Arr<boolean> = null;
  let i1: number = 0;
  let i2: number = 0;
  let j: number = 0;
  check_stack_depth(); // recurses for record-type columns
  // Extract type info from the tuples
  tupType1 = HeapTupleHeaderGetTypeId(record1);
  tupTypmod1 = HeapTupleHeaderGetTypMod(record1);
  tupdesc1 = lookup_rowtype_tupdesc(tupType1, tupTypmod1);
  ncolumns1 = tupdesc1.natts;
  tupType2 = HeapTupleHeaderGetTypeId(record2);
  tupTypmod2 = HeapTupleHeaderGetTypMod(record2);
  tupdesc2 = lookup_rowtype_tupdesc(tupType2, tupTypmod2);
  ncolumns2 = tupdesc2.natts;
  const tuple1 = new HeapTupleData();
  // Build temporary HeapTuple control structures
  tuple1.t_len = HeapTupleHeaderGetDatumLength(record1);
  ItemPointerSetInvalid(tuple1.t_self);
  tuple1.t_tableOid = InvalidOid;
  tuple1.t_data = record1;
  const tuple2 = new HeapTupleData();
  tuple2.t_len = HeapTupleHeaderGetDatumLength(record2);
  ItemPointerSetInvalid(tuple2.t_self);
  tuple2.t_tableOid = InvalidOid;
  tuple2.t_data = record2;
  // We arrange to look up the needed comparison info just once per series
  // of calls, assuming the record types don't change underneath us.
  ncols = ncolumns1 > ncolumns2 ? ncolumns1 : ncolumns2;
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null || my_extra.ncolumns < ncols) {
    fcinfo.flinfo.fn_extra = allocOf(RecordCompareData, 24 /* columns */ + ncols * ColumnCompareData.$size);
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.ncolumns = ncols;
    my_extra.record1_type = InvalidOid;
    my_extra.record1_typmod = 0;
    my_extra.record2_type = InvalidOid;
    my_extra.record2_typmod = 0;
  }
  if (my_extra.record1_type !== tupType1 || my_extra.record1_typmod !== tupTypmod1 || my_extra.record2_type !== tupType2 || my_extra.record2_typmod !== tupTypmod2) {
    fillAs(firstOf(my_extra.columns), "obj", 0, ncols * ColumnCompareData.$size);
    my_extra.record1_type = tupType1;
    my_extra.record1_typmod = tupTypmod1;
    my_extra.record2_type = tupType2;
    my_extra.record2_typmod = tupTypmod2;
  }
  // Break down the tuples into fields
  values1 = newArray<Datum>(ncolumns1, 0);
  nulls1 = newArray(ncolumns1, false);
  heap_deform_tuple(tuple1, tupdesc1, values1, nulls1);
  values2 = newArray<Datum>(ncolumns2, 0);
  nulls2 = newArray(ncolumns2, false);
  heap_deform_tuple(tuple2, tupdesc2, values2, nulls2);
  // Scan corresponding columns, allowing for dropped columns in different
  // places in the two rows.  i1 and i2 are physical column indexes, j is
  // the logical column index.
  i1 = i2 = j = 0;
  while (i1 < ncolumns1 || i2 < ncolumns2) {
    const locfcinfo: FunctionCallInfoBaseData = callInfo(2);
    let att1: FormData_pg_attribute = null;
    let att2: FormData_pg_attribute = null;
    let typentry: TypeCacheEntry = null;
    let collation: Oid = 0;
    let oprresult: boolean = false;
    // Skip dropped columns
    if (i1 < ncolumns1 && TupleDescAttr(tupdesc1, i1).attisdropped) {
      i1++;
      continue;
    }
    if (i2 < ncolumns2 && TupleDescAttr(tupdesc2, i2).attisdropped) {
      i2++;
      continue;
    }
    if (i1 >= ncolumns1 || i2 >= ncolumns2) {
      break;
    }
    // we'll deal with mismatch below loop
    att1 = TupleDescAttr(tupdesc1, i1);
    att2 = TupleDescAttr(tupdesc2, i2);
    // Have two matching columns, they must be same type
    if (att1.atttypid !== att2.atttypid) {
      throw ereport(21, $c, 1193, 'record_eq')(errcode(67141764), errmsg("cannot compare dissimilar column types %s and %s at record column %d", format_type_be(att1.atttypid), format_type_be(att2.atttypid), j + 1));
    }
    // If they're not same collation, we don't complain here, but the
    // equality function might.
    collation = att1.attcollation;
    if (collation !== att2.attcollation) {
      collation = InvalidOid;
    }
    // Lookup the equality function if not done already
    typentry = my_extra.columns[j].typentry;
    if (typentry === null || typentry.type_id !== att1.atttypid) {
      typentry = lookup_type_cache(att1.atttypid, TYPECACHE_EQ_OPR_FINFO);
      if (typentry.eq_opr_finfo.fn_oid === 0) {
        throw ereport(21, $c, 1218, 'record_eq')(errcode(52461700), errmsg("could not identify an equality operator for type %s", format_type_be(typentry.type_id)));
      }
      my_extra.columns[j].typentry = typentry;
    }
    // We consider two NULLs equal; NULL > not-NULL.
    if (!nulls1[i1] || !nulls2[i2]) {
      if (nulls1[i1] || nulls2[i2]) {
        result = false;
        break;
      }
      // Compare the pair of elements
      locfcinfo.flinfo = typentry.eq_opr_finfo;
      locfcinfo.context = null;
      locfcinfo.resultinfo = null;
      locfcinfo.fncollation = collation;
      locfcinfo.isnull = false;
      locfcinfo.nargs = 2;
      locfcinfo.args[0].value = values1[i1];
      locfcinfo.args[0].isnull = false;
      locfcinfo.args[1].value = values2[i2];
      locfcinfo.args[1].isnull = false;
      oprresult = DatumGetBool(locfcinfo.flinfo.fn_addr(locfcinfo));
      if (locfcinfo.isnull || !oprresult) {
        result = false;
        break;
      }
    }
    // equal, so continue to next column
    i1++, i2++, j++;
  }
  // If we didn't break out of the loop early, check for column count
  // mismatch.  (We do not report such mismatch if we found unequal column
  // values; is that a feature or a bug?)
  if (result) {
    if (i1 !== ncolumns1 || i2 !== ncolumns2) {
      throw ereport(21, $c, 1263, 'record_eq')(errcode(67141764), errmsg("cannot compare record types with different numbers of columns"));
    }
  }
  pfree(values1);
  pfree(typed(nulls1, "bool"));
  pfree(values2);
  pfree(typed(nulls2, "bool"));
  if (tupdesc1.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc1);
  }
  if (tupdesc2.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc2);
  }
  // Avoid leaking memory when handed toasted input.
  if (!samePtr(record1, HeapTupleHeaderData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(record1);
  }
  if (!samePtr(record2, HeapTupleHeaderData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(record2);
  }
  return BoolGetDatum(result);
}

export function record_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(!DatumGetBool(record_eq(fcinfo)));
}

export function record_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(record_cmp(fcinfo) < 0);
}

export function record_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(record_cmp(fcinfo) > 0);
}

export function record_le(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(record_cmp(fcinfo) <= 0);
}

export function record_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(record_cmp(fcinfo) >= 0);
}

export function btrecordcmp(fcinfo: FunctionCallInfoBaseData): Datum {
  return Int32GetDatum(record_cmp(fcinfo));
}

export function record_larger(fcinfo: FunctionCallInfoBaseData): Datum {
  if (record_cmp(fcinfo) > 0) {
    return fcinfo.args[0].value;
  } else {
    return fcinfo.args[1].value;
  }
}

export function record_smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  if (record_cmp(fcinfo) < 0) {
    return fcinfo.args[0].value;
  } else {
    return fcinfo.args[1].value;
  }
}

/**
 * record_image_cmp :
 * Internal byte-oriented comparison function for records.
 *
 * Returns -1, 0 or 1
 *
 * Note: The normal concepts of "equality" do not apply here; different
 * representation of values considered to be equal are not considered to be
 * identical.  As an example, for the citext type 'A' and 'a' are equal, but
 * they are not identical.
 */
export function record_image_cmp(fcinfo: FunctionCallInfoBaseData): number {
  const record1: HeapTupleHeaderData = DatumGetHeapTupleHeader(fcinfo.args[0].value);
  const record2: HeapTupleHeaderData = DatumGetHeapTupleHeader(fcinfo.args[1].value);
  let result: number = 0;
  let tupType1: Oid = 0;
  let tupType2: Oid = 0;
  let tupTypmod1: number = 0;
  let tupTypmod2: number = 0;
  let tupdesc1: TupleDescData = null;
  let tupdesc2: TupleDescData = null;
  let ncolumns1: number = 0;
  let ncolumns2: number = 0;
  let my_extra: RecordCompareData = null;
  let ncols: number = 0;
  let values1: Arr<Datum> = null;
  let values2: Arr<Datum> = null;
  let nulls1: Arr<boolean> = null;
  let nulls2: Arr<boolean> = null;
  let i1: number = 0;
  let i2: number = 0;
  let j: number = 0;
  // Extract type info from the tuples
  tupType1 = HeapTupleHeaderGetTypeId(record1);
  tupTypmod1 = HeapTupleHeaderGetTypMod(record1);
  tupdesc1 = lookup_rowtype_tupdesc(tupType1, tupTypmod1);
  ncolumns1 = tupdesc1.natts;
  tupType2 = HeapTupleHeaderGetTypeId(record2);
  tupTypmod2 = HeapTupleHeaderGetTypMod(record2);
  tupdesc2 = lookup_rowtype_tupdesc(tupType2, tupTypmod2);
  ncolumns2 = tupdesc2.natts;
  const tuple1 = new HeapTupleData();
  // Build temporary HeapTuple control structures
  tuple1.t_len = HeapTupleHeaderGetDatumLength(record1);
  ItemPointerSetInvalid(tuple1.t_self);
  tuple1.t_tableOid = InvalidOid;
  tuple1.t_data = record1;
  const tuple2 = new HeapTupleData();
  tuple2.t_len = HeapTupleHeaderGetDatumLength(record2);
  ItemPointerSetInvalid(tuple2.t_self);
  tuple2.t_tableOid = InvalidOid;
  tuple2.t_data = record2;
  // We arrange to look up the needed comparison info just once per series
  // of calls, assuming the record types don't change underneath us.
  ncols = ncolumns1 > ncolumns2 ? ncolumns1 : ncolumns2;
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null || my_extra.ncolumns < ncols) {
    fcinfo.flinfo.fn_extra = allocOf(RecordCompareData, 24 /* columns */ + ncols * ColumnCompareData.$size);
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.ncolumns = ncols;
    my_extra.record1_type = InvalidOid;
    my_extra.record1_typmod = 0;
    my_extra.record2_type = InvalidOid;
    my_extra.record2_typmod = 0;
  }
  if (my_extra.record1_type !== tupType1 || my_extra.record1_typmod !== tupTypmod1 || my_extra.record2_type !== tupType2 || my_extra.record2_typmod !== tupTypmod2) {
    fillAs(firstOf(my_extra.columns), "obj", 0, ncols * ColumnCompareData.$size);
    my_extra.record1_type = tupType1;
    my_extra.record1_typmod = tupTypmod1;
    my_extra.record2_type = tupType2;
    my_extra.record2_typmod = tupTypmod2;
  }
  // Break down the tuples into fields
  values1 = newArray<Datum>(ncolumns1, 0);
  nulls1 = newArray(ncolumns1, false);
  heap_deform_tuple(tuple1, tupdesc1, values1, nulls1);
  values2 = newArray<Datum>(ncolumns2, 0);
  nulls2 = newArray(ncolumns2, false);
  heap_deform_tuple(tuple2, tupdesc2, values2, nulls2);
  // Scan corresponding columns, allowing for dropped columns in different
  // places in the two rows.  i1 and i2 are physical column indexes, j is
  // the logical column index.
  i1 = i2 = j = 0;
  while (i1 < ncolumns1 || i2 < ncolumns2) {
    let att1: FormData_pg_attribute = null;
    let att2: FormData_pg_attribute = null;
    // Skip dropped columns
    if (i1 < ncolumns1 && TupleDescAttr(tupdesc1, i1).attisdropped) {
      i1++;
      continue;
    }
    if (i2 < ncolumns2 && TupleDescAttr(tupdesc2, i2).attisdropped) {
      i2++;
      continue;
    }
    if (i1 >= ncolumns1 || i2 >= ncolumns2) {
      break;
    }
    // we'll deal with mismatch below loop
    att1 = TupleDescAttr(tupdesc1, i1);
    att2 = TupleDescAttr(tupdesc2, i2);
    // Have two matching columns, they must be same type
    if (att1.atttypid !== att2.atttypid) {
      throw ereport(21, $c, 1469, 'record_image_cmp')(errcode(67141764), errmsg("cannot compare dissimilar column types %s and %s at record column %d", format_type_be(att1.atttypid), format_type_be(att2.atttypid), j + 1));
    }
    // The same type should have the same length (or both should be
    // variable).
    // We consider two NULLs equal; NULL > not-NULL.
    if (!nulls1[i1] || !nulls2[i2]) {
      let cmpresult: number = 0;
      if (nulls1[i1]) {
        // arg1 is greater than arg2
        result = 1;
        break;
      }
      if (nulls2[i2]) {
        // arg1 is less than arg2
        result = -1;
        break;
      }
      // Compare the pair of elements
      if (att1.attbyval) {
        if (values1[i1] !== values2[i2]) {
          cmpresult = datumOrder(values1[i1], values2[i2]) < 0 ? -1 : 1;
        }
      } else if (att1.attlen > 0) {
        cmpresult = compareAs(DatumGetPointer(values1[i1]), "any", DatumGetPointer(values2[i2]), "any", att1.attlen);
      } else if (att1.attlen === -1) {
        let len1: number = 0;
        let len2: number = 0;
        let arg1val: Ptr = null;
        let arg2val: Ptr = null;
        len1 = toast_raw_datum_size(values1[i1]);
        len2 = toast_raw_datum_size(values2[i2]);
        arg1val = pg_detoast_datum_packed(DatumGetPointer(values1[i1]));
        arg2val = pg_detoast_datum_packed(DatumGetPointer(values2[i2]));
        cmpresult = memcmp(VARDATA_ANY(arg1val), VARDATA_ANY(arg2val), (len1 < len2 ? len1 : len2) - VARHDRSZ);
        if (cmpresult === 0 && len1 !== len2) {
          cmpresult = len1 < len2 ? -1 : 1;
        }
        if (!samePtr(arg1val, DatumGetPointer(values1[i1]))) {
          pfree(arg1val);
        }
        if (!samePtr(arg2val, DatumGetPointer(values2[i2]))) {
          pfree(arg2val);
        }
      } else {
        throw elog(21, $c, 1538, 'record_image_cmp')("unexpected attlen: %d", att1.attlen);
      }
      if (cmpresult < 0) {
        // arg1 is less than arg2
        result = -1;
        break;
      } else if (cmpresult > 0) {
        // arg1 is greater than arg2
        result = 1;
        break;
      }
    }
    // equal, so continue to next column
    i1++, i2++, j++;
  }
  // If we didn't break out of the loop early, check for column count
  // mismatch.  (We do not report such mismatch if we found unequal column
  // values; is that a feature or a bug?)
  if (result === 0) {
    if (i1 !== ncolumns1 || i2 !== ncolumns2) {
      throw ereport(21, $c, 1566, 'record_image_cmp')(errcode(67141764), errmsg("cannot compare record types with different numbers of columns"));
    }
  }
  pfree(values1);
  pfree(typed(nulls1, "bool"));
  pfree(values2);
  pfree(typed(nulls2, "bool"));
  if (tupdesc1.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc1);
  }
  if (tupdesc2.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc2);
  }
  // Avoid leaking memory when handed toasted input.
  if (!samePtr(record1, HeapTupleHeaderData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(record1);
  }
  if (!samePtr(record2, HeapTupleHeaderData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(record2);
  }
  return result;
}

/**
 * record_image_eq :
 *     compares two records for identical contents, based on byte images
 * result :
 *     returns true if the records are identical, false otherwise.
 *
 * Note: we do not use record_image_cmp here, since we can avoid
 * de-toasting for unequal lengths this way.
 */
export function record_image_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const record1: HeapTupleHeaderData = DatumGetHeapTupleHeader(fcinfo.args[0].value);
  const record2: HeapTupleHeaderData = DatumGetHeapTupleHeader(fcinfo.args[1].value);
  let result: boolean = true;
  let tupType1: Oid = 0;
  let tupType2: Oid = 0;
  let tupTypmod1: number = 0;
  let tupTypmod2: number = 0;
  let tupdesc1: TupleDescData = null;
  let tupdesc2: TupleDescData = null;
  let ncolumns1: number = 0;
  let ncolumns2: number = 0;
  let my_extra: RecordCompareData = null;
  let ncols: number = 0;
  let values1: Arr<Datum> = null;
  let values2: Arr<Datum> = null;
  let nulls1: Arr<boolean> = null;
  let nulls2: Arr<boolean> = null;
  let i1: number = 0;
  let i2: number = 0;
  let j: number = 0;
  // Extract type info from the tuples
  tupType1 = HeapTupleHeaderGetTypeId(record1);
  tupTypmod1 = HeapTupleHeaderGetTypMod(record1);
  tupdesc1 = lookup_rowtype_tupdesc(tupType1, tupTypmod1);
  ncolumns1 = tupdesc1.natts;
  tupType2 = HeapTupleHeaderGetTypeId(record2);
  tupTypmod2 = HeapTupleHeaderGetTypMod(record2);
  tupdesc2 = lookup_rowtype_tupdesc(tupType2, tupTypmod2);
  ncolumns2 = tupdesc2.natts;
  const tuple1 = new HeapTupleData();
  // Build temporary HeapTuple control structures
  tuple1.t_len = HeapTupleHeaderGetDatumLength(record1);
  ItemPointerSetInvalid(tuple1.t_self);
  tuple1.t_tableOid = InvalidOid;
  tuple1.t_data = record1;
  const tuple2 = new HeapTupleData();
  tuple2.t_len = HeapTupleHeaderGetDatumLength(record2);
  ItemPointerSetInvalid(tuple2.t_self);
  tuple2.t_tableOid = InvalidOid;
  tuple2.t_data = record2;
  // We arrange to look up the needed comparison info just once per series
  // of calls, assuming the record types don't change underneath us.
  ncols = ncolumns1 > ncolumns2 ? ncolumns1 : ncolumns2;
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null || my_extra.ncolumns < ncols) {
    fcinfo.flinfo.fn_extra = allocOf(RecordCompareData, 24 /* columns */ + ncols * ColumnCompareData.$size);
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.ncolumns = ncols;
    my_extra.record1_type = InvalidOid;
    my_extra.record1_typmod = 0;
    my_extra.record2_type = InvalidOid;
    my_extra.record2_typmod = 0;
  }
  if (my_extra.record1_type !== tupType1 || my_extra.record1_typmod !== tupTypmod1 || my_extra.record2_type !== tupType2 || my_extra.record2_typmod !== tupTypmod2) {
    fillAs(firstOf(my_extra.columns), "obj", 0, ncols * ColumnCompareData.$size);
    my_extra.record1_type = tupType1;
    my_extra.record1_typmod = tupTypmod1;
    my_extra.record2_type = tupType2;
    my_extra.record2_typmod = tupTypmod2;
  }
  // Break down the tuples into fields
  values1 = newArray<Datum>(ncolumns1, 0);
  nulls1 = newArray(ncolumns1, false);
  heap_deform_tuple(tuple1, tupdesc1, values1, nulls1);
  values2 = newArray<Datum>(ncolumns2, 0);
  nulls2 = newArray(ncolumns2, false);
  heap_deform_tuple(tuple2, tupdesc2, values2, nulls2);
  // Scan corresponding columns, allowing for dropped columns in different
  // places in the two rows.  i1 and i2 are physical column indexes, j is
  // the logical column index.
  i1 = i2 = j = 0;
  while (i1 < ncolumns1 || i2 < ncolumns2) {
    let att1: FormData_pg_attribute = null;
    let att2: FormData_pg_attribute = null;
    // Skip dropped columns
    if (i1 < ncolumns1 && TupleDescAttr(tupdesc1, i1).attisdropped) {
      i1++;
      continue;
    }
    if (i2 < ncolumns2 && TupleDescAttr(tupdesc2, i2).attisdropped) {
      i2++;
      continue;
    }
    if (i1 >= ncolumns1 || i2 >= ncolumns2) {
      break;
    }
    // we'll deal with mismatch below loop
    att1 = TupleDescAttr(tupdesc1, i1);
    att2 = TupleDescAttr(tupdesc2, i2);
    // Have two matching columns, they must be same type
    if (att1.atttypid !== att2.atttypid) {
      throw ereport(21, $c, 1715, 'record_image_eq')(errcode(67141764), errmsg("cannot compare dissimilar column types %s and %s at record column %d", format_type_be(att1.atttypid), format_type_be(att2.atttypid), j + 1));
    }
    // We consider two NULLs equal; NULL > not-NULL.
    if (!nulls1[i1] || !nulls2[i2]) {
      if (nulls1[i1] || nulls2[i2]) {
        result = false;
        break;
      }
      // Compare the pair of elements
      result = datum_image_eq(values1[i1], values2[i2], att1.attbyval, att2.attlen);
      if (!result) {
        break;
      }
    }
    // equal, so continue to next column
    i1++, i2++, j++;
  }
  // If we didn't break out of the loop early, check for column count
  // mismatch.  (We do not report such mismatch if we found unequal column
  // values; is that a feature or a bug?)
  if (result) {
    if (i1 !== ncolumns1 || i2 !== ncolumns2) {
      throw ereport(21, $c, 1751, 'record_image_eq')(errcode(67141764), errmsg("cannot compare record types with different numbers of columns"));
    }
  }
  pfree(values1);
  pfree(typed(nulls1, "bool"));
  pfree(values2);
  pfree(typed(nulls2, "bool"));
  if (tupdesc1.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc1);
  }
  if (tupdesc2.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc2);
  }
  // Avoid leaking memory when handed toasted input.
  if (!samePtr(record1, HeapTupleHeaderData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(record1);
  }
  if (!samePtr(record2, HeapTupleHeaderData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(record2);
  }
  return BoolGetDatum(result);
}

export function record_image_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(!DatumGetBool(record_image_eq(fcinfo)));
}

export function record_image_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(record_image_cmp(fcinfo) < 0);
}

export function record_image_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(record_image_cmp(fcinfo) > 0);
}

export function record_image_le(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(record_image_cmp(fcinfo) <= 0);
}

export function record_image_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(record_image_cmp(fcinfo) >= 0);
}

export function btrecordimagecmp(fcinfo: FunctionCallInfoBaseData): Datum {
  return Int32GetDatum(record_image_cmp(fcinfo));
}

/** Row type hash functions */
export function hash_record(fcinfo: FunctionCallInfoBaseData): Datum {
  const record: HeapTupleHeaderData = DatumGetHeapTupleHeader(fcinfo.args[0].value);
  let result: number = 0;
  let tupType: Oid = 0;
  let tupTypmod: number = 0;
  let tupdesc: TupleDescData = null;
  let ncolumns: number = 0;
  let my_extra: RecordCompareData = null;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  check_stack_depth(); // recurses for record-type columns
  // Extract type info from tuple
  tupType = HeapTupleHeaderGetTypeId(record);
  tupTypmod = HeapTupleHeaderGetTypMod(record);
  tupdesc = lookup_rowtype_tupdesc(tupType, tupTypmod);
  ncolumns = tupdesc.natts;
  const tuple = new HeapTupleData();
  // Build temporary HeapTuple control structure
  tuple.t_len = HeapTupleHeaderGetDatumLength(record);
  ItemPointerSetInvalid(tuple.t_self);
  tuple.t_tableOid = InvalidOid;
  tuple.t_data = record;
  // We arrange to look up the needed hashing info just once per series of
  // calls, assuming the record type doesn't change underneath us.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null || my_extra.ncolumns < ncolumns) {
    fcinfo.flinfo.fn_extra = allocOf(RecordCompareData, 24 /* columns */ + ncolumns * ColumnCompareData.$size);
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.ncolumns = ncolumns;
    my_extra.record1_type = InvalidOid;
    my_extra.record1_typmod = 0;
  }
  if (my_extra.record1_type !== tupType || my_extra.record1_typmod !== tupTypmod) {
    fillAs(firstOf(my_extra.columns), "obj", 0, ncolumns * ColumnCompareData.$size);
    my_extra.record1_type = tupType;
    my_extra.record1_typmod = tupTypmod;
  }
  // Break down the tuple into fields
  values = newArray<Datum>(ncolumns, 0);
  nulls = newArray(ncolumns, false);
  heap_deform_tuple(tuple, tupdesc, values, nulls);
  for (let i: number = 0; i < ncolumns; i++) {
    let att: FormData_pg_attribute = null;
    let typentry: TypeCacheEntry = null;
    let element_hash: number = 0;
    att = TupleDescAttr(tupdesc, i);
    if (att.attisdropped) {
      continue;
    }
    // Lookup the hash function if not done already
    typentry = my_extra.columns[i].typentry;
    if (typentry === null || typentry.type_id !== att.atttypid) {
      typentry = lookup_type_cache(att.atttypid, TYPECACHE_HASH_PROC_FINFO);
      if (typentry.hash_proc_finfo.fn_oid === 0) {
        throw ereport(21, $c, 1891, 'hash_record')(errcode(52461700), errmsg("could not identify a hash function for type %s", format_type_be(typentry.type_id)));
      }
      my_extra.columns[i].typentry = typentry;
    }
    // Compute hash of element
    if (nulls[i]) {
      element_hash = 0;
    } else {
      const locfcinfo: FunctionCallInfoBaseData = callInfo(1);
      locfcinfo.flinfo = typentry.hash_proc_finfo;
      locfcinfo.context = null;
      locfcinfo.resultinfo = null;
      locfcinfo.fncollation = att.attcollation;
      locfcinfo.isnull = false;
      locfcinfo.nargs = 1;
      locfcinfo.args[0].value = values[i];
      locfcinfo.args[0].isnull = false;
      element_hash = DatumGetUInt32(locfcinfo.flinfo.fn_addr(locfcinfo));
      // We don't expect hash support functions to return null
    }
    // see hash_array()
    result = (((((result << 5) >>> 0) - result) >>> 0) + element_hash) >>> 0;
  }
  pfree(values);
  pfree(typed(nulls, "bool"));
  if (tupdesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc);
  }
  // Avoid leaking memory when handed toasted input.
  if (!samePtr(record, HeapTupleHeaderData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(record);
  }
  return UInt32GetDatum(result);
}

export function hash_record_extended(fcinfo: FunctionCallInfoBaseData): Datum {
  const record: HeapTupleHeaderData = DatumGetHeapTupleHeader(fcinfo.args[0].value);
  const seed: bigint = BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value));
  let result: bigint = 0n;
  let tupType: Oid = 0;
  let tupTypmod: number = 0;
  let tupdesc: TupleDescData = null;
  let ncolumns: number = 0;
  let my_extra: RecordCompareData = null;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  check_stack_depth(); // recurses for record-type columns
  // Extract type info from tuple
  tupType = HeapTupleHeaderGetTypeId(record);
  tupTypmod = HeapTupleHeaderGetTypMod(record);
  tupdesc = lookup_rowtype_tupdesc(tupType, tupTypmod);
  ncolumns = tupdesc.natts;
  const tuple = new HeapTupleData();
  // Build temporary HeapTuple control structure
  tuple.t_len = HeapTupleHeaderGetDatumLength(record);
  ItemPointerSetInvalid(tuple.t_self);
  tuple.t_tableOid = InvalidOid;
  tuple.t_data = record;
  // We arrange to look up the needed hashing info just once per series of
  // calls, assuming the record type doesn't change underneath us.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null || my_extra.ncolumns < ncolumns) {
    fcinfo.flinfo.fn_extra = allocOf(RecordCompareData, 24 /* columns */ + ncolumns * ColumnCompareData.$size);
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.ncolumns = ncolumns;
    my_extra.record1_type = InvalidOid;
    my_extra.record1_typmod = 0;
  }
  if (my_extra.record1_type !== tupType || my_extra.record1_typmod !== tupTypmod) {
    fillAs(firstOf(my_extra.columns), "obj", 0, ncolumns * ColumnCompareData.$size);
    my_extra.record1_type = tupType;
    my_extra.record1_typmod = tupTypmod;
  }
  // Break down the tuple into fields
  values = newArray<Datum>(ncolumns, 0);
  nulls = newArray(ncolumns, false);
  heap_deform_tuple(tuple, tupdesc, values, nulls);
  for (let i: number = 0; i < ncolumns; i++) {
    let att: FormData_pg_attribute = null;
    let typentry: TypeCacheEntry = null;
    let element_hash: bigint = 0n;
    att = TupleDescAttr(tupdesc, i);
    if (att.attisdropped) {
      continue;
    }
    // Lookup the hash function if not done already
    typentry = my_extra.columns[i].typentry;
    if (typentry === null || typentry.type_id !== att.atttypid) {
      typentry = lookup_type_cache(att.atttypid, TYPECACHE_HASH_EXTENDED_PROC_FINFO);
      if (typentry.hash_extended_proc_finfo.fn_oid === 0) {
        throw ereport(21, $c, 2012, 'hash_record_extended')(errcode(52461700), errmsg("could not identify an extended hash function for type %s", format_type_be(typentry.type_id)));
      }
      my_extra.columns[i].typentry = typentry;
    }
    // Compute hash of element
    if (nulls[i]) {
      element_hash = 0n;
    } else {
      const locfcinfo: FunctionCallInfoBaseData = callInfo(2);
      locfcinfo.flinfo = typentry.hash_extended_proc_finfo;
      locfcinfo.context = null;
      locfcinfo.resultinfo = null;
      locfcinfo.fncollation = att.attcollation;
      locfcinfo.isnull = false;
      locfcinfo.nargs = 2;
      locfcinfo.args[0].value = values[i];
      locfcinfo.args[0].isnull = false;
      locfcinfo.args[1].value = Int64GetDatum(BigInt.asIntN(64, seed));
      locfcinfo.args[1].isnull = false;
      element_hash = DatumGetUInt64(locfcinfo.flinfo.fn_addr(locfcinfo));
      // We don't expect hash support functions to return null
    }
    // see hash_array_extended()
    result = BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, result << 5n) - result) + element_hash);
  }
  pfree(values);
  pfree(typed(nulls, "bool"));
  if (tupdesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc);
  }
  // Avoid leaking memory when handed toasted input.
  if (!samePtr(record, HeapTupleHeaderData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(record);
  }
  return UInt64GetDatum(result);
}
