// define.c
//   Support routines for various kinds of object creation.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/define.c
//
// DESCRIPTION
//   Support routines for dealing with DefElem nodes.
import { NameListToString } from '../catalog/namespace.ts';
import { list_make1_impl } from '../nodes/list.ts';
import { makeTypeNameFromNameList } from '../nodes/makefuncs.ts';
import { parser_errposition } from '../parser/parse_node.ts';
import { TypeNameToString } from '../parser/parse_type.ts';
import { int8in } from '../utils/adt/int8.ts';
import { oidin } from '../utils/adt/oid.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { DirectFunctionCall1Coll } from '../utils/fmgr/fmgr.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { psprintf } from '../../common/psprintf.ts';
import { T_A_Star, T_Boolean, T_Float, T_Integer, T_List, T_String, T_TypeName } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_make_ptr_cell } from '../../include/nodes/pg_list.inline.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Ptr } from '../../runtime/c.ts';
import { CStringGetDatum, DatumGetInt64, DatumGetObjectId } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { atof } from '../../runtime/libc.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { DefElem, TypeName } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Boolean, Float, Integer, String } from '../../include/nodes/value.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'define.c';

/** Extract a string value (otherwise uninterpreted) from a DefElem. */
export function defGetString(def: DefElem): Ptr {
  if (def.arg === null) {
    throw ereport(21, $c, 37, 'defGetString')(errcode(16801924), errmsg("%s requires a parameter", def.defname));
  }
  switch (def.arg.type) {
    case T_Integer:
      return psprintf("%d", (def.arg as any as Integer).ival);
    case T_Float:
      return (def.arg as any as Float).fval;
    case T_Boolean:
      return (def.arg as any as Boolean).boolval ? $("true") : $("false");
    case T_String:
      return (def.arg as any as String).sval;
    case T_TypeName:
      return TypeNameToString(def.arg as any as TypeName);
    case T_List:
      return NameListToString(def.arg as any as List);
    case T_A_Star:
      return pstrdup($("*"));
    default:
      throw elog(21, $c, 58, 'defGetString')("unrecognized node type: %d", def.arg.type | 0);
  }
  return null; // keep compiler quiet
}

/** Extract a numeric value (actually double) from a DefElem. */
export function defGetNumeric(def: DefElem): number {
  if (def.arg === null) {
    throw ereport(21, $c, 70, 'defGetNumeric')(errcode(16801924), errmsg("%s requires a numeric value", def.defname));
  }
  switch (def.arg.type) {
    case T_Integer:
      return (def.arg as any as Integer).ival;
    case T_Float:
      return atof((def.arg as any as Float).fval);
    default:
      throw ereport(21, $c, 81, 'defGetNumeric')(errcode(16801924), errmsg("%s requires a numeric value", def.defname));
  }
  return 0; // keep compiler quiet
}

/** Extract a boolean value from a DefElem. */
export function defGetBoolean(def: DefElem): boolean {
  // If no parameter value given, assume "true" is meant.
  if (def.arg === null) {
    return true;
  }
  // Allow 0, 1, "true", "false", "on", "off"
  switch (def.arg.type) {
    case T_Integer:
      switch ((def.arg as any as Integer).ival) {
        case 0:
          return false;
        case 1:
          return true;
        default:
          // otherwise, error out below
          break;
      }
      break;
    default:
      {
        const sval: Ptr = defGetString(def);
        // The set of strings accepted here should match up with the
        // grammar's opt_boolean_or_string production.
        if (pg_strcasecmp(sval, $("true")) === 0) {
          return true;
        }
        if (pg_strcasecmp(sval, $("false")) === 0) {
          return false;
        }
        if (pg_strcasecmp(sval, $("on")) === 0) {
          return true;
        }
        if (pg_strcasecmp(sval, $("off")) === 0) {
          return false;
        }
      }
      break;
  }
  throw ereport(21, $c, 137, 'defGetBoolean')(errcode(16801924), errmsg("%s requires a Boolean value", def.defname));
  return false; // keep compiler quiet
}

/** Extract an int32 value from a DefElem. */
export function defGetInt32(def: DefElem): number {
  if (def.arg === null) {
    throw ereport(21, $c, 151, 'defGetInt32')(errcode(16801924), errmsg("%s requires an integer value", def.defname));
  }
  switch (def.arg.type) {
    case T_Integer:
      return (def.arg as any as Integer).ival;
    default:
      throw ereport(21, $c, 160, 'defGetInt32')(errcode(16801924), errmsg("%s requires an integer value", def.defname));
  }
  return 0; // keep compiler quiet
}

/** Extract an int64 value from a DefElem. */
export function defGetInt64(def: DefElem): bigint {
  if (def.arg === null) {
    throw ereport(21, $c, 175, 'defGetInt64')(errcode(16801924), errmsg("%s requires a numeric value", def.defname));
  }
  switch (def.arg.type) {
    case T_Integer:
      return BigInt((def.arg as any as Integer).ival);
    case T_Float:
      // Values too large for int4 will be represented as Float
      // constants by the lexer.  Accept these if they are valid int8
      // strings.
      return DatumGetInt64(DirectFunctionCall1Coll(int8in, 0, CStringGetDatum((def.arg as any as Float).fval)));
    default:
      throw ereport(21, $c, 193, 'defGetInt64')(errcode(16801924), errmsg("%s requires a numeric value", def.defname));
  }
  return 0n; // keep compiler quiet
}

/** Extract an OID value from a DefElem. */
export function defGetObjectId(def: DefElem): Oid {
  if (def.arg === null) {
    throw ereport(21, $c, 208, 'defGetObjectId')(errcode(16801924), errmsg("%s requires a numeric value", def.defname));
  }
  switch (def.arg.type) {
    case T_Integer:
      return (def.arg as any as Integer).ival >>> 0;
    case T_Float:
      // Values too large for int4 will be represented as Float
      // constants by the lexer.  Accept these if they are valid OID
      // strings.
      return DatumGetObjectId(DirectFunctionCall1Coll(oidin, 0, CStringGetDatum((def.arg as any as Float).fval)));
    default:
      throw ereport(21, $c, 226, 'defGetObjectId')(errcode(16801924), errmsg("%s requires a numeric value", def.defname));
  }
  return 0; // keep compiler quiet
}

/** Extract a possibly-qualified name (as a List of Strings) from a DefElem. */
export function defGetQualifiedName(def: DefElem): List {
  if (def.arg === null) {
    throw ereport(21, $c, 241, 'defGetQualifiedName')(errcode(16801924), errmsg("%s requires a parameter", def.defname));
  }
  switch (def.arg.type) {
    case T_TypeName:
      return (def.arg as any as TypeName).names;
    case T_List:
      return def.arg as any as List;
    case T_String:
      // Allow quoted name for backwards compatibility
      return list_make1_impl(T_List, list_make_ptr_cell(def.arg));
    default:
      throw ereport(21, $c, 255, 'defGetQualifiedName')(errcode(16801924), errmsg("argument of %s must be a name", def.defname));
  }
  return null; // keep compiler quiet
}

/**
 * Extract a TypeName from a DefElem.
 *
 * Note: we do not accept a List arg here, because the parser will only
 * return a bare List when the name looks like an operator name.
 */
export function defGetTypeName(def: DefElem): TypeName {
  if (def.arg === null) {
    throw ereport(21, $c, 273, 'defGetTypeName')(errcode(16801924), errmsg("%s requires a parameter", def.defname));
  }
  switch (def.arg.type) {
    case T_TypeName:
      return def.arg as any as TypeName;
    case T_String:
      // Allow quoted typename for backwards compatibility
      return makeTypeNameFromNameList(list_make1_impl(T_List, list_make_ptr_cell(def.arg)));
    default:
      throw ereport(21, $c, 285, 'defGetTypeName')(errcode(16801924), errmsg("argument of %s must be a type name", def.defname));
  }
  return null; // keep compiler quiet
}

/**
 * Extract a type length indicator (either absolute bytes, or
 * -1 for "variable") from a DefElem.
 */
export function defGetTypeLength(def: DefElem): number {
  if (def.arg === null) {
    throw ereport(21, $c, 301, 'defGetTypeLength')(errcode(16801924), errmsg("%s requires a parameter", def.defname));
  }
  switch (def.arg.type) {
    case T_Integer:
      return (def.arg as any as Integer).ival;
    case T_Float:
      throw ereport(21, $c, 310, 'defGetTypeLength')(errcode(16801924), errmsg("%s requires an integer value", def.defname));
      break;
    case T_String:
      if (pg_strcasecmp((def.arg as any as String).sval, $("variable")) === 0) {
        return -1; // variable length
      }
      break;
    case T_TypeName:
      // cope if grammar chooses to believe "variable" is a typename
      if (pg_strcasecmp(TypeNameToString(def.arg as any as TypeName), $("variable")) === 0) {
        return -1; // variable length
      }
      break;
    case T_List:
      // must be an operator name
      break;
    default:
      throw elog(21, $c, 329, 'defGetTypeLength')("unrecognized node type: %d", def.arg.type | 0);
  }
  throw ereport(21, $c, 331, 'defGetTypeLength')(errcode(16801924), errmsg("invalid argument for %s: \"%s\"", def.defname, defGetString(def)));
  return 0; // keep compiler quiet
}

/** Extract a list of string values (otherwise uninterpreted) from a DefElem. */
export function defGetStringList(def: DefElem): List {
  let cell: ListCell = null;
  if (def.arg === null) {
    throw ereport(21, $c, 347, 'defGetStringList')(errcode(16801924), errmsg("%s requires a parameter", def.defname));
  }
  if (def.arg.type !== T_List) {
    throw elog(21, $c, 352, 'defGetStringList')("unrecognized node type: %d", def.arg.type | 0);
  }
  for (let cell__state = { l: def.arg as any as List, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const str: Node = cell.ptr_value;
    if (str.type !== T_String) {
      throw elog(21, $c, 359, 'defGetStringList')("unexpected node type in name list: %d", str.type | 0);
    }
  }
  return def.arg as any as List;
}

/** Raise an error about a conflicting DefElem. */
export function errorConflictingDefElem(defel: DefElem, pstate: ParseState): never {
  throw ereport(21, $c, 372, 'errorConflictingDefElem')(errcode(16801924), errmsg("conflicting or redundant options"), parser_errposition(pstate, defel.location));
}
