// regproc.c
//   Functions for the built-in types regproc, regclass, regtype, etc.
//
// These types are all binary-compatible with type Oid, and rely on Oid
// for comparison and so forth.  Their only interesting behavior is in
// special I/O conversion routines.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/regproc.c
import { CollationIsVisible, FuncnameGetCandidates, FunctionIsVisible, NameListToString, OperatorIsVisible, OpernameGetCandidates, OpernameGetOprid, RangeVarGetRelidExtended, RelationIsVisible, TSConfigIsVisible, TSDictionaryIsVisible, get_collation_oid, get_namespace_oid, get_ts_config_oid, get_ts_dict_oid, makeRangeVarFromNameList } from '../../catalog/namespace.ts';
import { get_database_oid } from '../../commands/dbcommands.ts';
import { lappend, list_free, list_make1_impl, list_make2_impl } from '../../nodes/list.ts';
import { makeString } from '../../nodes/value.ts';
import { parseTypeString } from '../../parser/parse_type.ts';
import { scanner_isspace } from '../../parser/scansup.ts';
import { get_role_oid } from './acl.ts';
import { format_type_be, format_type_be_qualified } from './format_type.ts';
import { oidin, oidrecv, oidsend } from './oid.ts';
import { quote_identifier, quote_qualified_identifier } from './ruleutils.ts';
import { SplitIdentifierString, textToQualifiedNameList, text_to_cstring } from './varlena.ts';
import { get_database_name, get_namespace_name, get_namespace_name_or_temp } from '../cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../cache/syscache.ts';
import { errcode, errhint, errmsg } from '../error/elog.ts';
import { DirectInputFunctionCallSafe, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { GetUserNameFromId, Mode } from '../init/miscinit.ts';
import { GetDatabaseEncodingName } from '../mb/mbutils.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { RVR_MISSING_OK } from '../../../include/catalog/namespace.ts';
import { FormData_pg_class } from '../../../include/catalog/pg_class.ts';
import { FormData_pg_collation } from '../../../include/catalog/pg_collation.ts';
import { FormData_pg_operator } from '../../../include/catalog/pg_operator.ts';
import { FormData_pg_proc } from '../../../include/catalog/pg_proc.ts';
import { FormData_pg_ts_config } from '../../../include/catalog/pg_ts_config.ts';
import { FormData_pg_ts_dict } from '../../../include/catalog/pg_ts_dict.ts';
import { FormData_pg_type } from '../../../include/catalog/pg_type.ts';
import { COLLOID, OPEROID, PROCOID, RELOID, TSCONFIGOID, TSDICTOID, TYPEOID } from '../../../include/catalog/syscache_ids.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { BootstrapProcessing } from '../../../include/miscadmin.ts';
import { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import { T_ErrorSaveContext, T_List } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { FUNC_MAX_ARGS, NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { FORMAT_OPERATOR_FORCE_QUALIFY, FORMAT_OPERATOR_INVALID_AS_NULL, FORMAT_PROC_FORCE_QUALIFY, FORMAT_PROC_INVALID_AS_NULL } from '../../../include/utils/regproc.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Mem, Ptr, compareAs, memOf, numbers, offOf, ptrTo } from '../../../runtime/c.ts';
import { CStringGetDatum, DatumGetCString, DatumGetObjectId, DatumGetPointer, Int32GetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, errsave } from '../../../runtime/error.ts';
import { strcmp, strlen, strspn } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf, pg_sprintf } from '../../../runtime/printf.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { RegProcedure } from '../../../include/c.ts';
import type { _FuncCandidateList } from '../../../include/catalog/namespace.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'regproc.c';

// USER I/O ROUTINES                             *

/**
 * regprocin    - converts "proname" to proc OID
 *
 * We also accept a numeric OID, for symmetry with the output routine.
 *
 * '-' signifies unknown (OID 0).  In all other cases, the input must
 * match an existing pg_proc entry.
 */
export function regprocin(fcinfo: FunctionCallInfoBaseData): Datum {
  const pro_name_or_oid: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const result = [0];
  let names: List = null;
  let clist: _FuncCandidateList = null;
  const fgc_flags = [0];
  // Handle "-" or numeric OID
  if (parseDashOrOid(pro_name_or_oid, result, escontext)) {
    return ObjectIdGetDatum(result[0]);
  }
  // Else it's a name, possibly schema-qualified
  // We should never get here in bootstrap mode, as all references should
  // have been resolved by genbki.pl.
  if (Mode === BootstrapProcessing) {
    throw elog(21, $c, 87, 'regprocin')("regproc values must be OIDs in bootstrap mode");
  }
  // Normal case: parse the name into components and see if it matches any
  // pg_proc entries in the current search path.
  names = stringToQualifiedNameList(pro_name_or_oid, escontext);
  if (names === null) {
    fcinfo.isnull = true;
    return 0;
  }
  clist = FuncnameGetCandidates(names, -1, null, false, false, false, true, fgc_flags);
  if (clist === null) {
    errsave(escontext, $c, 101, 'regprocin')?.(errcode(52461700), errmsg("function \"%s\" does not exist", pro_name_or_oid));
    return 0;
  } else if (clist.next !== null) {
    errsave(escontext, $c, 105, 'regprocin')?.(errcode(84439172), errmsg("more than one function named \"%s\"", pro_name_or_oid));
    return 0;
  }
  result[0] = clist.oid;
  return ObjectIdGetDatum(result[0]);
}

/**
 * to_regproc  - converts "proname" to proc OID
 *
 * If the name is not found, we return NULL.
 */
export function to_regproc(fcinfo: FunctionCallInfoBaseData): Datum {
  const pro_name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const result: Datum[] = [0];
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  if (!DirectInputFunctionCallSafe(regprocin, pro_name, InvalidOid, -1, escontext as any as Node, result)) {
    fcinfo.isnull = true;
    return 0;
  }
  return result[0];
}

/** regprocout    - converts proc OID to "pro_name" */
export function regprocout(fcinfo: FunctionCallInfoBaseData): Datum {
  const proid: RegProcedure = DatumGetObjectId(fcinfo.args[0].value);
  let result: Ptr = null;
  let proctup: HeapTupleData = null;
  if (proid === InvalidOid) {
    result = pstrdup($("-"));
    return CStringGetDatum(result);
  }
  proctup = SearchSysCache1(PROCOID, ObjectIdGetDatum(proid));
  if (proctup !== null) {
    const procform: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(proctup));
    const proname: Ptr = procform.proname.data;
    // In bootstrap mode, skip the fancy namespace stuff and just return
    // the proc name.  (This path is only needed for debugging output
    // anyway.)
    if (Mode === BootstrapProcessing) {
      result = pstrdup(proname);
    } else {
      let nspname: Ptr = null;
      let clist: _FuncCandidateList = null;
      const fgc_flags = [0];
      // Would this proc be found (uniquely!) by regprocin? If not,
      // qualify it.
      clist = FuncnameGetCandidates(list_make1_impl(T_List, list_make_ptr_cell(makeString(proname))), -1, null, false, false, false, false, fgc_flags);
      if (clist !== null && clist.next === null && clist.oid === proid) {
        nspname = null;
      } else {
        nspname = get_namespace_name(procform.pronamespace);
      }
      result = quote_qualified_identifier(nspname, proname);
    }
    ReleaseSysCache(proctup);
  } else {
    // If OID doesn't match any pg_proc entry, return it numerically
    result = palloc(NAMEDATALEN);
    pg_snprintf(result, NAMEDATALEN, "%u", proid);
  }
  return CStringGetDatum(result);
}

/** regprocrecv      - converts external binary format to regproc */
export function regprocrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidrecv, so share code
  return oidrecv(fcinfo);
}

/** regprocsend      - converts regproc to binary format */
export function regprocsend(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidsend, so share code
  return oidsend(fcinfo);
}

/**
 * regprocedurein    - converts "proname(args)" to proc OID
 *
 * We also accept a numeric OID, for symmetry with the output routine.
 *
 * '-' signifies unknown (OID 0).  In all other cases, the input must
 * match an existing pg_proc entry.
 */
export function regprocedurein(fcinfo: FunctionCallInfoBaseData): Datum {
  const pro_name_or_oid: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const result = [0];
  const names = [null] as Arr<List>;
  const nargs = [0];
  let clist: _FuncCandidateList = null;
  const fgc_flags = [0];
  // Handle "-" or numeric OID
  if (parseDashOrOid(pro_name_or_oid, result, escontext)) {
    return ObjectIdGetDatum(result[0]);
  }
  // The rest of this wouldn't work in bootstrap mode
  if (Mode === BootstrapProcessing) {
    throw elog(21, $c, 246, 'regprocedurein')("regprocedure values must be OIDs in bootstrap mode");
  }
  const argtypes = numbers(Uint32Array, 100);
  // Else it's a name and arguments.  Parse the name and arguments, look up
  // potential matches in the current namespace search list, and scan to see
  // which one exactly matches the given argument types.  (There will not be
  // more than one match.)
  if (!parseNameAndArgTypes(pro_name_or_oid, false, names, nargs, argtypes, escontext)) {
    fcinfo.isnull = true;
    return 0;
  }
  clist = FuncnameGetCandidates(names[0], nargs[0], null, false, false, false, true, fgc_flags);
  for (; clist; clist = clist.next) {
    if (compareAs(clist.args, "u32", argtypes, "u32", nargs[0] * 4) === 0) {
      break;
    }
  }
  if (clist === null) {
    errsave(escontext, $c, 269, 'regprocedurein')?.(errcode(52461700), errmsg("function \"%s\" does not exist", pro_name_or_oid));
    return 0;
  }
  result[0] = clist.oid;
  return ObjectIdGetDatum(result[0]);
}

/**
 * to_regprocedure  - converts "proname(args)" to proc OID
 *
 * If the name is not found, we return NULL.
 */
export function to_regprocedure(fcinfo: FunctionCallInfoBaseData): Datum {
  const pro_name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const result: Datum[] = [0];
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  if (!DirectInputFunctionCallSafe(regprocedurein, pro_name, InvalidOid, -1, escontext as any as Node, result)) {
    fcinfo.isnull = true;
    return 0;
  }
  return result[0];
}

/**
 * format_procedure    - converts proc OID to "pro_name(args)"
 *
 * This exports the useful functionality of regprocedureout for use
 * in other backend modules.  The result is a palloc'd string.
 */
export function format_procedure(procedure_oid: Oid): Ptr {
  return format_procedure_extended(procedure_oid, 0);
}

export function format_procedure_qualified(procedure_oid: Oid): Ptr {
  return format_procedure_extended(procedure_oid, FORMAT_PROC_FORCE_QUALIFY);
}

/**
 * format_procedure_extended - converts procedure OID to "pro_name(args)"
 *
 * This exports the useful functionality of regprocedureout for use
 * in other backend modules.  The result is a palloc'd string, or NULL.
 *
 * Routine to produce regprocedure names; see format_procedure above.
 *
 * The following bits in 'flags' modify the behavior:
 * - FORMAT_PROC_INVALID_AS_NULL
 *     if the procedure OID is invalid or unknown, return NULL instead
 *     of the numeric OID.
 * - FORMAT_PROC_FORCE_QUALIFY
 *     always schema-qualify procedure names, regardless of search_path
 */
export function format_procedure_extended(procedure_oid: Oid, flags: number): Ptr {
  let result: Ptr = null;
  let proctup: HeapTupleData = null;
  proctup = SearchSysCache1(PROCOID, ObjectIdGetDatum(procedure_oid));
  if (proctup !== null) {
    const procform: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(proctup));
    const proname: Ptr = procform.proname.data;
    const nargs: number = procform.pronargs;
    let i: number = 0;
    let nspname: Ptr = null;
    // XXX no support here for bootstrap mode
    const buf = new StringInfoData();
    initStringInfo(buf);
    // Would this proc be found (given the right args) by regprocedurein?
    // If not, or if caller requests it, we need to qualify it.
    if ((flags & FORMAT_PROC_FORCE_QUALIFY) === 0 && FunctionIsVisible(procedure_oid)) {
      nspname = null;
    } else {
      nspname = get_namespace_name(procform.pronamespace);
    }
    appendStringInfo(buf, "%s(", quote_qualified_identifier(nspname, proname));
    for (i = 0; i < nargs; i++) {
      const thisargtype: Oid = procform.proargtypes.values$at(i);
      if (i > 0) {
        appendStringInfoChar(buf, 44 /* ',' */);
      }
      appendStringInfoString(buf, (flags & FORMAT_PROC_FORCE_QUALIFY) !== 0 ? format_type_be_qualified(thisargtype) : format_type_be(thisargtype));
    }
    appendStringInfoChar(buf, 41 /* ')' */);
    result = buf.data;
    ReleaseSysCache(proctup);
  } else if ((flags & FORMAT_PROC_INVALID_AS_NULL) !== 0) {
    // If object is undefined, return NULL as wanted by caller
    result = null;
  } else {
    // If OID doesn't match any pg_proc entry, return it numerically
    result = palloc(NAMEDATALEN);
    pg_snprintf(result, NAMEDATALEN, "%u", procedure_oid);
  }
  return result;
}

/**
 * Output an objname/objargs representation for the procedure with the
 * given OID.  If it doesn't exist, an error is thrown.
 *
 * This can be used to feed get_object_address.
 */
export function format_procedure_parts(procedure_oid: Oid, objnames: Arr<List>, objargs: Arr<List>, missing_ok: boolean): void {
  let proctup: HeapTupleData = null;
  let procform: FormData_pg_proc = null;
  let nargs: number = 0;
  let i: number = 0;
  proctup = SearchSysCache1(PROCOID, ObjectIdGetDatum(procedure_oid));
  if (proctup === null) {
    if (!missing_ok) {
      throw elog(21, $c, 417, 'format_procedure_parts')("cache lookup failed for procedure with OID %u", procedure_oid);
    }
    return;
  }
  procform = FormData_pg_proc.of(GETSTRUCT(proctup));
  nargs = procform.pronargs;
  objnames[0] = list_make2_impl(T_List, list_make_ptr_cell(get_namespace_name_or_temp(procform.pronamespace)), list_make_ptr_cell(pstrdup(procform.proname.data)));
  objargs[0] = null;
  for (i = 0; i < nargs; i++) {
    const thisargtype: Oid = procform.proargtypes.values$at(i);
    objargs[0] = lappend(objargs[0], format_type_be_qualified(thisargtype));
  }
  ReleaseSysCache(proctup);
}

/** regprocedureout    - converts proc OID to "pro_name(args)" */
export function regprocedureout(fcinfo: FunctionCallInfoBaseData): Datum {
  const proid: RegProcedure = DatumGetObjectId(fcinfo.args[0].value);
  let result: Ptr = null;
  if (proid === InvalidOid) {
    result = pstrdup($("-"));
  } else {
    result = format_procedure(proid);
  }
  return CStringGetDatum(result);
}

/** regprocedurerecv      - converts external binary format to regprocedure */
export function regprocedurerecv(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidrecv, so share code
  return oidrecv(fcinfo);
}

/** regproceduresend      - converts regprocedure to binary format */
export function regproceduresend(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidsend, so share code
  return oidsend(fcinfo);
}

/**
 * regoperin    - converts "oprname" to operator OID
 *
 * We also accept a numeric OID, for symmetry with the output routine.
 *
 * '0' signifies unknown (OID 0).  In all other cases, the input must
 * match an existing pg_operator entry.
 */
export function regoperin(fcinfo: FunctionCallInfoBaseData): Datum {
  const opr_name_or_oid: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const result = [0];
  let names: List = null;
  let clist: _FuncCandidateList = null;
  const fgc_flags = [0];
  // Handle "0" or numeric OID
  if (parseNumericOid(opr_name_or_oid, result, escontext)) {
    return ObjectIdGetDatum(result[0]);
  }
  // Else it's a name, possibly schema-qualified
  // The rest of this wouldn't work in bootstrap mode
  if (Mode === BootstrapProcessing) {
    throw elog(21, $c, 501, 'regoperin')("regoper values must be OIDs in bootstrap mode");
  }
  // Normal case: parse the name into components and see if it matches any
  // pg_operator entries in the current search path.
  names = stringToQualifiedNameList(opr_name_or_oid, escontext);
  if (names === null) {
    fcinfo.isnull = true;
    return 0;
  }
  clist = OpernameGetCandidates(names, 0 /* \x0 */, true, fgc_flags);
  if (clist === null) {
    errsave(escontext, $c, 514, 'regoperin')?.(errcode(52461700), errmsg("operator does not exist: %s", opr_name_or_oid));
    return 0;
  } else if (clist.next !== null) {
    errsave(escontext, $c, 518, 'regoperin')?.(errcode(84439172), errmsg("more than one operator named %s", opr_name_or_oid));
    return 0;
  }
  result[0] = clist.oid;
  return ObjectIdGetDatum(result[0]);
}

/**
 * to_regoper    - converts "oprname" to operator OID
 *
 * If the name is not found, we return NULL.
 */
export function to_regoper(fcinfo: FunctionCallInfoBaseData): Datum {
  const opr_name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const result: Datum[] = [0];
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  if (!DirectInputFunctionCallSafe(regoperin, opr_name, InvalidOid, -1, escontext as any as Node, result)) {
    fcinfo.isnull = true;
    return 0;
  }
  return result[0];
}

/** regoperout    - converts operator OID to "opr_name" */
export function regoperout(fcinfo: FunctionCallInfoBaseData): Datum {
  const oprid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: Ptr = null;
  let opertup: HeapTupleData = null;
  if (oprid === InvalidOid) {
    result = pstrdup($("0"));
    return CStringGetDatum(result);
  }
  opertup = SearchSysCache1(OPEROID, ObjectIdGetDatum(oprid));
  if (opertup !== null) {
    const operform: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(opertup));
    const oprname: Ptr = operform.oprname.data;
    // In bootstrap mode, skip the fancy namespace stuff and just return
    // the oper name.  (This path is only needed for debugging output
    // anyway.)
    if (Mode === BootstrapProcessing) {
      result = pstrdup(oprname);
    } else {
      let clist: _FuncCandidateList = null;
      const fgc_flags = [0];
      // Would this oper be found (uniquely!) by regoperin? If not,
      // qualify it.
      clist = OpernameGetCandidates(list_make1_impl(T_List, list_make_ptr_cell(makeString(oprname))), 0 /* \x0 */, false, fgc_flags);
      if (clist !== null && clist.next === null && clist.oid === oprid) {
        result = pstrdup(oprname);
      } else {
        let nspname: Ptr = null;
        nspname = get_namespace_name(operform.oprnamespace);
        nspname = quote_identifier(nspname);
        result = palloc(strlen(nspname) + strlen(oprname) + 2);
        pg_sprintf(result, "%s.%s", nspname, oprname);
      }
    }
    ReleaseSysCache(opertup);
  } else {
    // If OID doesn't match any pg_operator entry, return it numerically
    result = palloc(NAMEDATALEN);
    pg_snprintf(result, NAMEDATALEN, "%u", oprid);
  }
  return CStringGetDatum(result);
}

/** regoperrecv      - converts external binary format to regoper */
export function regoperrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidrecv, so share code
  return oidrecv(fcinfo);
}

/** regopersend      - converts regoper to binary format */
export function regopersend(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidsend, so share code
  return oidsend(fcinfo);
}

/**
 * regoperatorin    - converts "oprname(args)" to operator OID
 *
 * We also accept a numeric OID, for symmetry with the output routine.
 *
 * '0' signifies unknown (OID 0).  In all other cases, the input must
 * match an existing pg_operator entry.
 */
export function regoperatorin(fcinfo: FunctionCallInfoBaseData): Datum {
  const opr_name_or_oid: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const result = [0];
  const names = [null] as Arr<List>;
  const nargs = [0];
  // Handle "0" or numeric OID
  if (parseNumericOid(opr_name_or_oid, result, escontext)) {
    return ObjectIdGetDatum(result[0]);
  }
  // The rest of this wouldn't work in bootstrap mode
  if (Mode === BootstrapProcessing) {
    throw elog(21, $c, 662, 'regoperatorin')("regoperator values must be OIDs in bootstrap mode");
  }
  const argtypes = numbers(Uint32Array, 100);
  // Else it's a name and arguments.  Parse the name and arguments, look up
  // potential matches in the current namespace search list, and scan to see
  // which one exactly matches the given argument types.  (There will not be
  // more than one match.)
  if (!parseNameAndArgTypes(opr_name_or_oid, true, names, nargs, argtypes, escontext)) {
    fcinfo.isnull = true;
    return 0;
  }
  if (nargs[0] === 1) {
    errsave(escontext, $c, 676, 'regoperatorin')?.(errcode(33685636), errmsg("missing argument"), errhint("Use NONE to denote the missing argument of a unary operator."));
    return 0;
  }
  if (nargs[0] !== 2) {
    errsave(escontext, $c, 681, 'regoperatorin')?.(errcode(50856197), errmsg("too many arguments"), errhint("Provide two argument types for operator."));
    return 0;
  }
  result[0] = OpernameGetOprid(names[0], argtypes[0], argtypes[1]);
  if (result[0] === 0) {
    errsave(escontext, $c, 689, 'regoperatorin')?.(errcode(52461700), errmsg("operator does not exist: %s", opr_name_or_oid));
    return 0;
  }
  return ObjectIdGetDatum(result[0]);
}

/**
 * to_regoperator  - converts "oprname(args)" to operator OID
 *
 * If the name is not found, we return NULL.
 */
export function to_regoperator(fcinfo: FunctionCallInfoBaseData): Datum {
  const opr_name_or_oid: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const result: Datum[] = [0];
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  if (!DirectInputFunctionCallSafe(regoperatorin, opr_name_or_oid, InvalidOid, -1, escontext as any as Node, result)) {
    fcinfo.isnull = true;
    return 0;
  }
  return result[0];
}

/**
 * format_operator_extended - converts operator OID to "opr_name(args)"
 *
 * This exports the useful functionality of regoperatorout for use
 * in other backend modules.  The result is a palloc'd string, or NULL.
 *
 * The following bits in 'flags' modify the behavior:
 * - FORMAT_OPERATOR_INVALID_AS_NULL
 *     if the operator OID is invalid or unknown, return NULL instead
 *     of the numeric OID.
 * - FORMAT_OPERATOR_FORCE_QUALIFY
 *     always schema-qualify operator names, regardless of search_path
 */
export function format_operator_extended(operator_oid: Oid, flags: number): Ptr {
  let result: Ptr = null;
  let opertup: HeapTupleData = null;
  opertup = SearchSysCache1(OPEROID, ObjectIdGetDatum(operator_oid));
  if (opertup !== null) {
    const operform: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(opertup));
    const oprname: Ptr = operform.oprname.data;
    let nspname: Ptr = null;
    // XXX no support here for bootstrap mode
    const buf = new StringInfoData();
    initStringInfo(buf);
    // Would this oper be found (given the right args) by regoperatorin?
    // If not, or if caller explicitly requests it, we need to qualify it.
    if ((flags & FORMAT_OPERATOR_FORCE_QUALIFY) !== 0 || !OperatorIsVisible(operator_oid)) {
      nspname = get_namespace_name(operform.oprnamespace);
      appendStringInfo(buf, "%s.", quote_identifier(nspname));
    }
    appendStringInfo(buf, "%s(", oprname);
    if (operform.oprleft) {
      appendStringInfo(buf, "%s,", (flags & FORMAT_OPERATOR_FORCE_QUALIFY) !== 0 ? format_type_be_qualified(operform.oprleft) : format_type_be(operform.oprleft));
    } else {
      appendStringInfoString(buf, $("NONE,"));
    }
    if (operform.oprright) {
      appendStringInfo(buf, "%s)", (flags & FORMAT_OPERATOR_FORCE_QUALIFY) !== 0 ? format_type_be_qualified(operform.oprright) : format_type_be(operform.oprright));
    } else {
      appendStringInfoString(buf, $("NONE)"));
    }
    result = buf.data;
    ReleaseSysCache(opertup);
  } else if ((flags & FORMAT_OPERATOR_INVALID_AS_NULL) !== 0) {
    // If object is undefined, return NULL as wanted by caller
    result = null;
  } else {
    // If OID doesn't match any pg_operator entry, return it numerically
    result = palloc(NAMEDATALEN);
    pg_snprintf(result, NAMEDATALEN, "%u", operator_oid);
  }
  return result;
}

export function format_operator(operator_oid: Oid): Ptr {
  return format_operator_extended(operator_oid, 0);
}

export function format_operator_qualified(operator_oid: Oid): Ptr {
  return format_operator_extended(operator_oid, FORMAT_OPERATOR_FORCE_QUALIFY);
}

export function format_operator_parts(operator_oid: Oid, objnames: Arr<List>, objargs: Arr<List>, missing_ok: boolean): void {
  let opertup: HeapTupleData = null;
  let oprForm: FormData_pg_operator = null;
  opertup = SearchSysCache1(OPEROID, ObjectIdGetDatum(operator_oid));
  if (opertup === null) {
    if (!missing_ok) {
      throw elog(21, $c, 824, 'format_operator_parts')("cache lookup failed for operator with OID %u", operator_oid);
    }
    return;
  }
  oprForm = FormData_pg_operator.of(GETSTRUCT(opertup));
  objnames[0] = list_make2_impl(T_List, list_make_ptr_cell(get_namespace_name_or_temp(oprForm.oprnamespace)), list_make_ptr_cell(pstrdup(oprForm.oprname.data)));
  objargs[0] = null;
  if (oprForm.oprleft) {
    objargs[0] = lappend(objargs[0], format_type_be_qualified(oprForm.oprleft));
  }
  if (oprForm.oprright) {
    objargs[0] = lappend(objargs[0], format_type_be_qualified(oprForm.oprright));
  }
  ReleaseSysCache(opertup);
}

/** regoperatorout    - converts operator OID to "opr_name(args)" */
export function regoperatorout(fcinfo: FunctionCallInfoBaseData): Datum {
  const oprid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: Ptr = null;
  if (oprid === InvalidOid) {
    result = pstrdup($("0"));
  } else {
    result = format_operator(oprid);
  }
  return CStringGetDatum(result);
}

/** regoperatorrecv      - converts external binary format to regoperator */
export function regoperatorrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidrecv, so share code
  return oidrecv(fcinfo);
}

/** regoperatorsend      - converts regoperator to binary format */
export function regoperatorsend(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidsend, so share code
  return oidsend(fcinfo);
}

/**
 * regclassin    - converts "classname" to class OID
 *
 * We also accept a numeric OID, for symmetry with the output routine.
 *
 * '-' signifies unknown (OID 0).  In all other cases, the input must
 * match an existing pg_class entry.
 */
export function regclassin(fcinfo: FunctionCallInfoBaseData): Datum {
  const class_name_or_oid: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const result = [0];
  let names: List = null;
  // Handle "-" or numeric OID
  if (parseDashOrOid(class_name_or_oid, result, escontext)) {
    return ObjectIdGetDatum(result[0]);
  }
  // Else it's a name, possibly schema-qualified
  // The rest of this wouldn't work in bootstrap mode
  if (Mode === BootstrapProcessing) {
    throw elog(21, $c, 905, 'regclassin')("regclass values must be OIDs in bootstrap mode");
  }
  // Normal case: parse the name into components and see if it matches any
  // pg_class entries in the current search path.
  names = stringToQualifiedNameList(class_name_or_oid, escontext);
  if (names === null) {
    fcinfo.isnull = true;
    return 0;
  }
  // We might not even have permissions on this relation; don't lock it.
  result[0] = RangeVarGetRelidExtended(makeRangeVarFromNameList(names), 0, RVR_MISSING_OK, null, null);
  if (result[0] === 0) {
    errsave(escontext, $c, 919, 'regclassin')?.(errcode(16908420), errmsg("relation \"%s\" does not exist", NameListToString(names)));
    return 0;
  }
  return ObjectIdGetDatum(result[0]);
}

/**
 * to_regclass    - converts "classname" to class OID
 *
 * If the name is not found, we return NULL.
 */
export function to_regclass(fcinfo: FunctionCallInfoBaseData): Datum {
  const class_name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const result: Datum[] = [0];
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  if (!DirectInputFunctionCallSafe(regclassin, class_name, InvalidOid, -1, escontext as any as Node, result)) {
    fcinfo.isnull = true;
    return 0;
  }
  return result[0];
}

/** regclassout    - converts class OID to "class_name" */
export function regclassout(fcinfo: FunctionCallInfoBaseData): Datum {
  const classid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: Ptr = null;
  let classtup: HeapTupleData = null;
  if (classid === InvalidOid) {
    result = pstrdup($("-"));
    return CStringGetDatum(result);
  }
  classtup = SearchSysCache1(RELOID, ObjectIdGetDatum(classid));
  if (classtup !== null) {
    const classform: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(classtup));
    const classname: Ptr = classform.relname.data;
    // In bootstrap mode, skip the fancy namespace stuff and just return
    // the class name.  (This path is only needed for debugging output
    // anyway.)
    if (Mode === BootstrapProcessing) {
      result = pstrdup(classname);
    } else {
      let nspname: Ptr = null;
      // Would this class be found by regclassin? If not, qualify it.
      if (RelationIsVisible(classid)) {
        nspname = null;
      } else {
        nspname = get_namespace_name(classform.relnamespace);
      }
      result = quote_qualified_identifier(nspname, classname);
    }
    ReleaseSysCache(classtup);
  } else {
    // If OID doesn't match any pg_class entry, return it numerically
    result = palloc(NAMEDATALEN);
    pg_snprintf(result, NAMEDATALEN, "%u", classid);
  }
  return CStringGetDatum(result);
}

/** regclassrecv      - converts external binary format to regclass */
export function regclassrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidrecv, so share code
  return oidrecv(fcinfo);
}

/** regclasssend      - converts regclass to binary format */
export function regclasssend(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidsend, so share code
  return oidsend(fcinfo);
}

/**
 * regcollationin    - converts "collationname" to collation OID
 *
 * We also accept a numeric OID, for symmetry with the output routine.
 *
 * '-' signifies unknown (OID 0).  In all other cases, the input must
 * match an existing pg_collation entry.
 */
export function regcollationin(fcinfo: FunctionCallInfoBaseData): Datum {
  const collation_name_or_oid: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const result = [0];
  let names: List = null;
  // Handle "-" or numeric OID
  if (parseDashOrOid(collation_name_or_oid, result, escontext)) {
    return ObjectIdGetDatum(result[0]);
  }
  // Else it's a name, possibly schema-qualified
  // The rest of this wouldn't work in bootstrap mode
  if (Mode === BootstrapProcessing) {
    throw elog(21, $c, 1049, 'regcollationin')("regcollation values must be OIDs in bootstrap mode");
  }
  // Normal case: parse the name into components and see if it matches any
  // pg_collation entries in the current search path.
  names = stringToQualifiedNameList(collation_name_or_oid, escontext);
  if (names === null) {
    fcinfo.isnull = true;
    return 0;
  }
  result[0] = get_collation_oid(names, true);
  if (result[0] === 0) {
    errsave(escontext, $c, 1062, 'regcollationin')?.(errcode(67137668), errmsg("collation \"%s\" for encoding \"%s\" does not exist", NameListToString(names), GetDatabaseEncodingName()));
    return 0;
  }
  return ObjectIdGetDatum(result[0]);
}

/**
 * to_regcollation    - converts "collationname" to collation OID
 *
 * If the name is not found, we return NULL.
 */
export function to_regcollation(fcinfo: FunctionCallInfoBaseData): Datum {
  const collation_name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const result: Datum[] = [0];
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  if (!DirectInputFunctionCallSafe(regcollationin, collation_name, InvalidOid, -1, escontext as any as Node, result)) {
    fcinfo.isnull = true;
    return 0;
  }
  return result[0];
}

/** regcollationout    - converts collation OID to "collation_name" */
export function regcollationout(fcinfo: FunctionCallInfoBaseData): Datum {
  const collationid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: Ptr = null;
  let collationtup: HeapTupleData = null;
  if (collationid === InvalidOid) {
    result = pstrdup($("-"));
    return CStringGetDatum(result);
  }
  collationtup = SearchSysCache1(COLLOID, ObjectIdGetDatum(collationid));
  if (collationtup !== null) {
    const collationform: FormData_pg_collation = FormData_pg_collation.of(GETSTRUCT(collationtup));
    const collationname: Ptr = collationform.collname.data;
    // In bootstrap mode, skip the fancy namespace stuff and just return
    // the collation name.  (This path is only needed for debugging output
    // anyway.)
    if (Mode === BootstrapProcessing) {
      result = pstrdup(collationname);
    } else {
      let nspname: Ptr = null;
      // Would this collation be found by regcollationin? If not,
      // qualify it.
      if (CollationIsVisible(collationid)) {
        nspname = null;
      } else {
        nspname = get_namespace_name(collationform.collnamespace);
      }
      result = quote_qualified_identifier(nspname, collationname);
    }
    ReleaseSysCache(collationtup);
  } else {
    // If OID doesn't match any pg_collation entry, return it numerically
    result = palloc(NAMEDATALEN);
    pg_snprintf(result, NAMEDATALEN, "%u", collationid);
  }
  return CStringGetDatum(result);
}

/** regcollationrecv      - converts external binary format to regcollation */
export function regcollationrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidrecv, so share code
  return oidrecv(fcinfo);
}

/** regcollationsend      - converts regcollation to binary format */
export function regcollationsend(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidsend, so share code
  return oidsend(fcinfo);
}

/**
 * regtypein    - converts "typename" to type OID
 *
 * The type name can be specified using the full type syntax recognized by
 * the parser; for example, DOUBLE PRECISION and INTEGER[] will work and be
 * translated to the correct type names.  (We ignore any typmod info
 * generated by the parser, however.)
 *
 * We also accept a numeric OID, for symmetry with the output routine,
 * and for possible use in bootstrap mode.
 *
 * '-' signifies unknown (OID 0).  In all other cases, the input must
 * match an existing pg_type entry.
 */
export function regtypein(fcinfo: FunctionCallInfoBaseData): Datum {
  const typ_name_or_oid: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const result = [0];
  const typmod = [0];
  // Handle "-" or numeric OID
  if (parseDashOrOid(typ_name_or_oid, result, escontext)) {
    return ObjectIdGetDatum(result[0]);
  }
  // Else it's a type name, possibly schema-qualified or decorated
  // The rest of this wouldn't work in bootstrap mode
  if (Mode === BootstrapProcessing) {
    throw elog(21, $c, 1199, 'regtypein')("regtype values must be OIDs in bootstrap mode");
  }
  // Normal case: invoke the full parser to deal with special cases such as
  // array syntax.  We don't need to check for parseTypeString failure,
  // since we'll just return anyway.
  parseTypeString(typ_name_or_oid, result, typmod, escontext);
  return ObjectIdGetDatum(result[0]);
}

/**
 * to_regtype    - converts "typename" to type OID
 *
 * If the name is not found, we return NULL.
 */
export function to_regtype(fcinfo: FunctionCallInfoBaseData): Datum {
  const typ_name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const result: Datum[] = [0];
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  if (!DirectInputFunctionCallSafe(regtypein, typ_name, InvalidOid, -1, escontext as any as Node, result)) {
    fcinfo.isnull = true;
    return 0;
  }
  return result[0];
}

/**
 * to_regtypemod  - converts "typename" to type modifier
 *
 * If the name is not found, we return NULL.
 */
export function to_regtypemod(fcinfo: FunctionCallInfoBaseData): Datum {
  const typ_name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const typid = [0];
  const typmod = [0];
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  // We rely on parseTypeString to parse the input.
  if (!parseTypeString(typ_name, typid, typmod, escontext as any as Node)) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int32GetDatum(typmod[0]);
}

/** regtypeout    - converts type OID to "typ_name" */
export function regtypeout(fcinfo: FunctionCallInfoBaseData): Datum {
  const typid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: Ptr = null;
  let typetup: HeapTupleData = null;
  if (typid === InvalidOid) {
    result = pstrdup($("-"));
    return CStringGetDatum(result);
  }
  typetup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (typetup !== null) {
    const typeform: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(typetup));
    // In bootstrap mode, skip the fancy namespace stuff and just return
    // the type name.  (This path is only needed for debugging output
    // anyway.)
    if (Mode === BootstrapProcessing) {
      const typname: Ptr = typeform.typname.data;
      result = pstrdup(typname);
    } else {
      result = format_type_be(typid);
    }
    ReleaseSysCache(typetup);
  } else {
    // If OID doesn't match any pg_type entry, return it numerically
    result = palloc(NAMEDATALEN);
    pg_snprintf(result, NAMEDATALEN, "%u", typid);
  }
  return CStringGetDatum(result);
}

/** regtyperecv      - converts external binary format to regtype */
export function regtyperecv(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidrecv, so share code
  return oidrecv(fcinfo);
}

/** regtypesend      - converts regtype to binary format */
export function regtypesend(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidsend, so share code
  return oidsend(fcinfo);
}

/**
 * regconfigin    - converts "tsconfigname" to tsconfig OID
 *
 * We also accept a numeric OID, for symmetry with the output routine.
 *
 * '-' signifies unknown (OID 0).  In all other cases, the input must
 * match an existing pg_ts_config entry.
 */
export function regconfigin(fcinfo: FunctionCallInfoBaseData): Datum {
  const cfg_name_or_oid: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const result = [0];
  let names: List = null;
  // Handle "-" or numeric OID
  if (parseDashOrOid(cfg_name_or_oid, result, escontext)) {
    return ObjectIdGetDatum(result[0]);
  }
  // The rest of this wouldn't work in bootstrap mode
  if (Mode === BootstrapProcessing) {
    throw elog(21, $c, 1342, 'regconfigin')("regconfig values must be OIDs in bootstrap mode");
  }
  // Normal case: parse the name into components and see if it matches any
  // pg_ts_config entries in the current search path.
  names = stringToQualifiedNameList(cfg_name_or_oid, escontext);
  if (names === null) {
    fcinfo.isnull = true;
    return 0;
  }
  result[0] = get_ts_config_oid(names, true);
  if (result[0] === 0) {
    errsave(escontext, $c, 1355, 'regconfigin')?.(errcode(67137668), errmsg("text search configuration \"%s\" does not exist", NameListToString(names)));
    return 0;
  }
  return ObjectIdGetDatum(result[0]);
}

/** regconfigout    - converts tsconfig OID to "tsconfigname" */
export function regconfigout(fcinfo: FunctionCallInfoBaseData): Datum {
  const cfgid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: Ptr = null;
  let cfgtup: HeapTupleData = null;
  if (cfgid === InvalidOid) {
    result = pstrdup($("-"));
    return CStringGetDatum(result);
  }
  cfgtup = SearchSysCache1(TSCONFIGOID, ObjectIdGetDatum(cfgid));
  if (cfgtup !== null) {
    const cfgform: FormData_pg_ts_config = FormData_pg_ts_config.of(GETSTRUCT(cfgtup));
    const cfgname: Ptr = cfgform.cfgname.data;
    let nspname: Ptr = null;
    // Would this config be found by regconfigin? If not, qualify it.
    if (TSConfigIsVisible(cfgid)) {
      nspname = null;
    } else {
      nspname = get_namespace_name(cfgform.cfgnamespace);
    }
    result = quote_qualified_identifier(nspname, cfgname);
    ReleaseSysCache(cfgtup);
  } else {
    // If OID doesn't match any pg_ts_config row, return it numerically
    result = palloc(NAMEDATALEN);
    pg_snprintf(result, NAMEDATALEN, "%u", cfgid);
  }
  return CStringGetDatum(result);
}

/** regconfigrecv      - converts external binary format to regconfig */
export function regconfigrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidrecv, so share code
  return oidrecv(fcinfo);
}

/** regconfigsend      - converts regconfig to binary format */
export function regconfigsend(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidsend, so share code
  return oidsend(fcinfo);
}

/**
 * regdictionaryin    - converts "tsdictionaryname" to tsdictionary OID
 *
 * We also accept a numeric OID, for symmetry with the output routine.
 *
 * '-' signifies unknown (OID 0).  In all other cases, the input must
 * match an existing pg_ts_dict entry.
 */
export function regdictionaryin(fcinfo: FunctionCallInfoBaseData): Datum {
  const dict_name_or_oid: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const result = [0];
  let names: List = null;
  // Handle "-" or numeric OID
  if (parseDashOrOid(dict_name_or_oid, result, escontext)) {
    return ObjectIdGetDatum(result[0]);
  }
  // The rest of this wouldn't work in bootstrap mode
  if (Mode === BootstrapProcessing) {
    throw elog(21, $c, 1452, 'regdictionaryin')("regdictionary values must be OIDs in bootstrap mode");
  }
  // Normal case: parse the name into components and see if it matches any
  // pg_ts_dict entries in the current search path.
  names = stringToQualifiedNameList(dict_name_or_oid, escontext);
  if (names === null) {
    fcinfo.isnull = true;
    return 0;
  }
  result[0] = get_ts_dict_oid(names, true);
  if (result[0] === 0) {
    errsave(escontext, $c, 1465, 'regdictionaryin')?.(errcode(67137668), errmsg("text search dictionary \"%s\" does not exist", NameListToString(names)));
    return 0;
  }
  return ObjectIdGetDatum(result[0]);
}

/** regdictionaryout    - converts tsdictionary OID to "tsdictionaryname" */
export function regdictionaryout(fcinfo: FunctionCallInfoBaseData): Datum {
  const dictid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: Ptr = null;
  let dicttup: HeapTupleData = null;
  if (dictid === InvalidOid) {
    result = pstrdup($("-"));
    return CStringGetDatum(result);
  }
  dicttup = SearchSysCache1(TSDICTOID, ObjectIdGetDatum(dictid));
  if (dicttup !== null) {
    const dictform: FormData_pg_ts_dict = FormData_pg_ts_dict.of(GETSTRUCT(dicttup));
    const dictname: Ptr = dictform.dictname.data;
    let nspname: Ptr = null;
    // Would this dictionary be found by regdictionaryin? If not, qualify
    // it.
    if (TSDictionaryIsVisible(dictid)) {
      nspname = null;
    } else {
      nspname = get_namespace_name(dictform.dictnamespace);
    }
    result = quote_qualified_identifier(nspname, dictname);
    ReleaseSysCache(dicttup);
  } else {
    // If OID doesn't match any pg_ts_dict row, return it numerically
    result = palloc(NAMEDATALEN);
    pg_snprintf(result, NAMEDATALEN, "%u", dictid);
  }
  return CStringGetDatum(result);
}

/** regdictionaryrecv  - converts external binary format to regdictionary */
export function regdictionaryrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidrecv, so share code
  return oidrecv(fcinfo);
}

/** regdictionarysend  - converts regdictionary to binary format */
export function regdictionarysend(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidsend, so share code
  return oidsend(fcinfo);
}

/**
 * regrolein  - converts "rolename" to role OID
 *
 * We also accept a numeric OID, for symmetry with the output routine.
 *
 * '-' signifies unknown (OID 0).  In all other cases, the input must
 * match an existing pg_authid entry.
 */
export function regrolein(fcinfo: FunctionCallInfoBaseData): Datum {
  const role_name_or_oid: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const result = [0];
  let names: List = null;
  // Handle "-" or numeric OID
  if (parseDashOrOid(role_name_or_oid, result, escontext)) {
    return ObjectIdGetDatum(result[0]);
  }
  // The rest of this wouldn't work in bootstrap mode
  if (Mode === BootstrapProcessing) {
    throw elog(21, $c, 1562, 'regrolein')("regrole values must be OIDs in bootstrap mode");
  }
  // Normal case: see if the name matches any pg_authid entry.
  names = stringToQualifiedNameList(role_name_or_oid, escontext);
  if (names === null) {
    fcinfo.isnull = true;
    return 0;
  }
  if (list_length(names) !== 1) {
    errsave(escontext, $c, 1570, 'regrolein')?.(errcode(33579140), errmsg("invalid name syntax"));
    return 0;
  }
  result[0] = get_role_oid(list_nth_cell(names, 0).ptr_value.sval, true);
  if (result[0] === 0) {
    errsave(escontext, $c, 1577, 'regrolein')?.(errcode(67137668), errmsg("role \"%s\" does not exist", list_nth_cell(names, 0).ptr_value.sval));
    return 0;
  }
  return ObjectIdGetDatum(result[0]);
}

/**
 * to_regrole    - converts "rolename" to role OID
 *
 * If the name is not found, we return NULL.
 */
export function to_regrole(fcinfo: FunctionCallInfoBaseData): Datum {
  const role_name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const result: Datum[] = [0];
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  if (!DirectInputFunctionCallSafe(regrolein, role_name, InvalidOid, -1, escontext as any as Node, result)) {
    fcinfo.isnull = true;
    return 0;
  }
  return result[0];
}

/** regroleout    - converts role OID to "role_name" */
export function regroleout(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: Ptr = null;
  if (roleoid === InvalidOid) {
    result = pstrdup($("-"));
    return CStringGetDatum(result);
  }
  result = GetUserNameFromId(roleoid, true);
  if (result) {
    // pstrdup is not really necessary, but it avoids a compiler warning
    result = pstrdup(quote_identifier(result));
  } else {
    // If OID doesn't match any role, return it numerically
    result = palloc(NAMEDATALEN);
    pg_snprintf(result, NAMEDATALEN, "%u", roleoid);
  }
  return CStringGetDatum(result);
}

/** regrolerecv - converts external binary format to regrole */
export function regrolerecv(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidrecv, so share code
  return oidrecv(fcinfo);
}

/** regrolesend - converts regrole to binary format */
export function regrolesend(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidsend, so share code
  return oidsend(fcinfo);
}

/**
 * regnamespacein    - converts "nspname" to namespace OID
 *
 * We also accept a numeric OID, for symmetry with the output routine.
 *
 * '-' signifies unknown (OID 0).  In all other cases, the input must
 * match an existing pg_namespace entry.
 */
export function regnamespacein(fcinfo: FunctionCallInfoBaseData): Datum {
  const nsp_name_or_oid: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const result = [0];
  let names: List = null;
  // Handle "-" or numeric OID
  if (parseDashOrOid(nsp_name_or_oid, result, escontext)) {
    return ObjectIdGetDatum(result[0]);
  }
  // The rest of this wouldn't work in bootstrap mode
  if (Mode === BootstrapProcessing) {
    throw elog(21, $c, 1679, 'regnamespacein')("regnamespace values must be OIDs in bootstrap mode");
  }
  // Normal case: see if the name matches any pg_namespace entry.
  names = stringToQualifiedNameList(nsp_name_or_oid, escontext);
  if (names === null) {
    fcinfo.isnull = true;
    return 0;
  }
  if (list_length(names) !== 1) {
    errsave(escontext, $c, 1687, 'regnamespacein')?.(errcode(33579140), errmsg("invalid name syntax"));
    return 0;
  }
  result[0] = get_namespace_oid(list_nth_cell(names, 0).ptr_value.sval, true);
  if (result[0] === 0) {
    errsave(escontext, $c, 1694, 'regnamespacein')?.(errcode(1411), errmsg("schema \"%s\" does not exist", list_nth_cell(names, 0).ptr_value.sval));
    return 0;
  }
  return ObjectIdGetDatum(result[0]);
}

/**
 * to_regnamespace    - converts "nspname" to namespace OID
 *
 * If the name is not found, we return NULL.
 */
export function to_regnamespace(fcinfo: FunctionCallInfoBaseData): Datum {
  const nsp_name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const result: Datum[] = [0];
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  if (!DirectInputFunctionCallSafe(regnamespacein, nsp_name, InvalidOid, -1, escontext as any as Node, result)) {
    fcinfo.isnull = true;
    return 0;
  }
  return result[0];
}

/** regnamespaceout    - converts namespace OID to "nsp_name" */
export function regnamespaceout(fcinfo: FunctionCallInfoBaseData): Datum {
  const nspid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: Ptr = null;
  if (nspid === InvalidOid) {
    result = pstrdup($("-"));
    return CStringGetDatum(result);
  }
  result = get_namespace_name(nspid);
  if (result) {
    // pstrdup is not really necessary, but it avoids a compiler warning
    result = pstrdup(quote_identifier(result));
  } else {
    // If OID doesn't match any namespace, return it numerically
    result = palloc(NAMEDATALEN);
    pg_snprintf(result, NAMEDATALEN, "%u", nspid);
  }
  return CStringGetDatum(result);
}

/** regnamespacerecv  - converts external binary format to regnamespace */
export function regnamespacerecv(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidrecv, so share code
  return oidrecv(fcinfo);
}

/** regnamespacesend    - converts regnamespace to binary format */
export function regnamespacesend(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidsend, so share code
  return oidsend(fcinfo);
}

/**
 * regdatabasein - converts database name to database OID
 *
 * We also accept a numeric OID, for symmetry with the output routine.
 *
 * '-' signifies unknown (OID 0).  In all other cases, the input must
 * match an existing pg_database entry.
 */
export function regdatabasein(fcinfo: FunctionCallInfoBaseData): Datum {
  const db_name_or_oid: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const result = [0];
  let names: List = null;
  // Handle "-" or numeric OID
  if (parseDashOrOid(db_name_or_oid, result, escontext)) {
    return ObjectIdGetDatum(result[0]);
  }
  // The rest of this wouldn't work in bootstrap mode
  if (Mode === BootstrapProcessing) {
    throw elog(21, $c, 1796, 'regdatabasein')("regdatabase values must be OIDs in bootstrap mode");
  }
  // Normal case: see if the name matches any pg_database entry.
  names = stringToQualifiedNameList(db_name_or_oid, escontext);
  if (names === null) {
    fcinfo.isnull = true;
    return 0;
  }
  if (list_length(names) !== 1) {
    errsave(escontext, $c, 1804, 'regdatabasein')?.(errcode(33579140), errmsg("invalid name syntax"));
    return 0;
  }
  result[0] = get_database_oid(list_nth_cell(names, 0).ptr_value.sval, true);
  if (result[0] === 0) {
    errsave(escontext, $c, 1811, 'regdatabasein')?.(errcode(67137668), errmsg("database \"%s\" does not exist", list_nth_cell(names, 0).ptr_value.sval));
    return 0;
  }
  return ObjectIdGetDatum(result[0]);
}

/**
 * to_regdatabase - converts database name to database OID
 *
 * If the name is not found, we return NULL.
 */
export function to_regdatabase(fcinfo: FunctionCallInfoBaseData): Datum {
  const db_name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const result: Datum[] = [0];
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  if (!DirectInputFunctionCallSafe(regdatabasein, db_name, InvalidOid, -1, escontext as any as Node, result)) {
    fcinfo.isnull = true;
    return 0;
  }
  return result[0];
}

/** regdatabaseout - converts database OID to database name */
export function regdatabaseout(fcinfo: FunctionCallInfoBaseData): Datum {
  const dboid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: Ptr = null;
  if (dboid === InvalidOid) {
    result = pstrdup($("-"));
    return CStringGetDatum(result);
  }
  result = get_database_name(dboid);
  if (result) {
    // pstrdup is not really necessary, but it avoids a compiler warning
    result = pstrdup(quote_identifier(result));
  } else {
    // If OID doesn't match any database, return it numerically
    result = palloc(NAMEDATALEN);
    pg_snprintf(result, NAMEDATALEN, "%u", dboid);
  }
  return CStringGetDatum(result);
}

/** regdatabaserecv - converts external binary format to regdatabase */
export function regdatabaserecv(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidrecv, so share code
  return oidrecv(fcinfo);
}

/** regdatabasesend - converts regdatabase to binary format */
export function regdatabasesend(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as oidsend, so share code
  return oidsend(fcinfo);
}

/**
 * text_regclass: convert text to regclass
 *
 * This could be replaced by CoerceViaIO, except that we need to treat
 * text-to-regclass as an implicit cast to support legacy forms of nextval()
 * and related functions.
 */
export function text_regclass(fcinfo: FunctionCallInfoBaseData): Datum {
  const relname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let result: Oid = 0;
  let rv: RangeVar = null;
  rv = makeRangeVarFromNameList(textToQualifiedNameList(relname));
  // We might not even have permissions on this relation; don't lock it.
  result = RangeVarGetRelidExtended(rv, 0, 0, null, null);
  return ObjectIdGetDatum(result);
}

/**
 * Given a C string, parse it into a qualified-name list.
 *
 * If escontext is an ErrorSaveContext node, invalid input will be
 * reported there instead of being thrown, and we return NIL.
 * (NIL is not possible as a success return, since empty-input is an error.)
 */
export function stringToQualifiedNameList(string: Ptr, escontext: Node): List {
  let rawname: Ptr = null;
  let result: List = null;
  const namelist = [null] as Arr<List>;
  let l: ListCell = null;
  // We need a modifiable copy of the input string.
  rawname = pstrdup(string);
  if (!SplitIdentifierString(rawname, 46 /* '.' */, namelist)) {
    errsave(escontext, $c, 1933, 'stringToQualifiedNameList')?.(errcode(33579140), errmsg("invalid name syntax"));
    return null;
  }
  if (namelist[0] === null) {
    errsave(escontext, $c, 1938, 'stringToQualifiedNameList')?.(errcode(33579140), errmsg("invalid name syntax"));
    return null;
  }
  for (let l__state = { l: namelist[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const curname: Ptr = l.ptr_value;
    result = lappend(result, makeString(pstrdup(curname)));
  }
  pfree(rawname);
  list_free(namelist[0]);
  return result;
}

// SUPPORT ROUTINES                             *

/**
 * Given a C string, see if it is all-digits (and not empty).
 * If so, convert directly to OID and return true.
 * If it is not all-digits, return false.
 *
 * If escontext is an ErrorSaveContext node, any error in oidin() will be
 * reported there instead of being thrown (but we still return true).
 */
export function parseNumericOid(string: Ptr, result: Arr<Oid>, escontext: Node): boolean {
  if (string.$m.i8[string.$o] >= 48 /* '0' */ && string.$m.i8[string.$o] <= 57 /* '9' */ && strspn(string, $("0123456789")) === strlen(string)) {
    const oid_datum: Datum[] = [0];
    // We need not care here whether oidin() fails or not.
    DirectInputFunctionCallSafe(oidin, string, InvalidOid, -1, escontext, oid_datum);
    result[0] = DatumGetObjectId(oid_datum[0]);
    return true;
  }
  // Prevent uninitialized-variable warnings from stupider compilers.
  result[0] = InvalidOid;
  return false;
}

/** As above, but also accept "-" as meaning 0 (InvalidOid). */
export function parseDashOrOid(string: Ptr, result: Arr<Oid>, escontext: Node): boolean {
  // '-' ?
  if (strcmp(string, $("-")) === 0) {
    result[0] = InvalidOid;
    return true;
  }
  // Numeric OID?
  return parseNumericOid(string, result, escontext);
}

/**
 * Given a C string, parse it into a qualified function or operator name
 * followed by a parenthesized list of type names.  Reduce the
 * type names to an array of OIDs (returned into *nargs and *argtypes;
 * the argtypes array should be of size FUNC_MAX_ARGS).  The function or
 * operator name is returned to *names as a List of Strings.
 *
 * If allowNone is true, accept "NONE" and return it as InvalidOid (this is
 * for unary operators).
 *
 * Returns true on success, false on failure (the latter only possible
 * if escontext is an ErrorSaveContext node).
 */
export function parseNameAndArgTypes(string: Ptr, allowNone: boolean, names: Arr<List>, nargs: Arr<number>, argtypes: Arr<Oid>, escontext: Node): boolean {
  let rawname: Ptr = null;
  let ptr$: Mem = null, ptr = 0;
  let ptr2$: Mem = null, ptr2 = 0;
  let typename: Ptr = null;
  let in_quote: boolean = false;
  let had_comma: boolean = false;
  let paren_count: number = 0;
  const typeid = [0];
  const typmod = [0];
  // We need a modifiable copy of the input string.
  rawname = pstrdup(string);
  // Scan to find the expected left paren; mustn't be quoted
  in_quote = false;
  for (ptr$ = memOf(rawname), ptr = offOf(rawname); ptr$.i8[ptr]; ptrTo(ptr$, ptr++)) {
    if (ptr$.i8[ptr] === 34 /* '"' */) {
      in_quote = !in_quote;
    } else if (ptr$.i8[ptr] === 40 /* '(' */ && !in_quote) {
      break;
    }
  }
  if (ptr$.i8[ptr] === 0 /* \x0 */) {
    errsave(escontext, $c, 2047, 'parseNameAndArgTypes')?.(errcode(33685634), errmsg("expected a left parenthesis"));
    return false;
  }
  // Separate the name and parse it into a list
  ptr$.i8[ptr++] = 0 /* \x0 */;
  names[0] = stringToQualifiedNameList(rawname, escontext);
  if (names[0] === null) {
    return false;
  }
  // Check for the trailing right parenthesis and remove it
  ptr2$ = ptr$, ptr2 = ptr + strlen(ptrTo(ptr$, ptr));
  while (--ptr2 > ptr) {
    if (!scanner_isspace(ptr2$.i8[ptr2])) {
      break;
    }
  }
  if (ptr2$.i8[ptr2] !== 41 /* ')' */) {
    errsave(escontext, $c, 2065, 'parseNameAndArgTypes')?.(errcode(33685634), errmsg("expected a right parenthesis"));
    return false;
  }
  ptr2$.i8[ptr2] = 0 /* \x0 */;
  // Separate the remaining string into comma-separated type names
  nargs[0] = 0;
  had_comma = false;
  for (;;) {
    // allow leading whitespace
    while (scanner_isspace(ptr$.i8[ptr])) {
      ptr++;
    }
    if (ptr$.i8[ptr] === 0 /* \x0 */) {
      // End of string.  Okay unless we had a comma before.
      if (had_comma) {
        errsave(escontext, $c, 2084, 'parseNameAndArgTypes')?.(errcode(33685634), errmsg("expected a type name"));
        return false;
      }
      break;
    }
    typename = ptrTo(ptr$, ptr);
    // Find end of type name --- end of string or comma
    // ... but not a quoted or parenthesized comma
    in_quote = false;
    paren_count = 0;
    for (; ptr$.i8[ptr]; ptrTo(ptr$, ptr++)) {
      if (ptr$.i8[ptr] === 34 /* '"' */) {
        in_quote = !in_quote;
      } else if (ptr$.i8[ptr] === 44 /* ',' */ && !in_quote && paren_count === 0) {
        break;
      } else if (!in_quote) {
        switch (ptr$.i8[ptr]) {
          case 40 /* '(' */:
          case 91 /* '[' */:
            paren_count++;
            break;
          case 41 /* ')' */:
          case 93 /* ']' */:
            paren_count--;
            break;
        }
      }
    }
    if (in_quote || paren_count !== 0) {
      errsave(escontext, $c, 2116, 'parseNameAndArgTypes')?.(errcode(33685634), errmsg("improper type name"));
      return false;
    }
    ptr2$ = ptr$, ptr2 = ptr;
    if (ptr$.i8[ptr] === 44 /* ',' */) {
      had_comma = true;
      ptr$.i8[ptr++] = 0 /* \x0 */;
    } else {
      had_comma = false;
    }
    // Lop off trailing whitespace
    while (--ptr2 >= typename.$o) {
      if (!scanner_isspace(ptr2$.i8[ptr2])) {
        break;
      }
      ptr2$.i8[ptr2] = 0 /* \x0 */;
    }
    if (allowNone && pg_strcasecmp(typename, $("none")) === 0) {
      // Special case for NONE
      typeid[0] = InvalidOid;
      typmod[0] = -1;
    } else {
      // Use full parser to resolve the type name
      if (!parseTypeString(typename, typeid, typmod, escontext)) {
        return false;
      }
    }
    if (nargs[0] >= FUNC_MAX_ARGS) {
      errsave(escontext, $c, 2152, 'parseNameAndArgTypes')?.(errcode(50856197), errmsg("too many arguments"));
      return false;
    }
    argtypes[nargs[0]] = typeid[0];
    nargs[0]++;
  }
  pfree(rawname);
  return true;
}
