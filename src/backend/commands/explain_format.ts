// explain_format.c
//   Format routines for explaining query execution plans
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994-5, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/commands/explain_format.c
import { lcons_int, list_delete_first } from '../nodes/list.ts';
import { escape_json } from '../utils/adt/json.ts';
import { escape_xml } from '../utils/adt/xml.ts';
import { psprintf } from '../../common/psprintf.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoSpaces, appendStringInfoString } from '../../common/stringinfo.ts';
import { EXPLAIN_FORMAT_JSON, EXPLAIN_FORMAT_TEXT, EXPLAIN_FORMAT_XML, EXPLAIN_FORMAT_YAML } from '../../include/commands/explain_state.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { $, Arr, Mem, Ptr, memOf, newBytes, offOf, ptrTo, toInt8 } from '../../runtime/c.ts';
import { strchr } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import type { ExplainState } from '../../include/commands/explain_state.ts';
import type { StringInfoData } from '../../include/lib/stringinfo.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';

export const X_OPENING = 0;
export const X_CLOSING = 1;
export const X_NOWHITESPACE = 4;
export const X_CLOSE_IMMEDIATE = 2;

// OR-able flags for ExplainXMLTag()

/**
 * Explain a property, such as sort keys or targets, that takes the form of
 * a list of unlabeled items.  "data" is a list of C strings.
 */
export function ExplainPropertyList(qlabel: Ptr, data: List, es: ExplainState): void {
  let lc: ListCell = null;
  let first: boolean = true;
  switch (es.format) {
    case EXPLAIN_FORMAT_TEXT:
      ExplainIndentText(es);
      appendStringInfo(es.str, "%s: ", qlabel);
      for (let lc__state = { l: data, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        if (!first) {
          appendStringInfoString(es.str, $(", "));
        }
        appendStringInfoString(es.str, lc.ptr_value);
        first = false;
      }
      appendStringInfoChar(es.str, 10 /* \xa */);
      break;
    case EXPLAIN_FORMAT_XML:
      ExplainXMLTag(qlabel, X_OPENING, es);
      for (let lc__state = { l: data, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        let str: Ptr = null;
        appendStringInfoSpaces(es.str, es.indent * 2 + 2);
        appendStringInfoString(es.str, $("<Item>"));
        str = escape_xml(lc.ptr_value);
        appendStringInfoString(es.str, str);
        pfree(str);
        appendStringInfoString(es.str, $("</Item>\n"));
      }
      ExplainXMLTag(qlabel, X_CLOSING, es);
      break;
    case EXPLAIN_FORMAT_JSON:
      ExplainJSONLineEnding(es);
      appendStringInfoSpaces(es.str, es.indent * 2);
      escape_json(es.str, qlabel);
      appendStringInfoString(es.str, $(": ["));
      for (let lc__state = { l: data, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        if (!first) {
          appendStringInfoString(es.str, $(", "));
        }
        escape_json(es.str, lc.ptr_value);
        first = false;
      }
      appendStringInfoChar(es.str, 93 /* ']' */);
      break;
    case EXPLAIN_FORMAT_YAML:
      ExplainYAMLLineStarting(es);
      appendStringInfo(es.str, "%s: ", qlabel);
      for (let lc__state = { l: data, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        appendStringInfoChar(es.str, 10 /* \xa */);
        appendStringInfoSpaces(es.str, es.indent * 2 + 2);
        appendStringInfoString(es.str, $("- "));
        escape_yaml(es.str, lc.ptr_value);
      }
      break;
  }
}

/**
 * Explain a property that takes the form of a list of unlabeled items within
 * another list.  "data" is a list of C strings.
 */
export function ExplainPropertyListNested(qlabel: Ptr, data: List, es: ExplainState): void {
  let lc: ListCell = null;
  let first: boolean = true;
  switch (es.format) {
    case EXPLAIN_FORMAT_TEXT:
    case EXPLAIN_FORMAT_XML:
      ExplainPropertyList(qlabel, data, es);
      return;
    case EXPLAIN_FORMAT_JSON:
      ExplainJSONLineEnding(es);
      appendStringInfoSpaces(es.str, es.indent * 2);
      appendStringInfoChar(es.str, 91 /* '[' */);
      for (let lc__state = { l: data, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        if (!first) {
          appendStringInfoString(es.str, $(", "));
        }
        escape_json(es.str, lc.ptr_value);
        first = false;
      }
      appendStringInfoChar(es.str, 93 /* ']' */);
      break;
    case EXPLAIN_FORMAT_YAML:
      ExplainYAMLLineStarting(es);
      appendStringInfoString(es.str, $("- ["));
      for (let lc__state = { l: data, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        if (!first) {
          appendStringInfoString(es.str, $(", "));
        }
        escape_yaml(es.str, lc.ptr_value);
        first = false;
      }
      appendStringInfoChar(es.str, 93 /* ']' */);
      break;
  }
}

/**
 * Explain a simple property.
 *
 * If "numeric" is true, the value is a number (or other value that
 * doesn't need quoting in JSON).
 *
 * If unit is non-NULL the text format will display it after the value.
 *
 * This usually should not be invoked directly, but via one of the datatype
 * specific routines ExplainPropertyText, ExplainPropertyInteger, etc.
 */
export function ExplainProperty(qlabel: Ptr, unit: Ptr, value: Ptr, numeric: boolean, es: ExplainState): void {
  switch (es.format) {
    case EXPLAIN_FORMAT_TEXT:
      ExplainIndentText(es);
      if (unit) {
        appendStringInfo(es.str, "%s: %s %s\n", qlabel, value, unit);
      } else {
        appendStringInfo(es.str, "%s: %s\n", qlabel, value);
      }
      break;
    case EXPLAIN_FORMAT_XML:
      {
        let str: Ptr = null;
        appendStringInfoSpaces(es.str, es.indent * 2);
        ExplainXMLTag(qlabel, X_OPENING | X_NOWHITESPACE, es);
        str = escape_xml(value);
        appendStringInfoString(es.str, str);
        pfree(str);
        ExplainXMLTag(qlabel, X_CLOSING | X_NOWHITESPACE, es);
        appendStringInfoChar(es.str, 10 /* \xa */);
      }
      break;
    case EXPLAIN_FORMAT_JSON:
      ExplainJSONLineEnding(es);
      appendStringInfoSpaces(es.str, es.indent * 2);
      escape_json(es.str, qlabel);
      appendStringInfoString(es.str, $(": "));
      if (numeric) {
        appendStringInfoString(es.str, value);
      } else {
        escape_json(es.str, value);
      }
      break;
    case EXPLAIN_FORMAT_YAML:
      ExplainYAMLLineStarting(es);
      appendStringInfo(es.str, "%s: ", qlabel);
      if (numeric) {
        appendStringInfoString(es.str, value);
      } else {
        escape_yaml(es.str, value);
      }
      break;
  }
}

/** Explain a string-valued property. */
export function ExplainPropertyText(qlabel: Ptr, value: Ptr, es: ExplainState): void {
  ExplainProperty(qlabel, null, value, false, es);
}

/** Explain an integer-valued property. */
export function ExplainPropertyInteger(qlabel: Ptr, unit: Ptr, value: bigint, es: ExplainState): void {
  const buf = newBytes(32);
  pg_snprintf(buf, 32, "%ld", value);
  ExplainProperty(qlabel, unit, buf, true, es);
}

/** Explain an unsigned integer-valued property. */
export function ExplainPropertyUInteger(qlabel: Ptr, unit: Ptr, value: bigint, es: ExplainState): void {
  const buf = newBytes(32);
  pg_snprintf(buf, 32, "%lu", value);
  ExplainProperty(qlabel, unit, buf, true, es);
}

/**
 * Explain a float-valued property, using the specified number of
 * fractional digits.
 */
export function ExplainPropertyFloat(qlabel: Ptr, unit: Ptr, value: number, ndigits: number, es: ExplainState): void {
  let buf: Ptr = null;
  buf = psprintf("%.*f", ndigits, value);
  ExplainProperty(qlabel, unit, buf, true, es);
  pfree(buf);
}

/** Explain a bool-valued property. */
export function ExplainPropertyBool(qlabel: Ptr, value: boolean, es: ExplainState): void {
  ExplainProperty(qlabel, null, value ? $("true") : $("false"), true, es);
}

/**
 * Open a group of related objects.
 *
 * objtype is the type of the group object, labelname is its label within
 * a containing object (if any).
 *
 * If labeled is true, the group members will be labeled properties,
 * while if it's false, they'll be unlabeled objects.
 */
export function ExplainOpenGroup(objtype: Ptr, labelname: Ptr, labeled: boolean, es: ExplainState): void {
  switch (es.format) {
    case EXPLAIN_FORMAT_TEXT:
      // nothing to do
      break;
    case EXPLAIN_FORMAT_XML:
      ExplainXMLTag(objtype, X_OPENING, es);
      es.indent++;
      break;
    case EXPLAIN_FORMAT_JSON:
      ExplainJSONLineEnding(es);
      appendStringInfoSpaces(es.str, 2 * es.indent);
      if (labelname) {
        escape_json(es.str, labelname);
        appendStringInfoString(es.str, $(": "));
      }
      appendStringInfoChar(es.str, toInt8(labeled ? 123 /* '{' */ : 91 /* '[' */));
      // In JSON format, the grouping_stack is an integer list.  0 means
      // we've emitted nothing at this grouping level, 1 means we've
      // emitted something (and so the next item needs a comma). See
      // ExplainJSONLineEnding().
      es.grouping_stack = lcons_int(0, es.grouping_stack);
      es.indent++;
      break;
    case EXPLAIN_FORMAT_YAML:
      // In YAML format, the grouping stack is an integer list.  0 means
      // we've emitted nothing at this grouping level AND this grouping
      // level is unlabeled and must be marked with "- ".  See
      // ExplainYAMLLineStarting().
      ExplainYAMLLineStarting(es);
      if (labelname) {
        appendStringInfo(es.str, "%s: ", labelname);
        es.grouping_stack = lcons_int(1, es.grouping_stack);
      } else {
        appendStringInfoString(es.str, $("- "));
        es.grouping_stack = lcons_int(0, es.grouping_stack);
      }
      es.indent++;
      break;
  }
}

/**
 * Close a group of related objects.
 * Parameters must match the corresponding ExplainOpenGroup call.
 */
export function ExplainCloseGroup(objtype: Ptr, labelname: Ptr, labeled: boolean, es: ExplainState): void {
  switch (es.format) {
    case EXPLAIN_FORMAT_TEXT:
      // nothing to do
      break;
    case EXPLAIN_FORMAT_XML:
      es.indent--;
      ExplainXMLTag(objtype, X_CLOSING, es);
      break;
    case EXPLAIN_FORMAT_JSON:
      es.indent--;
      appendStringInfoChar(es.str, 10 /* \xa */);
      appendStringInfoSpaces(es.str, 2 * es.indent);
      appendStringInfoChar(es.str, toInt8(labeled ? 125 /* '}' */ : 93 /* ']' */));
      es.grouping_stack = list_delete_first(es.grouping_stack);
      break;
    case EXPLAIN_FORMAT_YAML:
      es.indent--;
      es.grouping_stack = list_delete_first(es.grouping_stack);
      break;
  }
}

/**
 * Open a group of related objects, without emitting actual data.
 *
 * Prepare the formatting state as though we were beginning a group with
 * the identified properties, but don't actually emit anything.  Output
 * subsequent to this call can be redirected into a separate output buffer,
 * and then eventually appended to the main output buffer after doing a
 * regular ExplainOpenGroup call (with the same parameters).
 *
 * The extra "depth" parameter is the new group's depth compared to current.
 * It could be more than one, in case the eventual output will be enclosed
 * in additional nesting group levels.  We assume we don't need to track
 * formatting state for those levels while preparing this group's output.
 *
 * There is no ExplainCloseSetAsideGroup --- in current usage, we always
 * pop this state with ExplainSaveGroup.
 */
export function ExplainOpenSetAsideGroup(objtype: Ptr, labelname: Ptr, labeled: boolean, depth: number, es: ExplainState): void {
  switch (es.format) {
    case EXPLAIN_FORMAT_TEXT:
      // nothing to do
      break;
    case EXPLAIN_FORMAT_XML:
      es.indent += depth;
      break;
    case EXPLAIN_FORMAT_JSON:
      es.grouping_stack = lcons_int(0, es.grouping_stack);
      es.indent += depth;
      break;
    case EXPLAIN_FORMAT_YAML:
      if (labelname) {
        es.grouping_stack = lcons_int(1, es.grouping_stack);
      } else {
        es.grouping_stack = lcons_int(0, es.grouping_stack);
      }
      es.indent += depth;
      break;
  }
}

/**
 * Pop one level of grouping state, allowing for a re-push later.
 *
 * This is typically used after ExplainOpenSetAsideGroup; pass the
 * same "depth" used for that.
 *
 * This should not emit any output.  If state needs to be saved,
 * save it at *state_save.  Currently, an integer save area is sufficient
 * for all formats, but we might need to revisit that someday.
 */
export function ExplainSaveGroup(es: ExplainState, depth: number, state_save: Arr<number>): void {
  switch (es.format) {
    case EXPLAIN_FORMAT_TEXT:
      // nothing to do
      break;
    case EXPLAIN_FORMAT_XML:
      es.indent -= depth;
      break;
    case EXPLAIN_FORMAT_JSON:
      es.indent -= depth;
      state_save[0] = list_nth_cell(es.grouping_stack, 0).int_value;
      es.grouping_stack = list_delete_first(es.grouping_stack);
      break;
    case EXPLAIN_FORMAT_YAML:
      es.indent -= depth;
      state_save[0] = list_nth_cell(es.grouping_stack, 0).int_value;
      es.grouping_stack = list_delete_first(es.grouping_stack);
      break;
  }
}

/** Re-push one level of grouping state, undoing the effects of ExplainSaveGroup. */
export function ExplainRestoreGroup(es: ExplainState, depth: number, state_save: Arr<number>): void {
  switch (es.format) {
    case EXPLAIN_FORMAT_TEXT:
      // nothing to do
      break;
    case EXPLAIN_FORMAT_XML:
      es.indent += depth;
      break;
    case EXPLAIN_FORMAT_JSON:
      es.grouping_stack = lcons_int(state_save[0], es.grouping_stack);
      es.indent += depth;
      break;
    case EXPLAIN_FORMAT_YAML:
      es.grouping_stack = lcons_int(state_save[0], es.grouping_stack);
      es.indent += depth;
      break;
  }
}

/**
 * Emit a "dummy" group that never has any members.
 *
 * objtype is the type of the group object, labelname is its label within
 * a containing object (if any).
 */
export function ExplainDummyGroup(objtype: Ptr, labelname: Ptr, es: ExplainState): void {
  switch (es.format) {
    case EXPLAIN_FORMAT_TEXT:
      // nothing to do
      break;
    case EXPLAIN_FORMAT_XML:
      ExplainXMLTag(objtype, X_CLOSE_IMMEDIATE, es);
      break;
    case EXPLAIN_FORMAT_JSON:
      ExplainJSONLineEnding(es);
      appendStringInfoSpaces(es.str, 2 * es.indent);
      if (labelname) {
        escape_json(es.str, labelname);
        appendStringInfoString(es.str, $(": "));
      }
      escape_json(es.str, objtype);
      break;
    case EXPLAIN_FORMAT_YAML:
      ExplainYAMLLineStarting(es);
      if (labelname) {
        escape_yaml(es.str, labelname);
        appendStringInfoString(es.str, $(": "));
      } else {
        appendStringInfoString(es.str, $("- "));
      }
      escape_yaml(es.str, objtype);
      break;
  }
}

/**
 * Emit the start-of-output boilerplate.
 *
 * This is just enough different from processing a subgroup that we need
 * a separate pair of subroutines.
 */
export function ExplainBeginOutput(es: ExplainState): void {
  switch (es.format) {
    case EXPLAIN_FORMAT_TEXT:
      // nothing to do
      break;
    case EXPLAIN_FORMAT_XML:
      appendStringInfoString(es.str, $("<explain xmlns=\"http://www.postgresql.org/2009/explain\">\n"));
      es.indent++;
      break;
    case EXPLAIN_FORMAT_JSON:
      // top-level structure is an array of plans
      appendStringInfoChar(es.str, 91 /* '[' */);
      es.grouping_stack = lcons_int(0, es.grouping_stack);
      es.indent++;
      break;
    case EXPLAIN_FORMAT_YAML:
      es.grouping_stack = lcons_int(0, es.grouping_stack);
      break;
  }
}

/** Emit the end-of-output boilerplate. */
export function ExplainEndOutput(es: ExplainState): void {
  switch (es.format) {
    case EXPLAIN_FORMAT_TEXT:
      // nothing to do
      break;
    case EXPLAIN_FORMAT_XML:
      es.indent--;
      appendStringInfoString(es.str, $("</explain>"));
      break;
    case EXPLAIN_FORMAT_JSON:
      es.indent--;
      appendStringInfoString(es.str, $("\n]"));
      es.grouping_stack = list_delete_first(es.grouping_stack);
      break;
    case EXPLAIN_FORMAT_YAML:
      es.grouping_stack = list_delete_first(es.grouping_stack);
      break;
  }
}

/** Put an appropriate separator between multiple plans */
export function ExplainSeparatePlans(es: ExplainState): void {
  switch (es.format) {
    case EXPLAIN_FORMAT_TEXT:
      // add a blank line
      appendStringInfoChar(es.str, 10 /* \xa */);
      break;
    case EXPLAIN_FORMAT_XML:
    case EXPLAIN_FORMAT_JSON:
    case EXPLAIN_FORMAT_YAML:
      // nothing to do
      break;
  }
}

/**
 * Emit opening or closing XML tag.
 *
 * "flags" must contain X_OPENING, X_CLOSING, or X_CLOSE_IMMEDIATE.
 * Optionally, OR in X_NOWHITESPACE to suppress the whitespace we'd normally
 * add.
 *
 * XML restricts tag names more than our other output formats, eg they can't
 * contain white space or slashes.  Replace invalid characters with dashes,
 * so that for example "I/O Read Time" becomes "I-O-Read-Time".
 */
export function ExplainXMLTag(tagname: Ptr, flags: number, es: ExplainState): void {
  let s$: Mem = null, s = 0;
  const valid: Ptr = $("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.");
  if ((flags & X_NOWHITESPACE) === 0) {
    appendStringInfoSpaces(es.str, 2 * es.indent);
  }
  es.str.len + 1 >= es.str.maxlen ? appendStringInfoChar(es.str, 60 /* '<' */) : (es.str.data.$put(es.str.len, 60 /* '<' */), es.str.data.$put(++es.str.len, 0 /* \x0 */));
  if ((flags & X_CLOSING) !== 0) {
    es.str.len + 1 >= es.str.maxlen ? appendStringInfoChar(es.str, 47 /* \x2f */) : (es.str.data.$put(es.str.len, 47 /* \x2f */), es.str.data.$put(++es.str.len, 0 /* \x0 */));
  }
  for (s$ = memOf(tagname), s = offOf(tagname); s$.i8[s]; ptrTo(s$, s++)) {
    appendStringInfoChar(es.str, toInt8(strchr(valid, s$.i8[s]) ? s$.i8[s] : 45 /* '-' */));
  }
  if ((flags & X_CLOSE_IMMEDIATE) !== 0) {
    appendStringInfoString(es.str, $(" /"));
  }
  es.str.len + 1 >= es.str.maxlen ? appendStringInfoChar(es.str, 62 /* '>' */) : (es.str.data.$put(es.str.len, 62 /* '>' */), es.str.data.$put(++es.str.len, 0 /* \x0 */));
  if ((flags & X_NOWHITESPACE) === 0) {
    es.str.len + 1 >= es.str.maxlen ? appendStringInfoChar(es.str, 10 /* \xa */) : (es.str.data.$put(es.str.len, 10 /* \xa */), es.str.data.$put(++es.str.len, 0 /* \x0 */));
  }
}

/**
 * Indent a text-format line.
 *
 * We indent by two spaces per indentation level.  However, when emitting
 * data for a parallel worker there might already be data on the current line
 * (cf. ExplainOpenWorker); in that case, don't indent any more.
 */
export function ExplainIndentText(es: ExplainState): void {
  if (es.str.len === 0 || es.str.data.$i8(es.str.len - 1) === 10 /* \xa */) {
    appendStringInfoSpaces(es.str, es.indent * 2);
  }
}

/**
 * Emit a JSON line ending.
 *
 * JSON requires a comma after each property but the last.  To facilitate this,
 * in JSON format, the text emitted for each property begins just prior to the
 * preceding line-break (and comma, if applicable).
 */
export function ExplainJSONLineEnding(es: ExplainState): void {
  if (list_nth_cell(es.grouping_stack, 0).int_value !== 0) {
    appendStringInfoChar(es.str, 44 /* ',' */);
  } else {
    list_nth_cell(es.grouping_stack, 0).int_value = 1;
  }
  appendStringInfoChar(es.str, 10 /* \xa */);
}

/**
 * Indent a YAML line.
 *
 * YAML lines are ordinarily indented by two spaces per indentation level.
 * The text emitted for each property begins just prior to the preceding
 * line-break, except for the first property in an unlabeled group, for which
 * it begins immediately after the "- " that introduces the group.  The first
 * property of the group appears on the same line as the opening "- ".
 */
export function ExplainYAMLLineStarting(es: ExplainState): void {
  if (list_nth_cell(es.grouping_stack, 0).int_value === 0) {
    list_nth_cell(es.grouping_stack, 0).int_value = 1;
  } else {
    appendStringInfoChar(es.str, 10 /* \xa */);
    appendStringInfoSpaces(es.str, es.indent * 2);
  }
}

/**
 * YAML is a superset of JSON; unfortunately, the YAML quoting rules are
 * ridiculously complicated -- as documented in sections 5.3 and 7.3.3 of
 * http://yaml.org/spec/1.2/spec.html -- so we chose to just quote everything.
 * Empty strings, strings with leading or trailing whitespace, and strings
 * containing a variety of special characters must certainly be quoted or the
 * output is invalid; and other seemingly harmless strings like "0xa" or
 * "true" must be quoted, lest they be interpreted as a hexadecimal or Boolean
 * constant rather than a string.
 */
export function escape_yaml(buf: StringInfoData, str: Ptr): void {
  escape_json(buf, str);
}
