// xml.c
//   XML data type support.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/utils/adt/xml.c
import { CreateTupleDescCopy } from '../../access/common/tupdesc.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { LookupExplicitNamespace } from '../../catalog/namespace.ts';
import { SPI_connect, SPI_cursor_close, SPI_cursor_fetch, SPI_cursor_find, SPI_cursor_open, SPI_execute, SPI_finish, SPI_fname, SPI_getbinval, SPI_gettypeid, SPI_palloc, SPI_prepare, SPI_processed, SPI_result_code_string, SPI_tuptable } from '../../executor/spi.ts';
import { pq_begintypsend, pq_endtypsend, pq_sendtext } from '../../libpq/pqformat.ts';
import { lappend, lappend_oid, list_append_unique_oid, list_make1_impl, list_make2_impl } from '../../nodes/list.ts';
import { deconstruct_array } from './arrayfuncs.ts';
import { EncodeDateOnly, EncodeDateTime, j2date } from './datetime.ts';
import { regclassout } from './regproc.ts';
import { timestamp2tm } from './timestamp.ts';
import { cstring_to_text, cstring_to_text_with_len, text_to_cstring } from './varlena.ts';
import { getBaseType, getBaseTypeAndTypmod, getTypeOutputInfo, get_base_element_type, get_database_name, get_namespace_name, get_rel_name, get_typlenbyvalalign, get_typtype } from '../cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../cache/syscache.ts';
import { errcode, errdetail, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, OidOutputFunctionCall, pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { MyDatabaseId } from '../init/globals.ts';
import { pg_get_client_encoding, pg_mblen_cstr, pg_unicode_to_server } from '../mb/mbutils.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { appendBinaryStringInfo, appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo, makeStringInfo } from '../../../common/stringinfo.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { PG_INT64_MAX, VARHDRSZ } from '../../../include/c.ts';
import { FormData_pg_class } from '../../../include/catalog/pg_class.ts';
import { FormData_pg_type } from '../../../include/catalog/pg_type.ts';
import { BOOLOID, BPCHAROID, BYTEAOID, DATEOID, FLOAT4OID, FLOAT8OID, INT2OID, INT4OID, INT8OID, NUMERICOID, TEXTOID, TIMEOID, TIMESTAMPOID, TIMESTAMPTZOID, TIMETZOID, TYPTYPE_DOMAIN, VARCHAROID, XMLOID } from '../../../include/catalog/pg_type_d.ts';
import { RELOID, TYPEOID } from '../../../include/catalog/syscache_ids.ts';
import { POSTGRES_EPOCH_JDATE } from '../../../include/datatype/timestamp.ts';
import { SPI_OK_SELECT } from '../../../include/executor/spi.ts';
import { TableFuncRoutine } from '../../../include/executor/tablefunc.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { USE_XSD_DATES } from '../../../include/miscadmin.ts';
import { T_List } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_make_ptr_cell } from '../../../include/nodes/pg_list.inline.ts';
import { XMLOPTION_CONTENT, XMLOPTION_DOCUMENT } from '../../../include/nodes/primnodes.ts';
import { pg_tm } from '../../../include/pgtime.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AccessShareLock, NoLock } from '../../../include/storage/lockdefs.ts';
import { INT_MAX, INT_MIN, SHRT_MAX, SHRT_MIN, _ISxdigit } from '../../../include/system.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { DatumGetDateADT } from '../../../include/utils/date.inline.ts';
import { DatumGetTimestamp } from '../../../include/utils/timestamp.inline.ts';
import { XMLBINARY_BASE64 } from '../../../include/utils/xml.ts';
import { DatumGetXmlP } from '../../../include/utils/xml.inline.ts';
import { $, Arr, Datum, Mem, Ptr, byteBox, memOf, memcpy, newBytes, offOf, ptrTo, struct } from '../../../runtime/c.ts';
import { CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetInt32, DatumGetName, DatumGetObjectId, DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { __ctype_b_loc, strlen } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { sscanf } from '../../../runtime/printf.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { NameData } from '../../../include/c.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { Timestamp, TimestampTz, fsec_t } from '../../../include/datatype/timestamp.ts';
import type { _SPI_plan } from '../../../include/executor/spi_priv.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { pg_enc } from '../../../include/mb/pg_wchar.ts';
import type { TableFuncScanState } from '../../../include/nodes/execnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { XmlExpr, XmlOptionType } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { DateADT } from '../../../include/utils/date.ts';
import type { PortalData } from '../../../include/utils/portal.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'xml.c';

// Generally, XML type support is only available when libxml use was
// configured during the build.  But even if that is not done, the
// type and all the functions are available, but most of them will
// fail.  For one thing, this avoids having to manage variant catalog
// installations.  But it also has nice effects such as that you can
// dump a database containing XML type data even if the server is not
// linked with libxml.  Thus, make sure xml_out() works even if nothing
// else does.
// Notes on memory management:
//
// Sometimes libxml allocates global structures in the hope that it can reuse
// them later on.  This makes it impractical to change the xmlMemSetup
// functions on-the-fly; that is likely to lead to trying to pfree() chunks
// allocated with malloc() or vice versa.  Since libxml might be used by
// loadable modules, eg libperl, our only safe choices are to change the
// functions at postmaster/backend launch or not at all.  Since we'd rather
// not activate libxml in sessions that might never use it, the latter choice
// is the preferred one.  However, for debugging purposes it can be awfully
// handy to constrain libxml's allocations to be done in a specific palloc
// context, where they're easy to track.  Therefore there is code here that
// can be enabled in debug builds to redirect libxml's allocations into a
// special context LibxmlContext.  It's not recommended to turn this on in
// a production build because of the possibility of bad interactions with
// external modules.
// #define USE_LIBXMLCONTEXT
// USE_LIBXML
// GUC variables
export let xmlbinary: number = XMLBINARY_BASE64;
export function set_xmlbinary(v: number): number { return (xmlbinary = v); }

export let xmloption: number = XMLOPTION_CONTENT;
export function set_xmloption(v: number): number { return (xmloption = v); }

// USE_LIBXML
// XMLTABLE support
export const XmlTableRoutine: TableFuncRoutine = struct(TableFuncRoutine, { InitOpaque: XmlTableInitOpaque, SetDocument: XmlTableSetDocument, SetNamespace: XmlTableSetNamespace, SetRowFilter: XmlTableSetRowFilter, SetColumnFilter: XmlTableSetColumnFilter, FetchRow: XmlTableFetchRow, GetValue: XmlTableGetValue, DestroyOpaque: XmlTableDestroyOpaque });

// from SQL/XML:2008 section 4.9

/**
 * xml_in uses a plain C string to VARDATA conversion, so for the time being
 * we use the conversion function for the text datatype.
 *
 * This is only acceptable so long as xmltype and text use the same
 * representation.
 */
export function xml_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 294, 'xml_in')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return 0;
}

/**
 * xml_out_internal uses a plain VARDATA to C string conversion, so for the
 * time being we use the conversion function for the text datatype.
 *
 * This is only acceptable so long as xmltype and text use the same
 * representation.
 */
export function xml_out_internal(x: Ptr, target_encoding: pg_enc): Ptr {
  const str: Ptr = text_to_cstring(x);
  return str;
}

export function xml_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const x: Ptr = DatumGetXmlP(fcinfo.args[0].value);
  // xml_out removes the encoding property in all cases.  This is because we
  // cannot control from here whether the datum will be converted to a
  // different client encoding, so we'd do more harm than good by including
  // it.
  return CStringGetDatum(xml_out_internal(x, 0));
}

export function xml_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 431, 'xml_recv')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return 0;
}

export function xml_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const x: Ptr = DatumGetXmlP(fcinfo.args[0].value);
  let outval: Ptr = null;
  // xml_out_internal doesn't convert the encoding, it just prints the right
  // declaration. pq_sendtext will do the conversion.
  outval = xml_out_internal(x, pg_get_client_encoding() >>> 0);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendtext(buf, outval, strlen(outval) | 0);
  pfree(outval);
  return pq_endtypsend(buf) ?? 0;
}

export function stringinfo_to_xmltype(buf: StringInfoData): Ptr {
  return cstring_to_text_with_len(buf.data, buf.len);
}

export function cstring_to_xmltype(string: Ptr): Ptr {
  return cstring_to_text(string);
}

export function xmlcomment(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 520, 'xmlcomment')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return 0;
}

export function xmltext(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 564, 'xmltext')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return 0;
  // not USE_LIBXML
}

/**
 * TODO: xmlconcat needs to merge the notations and unparsed entities
 * of the argument values.  Not very important in practice, though.
 */
export function xmlconcat(args: List): Ptr {
  throw ereport(21, $c, 631, 'xmlconcat')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return null;
}

/** XMLAGG support */
export function xmlconcat2(fcinfo: FunctionCallInfoBaseData): Datum {
  if (fcinfo.args[0].isnull) {
    if (fcinfo.args[1].isnull) {
      fcinfo.isnull = true;
      return 0;
    } else {
      return DatumGetXmlP(fcinfo.args[1].value) ?? 0;
    }
  } else if (fcinfo.args[1].isnull) {
    return DatumGetXmlP(fcinfo.args[0].value) ?? 0;
  } else {
    return xmlconcat(list_make2_impl(T_List, list_make_ptr_cell(DatumGetXmlP(fcinfo.args[0].value)), list_make_ptr_cell(DatumGetXmlP(fcinfo.args[1].value)))) ?? 0;
  }
}

export function texttoxml(fcinfo: FunctionCallInfoBaseData): Datum {
  const data: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  return xmlparse(data, xmloption >>> 0, true, fcinfo.context) ?? 0;
}

export function xmltotext(fcinfo: FunctionCallInfoBaseData): Datum {
  const data: Ptr = DatumGetXmlP(fcinfo.args[0].value);
  // It's actually binary compatible.
  return data ?? 0;
}

export function xmltotext_with_options(data: Ptr, xmloption_arg: XmlOptionType, indent: boolean): Ptr {
  if (xmloption_arg !== XMLOPTION_DOCUMENT && !indent) {
    // We don't actually need to do anything, so just return the
    // binary-compatible input.  For backwards-compatibility reasons,
    // allow such cases to succeed even without USE_LIBXML.
    return data;
  }
  throw ereport(21, $c, 888, 'xmltotext_with_options')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return null;
}

export function xmlelement(xexpr: XmlExpr, named_argvalue: Arr<Datum>, named_argnull: Arr<boolean>, argvalue: Arr<Datum>, argnull: Arr<boolean>): Ptr {
  throw ereport(21, $c, 1026, 'xmlelement')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return null;
}

export function xmlparse(data: Ptr, xmloption_arg: XmlOptionType, preserve_whitespace: boolean, escontext: Node): Ptr {
  throw ereport(21, $c, 1048, 'xmlparse')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return null;
}

export function xmlpi(target: Ptr, arg: Ptr, arg_is_null: boolean, result_is_null: Arr<boolean>): Ptr {
  throw ereport(21, $c, 1100, 'xmlpi')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return null;
}

export function xmlroot(data: Ptr, version: Ptr, standalone: number): Ptr {
  throw ereport(21, $c, 1148, 'xmlroot')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return null;
}

/**
 * Validate document (given as string) against DTD (given as external link)
 *
 * This has been removed because it is a security hole: unprivileged users
 * should not be able to use Postgres to fetch arbitrary external files,
 * which unfortunately is exactly what libxml is willing to do with the DTD
 * parameter.
 */
export function xmlvalidate(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 1165, 'xmlvalidate')(errcode(1088), errmsg("xmlvalidate is not implemented"));
  return 0;
}

export function xml_is_document(arg: Ptr): boolean {
  // not USE_LIBXML
  throw ereport(21, $c, 1189, 'xml_is_document')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return false;
  // not USE_LIBXML
}

// USE_LIBXML

/** Map SQL identifier to XML name; see SQL/XML:2008 section 9.1. */
export function map_sql_identifier_to_xml_name(ident: Ptr, fully_escaped: boolean, escape_period: boolean): Ptr {
  // not USE_LIBXML
  throw ereport(21, $c, 2469, 'map_sql_identifier_to_xml_name')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return null;
  // not USE_LIBXML
}

/** Map XML name to SQL identifier; see SQL/XML:2008 section 9.3. */
export function map_xml_name_to_sql_identifier(name: Ptr): Ptr {
  let p$: Mem = null, p = 0;
  const buf = new StringInfoData();
  initStringInfo(buf);
  for (p$ = memOf(name), p = offOf(name); p$.i8[p]; ptrTo(p$, p += pg_mblen_cstr(ptrTo(p$, p)))) {
    if (p$.i8[p] === 95 /* '_' */ && p$.i8[p + 1] === 120 /* 'x' */ && (__ctype_b_loc()[0][p$.i8[p + 2] & 0xff] & _ISxdigit) !== 0 && (__ctype_b_loc()[0][p$.i8[p + 3] & 0xff] & _ISxdigit) !== 0 && (__ctype_b_loc()[0][p$.i8[p + 4] & 0xff] & _ISxdigit) !== 0 && (__ctype_b_loc()[0][p$.i8[p + 5] & 0xff] & _ISxdigit) !== 0 && p$.i8[p + 6] === 95 /* '_' */) {
      const u = [0];
      sscanf(ptrTo(p$, p + 2), "%X", u);
      const cbuf = newBytes(17);
      pg_unicode_to_server(u[0], cbuf);
      appendStringInfoString(buf, cbuf);
      p += 6;
    } else {
      appendBinaryStringInfo(buf, ptrTo(p$, p), pg_mblen_cstr(ptrTo(p$, p)));
    }
  }
  return buf.data;
}

/**
 * Map SQL value to XML value; see SQL/XML:2008 section 9.8.
 *
 * When xml_escape_strings is true, then certain characters in string
 * values are replaced by entity references (&lt; etc.), as specified
 * in SQL/XML:2008 section 9.8 GR 9) a) iii).   This is normally what is
 * wanted.  The false case is mainly useful when the resulting value
 * is used with xmlTextWriterWriteAttribute() to write out an
 * attribute, because that function does the escaping itself.
 */
export function map_sql_value_to_xml_value(value: Datum, type: Oid, xml_escape_strings: boolean): Ptr {
  if (get_base_element_type(type) !== 0) {
    let array: ArrayType = null;
    let elmtype: Oid = 0;
    const elmlen = [0];
    const elmbyval = [false];
    const elmalign = byteBox(0);
    const num_elems = [0];
    const elem_values = [null] as Arr<Arr<Datum>>;
    const elem_nulls = [null] as Arr<Arr<boolean>>;
    let i: number = 0;
    array = ArrayType.of(pg_detoast_datum(DatumGetPointer(value)));
    elmtype = array.elemtype;
    get_typlenbyvalalign(elmtype, elmlen, elmbyval, elmalign);
    deconstruct_array(array, elmtype, elmlen[0], elmbyval[0], elmalign.$m.i8[elmalign.$o], elem_values, elem_nulls, num_elems);
    const buf = new StringInfoData();
    initStringInfo(buf);
    for (i = 0; i < num_elems[0]; i++) {
      if (elem_nulls[0][i]) {
        continue;
      }
      appendStringInfoString(buf, $("<element>"));
      appendStringInfoString(buf, map_sql_value_to_xml_value(elem_values[0][i], elmtype, true));
      appendStringInfoString(buf, $("</element>"));
    }
    pfree(elem_values[0]);
    pfree(elem_nulls[0]);
    return buf.data;
  } else {
    const typeOut = [0];
    const isvarlena = [false];
    let str: Ptr = null;
    // Flatten domains; the special-case treatments below should apply to,
    // eg, domains over boolean not just boolean.
    type = getBaseType(type);
    // Special XSD formatting for some data types
    switch (type) {
      case BOOLOID:
        if (DatumGetBool(value)) {
          return $("true");
        } else {
          return $("false");
        }
      case DATEOID:
        {
          let date: DateADT = 0;
          date = DatumGetDateADT(value);
          // XSD doesn't support infinite values
          if (date === -2147483648 || date === 2147483647) {
            throw ereport(21, $c, 2595, 'map_sql_value_to_xml_value')(errcode(134217858), errmsg("date out of range"), errdetail("XML does not support infinite date values."));
          }
          const tm = new pg_tm();
          j2date(date + POSTGRES_EPOCH_JDATE, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
          const buf = newBytes(129);
          EncodeDateOnly(tm, USE_XSD_DATES, buf);
          return pstrdup(buf);
        }
      case TIMESTAMPOID:
        {
          let timestamp: Timestamp = 0n;
          const fsec = [0];
          timestamp = DatumGetTimestamp(value);
          const buf = newBytes(129);
          // XSD doesn't support infinite values
          if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
            throw ereport(21, $c, 2617, 'map_sql_value_to_xml_value')(errcode(134217858), errmsg("timestamp out of range"), errdetail("XML does not support infinite timestamp values."));
          } else {
            const tm = new pg_tm();
            if (timestamp2tm(timestamp, null, tm, fsec, null, null) === 0) {
              EncodeDateTime(tm, fsec[0], false, 0, null, USE_XSD_DATES, buf);
            } else {
              throw ereport(21, $c, 2624, 'map_sql_value_to_xml_value')(errcode(134217858), errmsg("timestamp out of range"));
            }
          }
          return pstrdup(buf);
        }
      case TIMESTAMPTZOID:
        {
          let timestamp: TimestampTz = 0n;
          const tz = [0];
          const fsec = [0];
          const tzn = [null] as Arr<Ptr>;
          timestamp = DatumGetTimestamp(value);
          const buf = newBytes(129);
          // XSD doesn't support infinite values
          if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
            throw ereport(21, $c, 2644, 'map_sql_value_to_xml_value')(errcode(134217858), errmsg("timestamp out of range"), errdetail("XML does not support infinite timestamp values."));
          } else {
            const tm = new pg_tm();
            if (timestamp2tm(timestamp, tz, tm, fsec, tzn, null) === 0) {
              EncodeDateTime(tm, fsec[0], true, tz[0], tzn[0], USE_XSD_DATES, buf);
            } else {
              throw ereport(21, $c, 2651, 'map_sql_value_to_xml_value')(errcode(134217858), errmsg("timestamp out of range"));
            }
          }
          return pstrdup(buf);
        }
    }
    // USE_LIBXML
    // otherwise, just use the type's native text representation
    getTypeOutputInfo(type, typeOut, isvarlena);
    str = OidOutputFunctionCall(typeOut[0], value);
    // ... exactly as-is for XML, and when escaping is not wanted
    if (type === XMLOID || !xml_escape_strings) {
      return str;
    }
    // otherwise, translate special characters as needed
    return escape_xml(str);
  }
}

/**
 * Escape characters in text that have special meanings in XML.
 *
 * Returns a palloc'd string.
 *
 * NB: this is intentionally not dependent on libxml.
 */
export function escape_xml(str: Ptr): Ptr {
  let p$: Mem = null, p = 0;
  const buf = new StringInfoData();
  initStringInfo(buf);
  for (p$ = memOf(str), p = offOf(str); p$.i8[p]; ptrTo(p$, p++)) {
    switch (p$.i8[p]) {
      case 38 /* '&' */:
        appendStringInfoString(buf, $("&amp;"));
        break;
      case 60 /* '<' */:
        appendStringInfoString(buf, $("&lt;"));
        break;
      case 62 /* '>' */:
        appendStringInfoString(buf, $("&gt;"));
        break;
      case 13 /* \xd */:
        appendStringInfoString(buf, $("&#x0d;"));
        break;
      default:
        buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, p$.i8[p]) : (buf.data.$put(buf.len, p$.i8[p]), buf.data.$put(++buf.len, 0 /* \x0 */));
        break;
    }
  }
  return buf.data;
}

export function _SPI_strdup(s: Ptr): Ptr {
  const len: number = strlen(s) + 1;
  const ret: Ptr = SPI_palloc(len);
  memcpy(ret, s, len);
  return ret;
}

// SQL to XML mapping functions
//
// What follows below was at one point intentionally organized so that
// you can read along in the SQL/XML standard. The functions are
// mostly split up the way the clauses lay out in the standards
// document, and the identifiers are also aligned with the standard
// text.  Unfortunately, SQL/XML:2006 reordered the clauses
// differently than SQL/XML:2003, so the order below doesn't make much
// sense anymore.
//
// There are many things going on there:
//
// There are two kinds of mappings: Mapping SQL data (table contents)
// to XML documents, and mapping SQL structure (the "schema") to XML
// Schema.  And there are functions that do both at the same time.
//
// Then you can map a database, a schema, or a table, each in both
// ways.  This breaks down recursively: Mapping a database invokes
// mapping schemas, which invokes mapping tables, which invokes
// mapping rows, which invokes mapping columns, although you can't
// call the last two from the outside.  Because of this, there are a
// number of xyz_internal() functions which are to be called both from
// the function manager wrapper and from some upper layer in a
// recursive call.
//
// See the documentation about what the common function arguments
// nulls, tableforest, and targetns mean.
//
// Some style guidelines for XML output: Use double quotes for quoting
// XML attributes.  Indent XML elements by two spaces, but remember
// that a lot of code is called recursively at different levels, so
// it's better not to indent rather than create output that indents
// and outdents weirdly.  Add newlines to make the output look nice.

// Visibility of objects for XML mappings; see SQL/XML:2008 section
// 4.10.8.

/**
 * Given a query, which must return type oid as first column, produce
 * a list of Oids with the query results.
 */
export function query_to_oid_list(query: Ptr): List {
  let i: bigint = 0n;
  let list: List = null;
  let spi_result: number = 0;
  spi_result = SPI_execute(query, true, 0);
  if (spi_result !== SPI_OK_SELECT) {
    throw elog(21, $c, 2837, 'query_to_oid_list')("SPI_execute returned %s for %s", SPI_result_code_string(spi_result), query);
  }
  for (i = 0n; i < SPI_processed; i++) {
    let oid: Datum = 0;
    const isnull = [false];
    oid = SPI_getbinval(SPI_tuptable.vals[Number(i)], SPI_tuptable.tupdesc, 1, isnull);
    if (!isnull[0]) {
      list = lappend_oid(list, DatumGetObjectId(oid));
    }
  }
  return list;
}

export function schema_get_xml_visible_tables(nspid: Oid): List {
  const query = new StringInfoData();
  initStringInfo(query);
  appendStringInfo(query, "SELECT oid FROM pg_catalog.pg_class WHERE relnamespace = %u AND relkind IN ('r','m','v') AND pg_catalog.has_table_privilege (oid, 'SELECT') ORDER BY relname;", nspid);
  return query_to_oid_list(query.data);
}

/**
 * Including the system schemas is probably not useful for a database
 * mapping.
 */
export function database_get_xml_visible_schemas(): List {
  return query_to_oid_list($("SELECT oid FROM pg_catalog.pg_namespace WHERE pg_catalog.has_schema_privilege (oid, 'USAGE') AND NOT (nspname ~ '^pg_' OR nspname = 'information_schema') ORDER BY nspname;"));
}

export function database_get_xml_visible_tables(): List {
  // At the moment there is no order required here.
  return query_to_oid_list($("SELECT oid FROM pg_catalog.pg_class WHERE relkind IN ('r','m','v') AND pg_catalog.has_table_privilege(pg_class.oid, 'SELECT') AND relnamespace IN (SELECT oid FROM pg_catalog.pg_namespace WHERE pg_catalog.has_schema_privilege (oid, 'USAGE') AND NOT (nspname ~ '^pg_' OR nspname = 'information_schema'));"));
}

/**
 * Map SQL table to XML and/or XML Schema document; see SQL/XML:2008
 * section 9.11.
 */
export function table_to_xml_internal(relid: Oid, xmlschema: Ptr, nulls: boolean, tableforest: boolean, targetns: Ptr, top_level: boolean): StringInfoData {
  const query = new StringInfoData();
  initStringInfo(query);
  appendStringInfo(query, "SELECT * FROM %s", DatumGetCString(DirectFunctionCall1Coll(regclassout, 0, ObjectIdGetDatum(relid))));
  return query_to_xml_internal(query.data, get_rel_name(relid), xmlschema, nulls, tableforest, targetns, top_level);
}

export function table_to_xml(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const nulls: boolean = DatumGetBool(fcinfo.args[1].value);
  const tableforest: boolean = DatumGetBool(fcinfo.args[2].value);
  const targetns: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value)));
  return stringinfo_to_xmltype(table_to_xml_internal(relid, null, nulls, tableforest, targetns, true)) ?? 0;
}

export function query_to_xml(fcinfo: FunctionCallInfoBaseData): Datum {
  const query: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const nulls: boolean = DatumGetBool(fcinfo.args[1].value);
  const tableforest: boolean = DatumGetBool(fcinfo.args[2].value);
  const targetns: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value)));
  return stringinfo_to_xmltype(query_to_xml_internal(query, null, null, nulls, tableforest, targetns, true)) ?? 0;
}

export function cursor_to_xml(fcinfo: FunctionCallInfoBaseData): Datum {
  const name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const count: number = DatumGetInt32(fcinfo.args[1].value);
  const nulls: boolean = DatumGetBool(fcinfo.args[2].value);
  const tableforest: boolean = DatumGetBool(fcinfo.args[3].value);
  const targetns: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[4].value)));
  let portal: PortalData = null;
  let i: bigint = 0n;
  const result = new StringInfoData();
  initStringInfo(result);
  if (!tableforest) {
    xmldata_root_element_start(result, $("table"), null, targetns, true);
    appendStringInfoChar(result, 10 /* \xa */);
  }
  SPI_connect();
  portal = SPI_cursor_find(name);
  if (portal === null) {
    throw ereport(21, $c, 2979, 'cursor_to_xml')(errcode(259), errmsg("cursor \"%s\" does not exist", name));
  }
  SPI_cursor_fetch(portal, true, count);
  for (i = 0n; i < SPI_processed; i++) {
    SPI_sql_row_to_xmlelement(i, result, null, nulls, tableforest, targetns, true);
  }
  SPI_finish();
  if (!tableforest) {
    xmldata_root_element_end(result, $("table"));
  }
  return stringinfo_to_xmltype(result) ?? 0;
}

/**
 * Write the start tag of the root element of a data mapping.
 *
 * top_level means that this is the very top level of the eventual
 * output.  For example, when the user calls table_to_xml, then a call
 * with a table name to this function is the top level.  When the user
 * calls database_to_xml, then a call with a schema name to this
 * function is not the top level.  If top_level is false, then the XML
 * namespace declarations are omitted, because they supposedly already
 * appeared earlier in the output.  Repeating them is not wrong, but
 * it looks ugly.
 */
export function xmldata_root_element_start(result: StringInfoData, eltname: Ptr, xmlschema: Ptr, targetns: Ptr, top_level: boolean): void {
  // This isn't really wrong but currently makes no sense.
  appendStringInfo(result, "<%s", eltname);
  if (top_level) {
    appendStringInfoString(result, $(" xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\""));
    if (strlen(targetns) > 0) {
      appendStringInfo(result, " xmlns=\"%s\"", targetns);
    }
  }
  if (xmlschema) {
    // FIXME: better targets
    if (strlen(targetns) > 0) {
      appendStringInfo(result, " xsi:schemaLocation=\"%s #\"", targetns);
    } else {
      appendStringInfoString(result, $(" xsi:noNamespaceSchemaLocation=\"#\""));
    }
  }
  appendStringInfoString(result, $(">\n"));
}

export function xmldata_root_element_end(result: StringInfoData, eltname: Ptr): void {
  appendStringInfo(result, "</%s>\n", eltname);
}

export function query_to_xml_internal(query: Ptr, tablename: Ptr, xmlschema: Ptr, nulls: boolean, tableforest: boolean, targetns: Ptr, top_level: boolean): StringInfoData {
  let result: StringInfoData = null;
  let xmltn: Ptr = null;
  let i: bigint = 0n;
  if (tablename) {
    xmltn = map_sql_identifier_to_xml_name(tablename, true, false);
  } else {
    xmltn = $("table");
  }
  result = makeStringInfo();
  SPI_connect();
  if (SPI_execute(query, true, 0) !== SPI_OK_SELECT) {
    throw ereport(21, $c, 3061, 'query_to_xml_internal')(errcode(130), errmsg("invalid query"));
  }
  if (!tableforest) {
    xmldata_root_element_start(result, xmltn, xmlschema, targetns, top_level);
    appendStringInfoChar(result, 10 /* \xa */);
  }
  if (xmlschema) {
    appendStringInfo(result, "%s\n\n", xmlschema);
  }
  for (i = 0n; i < SPI_processed; i++) {
    SPI_sql_row_to_xmlelement(i, result, tablename, nulls, tableforest, targetns, top_level);
  }
  if (!tableforest) {
    xmldata_root_element_end(result, xmltn);
  }
  SPI_finish();
  return result;
}

export function table_to_xmlschema(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const nulls: boolean = DatumGetBool(fcinfo.args[1].value);
  const tableforest: boolean = DatumGetBool(fcinfo.args[2].value);
  const targetns: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value)));
  let result: Ptr = null;
  let rel: RelationData = null;
  rel = table_open(relid, AccessShareLock);
  result = map_sql_table_to_xmlschema(rel.rd_att, relid, nulls, tableforest, targetns);
  table_close(rel, NoLock);
  return cstring_to_xmltype(result) ?? 0;
}

export function query_to_xmlschema(fcinfo: FunctionCallInfoBaseData): Datum {
  const query: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const nulls: boolean = DatumGetBool(fcinfo.args[1].value);
  const tableforest: boolean = DatumGetBool(fcinfo.args[2].value);
  const targetns: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value)));
  let result: Ptr = null;
  let plan: _SPI_plan = null;
  let portal: PortalData = null;
  SPI_connect();
  if ((plan = SPI_prepare(query, 0, null)) === null) {
    throw elog(21, $c, 3121, 'query_to_xmlschema')("SPI_prepare(\"%s\") failed", query);
  }
  if ((portal = SPI_cursor_open(null, plan, null, null, true)) === null) {
    throw elog(21, $c, 3124, 'query_to_xmlschema')("SPI_cursor_open(\"%s\") failed", query);
  }
  result = _SPI_strdup(map_sql_table_to_xmlschema(portal.tupDesc, InvalidOid, nulls, tableforest, targetns));
  SPI_cursor_close(portal);
  SPI_finish();
  return cstring_to_xmltype(result) ?? 0;
}

export function cursor_to_xmlschema(fcinfo: FunctionCallInfoBaseData): Datum {
  const name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const nulls: boolean = DatumGetBool(fcinfo.args[1].value);
  const tableforest: boolean = DatumGetBool(fcinfo.args[2].value);
  const targetns: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value)));
  let xmlschema: Ptr = null;
  let portal: PortalData = null;
  SPI_connect();
  portal = SPI_cursor_find(name);
  if (portal === null) {
    throw ereport(21, $c, 3149, 'cursor_to_xmlschema')(errcode(259), errmsg("cursor \"%s\" does not exist", name));
  }
  if (portal.tupDesc === null) {
    throw ereport(21, $c, 3153, 'cursor_to_xmlschema')(errcode(258), errmsg("portal \"%s\" does not return tuples", name));
  }
  xmlschema = _SPI_strdup(map_sql_table_to_xmlschema(portal.tupDesc, InvalidOid, nulls, tableforest, targetns));
  SPI_finish();
  return cstring_to_xmltype(xmlschema) ?? 0;
}

export function table_to_xml_and_xmlschema(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const nulls: boolean = DatumGetBool(fcinfo.args[1].value);
  const tableforest: boolean = DatumGetBool(fcinfo.args[2].value);
  const targetns: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value)));
  let rel: RelationData = null;
  let xmlschema: Ptr = null;
  rel = table_open(relid, AccessShareLock);
  xmlschema = map_sql_table_to_xmlschema(rel.rd_att, relid, nulls, tableforest, targetns);
  table_close(rel, NoLock);
  return stringinfo_to_xmltype(table_to_xml_internal(relid, xmlschema, nulls, tableforest, targetns, true)) ?? 0;
}

export function query_to_xml_and_xmlschema(fcinfo: FunctionCallInfoBaseData): Datum {
  const query: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const nulls: boolean = DatumGetBool(fcinfo.args[1].value);
  const tableforest: boolean = DatumGetBool(fcinfo.args[2].value);
  const targetns: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value)));
  let xmlschema: Ptr = null;
  let plan: _SPI_plan = null;
  let portal: PortalData = null;
  SPI_connect();
  if ((plan = SPI_prepare(query, 0, null)) === null) {
    throw elog(21, $c, 3202, 'query_to_xml_and_xmlschema')("SPI_prepare(\"%s\") failed", query);
  }
  if ((portal = SPI_cursor_open(null, plan, null, null, true)) === null) {
    throw elog(21, $c, 3205, 'query_to_xml_and_xmlschema')("SPI_cursor_open(\"%s\") failed", query);
  }
  xmlschema = _SPI_strdup(map_sql_table_to_xmlschema(portal.tupDesc, InvalidOid, nulls, tableforest, targetns));
  SPI_cursor_close(portal);
  SPI_finish();
  return stringinfo_to_xmltype(query_to_xml_internal(query, null, xmlschema, nulls, tableforest, targetns, true)) ?? 0;
}

/**
 * Map SQL schema to XML and/or XML Schema document; see SQL/XML:2008
 * sections 9.13, 9.14.
 */
export function schema_to_xml_internal(nspid: Oid, xmlschema: Ptr, nulls: boolean, tableforest: boolean, targetns: Ptr, top_level: boolean): StringInfoData {
  let result: StringInfoData = null;
  let nspname: Ptr = null;
  let xmlsn: Ptr = null;
  let relid_list: List = null;
  let cell: ListCell = null;
  // The schema may have been dropped concurrently, as we hold no lock on
  // it.  Report that rather than passing a NULL name below.
  nspname = get_namespace_name(nspid);
  if (nspname === null) {
    throw ereport(21, $c, 3239, 'schema_to_xml_internal')(errcode(1411), errmsg("schema with OID %u does not exist", nspid));
  }
  xmlsn = map_sql_identifier_to_xml_name(nspname, true, false);
  result = makeStringInfo();
  xmldata_root_element_start(result, xmlsn, xmlschema, targetns, top_level);
  appendStringInfoChar(result, 10 /* \xa */);
  if (xmlschema) {
    appendStringInfo(result, "%s\n\n", xmlschema);
  }
  SPI_connect();
  relid_list = schema_get_xml_visible_tables(nspid);
  for (let cell__state = { l: relid_list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const relid: Oid = cell.oid_value;
    let subres: StringInfoData = null;
    subres = table_to_xml_internal(relid, null, nulls, tableforest, targetns, false);
    appendBinaryStringInfo(result, subres.data, subres.len);
    appendStringInfoChar(result, 10 /* \xa */);
  }
  SPI_finish();
  xmldata_root_element_end(result, xmlsn);
  return result;
}

export function schema_to_xml(fcinfo: FunctionCallInfoBaseData): Datum {
  const name: NameData = DatumGetName(fcinfo.args[0].value);
  const nulls: boolean = DatumGetBool(fcinfo.args[1].value);
  const tableforest: boolean = DatumGetBool(fcinfo.args[2].value);
  const targetns: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value)));
  let schemaname: Ptr = null;
  let nspid: Oid = 0;
  schemaname = name.data;
  nspid = LookupExplicitNamespace(schemaname, false);
  return stringinfo_to_xmltype(schema_to_xml_internal(nspid, null, nulls, tableforest, targetns, true)) ?? 0;
}

/** Write the start element of the root element of an XML Schema mapping. */
export function xsd_schema_element_start(result: StringInfoData, targetns: Ptr): void {
  appendStringInfoString(result, $("<xsd:schema\n    xmlns:xsd=\"http://www.w3.org/2001/XMLSchema\""));
  if (strlen(targetns) > 0) {
    appendStringInfo(result, "\n    targetNamespace=\"%s\"\n    elementFormDefault=\"qualified\"", targetns);
  }
  appendStringInfoString(result, $(">\n\n"));
}

export function xsd_schema_element_end(result: StringInfoData): void {
  appendStringInfoString(result, $("</xsd:schema>"));
}

export function schema_to_xmlschema_internal(schemaname: Ptr, nulls: boolean, tableforest: boolean, targetns: Ptr): StringInfoData {
  let nspid: Oid = 0;
  let relid_list: List = null;
  let tupdesc_list: List = null;
  let cell: ListCell = null;
  let result: StringInfoData = null;
  result = makeStringInfo();
  nspid = LookupExplicitNamespace(schemaname, false);
  xsd_schema_element_start(result, targetns);
  SPI_connect();
  relid_list = schema_get_xml_visible_tables(nspid);
  tupdesc_list = null;
  for (let cell__state = { l: relid_list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    let rel: RelationData = null;
    rel = table_open(cell.oid_value, AccessShareLock);
    tupdesc_list = lappend(tupdesc_list, CreateTupleDescCopy(rel.rd_att));
    table_close(rel, NoLock);
  }
  appendStringInfoString(result, map_sql_typecoll_to_xmlschema_types(tupdesc_list));
  appendStringInfoString(result, map_sql_schema_to_xmlschema_types(nspid, relid_list, nulls, tableforest, targetns));
  xsd_schema_element_end(result);
  SPI_finish();
  return result;
}

export function schema_to_xmlschema(fcinfo: FunctionCallInfoBaseData): Datum {
  const name: NameData = DatumGetName(fcinfo.args[0].value);
  const nulls: boolean = DatumGetBool(fcinfo.args[1].value);
  const tableforest: boolean = DatumGetBool(fcinfo.args[2].value);
  const targetns: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value)));
  return stringinfo_to_xmltype(schema_to_xmlschema_internal(name.data, nulls, tableforest, targetns)) ?? 0;
}

export function schema_to_xml_and_xmlschema(fcinfo: FunctionCallInfoBaseData): Datum {
  const name: NameData = DatumGetName(fcinfo.args[0].value);
  const nulls: boolean = DatumGetBool(fcinfo.args[1].value);
  const tableforest: boolean = DatumGetBool(fcinfo.args[2].value);
  const targetns: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value)));
  let schemaname: Ptr = null;
  let nspid: Oid = 0;
  let xmlschema: StringInfoData = null;
  schemaname = name.data;
  nspid = LookupExplicitNamespace(schemaname, false);
  xmlschema = schema_to_xmlschema_internal(schemaname, nulls, tableforest, targetns);
  return stringinfo_to_xmltype(schema_to_xml_internal(nspid, xmlschema.data, nulls, tableforest, targetns, true)) ?? 0;
}

/**
 * Map SQL database to XML and/or XML Schema document; see SQL/XML:2008
 * sections 9.16, 9.17.
 */
export function database_to_xml_internal(xmlschema: Ptr, nulls: boolean, tableforest: boolean, targetns: Ptr): StringInfoData {
  let result: StringInfoData = null;
  let nspid_list: List = null;
  let cell: ListCell = null;
  let xmlcn: Ptr = null;
  xmlcn = map_sql_identifier_to_xml_name(get_database_name(MyDatabaseId), true, false);
  result = makeStringInfo();
  xmldata_root_element_start(result, xmlcn, xmlschema, targetns, true);
  appendStringInfoChar(result, 10 /* \xa */);
  if (xmlschema) {
    appendStringInfo(result, "%s\n\n", xmlschema);
  }
  SPI_connect();
  nspid_list = database_get_xml_visible_schemas();
  for (let cell__state = { l: nspid_list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const nspid: Oid = cell.oid_value;
    let subres: StringInfoData = null;
    subres = schema_to_xml_internal(nspid, null, nulls, tableforest, targetns, false);
    appendBinaryStringInfo(result, subres.data, subres.len);
    appendStringInfoChar(result, 10 /* \xa */);
  }
  SPI_finish();
  xmldata_root_element_end(result, xmlcn);
  return result;
}

export function database_to_xml(fcinfo: FunctionCallInfoBaseData): Datum {
  const nulls: boolean = DatumGetBool(fcinfo.args[0].value);
  const tableforest: boolean = DatumGetBool(fcinfo.args[1].value);
  const targetns: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value)));
  return stringinfo_to_xmltype(database_to_xml_internal(null, nulls, tableforest, targetns)) ?? 0;
}

export function database_to_xmlschema_internal(nulls: boolean, tableforest: boolean, targetns: Ptr): StringInfoData {
  let relid_list: List = null;
  let nspid_list: List = null;
  let tupdesc_list: List = null;
  let cell: ListCell = null;
  let result: StringInfoData = null;
  result = makeStringInfo();
  xsd_schema_element_start(result, targetns);
  SPI_connect();
  relid_list = database_get_xml_visible_tables();
  nspid_list = database_get_xml_visible_schemas();
  tupdesc_list = null;
  for (let cell__state = { l: relid_list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    let rel: RelationData = null;
    rel = table_open(cell.oid_value, AccessShareLock);
    tupdesc_list = lappend(tupdesc_list, CreateTupleDescCopy(rel.rd_att));
    table_close(rel, NoLock);
  }
  appendStringInfoString(result, map_sql_typecoll_to_xmlschema_types(tupdesc_list));
  appendStringInfoString(result, map_sql_catalog_to_xmlschema_types(nspid_list, nulls, tableforest, targetns));
  xsd_schema_element_end(result);
  SPI_finish();
  return result;
}

export function database_to_xmlschema(fcinfo: FunctionCallInfoBaseData): Datum {
  const nulls: boolean = DatumGetBool(fcinfo.args[0].value);
  const tableforest: boolean = DatumGetBool(fcinfo.args[1].value);
  const targetns: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value)));
  return stringinfo_to_xmltype(database_to_xmlschema_internal(nulls, tableforest, targetns)) ?? 0;
}

export function database_to_xml_and_xmlschema(fcinfo: FunctionCallInfoBaseData): Datum {
  const nulls: boolean = DatumGetBool(fcinfo.args[0].value);
  const tableforest: boolean = DatumGetBool(fcinfo.args[1].value);
  const targetns: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value)));
  let xmlschema: StringInfoData = null;
  xmlschema = database_to_xmlschema_internal(nulls, tableforest, targetns);
  return stringinfo_to_xmltype(database_to_xml_internal(xmlschema.data, nulls, tableforest, targetns)) ?? 0;
}

/**
 * Map a multi-part SQL name to an XML name; see SQL/XML:2008 section
 * 9.2.
 */
export function map_multipart_sql_identifier_to_xml_name(a: Ptr, b: Ptr, c: Ptr, d: Ptr): Ptr {
  const result = new StringInfoData();
  initStringInfo(result);
  if (a) {
    appendStringInfoString(result, map_sql_identifier_to_xml_name(a, true, true));
  }
  if (b) {
    appendStringInfo(result, ".%s", map_sql_identifier_to_xml_name(b, true, true));
  }
  if (c) {
    appendStringInfo(result, ".%s", map_sql_identifier_to_xml_name(c, true, true));
  }
  if (d) {
    appendStringInfo(result, ".%s", map_sql_identifier_to_xml_name(d, true, true));
  }
  return result.data;
}

/**
 * Map an SQL table to an XML Schema document; see SQL/XML:2008
 * section 9.11.
 *
 * Map an SQL table to XML Schema data types; see SQL/XML:2008 section
 * 9.9.
 */
export function map_sql_table_to_xmlschema(tupdesc: TupleDescData, relid: Oid, nulls: boolean, tableforest: boolean, targetns: Ptr): Ptr {
  let i: number = 0;
  let xmltn: Ptr = null;
  let tabletypename: Ptr = null;
  let rowtypename: Ptr = null;
  const result = new StringInfoData();
  initStringInfo(result);
  if (relid !== 0) {
    let tuple: HeapTupleData = null;
    let reltuple: FormData_pg_class = null;
    tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
    if (tuple === null) {
      throw elog(21, $c, 3587, 'map_sql_table_to_xmlschema')("cache lookup failed for relation %u", relid);
    }
    reltuple = FormData_pg_class.of(GETSTRUCT(tuple));
    xmltn = map_sql_identifier_to_xml_name(reltuple.relname.data, true, false);
    tabletypename = map_multipart_sql_identifier_to_xml_name($("TableType"), get_database_name(MyDatabaseId), get_namespace_name(reltuple.relnamespace), reltuple.relname.data);
    rowtypename = map_multipart_sql_identifier_to_xml_name($("RowType"), get_database_name(MyDatabaseId), get_namespace_name(reltuple.relnamespace), reltuple.relname.data);
    ReleaseSysCache(tuple);
  } else {
    if (tableforest) {
      xmltn = $("row");
    } else {
      xmltn = $("table");
    }
    tabletypename = $("TableType");
    rowtypename = $("RowType");
  }
  xsd_schema_element_start(result, targetns);
  appendStringInfoString(result, map_sql_typecoll_to_xmlschema_types(list_make1_impl(T_List, list_make_ptr_cell(tupdesc))));
  appendStringInfo(result, "<xsd:complexType name=\"%s\">\n  <xsd:sequence>\n", rowtypename);
  for (i = 0; i < tupdesc.natts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    if (att.attisdropped) {
      continue;
    }
    appendStringInfo(result, "    <xsd:element name=\"%s\" type=\"%s\"%s></xsd:element>\n", map_sql_identifier_to_xml_name(att.attname.data, true, false), map_sql_type_to_xml_name(att.atttypid, -1), nulls ? $(" nillable=\"true\"") : $(" minOccurs=\"0\""));
  }
  appendStringInfoString(result, $("  </xsd:sequence>\n</xsd:complexType>\n\n"));
  if (!tableforest) {
    appendStringInfo(result, "<xsd:complexType name=\"%s\">\n  <xsd:sequence>\n    <xsd:element name=\"row\" type=\"%s\" minOccurs=\"0\" maxOccurs=\"unbounded\"/>\n  </xsd:sequence>\n</xsd:complexType>\n\n", tabletypename, rowtypename);
    appendStringInfo(result, "<xsd:element name=\"%s\" type=\"%s\"/>\n\n", xmltn, tabletypename);
  } else {
    appendStringInfo(result, "<xsd:element name=\"%s\" type=\"%s\"/>\n\n", xmltn, rowtypename);
  }
  xsd_schema_element_end(result);
  return result.data;
}

/**
 * Map an SQL schema to XML Schema data types; see SQL/XML:2008
 * section 9.12.
 */
export function map_sql_schema_to_xmlschema_types(nspid: Oid, relid_list: List, nulls: boolean, tableforest: boolean, targetns: Ptr): Ptr {
  let dbname: Ptr = null;
  let nspname: Ptr = null;
  let xmlsn: Ptr = null;
  let schematypename: Ptr = null;
  let cell: ListCell = null;
  dbname = get_database_name(MyDatabaseId);
  nspname = get_namespace_name(nspid);
  // The schema may have been dropped concurrently, as we hold no lock on
  // it.  Report that rather than passing a NULL name below.
  if (nspname === null) {
    throw ereport(21, $c, 3692, 'map_sql_schema_to_xmlschema_types')(errcode(1411), errmsg("schema with OID %u does not exist", nspid));
  }
  const result = new StringInfoData();
  initStringInfo(result);
  xmlsn = map_sql_identifier_to_xml_name(nspname, true, false);
  schematypename = map_multipart_sql_identifier_to_xml_name($("SchemaType"), dbname, nspname, null);
  appendStringInfo(result, "<xsd:complexType name=\"%s\">\n", schematypename);
  if (!tableforest) {
    appendStringInfoString(result, $("  <xsd:all>\n"));
  } else {
    appendStringInfoString(result, $("  <xsd:sequence>\n"));
  }
  for (let cell__state = { l: relid_list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const relid: Oid = cell.oid_value;
    const relname: Ptr = get_rel_name(relid);
    const xmltn: Ptr = map_sql_identifier_to_xml_name(relname, true, false);
    const tabletypename: Ptr = map_multipart_sql_identifier_to_xml_name(tableforest ? $("RowType") : $("TableType"), dbname, nspname, relname);
    if (!tableforest) {
      appendStringInfo(result, "    <xsd:element name=\"%s\" type=\"%s\"/>\n", xmltn, tabletypename);
    } else {
      appendStringInfo(result, "    <xsd:element name=\"%s\" type=\"%s\" minOccurs=\"0\" maxOccurs=\"unbounded\"/>\n", xmltn, tabletypename);
    }
  }
  if (!tableforest) {
    appendStringInfoString(result, $("  </xsd:all>\n"));
  } else {
    appendStringInfoString(result, $("  </xsd:sequence>\n"));
  }
  appendStringInfoString(result, $("</xsd:complexType>\n\n"));
  appendStringInfo(result, "<xsd:element name=\"%s\" type=\"%s\"/>\n\n", xmlsn, schematypename);
  return result.data;
}

/**
 * Map an SQL catalog to XML Schema data types; see SQL/XML:2008
 * section 9.15.
 */
export function map_sql_catalog_to_xmlschema_types(nspid_list: List, nulls: boolean, tableforest: boolean, targetns: Ptr): Ptr {
  let dbname: Ptr = null;
  let xmlcn: Ptr = null;
  let catalogtypename: Ptr = null;
  let cell: ListCell = null;
  dbname = get_database_name(MyDatabaseId);
  const result = new StringInfoData();
  initStringInfo(result);
  xmlcn = map_sql_identifier_to_xml_name(dbname, true, false);
  catalogtypename = map_multipart_sql_identifier_to_xml_name($("CatalogType"), dbname, null, null);
  appendStringInfo(result, "<xsd:complexType name=\"%s\">\n", catalogtypename);
  appendStringInfoString(result, $("  <xsd:all>\n"));
  for (let cell__state = { l: nspid_list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const nspid: Oid = cell.oid_value;
    const nspname: Ptr = get_namespace_name(nspid);
    let xmlsn: Ptr = null;
    let schematypename: Ptr = null;
    // Skip a schema that was concurrently dropped; it was not scanned.
    if (nspname === null) {
      continue;
    }
    xmlsn = map_sql_identifier_to_xml_name(nspname, true, false);
    schematypename = map_multipart_sql_identifier_to_xml_name($("SchemaType"), dbname, nspname, null);
    appendStringInfo(result, "    <xsd:element name=\"%s\" type=\"%s\"/>\n", xmlsn, schematypename);
  }
  appendStringInfoString(result, $("  </xsd:all>\n"));
  appendStringInfoString(result, $("</xsd:complexType>\n\n"));
  appendStringInfo(result, "<xsd:element name=\"%s\" type=\"%s\"/>\n\n", xmlcn, catalogtypename);
  return result.data;
}

/** Map an SQL data type to an XML name; see SQL/XML:2008 section 9.4. */
export function map_sql_type_to_xml_name(typeoid: Oid, typmod: number): Ptr {
  const result = new StringInfoData();
  initStringInfo(result);
  switch (typeoid) {
    case BPCHAROID:
      if (typmod === -1) {
        appendStringInfoString(result, $("CHAR"));
      } else {
        appendStringInfo(result, "CHAR_%d", typmod - VARHDRSZ);
      }
      break;
    case VARCHAROID:
      if (typmod === -1) {
        appendStringInfoString(result, $("VARCHAR"));
      } else {
        appendStringInfo(result, "VARCHAR_%d", typmod - VARHDRSZ);
      }
      break;
    case NUMERICOID:
      if (typmod === -1) {
        appendStringInfoString(result, $("NUMERIC"));
      } else {
        appendStringInfo(result, "NUMERIC_%d_%d", typmod - VARHDRSZ >> 16 & 0xffff, typmod - VARHDRSZ & 0xffff);
      }
      break;
    case INT4OID:
      appendStringInfoString(result, $("INTEGER"));
      break;
    case INT2OID:
      appendStringInfoString(result, $("SMALLINT"));
      break;
    case INT8OID:
      appendStringInfoString(result, $("BIGINT"));
      break;
    case FLOAT4OID:
      appendStringInfoString(result, $("REAL"));
      break;
    case FLOAT8OID:
      appendStringInfoString(result, $("DOUBLE"));
      break;
    case BOOLOID:
      appendStringInfoString(result, $("BOOLEAN"));
      break;
    case TIMEOID:
      if (typmod === -1) {
        appendStringInfoString(result, $("TIME"));
      } else {
        appendStringInfo(result, "TIME_%d", typmod);
      }
      break;
    case TIMETZOID:
      if (typmod === -1) {
        appendStringInfoString(result, $("TIME_WTZ"));
      } else {
        appendStringInfo(result, "TIME_WTZ_%d", typmod);
      }
      break;
    case TIMESTAMPOID:
      if (typmod === -1) {
        appendStringInfoString(result, $("TIMESTAMP"));
      } else {
        appendStringInfo(result, "TIMESTAMP_%d", typmod);
      }
      break;
    case TIMESTAMPTZOID:
      if (typmod === -1) {
        appendStringInfoString(result, $("TIMESTAMP_WTZ"));
      } else {
        appendStringInfo(result, "TIMESTAMP_WTZ_%d", typmod);
      }
      break;
    case DATEOID:
      appendStringInfoString(result, $("DATE"));
      break;
    case XMLOID:
      appendStringInfoString(result, $("XML"));
      break;
    default:
      {
        let tuple: HeapTupleData = null;
        let typtuple: FormData_pg_type = null;
        tuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typeoid));
        if (tuple === null) {
          throw elog(21, $c, 3903, 'map_sql_type_to_xml_name')("cache lookup failed for type %u", typeoid);
        }
        typtuple = FormData_pg_type.of(GETSTRUCT(tuple));
        appendStringInfoString(result, map_multipart_sql_identifier_to_xml_name(typtuple.typtype === TYPTYPE_DOMAIN ? $("Domain") : $("UDT"), get_database_name(MyDatabaseId), get_namespace_name(typtuple.typnamespace), typtuple.typname.data));
        ReleaseSysCache(tuple);
      }
  }
  return result.data;
}

/**
 * Map a collection of SQL data types to XML Schema data types; see
 * SQL/XML:2008 section 9.7.
 */
export function map_sql_typecoll_to_xmlschema_types(tupdesc_list: List): Ptr {
  let uniquetypes: List = null;
  let i: number = 0;
  let cell0: ListCell = null;
  // extract all column types used in the set of TupleDescs
  for (let cell0__state = { l: tupdesc_list, i: 0 } as ForEachState; cell0__state.l !== null && cell0__state.i < cell0__state.l.length ? (cell0 = ListCell.at(cell0__state.l.elements, cell0__state.i), 1) : (cell0 = null, 0); cell0__state.i++) {
    const tupdesc: TupleDescData = cell0.ptr_value;
    for (i = 0; i < tupdesc.natts; i++) {
      const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
      if (att.attisdropped) {
        continue;
      }
      uniquetypes = list_append_unique_oid(uniquetypes, att.atttypid);
    }
  }
  // add base types of domains
  for (let cell0__state = { l: uniquetypes, i: 0 } as ForEachState; cell0__state.l !== null && cell0__state.i < cell0__state.l.length ? (cell0 = ListCell.at(cell0__state.l.elements, cell0__state.i), 1) : (cell0 = null, 0); cell0__state.i++) {
    const typid: Oid = cell0.oid_value;
    const basetypid: Oid = getBaseType(typid);
    if (basetypid !== typid) {
      uniquetypes = list_append_unique_oid(uniquetypes, basetypid);
    }
  }
  const result = new StringInfoData();
  // Convert to textual form
  initStringInfo(result);
  for (let cell0__state = { l: uniquetypes, i: 0 } as ForEachState; cell0__state.l !== null && cell0__state.i < cell0__state.l.length ? (cell0 = ListCell.at(cell0__state.l.elements, cell0__state.i), 1) : (cell0 = null, 0); cell0__state.i++) {
    appendStringInfo(result, "%s\n", map_sql_type_to_xmlschema_type(cell0.oid_value, -1));
  }
  return result.data;
}

/**
 * Map an SQL data type to a named XML Schema data type; see
 * SQL/XML:2008 sections 9.5 and 9.6.
 *
 * (The distinction between 9.5 and 9.6 is basically that 9.6 adds
 * a name attribute, which this function does.  The name-less version
 * 9.5 doesn't appear to be required anywhere.)
 */
export function map_sql_type_to_xmlschema_type(typeoid: Oid, typmod: number): Ptr {
  const typename: Ptr = map_sql_type_to_xml_name(typeoid, typmod);
  const result = new StringInfoData();
  initStringInfo(result);
  if (typeoid === XMLOID) {
    appendStringInfoString(result, $("<xsd:complexType mixed=\"true\">\n  <xsd:sequence>\n    <xsd:any name=\"element\" minOccurs=\"0\" maxOccurs=\"unbounded\" processContents=\"skip\"/>\n  </xsd:sequence>\n</xsd:complexType>\n"));
  } else {
    appendStringInfo(result, "<xsd:simpleType name=\"%s\">\n", typename);
    switch (typeoid) {
      case BPCHAROID:
      case VARCHAROID:
      case TEXTOID:
        appendStringInfoString(result, $("  <xsd:restriction base=\"xsd:string\">\n"));
        if (typmod !== -1) {
          appendStringInfo(result, "    <xsd:maxLength value=\"%d\"/>\n", typmod - VARHDRSZ);
        }
        appendStringInfoString(result, $("  </xsd:restriction>\n"));
        break;
      case BYTEAOID:
        appendStringInfo(result, "  <xsd:restriction base=\"xsd:%s\">\n  </xsd:restriction>\n", xmlbinary === XMLBINARY_BASE64 ? $("base64Binary") : $("hexBinary"));
        break;
      case NUMERICOID:
        if (typmod !== -1) {
          appendStringInfo(result, "  <xsd:restriction base=\"xsd:decimal\">\n    <xsd:totalDigits value=\"%d\"/>\n    <xsd:fractionDigits value=\"%d\"/>\n  </xsd:restriction>\n", typmod - VARHDRSZ >> 16 & 0xffff, typmod - VARHDRSZ & 0xffff);
        }
        break;
      case INT2OID:
        appendStringInfo(result, "  <xsd:restriction base=\"xsd:short\">\n    <xsd:maxInclusive value=\"%d\"/>\n    <xsd:minInclusive value=\"%d\"/>\n  </xsd:restriction>\n", SHRT_MAX, SHRT_MIN);
        break;
      case INT4OID:
        appendStringInfo(result, "  <xsd:restriction base=\"xsd:int\">\n    <xsd:maxInclusive value=\"%d\"/>\n    <xsd:minInclusive value=\"%d\"/>\n  </xsd:restriction>\n", INT_MAX, INT_MIN);
        break;
      case INT8OID:
        appendStringInfo(result, "  <xsd:restriction base=\"xsd:long\">\n    <xsd:maxInclusive value=\"%ld\"/>\n    <xsd:minInclusive value=\"%ld\"/>\n  </xsd:restriction>\n", PG_INT64_MAX, -9223372036854775808n);
        break;
      case FLOAT4OID:
        appendStringInfoString(result, $("  <xsd:restriction base=\"xsd:float\"></xsd:restriction>\n"));
        break;
      case FLOAT8OID:
        appendStringInfoString(result, $("  <xsd:restriction base=\"xsd:double\"></xsd:restriction>\n"));
        break;
      case BOOLOID:
        appendStringInfoString(result, $("  <xsd:restriction base=\"xsd:boolean\"></xsd:restriction>\n"));
        break;
      case TIMEOID:
      case TIMETZOID:
        {
          const tz: Ptr = typeoid === TIMETZOID ? $("(\\+|-)\\p{Nd}{2}:\\p{Nd}{2}") : $("");
          if (typmod === -1) {
            appendStringInfo(result, "  <xsd:restriction base=\"xsd:time\">\n    <xsd:pattern value=\"\\p{Nd}{2}:\\p{Nd}{2}:\\p{Nd}{2}(.\\p{Nd}+)?%s\"/>\n  </xsd:restriction>\n", tz);
          } else if (typmod === 0) {
            appendStringInfo(result, "  <xsd:restriction base=\"xsd:time\">\n    <xsd:pattern value=\"\\p{Nd}{2}:\\p{Nd}{2}:\\p{Nd}{2}%s\"/>\n  </xsd:restriction>\n", tz);
          } else {
            appendStringInfo(result, "  <xsd:restriction base=\"xsd:time\">\n    <xsd:pattern value=\"\\p{Nd}{2}:\\p{Nd}{2}:\\p{Nd}{2}.\\p{Nd}{%d}%s\"/>\n  </xsd:restriction>\n", typmod - VARHDRSZ, tz);
          }
          break;
        }
      case TIMESTAMPOID:
      case TIMESTAMPTZOID:
        {
          const tz: Ptr = typeoid === TIMESTAMPTZOID ? $("(\\+|-)\\p{Nd}{2}:\\p{Nd}{2}") : $("");
          if (typmod === -1) {
            appendStringInfo(result, "  <xsd:restriction base=\"xsd:dateTime\">\n    <xsd:pattern value=\"\\p{Nd}{4}-\\p{Nd}{2}-\\p{Nd}{2}T\\p{Nd}{2}:\\p{Nd}{2}:\\p{Nd}{2}(.\\p{Nd}+)?%s\"/>\n  </xsd:restriction>\n", tz);
          } else if (typmod === 0) {
            appendStringInfo(result, "  <xsd:restriction base=\"xsd:dateTime\">\n    <xsd:pattern value=\"\\p{Nd}{4}-\\p{Nd}{2}-\\p{Nd}{2}T\\p{Nd}{2}:\\p{Nd}{2}:\\p{Nd}{2}%s\"/>\n  </xsd:restriction>\n", tz);
          } else {
            appendStringInfo(result, "  <xsd:restriction base=\"xsd:dateTime\">\n    <xsd:pattern value=\"\\p{Nd}{4}-\\p{Nd}{2}-\\p{Nd}{2}T\\p{Nd}{2}:\\p{Nd}{2}:\\p{Nd}{2}.\\p{Nd}{%d}%s\"/>\n  </xsd:restriction>\n", typmod - VARHDRSZ, tz);
          }
          break;
        }
      case DATEOID:
        appendStringInfoString(result, $("  <xsd:restriction base=\"xsd:date\">\n    <xsd:pattern value=\"\\p{Nd}{4}-\\p{Nd}{2}-\\p{Nd}{2}\"/>\n  </xsd:restriction>\n"));
        break;
      default:
        if (get_typtype(typeoid) === TYPTYPE_DOMAIN) {
          let base_typeoid: Oid = 0;
          const base_typmod = [-1];
          base_typeoid = getBaseTypeAndTypmod(typeoid, base_typmod);
          appendStringInfo(result, "  <xsd:restriction base=\"%s\"/>\n", map_sql_type_to_xml_name(base_typeoid, base_typmod[0]));
        }
        break;
    }
    appendStringInfoString(result, $("</xsd:simpleType>\n"));
  }
  return result.data;
}

/**
 * Map an SQL row to an XML element, taking the row from the active
 * SPI cursor.  See also SQL/XML:2008 section 9.10.
 */
export function SPI_sql_row_to_xmlelement(rownum: bigint, result: StringInfoData, tablename: Ptr, nulls: boolean, tableforest: boolean, targetns: Ptr, top_level: boolean): void {
  let i: number = 0;
  let xmltn: Ptr = null;
  if (tablename) {
    xmltn = map_sql_identifier_to_xml_name(tablename, true, false);
  } else {
    if (tableforest) {
      xmltn = $("row");
    } else {
      xmltn = $("table");
    }
  }
  if (tableforest) {
    xmldata_root_element_start(result, xmltn, null, targetns, top_level);
  } else {
    appendStringInfoString(result, $("<row>\n"));
  }
  for (i = 1; i <= SPI_tuptable.tupdesc.natts; i++) {
    let colname: Ptr = null;
    let colval: Datum = 0;
    const isnull = [false];
    colname = map_sql_identifier_to_xml_name(SPI_fname(SPI_tuptable.tupdesc, i), true, false);
    colval = SPI_getbinval(SPI_tuptable.vals[Number(rownum)], SPI_tuptable.tupdesc, i, isnull);
    if (isnull[0]) {
      if (nulls) {
        appendStringInfo(result, "  <%s xsi:nil=\"true\"/>\n", colname);
      }
    } else {
      appendStringInfo(result, "  <%s>%s</%s>\n", colname, map_sql_value_to_xml_value(colval, SPI_gettypeid(SPI_tuptable.tupdesc, i), true), colname);
    }
  }
  if (tableforest) {
    xmldata_root_element_end(result, xmltn);
    appendStringInfoChar(result, 10 /* \xa */);
  } else {
    appendStringInfoString(result, $("</row>\n\n"));
  }
}

// XPath related functions

// USE_LIBXML

/**
 * Evaluate XPath expression and return array of XML values.
 *
 * As we have no support of XQuery sequences yet, this function seems
 * to be the most useful one (array of XML functions plays a role of
 * some kind of substitution for XQuery sequences).
 */
export function xpath(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 4612, 'xpath')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return 0;
}

/**
 * Determines if the node specified by the supplied XPath exists
 * in a given XML document, returning a boolean.
 */
export function xmlexists(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 4634, 'xmlexists')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return 0;
}

/**
 * Determines if the node specified by the supplied XPath exists
 * in a given XML document, returning a boolean. Differs from
 * xmlexists as it supports namespaces and is not defined in SQL/XML.
 */
export function xpath_exists(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 4658, 'xpath_exists')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return 0;
}

/** Functions for checking well-formed-ness */
export function xml_is_well_formed(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 4694, 'xml_is_well_formed')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return 0;
  // not USE_LIBXML
}

export function xml_is_well_formed_document(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 4707, 'xml_is_well_formed_document')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return 0;
  // not USE_LIBXML
}

export function xml_is_well_formed_content(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 4720, 'xml_is_well_formed_content')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return 0;
  // not USE_LIBXML
}

// support functions for XMLTABLE

/**
 * XmlTableInitOpaque
 *   Fill in TableFuncScanState->opaque for XmlTable processor; initialize
 *   the XML parser.
 *
 * Note: Because we call pg_xml_init() here and pg_xml_done() in
 * XmlTableDestroyOpaque, it is critical for robustness that no other
 * executor nodes run until this node is processed to completion.  Caller
 * must execute this to completion (probably filling a tuplestore to exhaust
 * this node in a single pass) instead of using row-per-call mode.
 */
export function XmlTableInitOpaque(state_: TableFuncScanState, natts: number): void {
  throw ereport(21, $c, 4801, 'XmlTableInitOpaque')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  // not USE_LIBXML
}

/**
 * XmlTableSetDocument
 *   Install the input document
 */
export function XmlTableSetDocument(state_: TableFuncScanState, value: Datum): void {
  throw ereport(21, $c, 4858, 'XmlTableSetDocument')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  // not USE_LIBXML
}

/**
 * XmlTableSetNamespace
 *   Add a namespace declaration
 */
export function XmlTableSetNamespace(state_: TableFuncScanState, name: Ptr, uri: Ptr): void {
  throw ereport(21, $c, 4884, 'XmlTableSetNamespace')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  // not USE_LIBXML
}

/**
 * XmlTableSetRowFilter
 *   Install the row-filter Xpath expression.
 */
export function XmlTableSetRowFilter(state_: TableFuncScanState, path: Ptr): void {
  throw ereport(21, $c, 4916, 'XmlTableSetRowFilter')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  // not USE_LIBXML
}

/**
 * XmlTableSetColumnFilter
 *   Install the column-filter Xpath expression, for the given column.
 */
export function XmlTableSetColumnFilter(state_: TableFuncScanState, path: Ptr, colnum: number): void {
  throw ereport(21, $c, 4950, 'XmlTableSetColumnFilter')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  // not USE_LIBXML
}

/**
 * XmlTableFetchRow
 *   Prepare the next "current" tuple for upcoming GetValue calls.
 *   Returns false if the row-filter expression returned no more rows.
 */
export function XmlTableFetchRow(state_: TableFuncScanState): boolean {
  throw ereport(21, $c, 4991, 'XmlTableFetchRow')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return false;
  // not USE_LIBXML
}

/**
 * XmlTableGetValue
 *   Return the value for column number 'colnum' for the current row.  If
 *   column -1 is requested, return representation of the whole row.
 *
 * This leaks memory, so be sure to reset often the context in which it's
 * called.
 */
export function XmlTableGetValue(state_: TableFuncScanState, colnum: number, typid: Oid, typmod: number, isnull: Arr<boolean>): Datum {
  throw ereport(21, $c, 5147, 'XmlTableGetValue')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  return 0;
  // not USE_LIBXML
}

/**
 * XmlTableDestroyOpaque
 *   Release all libxml2 resources
 */
export function XmlTableDestroyOpaque(state_: TableFuncScanState): void {
  throw ereport(21, $c, 5194, 'XmlTableDestroyOpaque')(errcode(1088), errmsg("unsupported XML feature"), errdetail("This functionality requires the server to be built with libxml support."));
  // not USE_LIBXML
}
