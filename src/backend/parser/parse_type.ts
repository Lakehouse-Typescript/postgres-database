// parse_type.c
//   handle type operations for parser
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/parser/parse_type.c
import { DeconstructQualifiedName, LookupExplicitNamespace, NameListToString, RangeVarGetRelidExtended, TypenameGetTypidExtended, get_collation_oid } from '../catalog/namespace.ts';
import { makeRangeVar } from '../nodes/makefuncs.ts';
import { cancel_parser_errposition_callback, parser_errposition, setup_parser_errposition_callback } from './parse_node.ts';
import { raw_parser } from './parser.ts';
import { construct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { getTypeIOParam, get_array_type, get_attnum, get_atttype, get_typcollation } from '../utils/cache/lsyscache.ts';
import { GetSysCacheOid, ReleaseSysCache, SearchSysCache1 } from '../utils/cache/syscache.ts';
import { errcode, errcontext_msg, errmsg, error_context_stack, set_error_context_stack } from '../utils/error/elog.ts';
import { OidFunctionCall1Coll, OidInputFunctionCall } from '../utils/fmgr/fmgr.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { psprintf } from '../../common/psprintf.ts';
import { appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { RVR_MISSING_OK } from '../../include/catalog/namespace.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { CSTRINGOID, TYPTYPE_DOMAIN } from '../../include/catalog/pg_type_d.ts';
import { TYPENAMENSP, TYPEOID } from '../../include/catalog/syscache_ids.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { T_A_Const, T_ColumnRef, T_ErrorSaveContext, T_Float, T_Integer, T_String } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { ParseCallbackState } from '../../include/parser/parse_node.ts';
import { RAW_PARSE_TYPE_NAME } from '../../include/parser/parser.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ErrorContextCallback } from '../../include/utils/elog.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, elemAt, newArray, toBytes } from '../../runtime/c.ts';
import { CStringGetDatum, DatumGetInt32, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../runtime/error.ts';
import { strlen, strspn } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { A_Const, ColumnDef, ColumnRef, TypeName } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../include/nodes/primnodes.ts';
import type { Integer, String } from '../../include/nodes/value.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ArrayType } from '../../include/utils/array.ts';

/** For error reports. */
const $c = 'parse_type.c';

/**
 * LookupTypeName
 *   Wrapper for typical case.
 */
export function LookupTypeName(pstate: ParseState, typeName: TypeName, typmod_p: Arr<number>, missing_ok: boolean): HeapTupleData {
  return LookupTypeNameExtended(pstate, typeName, typmod_p, true, missing_ok);
}

/**
 * LookupTypeNameExtended
 *   Given a TypeName object, lookup the pg_type syscache entry of the type.
 *   Returns NULL if no such type can be found.  If the type is found,
 *   the typmod value represented in the TypeName struct is computed and
 *   stored into *typmod_p.
 *
 * NB: on success, the caller must ReleaseSysCache the type tuple when done
 * with it.
 *
 * NB: direct callers of this function MUST check typisdefined before assuming
 * that the type is fully valid.  Most code should go through typenameType
 * or typenameTypeId instead.
 *
 * typmod_p can be passed as NULL if the caller does not care to know the
 * typmod value, but the typmod decoration (if any) will be validated anyway,
 * except in the case where the type is not found.  Note that if the type is
 * found but is a shell, and there is typmod decoration, an error will be
 * thrown --- this is intentional.
 *
 * If temp_ok is false, ignore types in the temporary namespace.  Pass false
 * when the caller will decide, using goodness of fit criteria, whether the
 * typeName is actually a type or something else.  If typeName always denotes
 * a type (or denotes nothing), pass true.
 *
 * pstate is only used for error location info, and may be NULL.
 */
export function LookupTypeNameExtended(pstate: ParseState, typeName: TypeName, typmod_p: Arr<number>, temp_ok: boolean, missing_ok: boolean): HeapTupleData {
  let typoid: Oid = 0;
  let tup: HeapTupleData = null;
  let typmod: number = 0;
  if (typeName.names === null) {
    // We have the OID already if it's an internally generated TypeName
    typoid = typeName.typeOid;
  } else if (typeName.pct_type) {
    // Handle %TYPE reference to type of an existing field
    const rel: RangeVar = makeRangeVar(null, null, typeName.location);
    let field: Ptr = null;
    let relid: Oid = 0;
    let attnum: AttrNumber = 0;
    // deconstruct the name list
    switch (list_length(typeName.names)) {
      case 1:
        throw ereport(21, $c, 98, 'LookupTypeNameExtended')(errcode(16801924), errmsg("improper %%TYPE reference (too few dotted names): %s", NameListToString(typeName.names)), parser_errposition(pstate, typeName.location));
        break;
      case 2:
        rel.relname = list_nth_cell(typeName.names, 0).ptr_value.sval;
        field = list_nth_cell(typeName.names, 1).ptr_value.sval;
        break;
      case 3:
        rel.schemaname = list_nth_cell(typeName.names, 0).ptr_value.sval;
        rel.relname = list_nth_cell(typeName.names, 1).ptr_value.sval;
        field = list_nth_cell(typeName.names, 2).ptr_value.sval;
        break;
      case 4:
        rel.catalogname = list_nth_cell(typeName.names, 0).ptr_value.sval;
        rel.schemaname = list_nth_cell(typeName.names, 1).ptr_value.sval;
        rel.relname = list_nth_cell(typeName.names, 2).ptr_value.sval;
        field = list_nth_cell(typeName.names, 3).ptr_value.sval;
        break;
      default:
        throw ereport(21, $c, 120, 'LookupTypeNameExtended')(errcode(16801924), errmsg("improper %%TYPE reference (too many dotted names): %s", NameListToString(typeName.names)), parser_errposition(pstate, typeName.location));
        break;
    }
    // Look up the field.
    //
    // XXX: As no lock is taken here, this might fail in the presence of
    // concurrent DDL.  But taking a lock would carry a performance
    // penalty and would also require a permissions check.
    relid = RangeVarGetRelidExtended(rel, 0, (missing_ok ? RVR_MISSING_OK : 0) >>> 0, null, null);
    attnum = get_attnum(relid, field);
    if (attnum === InvalidAttrNumber) {
      if (missing_ok) {
        typoid = InvalidOid;
      } else {
        throw ereport(21, $c, 142, 'LookupTypeNameExtended')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", field, rel.relname), parser_errposition(pstate, typeName.location));
      }
    } else {
      typoid = get_atttype(relid, attnum);
      // this construct should never have an array indicator
      // emit nuisance notice (intentionally not errposition'd)
      ereport(18, $c, 156, 'LookupTypeNameExtended')?.(errmsg("type reference %s converted to %s", TypeNameToString(typeName), format_type_be(typoid)));
    }
  } else {
    // Normal reference to a type name
    const schemaname = [null] as Arr<Ptr>;
    const typname = [null] as Arr<Ptr>;
    // deconstruct the name list
    DeconstructQualifiedName(typeName.names, schemaname, typname);
    if (schemaname[0]) {
      // Look in specific schema only
      let namespaceId: Oid = 0;
      const pcbstate = new ParseCallbackState();
      setup_parser_errposition_callback(pcbstate, pstate, typeName.location);
      namespaceId = LookupExplicitNamespace(schemaname[0], missing_ok);
      if (namespaceId !== 0) {
        typoid = GetSysCacheOid(TYPENAMENSP, 1, typname[0] ?? 0, ObjectIdGetDatum(namespaceId), 0, 0);
      } else {
        typoid = InvalidOid;
      }
      cancel_parser_errposition_callback(pcbstate);
    } else {
      // Unqualified type name, so search the search path
      typoid = TypenameGetTypidExtended(typname[0], temp_ok);
    }
    // If an array reference, return the array type instead
    if (typeName.arrayBounds !== null) {
      typoid = get_array_type(typoid);
    }
  }
  if (typoid === 0) {
    if (typmod_p) {
      typmod_p[0] = -1;
    }
    return null;
  }
  tup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typoid));
  if (tup === null) { // should not happen
    throw elog(21, $c, 209, 'LookupTypeNameExtended')("cache lookup failed for type %u", typoid);
  }
  typmod = typenameTypeMod(pstate, typeName, tup);
  if (typmod_p) {
    typmod_p[0] = typmod;
  }
  return tup;
}

/**
 * LookupTypeNameOid
 *   Given a TypeName object, lookup the pg_type syscache entry of the type.
 *   Returns InvalidOid if no such type can be found.  If the type is found,
 *   return its Oid.
 *
 * NB: direct callers of this function need to be aware that the type OID
 * returned may correspond to a shell type.  Most code should go through
 * typenameTypeId instead.
 *
 * pstate is only used for error location info, and may be NULL.
 */
export function LookupTypeNameOid(pstate: ParseState, typeName: TypeName, missing_ok: boolean): Oid {
  let typoid: Oid = 0;
  let tup: HeapTupleData = null;
  tup = LookupTypeName(pstate, typeName, null, missing_ok);
  if (tup === null) {
    if (!missing_ok) {
      throw ereport(21, $c, 241, 'LookupTypeNameOid')(errcode(67137668), errmsg("type \"%s\" does not exist", TypeNameToString(typeName)), parser_errposition(pstate, typeName.location));
    }
    return InvalidOid;
  }
  typoid = FormData_pg_type.of(GETSTRUCT(tup)).oid;
  ReleaseSysCache(tup);
  return typoid;
}

/**
 * typenameType - given a TypeName, return a Type structure and typmod
 *
 * This is equivalent to LookupTypeName, except that this will report
 * a suitable error message if the type cannot be found or is not defined.
 * Callers of this can therefore assume the result is a fully valid type.
 */
export function typenameType(pstate: ParseState, typeName: TypeName, typmod_p: Arr<number>): HeapTupleData {
  let tup: HeapTupleData = null;
  tup = LookupTypeName(pstate, typeName, typmod_p, false);
  if (tup === null) {
    throw ereport(21, $c, 270, 'typenameType')(errcode(67137668), errmsg("type \"%s\" does not exist", TypeNameToString(typeName)), parser_errposition(pstate, typeName.location));
  }
  if (!FormData_pg_type.of(GETSTRUCT(tup)).typisdefined) {
    throw ereport(21, $c, 276, 'typenameType')(errcode(67137668), errmsg("type \"%s\" is only a shell", TypeNameToString(typeName)), parser_errposition(pstate, typeName.location));
  }
  return tup;
}

/**
 * typenameTypeId - given a TypeName, return the type's OID
 *
 * This is similar to typenameType, but we only hand back the type OID
 * not the syscache entry.
 */
export function typenameTypeId(pstate: ParseState, typeName: TypeName): Oid {
  let typoid: Oid = 0;
  let tup: HeapTupleData = null;
  tup = typenameType(pstate, typeName, null);
  typoid = FormData_pg_type.of(GETSTRUCT(tup)).oid;
  ReleaseSysCache(tup);
  return typoid;
}

/**
 * typenameTypeIdAndMod - given a TypeName, return the type's OID and typmod
 *
 * This is equivalent to typenameType, but we only hand back the type OID
 * and typmod, not the syscache entry.
 */
export function typenameTypeIdAndMod(pstate: ParseState, typeName: TypeName, typeid_p: Arr<Oid>, typmod_p: Arr<number>): void {
  let tup: HeapTupleData = null;
  tup = typenameType(pstate, typeName, typmod_p);
  typeid_p[0] = FormData_pg_type.of(GETSTRUCT(tup)).oid;
  ReleaseSysCache(tup);
}

/**
 * typenameTypeMod - given a TypeName, return the internal typmod value
 *
 * This will throw an error if the TypeName includes type modifiers that are
 * illegal for the data type.
 *
 * The actual type OID represented by the TypeName must already have been
 * looked up, and is passed as "typ".
 *
 * pstate is only used for error location info, and may be NULL.
 */
export function typenameTypeMod(pstate: ParseState, typeName: TypeName, typ: HeapTupleData): number {
  let result: number = 0;
  let typmodin: Oid = 0;
  let datums: Arr<Datum> = null;
  let n: number = 0;
  let l: ListCell = null;
  let arrtypmod: ArrayType = null;
  // Return prespecified typmod if no typmod expressions
  if (typeName.typmods === null) {
    return typeName.typemod;
  }
  // Else, type had better accept typmods.  We give a special error message
  // for the shell-type case, since a shell couldn't possibly have a
  // typmodin function.
  if (!FormData_pg_type.of(GETSTRUCT(typ)).typisdefined) {
    throw ereport(21, $c, 352, 'typenameTypeMod')(errcode(16801924), errmsg("type modifier cannot be specified for shell type \"%s\"", TypeNameToString(typeName)), parser_errposition(pstate, typeName.location));
  }
  typmodin = FormData_pg_type.of(GETSTRUCT(typ)).typmodin;
  if (typmodin === InvalidOid) {
    throw ereport(21, $c, 361, 'typenameTypeMod')(errcode(16801924), errmsg("type modifier is not allowed for type \"%s\"", TypeNameToString(typeName)), parser_errposition(pstate, typeName.location));
  }
  // Convert the list of raw-grammar-output expressions to a cstring array.
  // Currently, we allow simple numeric constants, string literals, and
  // identifiers; possibly this list could be extended.
  datums = newArray<Datum>(list_length(typeName.typmods), 0);
  n = 0;
  for (let l__state = { l: typeName.typmods, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tm: Node = l.ptr_value;
    let cstr_: Ptr = null;
    if (tm.type === T_A_Const) {
      const ac: A_Const = tm as any as A_Const;
      if ((ac.val as any as Node).type === T_Integer) {
        cstr_ = psprintf("%d", (ac.val as any as Integer).ival);
      } else if ((ac.val as any as Node).type === T_Float) {
        // we can just use the string representation directly.
        cstr_ = ac.val.fval;
      } else if ((ac.val as any as Node).type === T_String) {
        // we can just use the string representation directly.
        cstr_ = (ac.val as any as String).sval;
      }
    } else if (tm.type === T_ColumnRef) {
      const cr: ColumnRef = tm as any as ColumnRef;
      if (list_length(cr.fields) === 1 && list_nth_cell(cr.fields, 0).ptr_value.type === T_String) {
        cstr_ = list_nth_cell(cr.fields, 0).ptr_value.sval;
      }
    }
    if (cstr_ === null) {
      throw ereport(21, $c, 407, 'typenameTypeMod')(errcode(16801924), errmsg("type modifiers must be simple constants or identifiers"), parser_errposition(pstate, typeName.location));
    }
    datums[n++] = CStringGetDatum(cstr_);
  }
  arrtypmod = construct_array_builtin(datums, n, CSTRINGOID);
  const pcbstate = new ParseCallbackState();
  // arrange to report location if type's typmodin function fails
  setup_parser_errposition_callback(pcbstate, pstate, typeName.location);
  result = DatumGetInt32(OidFunctionCall1Coll(typmodin, 0, arrtypmod ?? 0));
  cancel_parser_errposition_callback(pcbstate);
  pfree(datums);
  pfree(arrtypmod);
  return result;
}

/**
 * appendTypeNameToBuffer
 *   Append a string representing the name of a TypeName to a StringInfo.
 *   This is the shared guts of TypeNameToString and TypeNameListToString.
 *
 * NB: this must work on TypeNames that do not describe any actual type;
 * it is mostly used for reporting lookup errors.
 */
export function appendTypeNameToBuffer(typeName: TypeName, string: StringInfoData): void {
  if (typeName.names !== null) {
    // Emit possibly-qualified name as-is
    let l: ListCell = null;
    for (let l__state = { l: typeName.names, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      if (l !== list_head(typeName.names)) {
        appendStringInfoChar(string, 46 /* '.' */);
      }
      appendStringInfoString(string, l.ptr_value.sval);
    }
  } else {
    // Look up internally-specified type
    appendStringInfoString(string, format_type_be(typeName.typeOid));
  }
  // Add decoration as needed, but only for fields considered by
  // LookupTypeName
  if (typeName.pct_type) {
    appendStringInfoString(string, $("%TYPE"));
  }
  if (typeName.arrayBounds !== null) {
    appendStringInfoString(string, $("[]"));
  }
}

/**
 * TypeNameToString
 *   Produce a string representing the name of a TypeName.
 *
 * NB: this must work on TypeNames that do not describe any actual type;
 * it is mostly used for reporting lookup errors.
 */
export function TypeNameToString(typeName: TypeName): Ptr {
  const string = new StringInfoData();
  initStringInfo(string);
  appendTypeNameToBuffer(typeName, string);
  return string.data;
}

/**
 * TypeNameListToString
 *   Produce a string representing the name(s) of a List of TypeNames
 */
export function TypeNameListToString(typenames: List): Ptr {
  let l: ListCell = null;
  const string = new StringInfoData();
  initStringInfo(string);
  for (let l__state = { l: typenames, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const typeName: TypeName = l.ptr_value;
    if (l !== list_head(typenames)) {
      appendStringInfoChar(string, 44 /* ',' */);
    }
    appendTypeNameToBuffer(typeName, string);
  }
  return string.data;
}

/**
 * LookupCollation
 *
 * Look up collation by name, return OID, with support for error location.
 */
export function LookupCollation(pstate: ParseState, collnames: List, location: number): Oid {
  let colloid: Oid = 0;
  const pcbstate = new ParseCallbackState();
  if (pstate) {
    setup_parser_errposition_callback(pcbstate, pstate, location);
  }
  colloid = get_collation_oid(collnames, false);
  if (pstate) {
    cancel_parser_errposition_callback(pcbstate);
  }
  return colloid;
}

/**
 * GetColumnDefCollation
 *
 * Get the collation to be used for a column being defined, given the
 * ColumnDef node and the previously-determined column type OID.
 *
 * pstate is only used for error location purposes, and can be NULL.
 */
export function GetColumnDefCollation(pstate: ParseState, coldef: ColumnDef, typeOid: Oid): Oid {
  let result: Oid = 0;
  const typcollation: Oid = get_typcollation(typeOid);
  let location: number = coldef.location;
  if (coldef.collClause) {
    // We have a raw COLLATE clause, so look up the collation
    location = coldef.collClause.location;
    result = LookupCollation(pstate, coldef.collClause.collname, location);
  } else if (coldef.collOid !== 0) {
    // Precooked collation spec, use that
    result = coldef.collOid;
  } else {
    // Use the type's default collation if any
    result = typcollation;
  }
  // Complain if COLLATE is applied to an uncollatable type
  if (result !== 0 && typcollation === 0) {
    throw ereport(21, $c, 566, 'GetColumnDefCollation')(errcode(67141764), errmsg("collations are not supported by type %s", format_type_be(typeOid)), parser_errposition(pstate, location));
  }
  return result;
}

// return a Type structure, given a type id

/** NB: caller must ReleaseSysCache the type tuple when done with it */
export function typeidType(id: Oid): HeapTupleData {
  let tup: HeapTupleData = null;
  tup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(id));
  if (tup === null) {
    throw elog(21, $c, 584, 'typeidType')("cache lookup failed for type %u", id);
  }
  return tup;
}

/** given type (as type struct), return the type OID */
export function typeTypeId(tp: HeapTupleData): Oid {
  if (tp === null) {
    // probably useless
    throw elog(21, $c, 593, 'typeTypeId')("typeTypeId() called with NULL type struct");
  }
  return FormData_pg_type.of(GETSTRUCT(tp)).oid;
}

/** given type (as type struct), return the length of type */
export function typeLen(t: HeapTupleData): number {
  let typ: FormData_pg_type = null;
  typ = FormData_pg_type.of(GETSTRUCT(t));
  return typ.typlen;
}

/** given type (as type struct), return its 'byval' attribute */
export function typeByVal(t: HeapTupleData): boolean {
  let typ: FormData_pg_type = null;
  typ = FormData_pg_type.of(GETSTRUCT(t));
  return typ.typbyval;
}

/** given type (as type struct), return the type's name */
export function typeTypeName(t: HeapTupleData): Ptr {
  let typ: FormData_pg_type = null;
  typ = FormData_pg_type.of(GETSTRUCT(t));
  // pstrdup here because result may need to outlive the syscache entry
  return pstrdup(typ.typname.data);
}

/** given type (as type struct), return its 'typrelid' attribute */
export function typeTypeRelid(typ: HeapTupleData): Oid {
  let typtup: FormData_pg_type = null;
  typtup = FormData_pg_type.of(GETSTRUCT(typ));
  return typtup.typrelid;
}

/** given type (as type struct), return its 'typcollation' attribute */
export function typeTypeCollation(typ: HeapTupleData): Oid {
  let typtup: FormData_pg_type = null;
  typtup = FormData_pg_type.of(GETSTRUCT(typ));
  return typtup.typcollation;
}

/**
 * Given a type structure and a string, returns the internal representation
 * of that string.  The "string" can be NULL to perform conversion of a NULL
 * (which might result in failure, if the input function rejects NULLs).
 */
export function stringTypeDatum(tp: HeapTupleData, string: Ptr, atttypmod: number): Datum {
  const typform: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(tp));
  const typinput: Oid = typform.typinput;
  const typioparam: Oid = getTypeIOParam(tp);
  return OidInputFunctionCall(typinput, string, typioparam, atttypmod);
}

/**
 * Given a typeid, return the type's typrelid (associated relation), if any.
 * Returns InvalidOid if type is not a composite type.
 */
export function typeidTypeRelid(type_id: Oid): Oid {
  let typeTuple: HeapTupleData = null;
  let type: FormData_pg_type = null;
  let result: Oid = 0;
  typeTuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(type_id));
  if (typeTuple === null) {
    throw elog(21, $c, 676, 'typeidTypeRelid')("cache lookup failed for type %u", type_id);
  }
  type = FormData_pg_type.of(GETSTRUCT(typeTuple));
  result = type.typrelid;
  ReleaseSysCache(typeTuple);
  return result;
}

/**
 * Given a typeid, return the type's typrelid (associated relation), if any.
 * Returns InvalidOid if type is not a composite type or a domain over one.
 * This is the same as typeidTypeRelid(getBaseType(type_id)), but faster.
 */
export function typeOrDomainTypeRelid(type_id: Oid): Oid {
  let typeTuple: HeapTupleData = null;
  let type: FormData_pg_type = null;
  let result: Oid = 0;
  for (;;) {
    typeTuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(type_id));
    if (typeTuple === null) {
      throw elog(21, $c, 699, 'typeOrDomainTypeRelid')("cache lookup failed for type %u", type_id);
    }
    type = FormData_pg_type.of(GETSTRUCT(typeTuple));
    if (type.typtype !== TYPTYPE_DOMAIN) {
      // Not a domain, so done looking through domains
      break;
    }
    // It is a domain, so examine the base type instead
    type_id = type.typbasetype;
    ReleaseSysCache(typeTuple);
  }
  result = type.typrelid;
  ReleaseSysCache(typeTuple);
  return result;
}

/** error context callback for parse failure during parseTypeString() */
export function pts_error_callback(arg: any): void {
  const str: Ptr = toBytes(arg);
  errcontext_msg("invalid type name \"%s\"", str);
}

/**
 * Given a string that is supposed to be a SQL-compatible type declaration,
 * such as "int4" or "integer" or "character varying(32)", parse
 * the string and return the result as a TypeName.
 *
 * If the string cannot be parsed as a type, an error is raised,
 * unless escontext is an ErrorSaveContext node, in which case we may
 * fill that and return NULL.  But note that the ErrorSaveContext option
 * is mostly aspirational at present: errors detected by the main
 * grammar, rather than here, will still be thrown.
 */
export function typeStringToTypeName(str: Ptr, escontext: Node): TypeName {
  let raw_parsetree_list: List = null;
  let typeName: TypeName = null;
  let ptserrcontext: ErrorContextCallback;
  fail: {
    ptserrcontext = new ErrorContextCallback();
    // make sure we give useful error for empty input
    if (strspn(str, $(" \t\n\r\f\u000b")) === strlen(str)) {
      break fail;
    }
    // Setup error traceback support in case of ereport() during parse
    ptserrcontext.callback = pts_error_callback;
    ptserrcontext.arg = str;
    ptserrcontext.previous = error_context_stack;
    set_error_context_stack(ptserrcontext);
    raw_parsetree_list = raw_parser(str, RAW_PARSE_TYPE_NAME);
    set_error_context_stack(ptserrcontext.previous);
    // We should get back exactly one TypeName node.
    typeName = list_nth_cell(raw_parsetree_list, 0).ptr_value;
    // The grammar allows SETOF in TypeName, but we don't want that here.
    if (typeName.setof) {
      break fail;
    }
    return typeName;
  }
  errsave(escontext, $c, 771, 'typeStringToTypeName')?.(errcode(16801924), errmsg("invalid type name \"%s\"", str));
  return null;
}

/**
 * Given a string that is supposed to be a SQL-compatible type declaration,
 * such as "int4" or "integer" or "character varying(32)", parse
 * the string and convert it to a type OID and type modifier.
 *
 * If escontext is an ErrorSaveContext node, then errors are reported by
 * filling escontext and returning false, instead of throwing them.
 */
export function parseTypeString(str: Ptr, typeid_p: Arr<Oid>, typmod_p: Arr<number>, escontext: Node): boolean {
  let typeName: TypeName = null;
  let tup: HeapTupleData = null;
  typeName = typeStringToTypeName(str, escontext);
  if (typeName === null) {
    return false;
  }
  tup = LookupTypeName(null, typeName, typmod_p, escontext !== null && escontext.type === T_ErrorSaveContext);
  if (tup === null) {
    errsave(escontext, $c, 799, 'parseTypeString')?.(errcode(67137668), errmsg("type \"%s\" does not exist", TypeNameToString(typeName)));
    return false;
  } else {
    const typ: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(tup));
    if (!typ.typisdefined) {
      ReleaseSysCache(tup);
      errsave(escontext, $c, 811, 'parseTypeString')?.(errcode(67137668), errmsg("type \"%s\" is only a shell", TypeNameToString(typeName)));
      return false;
    }
    typeid_p[0] = typ.oid;
    ReleaseSysCache(tup);
  }
  return true;
}
