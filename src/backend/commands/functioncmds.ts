// functioncmds.c
//
//   Routines for CREATE and DROP FUNCTION commands and CREATE and DROP
//   CAST commands.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/functioncmds.c
//
// DESCRIPTION
//   These routines take the parse tree and pick out the
//   appropriate arguments/flags, and pass the results to the
//   corresponding "FooCreate" routines (in src/backend/catalog) that do
//   the actual catalog-munging.  These routines also verify permission
//   of the user to execute the command.
//
// NOTES
//   These things must be defined and committed in the following order:
//   "create function":
//       input/output, recv/send procedures
//   "create type":
//       type
//   "create operator":
//       operators
import { DatumGetHeapTupleHeader, heap_attisnull, heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { DecrTupleDescRefCount, TupleDescFinalize, TupleDescInitEntry } from '../access/common/tupdesc.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { aclcheck_error, aclcheck_error_type, object_aclcheck, object_ownercheck } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex } from '../catalog/catalog.ts';
import { add_exact_object_address, free_object_addresses, new_object_addresses, record_object_address_dependencies } from '../catalog/dependency.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { NameListToString, QualifiedNameGetCreationNamespace } from '../catalog/namespace.ts';
import { RunFunctionExecuteHook, RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { CastCreate } from '../catalog/pg_cast.ts';
import { changeDependencyFor, deleteDependencyRecordsFor, recordDependencyOn, recordDependencyOnCurrentExtension } from '../catalog/pg_depend.ts';
import { ProcedureCreate } from '../catalog/pg_proc.ts';
import { TypeShellMake } from '../catalog/pg_type.ts';
import { defGetNumeric, defGetQualifiedName, errorConflictingDefElem } from './define.ts';
import { extension_file_exists } from './extension.ts';
import { get_language_oid } from './proclang.ts';
import { ExecPrepareExpr } from '../executor/execExpr.ts';
import { ExecStoreHeapTuple, TTSOpsHeapTuple, begin_tup_output_tupdesc, end_tup_output } from '../executor/execTuples.ts';
import { CreateExecutorState, CreateExprContext, FreeExecutorState } from '../executor/execUtils.ts';
import { sql_fn_parser_setup } from '../executor/functions.ts';
import { lappend, lappend_oid, list_make1_impl } from '../nodes/list.ts';
import { exprType } from '../nodes/nodeFuncs.ts';
import { makeString } from '../nodes/value.ts';
import { contain_var_clause } from '../optimizer/util/var.ts';
import { transformStmt } from '../parser/analyze.ts';
import { IsBinaryCoercibleWithCast, coerce_to_specific_type } from '../parser/parse_coerce.ts';
import { assign_expr_collations } from '../parser/parse_collate.ts';
import { transformExpr } from '../parser/parse_expr.ts';
import { LookupFuncName, LookupFuncWithArgs, func_signature_string, funcname_signature_string } from '../parser/parse_func.ts';
import { free_parsestate, make_parsestate, parser_errposition } from '../parser/parse_node.ts';
import { LookupTypeName, TypeNameToString, typeTypeId, typenameTypeId } from '../parser/parse_type.ts';
import { GetCommandTagName } from '../tcop/cmdtag.ts';
import { EnsurePortalSnapshotExists } from '../tcop/pquery.ts';
import { CreateCommandTag } from '../tcop/utility.ts';
import { pgstat_drop_function, pgstat_end_function_usage, pgstat_init_function_usage } from '../utils/activity/pgstat_function.ts';
import { construct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { buildoidvector } from '../utils/adt/oid.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { get_base_element_type, get_element_type, get_func_name, get_func_rettype, get_language_name, get_namespace_name, get_typlenbyvalalign, get_typtype } from '../utils/cache/lsyscache.ts';
import { GetSysCacheOid, ReleaseSysCache, SearchSysCache1, SearchSysCache2, SearchSysCacheCopy, SearchSysCacheExists, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { lookup_rowtype_tupdesc } from '../utils/cache/typcache.ts';
import { errcode, errdetail, errhint, errmsg, errmsg_plural } from '../utils/error/elog.ts';
import { OidFunctionCall1Coll, fmgr_info, pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { build_function_result_tupdesc_t } from '../utils/fmgr/funcapi.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { GUCArrayAdd, GUCArrayDelete } from '../utils/misc/guc.ts';
import { ExtractSetVariableArgs } from '../utils/misc/guc_funcs.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot } from '../utils/time/snapmgr.ts';
import { HeapTupleData } from '../../include/access/htup.ts';
import { GETSTRUCT, HeapTupleHeaderGetDatumLength, HeapTupleHeaderGetTypMod, HeapTupleHeaderGetTypeId } from '../../include/access/htup_details.inline.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { AggregateRelationId } from '../../include/catalog/pg_aggregate_d.ts';
import { COERCION_CODE_ASSIGNMENT, COERCION_CODE_EXPLICIT, COERCION_CODE_IMPLICIT, COERCION_METHOD_BINARY, COERCION_METHOD_FUNCTION, COERCION_METHOD_INOUT } from '../../include/catalog/pg_cast_d.ts';
import { FormData_pg_language } from '../../include/catalog/pg_language.ts';
import { ClanguageId, INTERNALlanguageId, LanguageRelationId, SQLlanguageId } from '../../include/catalog/pg_language_d.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { FormData_pg_proc } from '../../include/catalog/pg_proc.ts';
import { Anum_pg_proc_proconfig, PROKIND_AGGREGATE, PROKIND_FUNCTION, PROKIND_PROCEDURE, PROKIND_WINDOW, PROPARALLEL_RESTRICTED, PROPARALLEL_SAFE, PROPARALLEL_UNSAFE, PROVOLATILE_IMMUTABLE, PROVOLATILE_STABLE, PROVOLATILE_VOLATILE, ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { FormData_pg_transform } from '../../include/catalog/pg_transform.ts';
import { Anum_pg_transform_oid, Anum_pg_transform_trffromsql, Anum_pg_transform_trflang, Anum_pg_transform_trftosql, Anum_pg_transform_trftype, TransformOidIndexId, TransformRelationId } from '../../include/catalog/pg_transform_d.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { ANYARRAYOID, ANYCOMPATIBLEARRAYOID, ANYOID, BOOLOID, CHAROID, INT4OID, INTERNALOID, OIDOID, RECORDOID, TEXTOID, TYPTYPE_COMPOSITE, TYPTYPE_DOMAIN, TYPTYPE_ENUM, TYPTYPE_MULTIRANGE, TYPTYPE_PSEUDO, TYPTYPE_RANGE, TypeRelationId, VOIDOID } from '../../include/catalog/pg_type_d.ts';
import { AGGFNOID, LANGNAME, PROCNAMEARGSNSP, PROCOID, TRFTYPELANG } from '../../include/catalog/syscache_ids.ts';
import { ExecEvalExprSwitchContext } from '../../include/executor/executor.inline.ts';
import { SQLFunctionParseInfo } from '../../include/executor/functions.ts';
import { FmgrInfo, FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import { CMD_UTILITY, T_CallContext, T_InlineCodeBlock, T_List } from '../../include/nodes/nodes.ts';
import { ACL_CREATE, ACL_EXECUTE, ACL_USAGE, CallContext, FUNC_PARAM_DEFAULT, FUNC_PARAM_IN, FUNC_PARAM_OUT, FUNC_PARAM_TABLE, FUNC_PARAM_VARIADIC, InlineCodeBlock, OBJECT_AGGREGATE, OBJECT_FUNCTION, OBJECT_LANGUAGE, OBJECT_PROCEDURE, OBJECT_SCHEMA, VAR_RESET_ALL } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth, list_nth_cell, list_nth_oid } from '../../include/nodes/pg_list.inline.ts';
import { COERCION_ASSIGNMENT, COERCION_EXPLICIT, COERCION_IMPLICIT } from '../../include/nodes/primnodes.ts';
import { EXPR_KIND_FUNCTION_DEFAULT } from '../../include/parser/parse_node.ts';
import { FUNC_MAX_ARGS } from '../../include/pg_config_manual.ts';
import { PgStat_FunctionCallUsage } from '../../include/pgstat.ts';
import { NullableDatum } from '../../include/postgres.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ItemPointerSetInvalid } from '../../include/storage/itemptr.inline.ts';
import { NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_NO_PRIV, ACLCHECK_OK } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { $, Arr, Datum, Ptr, assignAs, byteBox, fillAs, makeNode, newArray, numbers, padArray, toInt16, toInt8 } from '../../runtime/c.ts';
import { CStringGetDatum, CharGetDatum, DatumGetPointer, ObjectIdGetDatum, callInfo } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp, strlen } from '../../runtime/libc.ts';
import type { ObjectAddresses } from '../catalog/dependency.ts';
import type { HeapTupleHeaderData } from '../../include/access/htup_details.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { oidvector } from '../../include/c.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { TupOutputState } from '../../include/executor/executor.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, ExprState } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamListInfoData } from '../../include/nodes/params.ts';
import type { AlterFunctionStmt, CallStmt, CreateCastStmt, CreateFunctionStmt, CreateTransformStmt, DefElem, DoStmt, FunctionParameter, FunctionParameterMode, ObjectType, Query, TypeName, VariableSetStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { FuncExpr } from '../../include/nodes/primnodes.ts';
import type { Boolean, String } from '../../include/nodes/value.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { DestReceiver } from '../../include/tcop/dest.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'functioncmds.c';

/**
 *  Examine the RETURNS clause of the CREATE FUNCTION statement
 *  and return information about it as *prorettype_p and *returnsSet_p.
 *
 * This is more complex than the average typename lookup because we want to
 * allow a shell type to be used, or even created if the specified return type
 * doesn't exist yet.  (Without this, there's no way to define the I/O procs
 * for a new type.)  But SQL function creation won't cope, so error out if
 * the target language is SQL.  (We do this here, not in the SQL-function
 * validator, so as not to produce a NOTICE and then an ERROR for the same
 * condition.)
 */
export function compute_return_type(returnType: TypeName, languageOid: Oid, prorettype_p: Arr<Oid>, returnsSet_p: Arr<boolean>): void {
  let rettype: Oid = 0;
  let typtup: HeapTupleData = null;
  let aclresult: AclResult = 0;
  let attempt_shell_creation: boolean = false;
  // If this looks like it could be an input function, and the type doesn't
  // exist, we'll create it as a shell type.
  //
  // If the type name contains any modifiers like %TYPE, type[] array
  // syntax, or typmod decoration, it's not an input function, or at least
  // not one for which we'd want to automatically create a shell type.
  //
  // Only C-coded functions can be I/O functions.  We enforce this
  // restriction here mainly to prevent littering the catalogs with shell
  // types due to simple typos in user-defined function definitions.
  attempt_shell_creation = !returnType.pct_type && returnType.arrayBounds === null && returnType.typmods === null && (languageOid === INTERNALlanguageId || languageOid === ClanguageId);
  typtup = LookupTypeName(null, returnType, null, false);
  if (typtup) {
    // Found an existing type with the given name.  Check if it's a shell
    // type.
    if (!FormData_pg_type.of(GETSTRUCT(typtup)).typisdefined) {
      if (languageOid === SQLlanguageId) {
        throw ereport(21, $c, 124, 'compute_return_type')(errcode(50724996), errmsg("SQL function cannot return shell type %s", TypeNameToString(returnType)));
      } else {
        ereport(18, $c, 129, 'compute_return_type')?.(errcode(151027844), errmsg("return type %s is only a shell", TypeNameToString(returnType)));
      }
    }
    rettype = typeTypeId(typtup);
    ReleaseSysCache(typtup);
  } else if (!attempt_shell_creation) {
    // Type not found and we don't want to create a shell type
    throw ereport(21, $c, 140, 'compute_return_type')(errcode(67137668), errmsg("type \"%s\" does not exist", TypeNameToString(returnType)));
  } else {
    // Make a shell type
    let namespaceId: Oid = 0;
    const typname = [null] as Arr<Ptr>;
    ereport(18, $c, 152, 'compute_return_type')?.(errcode(67137668), errmsg("type \"%s\" is not yet defined", TypeNameToString(returnType)), errdetail("Creating a shell type definition."));
    namespaceId = QualifiedNameGetCreationNamespace(returnType.names, typname);
    aclresult = object_aclcheck(NamespaceRelationId, namespaceId, GetUserId(), 512n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(namespaceId));
    }
    let address = new ObjectAddress();
    assignAs(ObjectAddress, address, TypeShellMake(typname[0], namespaceId, GetUserId()));
    rettype = address.objectId;
    // Ensure the new shell type is visible to ProcedureCreate
    CommandCounterIncrement();
  }
  aclresult = object_aclcheck(TypeRelationId, rettype, GetUserId(), 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error_type(aclresult, rettype);
  }
  prorettype_p[0] = rettype;
  returnsSet_p[0] = returnType.setof;
}

/**
 * Interpret the function parameter list of a CREATE FUNCTION,
 * CREATE PROCEDURE, or CREATE AGGREGATE statement.
 *
 * Input parameters:
 * parameters: list of FunctionParameter structs
 * languageOid: OID of function language (InvalidOid if it's CREATE AGGREGATE)
 * objtype: identifies type of object being created
 *
 * Results are stored into output parameters.  parameterTypes must always
 * be created, but the other arrays/lists can be NULL pointers if not needed.
 * variadicArgType is set to the variadic array type if there's a VARIADIC
 * parameter (there can be only one); or to InvalidOid if not.
 * requiredResultType is set to InvalidOid if there are no OUT parameters,
 * else it is set to the OID of the implied result type.
 */
export function interpret_function_parameter_list(pstate: ParseState, parameters: List, languageOid: Oid, objtype: ObjectType, parameterTypes: Arr<oidvector>, parameterTypes_list: Arr<List>, allParameterTypes: Arr<ArrayType>, parameterModes: Arr<ArrayType>, parameterNames: Arr<ArrayType>, inParameterNames_list: Arr<List>, parameterDefaults: Arr<List>, variadicArgType: Arr<Oid>, requiredResultType: Arr<Oid>): void {
  const parameterCount: number = list_length(parameters);
  let inTypes: Arr<Oid> = null;
  let inCount: number = 0;
  let allTypes: Arr<Datum> = null;
  let paramModes: Arr<Datum> = null;
  let paramNames: Arr<Datum> = null;
  let outCount: number = 0;
  let varCount: number = 0;
  let have_names: boolean = false;
  let have_defaults: boolean = false;
  let x: ListCell = null;
  let i: number = 0;
  variadicArgType[0] = InvalidOid; // default result
  requiredResultType[0] = InvalidOid; // default result
  inTypes = numbers(Uint32Array, parameterCount);
  allTypes = newArray<Datum>(parameterCount, 0);
  paramModes = newArray<Datum>(parameterCount, 0);
  paramNames = newArray<Datum>(parameterCount, 0);
  parameterDefaults[0] = null;
  // Scan the list and extract data into work arrays
  i = 0;
  for (let x__state = { l: parameters, i: 0 } as ForEachState; x__state.l !== null && x__state.i < x__state.l.length ? (x = ListCell.at(x__state.l.elements, x__state.i), 1) : (x = null, 0); x__state.i++) {
    const fp: FunctionParameter = x.ptr_value;
    const t: TypeName = fp.argType;
    let fpmode: FunctionParameterMode = fp.mode;
    let isinput: boolean = false;
    let toid: Oid = 0;
    let typtup: HeapTupleData = null;
    let aclresult: AclResult = 0;
    // For our purposes here, a defaulted mode spec is identical to IN
    if (fpmode === FUNC_PARAM_DEFAULT) {
      fpmode = FUNC_PARAM_IN;
    }
    typtup = LookupTypeName(pstate, t, null, false);
    if (typtup) {
      if (!FormData_pg_type.of(GETSTRUCT(typtup)).typisdefined) {
        // As above, hard error if language is SQL
        if (languageOid === SQLlanguageId) {
          throw ereport(21, $c, 257, 'interpret_function_parameter_list')(errcode(50724996), errmsg("SQL function cannot accept shell type %s", TypeNameToString(t)), parser_errposition(pstate, t.location));
        // We don't allow creating aggregates on shell types either
        } else if (objtype === OBJECT_AGGREGATE) {
          throw ereport(21, $c, 264, 'interpret_function_parameter_list')(errcode(50724996), errmsg("aggregate cannot accept shell type %s", TypeNameToString(t)), parser_errposition(pstate, t.location));
        } else {
          ereport(18, $c, 270, 'interpret_function_parameter_list')?.(errcode(151027844), errmsg("argument type %s is only a shell", TypeNameToString(t)), parser_errposition(pstate, t.location));
        }
      }
      toid = typeTypeId(typtup);
      ReleaseSysCache(typtup);
    } else {
      throw ereport(21, $c, 281, 'interpret_function_parameter_list')(errcode(67137668), errmsg("type %s does not exist", TypeNameToString(t)), parser_errposition(pstate, t.location));
      toid = InvalidOid; // keep compiler quiet
    }
    aclresult = object_aclcheck(TypeRelationId, toid, GetUserId(), 256n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error_type(aclresult, toid);
    }
    if (t.setof) {
      if (objtype === OBJECT_AGGREGATE) {
        throw ereport(21, $c, 296, 'interpret_function_parameter_list')(errcode(50724996), errmsg("aggregates cannot accept set arguments"), parser_errposition(pstate, fp.location));
      } else if (objtype === OBJECT_PROCEDURE) {
        throw ereport(21, $c, 301, 'interpret_function_parameter_list')(errcode(50724996), errmsg("procedures cannot accept set arguments"), parser_errposition(pstate, fp.location));
      } else {
        throw ereport(21, $c, 306, 'interpret_function_parameter_list')(errcode(50724996), errmsg("functions cannot accept set arguments"), parser_errposition(pstate, fp.location));
      }
    }
    // handle input parameters
    if (fpmode !== FUNC_PARAM_OUT && fpmode !== FUNC_PARAM_TABLE) {
      // other input parameters can't follow a VARIADIC parameter
      if (varCount > 0) {
        throw ereport(21, $c, 317, 'interpret_function_parameter_list')(errcode(50724996), errmsg("VARIADIC parameter must be the last input parameter"), parser_errposition(pstate, fp.location));
      }
      inTypes[inCount++] = toid;
      isinput = true;
      if (parameterTypes_list) {
        parameterTypes_list[0] = lappend_oid(parameterTypes_list[0], toid);
      }
      if (inParameterNames_list) {
        inParameterNames_list[0] = lappend(inParameterNames_list[0], makeString(fp.name ? fp.name : pstrdup($(""))));
      }
    }
    // handle output parameters
    if (fpmode !== FUNC_PARAM_IN && fpmode !== FUNC_PARAM_VARIADIC) {
      if (objtype === OBJECT_PROCEDURE) {
        // We disallow OUT-after-VARIADIC only for procedures.  While
        // such a case causes no confusion in ordinary function calls,
        // it would cause confusion in a CALL statement.
        if (varCount > 0) {
          throw ereport(21, $c, 341, 'interpret_function_parameter_list')(errcode(50724996), errmsg("VARIADIC parameter must be the last parameter"), parser_errposition(pstate, fp.location));
        }
        // Procedures with output parameters always return RECORD
        requiredResultType[0] = RECORDOID;
      } else if (outCount === 0) {
        // save first output param's type
        requiredResultType[0] = toid;
      }
      outCount++;
    }
    if (fpmode === FUNC_PARAM_VARIADIC) {
      variadicArgType[0] = toid;
      varCount++;
      // validate variadic parameter type
      switch (toid) {
        case ANYARRAYOID:
        case ANYCOMPATIBLEARRAYOID:
        case ANYOID:
          // okay
          break;
        default:
          if (get_element_type(toid) === 0) {
            throw ereport(21, $c, 367, 'interpret_function_parameter_list')(errcode(50724996), errmsg("VARIADIC parameter must be an array"), parser_errposition(pstate, fp.location));
          }
          break;
      }
    }
    allTypes[i] = ObjectIdGetDatum(toid);
    paramModes[i] = CharGetDatum(toInt8(fpmode));
    if (fp.name !== null && fp.name.$i8(0) !== 0) {
      let px: ListCell = null;
      // As of Postgres 9.0 we disallow using the same name for two
      // input or two output function parameters.  Depending on the
      // function's language, conflicting input and output names might
      // be bad too, but we leave it to the PL to complain if so.
      for (let px__state = { l: parameters, i: 0 } as ForEachState; px__state.l !== null && px__state.i < px__state.l.length ? (px = ListCell.at(px__state.l.elements, px__state.i), 1) : (px = null, 0); px__state.i++) {
        const prevfp: FunctionParameter = px.ptr_value;
        let prevfpmode: FunctionParameterMode = 0;
        if (prevfp === fp) {
          break;
        }
        // as above, default mode is IN
        prevfpmode = prevfp.mode;
        if (prevfpmode === FUNC_PARAM_DEFAULT) {
          prevfpmode = FUNC_PARAM_IN;
        }
        // pure in doesn't conflict with pure out
        if ((fpmode === FUNC_PARAM_IN || fpmode === FUNC_PARAM_VARIADIC) && (prevfpmode === FUNC_PARAM_OUT || prevfpmode === FUNC_PARAM_TABLE)) {
          continue;
        }
        if ((prevfpmode === FUNC_PARAM_IN || prevfpmode === FUNC_PARAM_VARIADIC) && (fpmode === FUNC_PARAM_OUT || fpmode === FUNC_PARAM_TABLE)) {
          continue;
        }
        if (prevfp.name !== null && prevfp.name.$i8(0) !== 0 && strcmp(prevfp.name, fp.name) === 0) {
          throw ereport(21, $c, 413, 'interpret_function_parameter_list')(errcode(50724996), errmsg("parameter name \"%s\" used more than once", fp.name), parser_errposition(pstate, fp.location));
        }
      }
      paramNames[i] = cstring_to_text(fp.name) ?? 0;
      have_names = true;
    }
    if (fp.defexpr) {
      let def: Node = null;
      if (!isinput) {
        throw ereport(21, $c, 429, 'interpret_function_parameter_list')(errcode(50724996), errmsg("only input parameters can have default values"), parser_errposition(pstate, fp.location));
      }
      def = transformExpr(pstate, fp.defexpr, EXPR_KIND_FUNCTION_DEFAULT);
      def = coerce_to_specific_type(pstate, def, toid, $("DEFAULT"));
      assign_expr_collations(pstate, def);
      // Make sure no variables are referred to (this is probably dead
      // code now that add_missing_from is history).
      if (pstate.p_rtable !== null || contain_var_clause(def)) {
        throw ereport(21, $c, 445, 'interpret_function_parameter_list')(errcode(393348), errmsg("cannot use table references in parameter default value"), parser_errposition(pstate, fp.location));
      }
      // transformExpr() should have already rejected subqueries,
      // aggregates, and window functions, based on the EXPR_KIND_ for a
      // default expression.
      //
      // It can't return a set either --- but coerce_to_specific_type
      // already checked that for us.
      //
      // Note: the point of these restrictions is to ensure that an
      // expression that, on its face, hasn't got subplans, aggregates,
      // etc cannot suddenly have them after function default arguments
      // are inserted.
      parameterDefaults[0] = lappend(parameterDefaults[0], def);
      have_defaults = true;
    } else {
      if (isinput && have_defaults) {
        throw ereport(21, $c, 470, 'interpret_function_parameter_list')(errcode(50724996), errmsg("input parameters after one with a default value must also have defaults"), parser_errposition(pstate, fp.location));
      }
      // For procedures, we also can't allow OUT parameters after one
      // with a default, because the same sort of confusion arises in a
      // CALL statement.
      if (objtype === OBJECT_PROCEDURE && have_defaults) {
        throw ereport(21, $c, 481, 'interpret_function_parameter_list')(errcode(50724996), errmsg("procedure OUT parameters cannot appear after one with a default value"), parser_errposition(pstate, fp.location));
      }
    }
    i++;
  }
  // Now construct the proper outputs as needed
  parameterTypes[0] = buildoidvector(inTypes, inCount);
  if (outCount > 0 || varCount > 0) {
    allParameterTypes[0] = construct_array_builtin(allTypes, parameterCount, OIDOID);
    parameterModes[0] = construct_array_builtin(paramModes, parameterCount, CHAROID);
    if (outCount > 1) {
      requiredResultType[0] = RECORDOID;
    }
    // otherwise we set requiredResultType correctly above
  } else {
    allParameterTypes[0] = null;
    parameterModes[0] = null;
  }
  if (have_names) {
    for (i = 0; i < parameterCount; i++) {
      if (paramNames[i] === 0) {
        paramNames[i] = cstring_to_text($("")) ?? 0;
      }
    }
    parameterNames[0] = construct_array_builtin(paramNames, parameterCount, TEXTOID);
  } else {
    parameterNames[0] = null;
  }
}

/**
 * Recognize one of the options that can be passed to both CREATE
 * FUNCTION and ALTER FUNCTION and return it via one of the out
 * parameters. Returns true if the passed option was recognized. If
 * the out parameter we were going to assign to points to non-NULL,
 * raise a duplicate-clause error.  (We don't try to detect duplicate
 * SET parameters though --- if you're redundant, the last one wins.)
 */
export function compute_common_attribute(pstate: ParseState, is_procedure: boolean, defel: DefElem, volatility_item: Arr<DefElem>, strict_item: Arr<DefElem>, security_item: Arr<DefElem>, leakproof_item: Arr<DefElem>, set_items: Arr<List>, cost_item: Arr<DefElem>, rows_item: Arr<DefElem>, support_item: Arr<DefElem>, parallel_item: Arr<DefElem>): boolean {
  procedure_error: {
    if (strcmp(defel.defname, $("volatility")) === 0) {
      if (is_procedure) {
        break procedure_error;
      }
      if (volatility_item[0]) {
        errorConflictingDefElem(defel, pstate);
      }
      volatility_item[0] = defel;
    } else if (strcmp(defel.defname, $("strict")) === 0) {
      if (is_procedure) {
        break procedure_error;
      }
      if (strict_item[0]) {
        errorConflictingDefElem(defel, pstate);
      }
      strict_item[0] = defel;
    } else if (strcmp(defel.defname, $("security")) === 0) {
      if (security_item[0]) {
        errorConflictingDefElem(defel, pstate);
      }
      security_item[0] = defel;
    } else if (strcmp(defel.defname, $("leakproof")) === 0) {
      if (is_procedure) {
        break procedure_error;
      }
      if (leakproof_item[0]) {
        errorConflictingDefElem(defel, pstate);
      }
      leakproof_item[0] = defel;
    } else if (strcmp(defel.defname, $("set")) === 0) {
      set_items[0] = lappend(set_items[0], defel.arg);
    } else if (strcmp(defel.defname, $("cost")) === 0) {
      if (is_procedure) {
        break procedure_error;
      }
      if (cost_item[0]) {
        errorConflictingDefElem(defel, pstate);
      }
      cost_item[0] = defel;
    } else if (strcmp(defel.defname, $("rows")) === 0) {
      if (is_procedure) {
        break procedure_error;
      }
      if (rows_item[0]) {
        errorConflictingDefElem(defel, pstate);
      }
      rows_item[0] = defel;
    } else if (strcmp(defel.defname, $("support")) === 0) {
      if (is_procedure) {
        break procedure_error;
      }
      if (support_item[0]) {
        errorConflictingDefElem(defel, pstate);
      }
      support_item[0] = defel;
    } else if (strcmp(defel.defname, $("parallel")) === 0) {
      if (is_procedure) {
        break procedure_error;
      }
      if (parallel_item[0]) {
        errorConflictingDefElem(defel, pstate);
      }
      parallel_item[0] = defel;
    } else {
      return false;
    }
    // Recognized an option
    return true;
  }
  throw ereport(21, $c, 624, 'compute_common_attribute')(errcode(50724996), errmsg("invalid attribute in procedure definition"), parser_errposition(pstate, defel.location));
  return false;
}

export function interpret_func_volatility(defel: DefElem): number {
  const str: Ptr = (defel.arg as any as String).sval;
  if (strcmp(str, $("immutable")) === 0) {
    return PROVOLATILE_IMMUTABLE;
  } else if (strcmp(str, $("stable")) === 0) {
    return PROVOLATILE_STABLE;
  } else if (strcmp(str, $("volatile")) === 0) {
    return PROVOLATILE_VOLATILE;
  } else {
    throw elog(21, $c, 644, 'interpret_func_volatility')("invalid volatility \"%s\"", str);
    return 0; // keep compiler quiet
  }
}

export function interpret_func_parallel(defel: DefElem): number {
  const str: Ptr = (defel.arg as any as String).sval;
  if (strcmp(str, $("safe")) === 0) {
    return PROPARALLEL_SAFE;
  } else if (strcmp(str, $("unsafe")) === 0) {
    return PROPARALLEL_UNSAFE;
  } else if (strcmp(str, $("restricted")) === 0) {
    return PROPARALLEL_RESTRICTED;
  } else {
    throw ereport(21, $c, 662, 'interpret_func_parallel')(errcode(16801924), errmsg("parameter \"parallel\" must be SAFE, RESTRICTED, or UNSAFE"));
    return PROPARALLEL_UNSAFE; // keep compiler quiet
  }
}

/**
 * Update a proconfig value according to a list of VariableSetStmt items.
 *
 * The input and result may be NULL to signify a null entry.
 */
export function update_proconfig_value(a: ArrayType, set_items: List): ArrayType {
  let l: ListCell = null;
  for (let l__state = { l: set_items, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const sstmt: VariableSetStmt = l.ptr_value;
    if (sstmt.kind === VAR_RESET_ALL) {
      a = null;
    } else {
      const valuestr: Ptr = ExtractSetVariableArgs(sstmt);
      if (valuestr) {
        a = GUCArrayAdd(a, sstmt.name, valuestr);
      } else {
        // RESET
        a = GUCArrayDelete(a, sstmt.name);
      }
    }
  }
  return a;
}

export function interpret_func_support(defel: DefElem): Oid {
  const procName: List = defGetQualifiedName(defel);
  let procOid: Oid = 0;
  const argList = new Uint32Array(1);
  // Support functions always take one INTERNAL argument and return
  // INTERNAL.
  argList[0] = INTERNALOID;
  procOid = LookupFuncName(procName, 1, argList, true);
  if (procOid === 0) {
    throw ereport(21, $c, 714, 'interpret_func_support')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(procName, 1, null, argList)));
  }
  if (get_func_rettype(procOid) !== INTERNALOID) {
    throw ereport(21, $c, 720, 'interpret_func_support')(errcode(117833860), errmsg("support function %s must return type %s", NameListToString(procName), "internal"));
  }
  // Someday we might want an ACL check here; but for now, we insist that
  // you be superuser to specify a support function, so privilege on the
  // support function is moot.
  if (!superuser()) {
    throw ereport(21, $c, 731, 'interpret_func_support')(errcode(16797828), errmsg("must be superuser to specify a support function"));
  }
  return procOid;
}

/**
 * Dissect the list of options assembled in gram.y into function
 * attributes.
 */
export function compute_function_attributes(pstate: ParseState, is_procedure: boolean, options: List, as: Arr<List>, language: Arr<Ptr>, transform: Arr<Node>, windowfunc_p: Arr<boolean>, volatility_p: Ptr, strict_p: Arr<boolean>, security_definer: Arr<boolean>, leakproof_p: Arr<boolean>, proconfig: Arr<ArrayType>, procost: Arr<number>, prorows: Arr<number>, prosupport: Arr<Oid>, parallel_p: Ptr): void {
  let option: ListCell = null;
  let as_item: DefElem = null;
  let language_item: DefElem = null;
  let transform_item: DefElem = null;
  let windowfunc_item: DefElem = null;
  const volatility_item = [null] as Arr<DefElem>;
  const strict_item = [null] as Arr<DefElem>;
  const security_item = [null] as Arr<DefElem>;
  const leakproof_item = [null] as Arr<DefElem>;
  const set_items = [null] as Arr<List>;
  const cost_item = [null] as Arr<DefElem>;
  const rows_item = [null] as Arr<DefElem>;
  const support_item = [null] as Arr<DefElem>;
  const parallel_item = [null] as Arr<DefElem>;
  for (let option__state = { l: options, i: 0 } as ForEachState; option__state.l !== null && option__state.i < option__state.l.length ? (option = ListCell.at(option__state.l.elements, option__state.i), 1) : (option = null, 0); option__state.i++) {
    const defel: DefElem = option.ptr_value;
    if (strcmp(defel.defname, $("as")) === 0) {
      if (as_item) {
        errorConflictingDefElem(defel, pstate);
      }
      as_item = defel;
    } else if (strcmp(defel.defname, $("language")) === 0) {
      if (language_item) {
        errorConflictingDefElem(defel, pstate);
      }
      language_item = defel;
    } else if (strcmp(defel.defname, $("transform")) === 0) {
      if (transform_item) {
        errorConflictingDefElem(defel, pstate);
      }
      transform_item = defel;
    } else if (strcmp(defel.defname, $("window")) === 0) {
      if (windowfunc_item) {
        errorConflictingDefElem(defel, pstate);
      }
      if (is_procedure) {
        throw ereport(21, $c, 803, 'compute_function_attributes')(errcode(50724996), errmsg("invalid attribute in procedure definition"), parser_errposition(pstate, defel.location));
      }
      windowfunc_item = defel;
    } else if (compute_common_attribute(pstate, is_procedure, defel, volatility_item, strict_item, security_item, leakproof_item, set_items, cost_item, rows_item, support_item, parallel_item)) {
      // recognized common option
      continue;
    } else {
      throw elog(21, $c, 826, 'compute_function_attributes')("option \"%s\" not recognized", defel.defname);
    }
  }
  if (as_item) {
    as[0] = as_item.arg as any as List;
  }
  if (language_item) {
    language[0] = (language_item.arg as any as String).sval;
  }
  if (transform_item) {
    transform[0] = transform_item.arg;
  }
  if (windowfunc_item) {
    windowfunc_p[0] = (windowfunc_item.arg as any as Boolean).boolval;
  }
  if (volatility_item[0]) {
    volatility_p.$m.i8[volatility_p.$o] = interpret_func_volatility(volatility_item[0]);
  }
  if (strict_item[0]) {
    strict_p[0] = (strict_item[0].arg as any as Boolean).boolval;
  }
  if (security_item[0]) {
    security_definer[0] = (security_item[0].arg as any as Boolean).boolval;
  }
  if (leakproof_item[0]) {
    leakproof_p[0] = (leakproof_item[0].arg as any as Boolean).boolval;
  }
  if (set_items[0]) {
    proconfig[0] = update_proconfig_value(null, set_items[0]);
  }
  if (cost_item[0]) {
    procost[0] = Math.fround(defGetNumeric(cost_item[0]));
    if (procost[0] <= Math.fround(0)) {
      throw ereport(21, $c, 852, 'compute_function_attributes')(errcode(50856066), errmsg("COST must be positive"));
    }
  }
  if (rows_item[0]) {
    prorows[0] = Math.fround(defGetNumeric(rows_item[0]));
    if (prorows[0] <= Math.fround(0)) {
      throw ereport(21, $c, 860, 'compute_function_attributes')(errcode(50856066), errmsg("ROWS must be positive"));
    }
  }
  if (support_item[0]) {
    prosupport[0] = interpret_func_support(support_item[0]);
  }
  if (parallel_item[0]) {
    parallel_p.$m.i8[parallel_p.$o] = interpret_func_parallel(parallel_item[0]);
  }
}

/**
 * For a dynamically linked C language object, the form of the clause is
 *
 *    AS <object file name> [, <link symbol name> ]
 *
 * In all other cases
 *
 *    AS <object reference, or sql code>
 */
export function interpret_AS_clause(languageOid: Oid, languageName: Ptr, funcname: Ptr, as: List, sql_body_in: Node, parameterTypes: List, inParameterNames: List, prosrc_str_p: Arr<Ptr>, probin_str_p: Arr<Ptr>, sql_body_out: Arr<Node>, queryString: Ptr): void {
  if (sql_body_in === null && as === null) {
    throw ereport(21, $c, 889, 'interpret_AS_clause')(errcode(50724996), errmsg("no function body specified"));
  }
  if (sql_body_in !== null && as !== null) {
    throw ereport(21, $c, 894, 'interpret_AS_clause')(errcode(50724996), errmsg("duplicate function body specified"));
  }
  if (sql_body_in !== null && languageOid !== SQLlanguageId) {
    throw ereport(21, $c, 899, 'interpret_AS_clause')(errcode(50724996), errmsg("inline SQL function body only valid for language SQL"));
  }
  sql_body_out[0] = null;
  if (languageOid === ClanguageId) {
    // For "C" language, store the file name in probin and, when given,
    // the link symbol name in prosrc.  If link symbol is omitted,
    // substitute procedure name.  We also allow link symbol to be
    // specified as "-", since that was the habit in PG versions before
    // 8.4, and there might be dump files out there that don't translate
    // that back to "omitted".
    probin_str_p[0] = list_nth_cell(as, 0).ptr_value.sval;
    if (list_length(as) === 1) {
      prosrc_str_p[0] = funcname;
    } else {
      prosrc_str_p[0] = list_nth_cell(as, 1).ptr_value.sval;
      if (strcmp(prosrc_str_p[0], $("-")) === 0) {
        prosrc_str_p[0] = funcname;
      }
    }
  } else if (sql_body_in) {
    let pinfo: SQLFunctionParseInfo = null;
    pinfo = new SQLFunctionParseInfo();
    pinfo.fname = funcname;
    pinfo.nargs = list_length(parameterTypes);
    pinfo.argtypes = numbers(Uint32Array, pinfo.nargs);
    pinfo.argnames = newArray(pinfo.nargs, null);
    for (let i: number = 0; i < pinfo.nargs; i++) {
      const s: Ptr = list_nth(inParameterNames, i).sval;
      pinfo.argtypes[i] = list_nth_oid(parameterTypes, i);
      if (pinfo.argtypes[i] === 2283 || pinfo.argtypes[i] === 2277 || pinfo.argtypes[i] === 2776 || pinfo.argtypes[i] === 3500 || pinfo.argtypes[i] === 3831 || pinfo.argtypes[i] === 4537 || (pinfo.argtypes[i] === 5077 || pinfo.argtypes[i] === 5078 || pinfo.argtypes[i] === 5079 || pinfo.argtypes[i] === 5080 || pinfo.argtypes[i] === 4538)) {
        throw ereport(21, $c, 942, 'interpret_AS_clause')(errcode(50724996), errmsg("SQL function with unquoted function body cannot have polymorphic arguments"));
      }
      if (s.$m.i8[s.$o] !== 0 /* \x0 */) {
        pinfo.argnames[i] = s;
      } else {
        pinfo.argnames[i] = null;
      }
    }
    if (sql_body_in.type === T_List) {
      const stmts: List = list_nth_cell(sql_body_in as any as List, 0).ptr_value;
      let lc: ListCell = null;
      let transformed_stmts: List = null;
      for (let lc__state = { l: stmts, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const stmt: Node = lc.ptr_value;
        let q: Query = null;
        const pstate: ParseState = make_parsestate(null);
        pstate.p_sourcetext = queryString;
        sql_fn_parser_setup(pstate, pinfo);
        q = transformStmt(pstate, stmt);
        if (q.commandType === CMD_UTILITY) {
          throw ereport(21, $c, 968, 'interpret_AS_clause')(errcode(1088), errmsg("%s is not yet supported in unquoted SQL function body", GetCommandTagName(CreateCommandTag(q.utilityStmt))));
        }
        transformed_stmts = lappend(transformed_stmts, q);
        free_parsestate(pstate);
      }
      sql_body_out[0] = list_make1_impl(T_List, list_make_ptr_cell(transformed_stmts)) as any as Node;
    } else {
      let q: Query = null;
      const pstate: ParseState = make_parsestate(null);
      pstate.p_sourcetext = queryString;
      sql_fn_parser_setup(pstate, pinfo);
      q = transformStmt(pstate, sql_body_in);
      if (q.commandType === CMD_UTILITY) {
        throw ereport(21, $c, 987, 'interpret_AS_clause')(errcode(1088), errmsg("%s is not yet supported in unquoted SQL function body", GetCommandTagName(CreateCommandTag(q.utilityStmt))));
      }
      free_parsestate(pstate);
      sql_body_out[0] = q as any as Node;
    }
    // We must put something in prosrc.  For the moment, just record an
    // empty string.  It might be useful to store the original text of the
    // CREATE FUNCTION statement --- but to make actual use of that in
    // error reports, we'd also have to adjust readfuncs.c to not throw
    // away node location fields when reading prosqlbody.
    prosrc_str_p[0] = pstrdup($(""));
    // But we definitely don't need probin.
    probin_str_p[0] = null;
  } else {
    // Everything else wants the given string in prosrc.
    prosrc_str_p[0] = list_nth_cell(as, 0).ptr_value.sval;
    probin_str_p[0] = null;
    if (list_length(as) !== 1) {
      throw ereport(21, $c, 1015, 'interpret_AS_clause')(errcode(50724996), errmsg("only one AS item needed for language \"%s\"", languageName));
    }
    if (languageOid === INTERNALlanguageId) {
      // In PostgreSQL versions before 6.5, the SQL name of the created
      // function could not be different from the internal name, and
      // "prosrc" wasn't used.  So there is code out there that does
      // CREATE FUNCTION xyz AS '' LANGUAGE internal. To preserve some
      // modicum of backwards compatibility, accept an empty "prosrc"
      // value as meaning the supplied SQL function name.
      if (strlen(prosrc_str_p[0]) === 0) {
        prosrc_str_p[0] = funcname;
      }
    }
  }
}

/**
 * CreateFunction
 *  Execute a CREATE FUNCTION (or CREATE PROCEDURE) utility statement.
 */
export function CreateFunction(pstate: ParseState, stmt: CreateFunctionStmt): ObjectAddress {
  const probin_str = [null] as Arr<Ptr>;
  const prosrc_str = [null] as Arr<Ptr>;
  const prosqlbody = [null] as Arr<Node>;
  const prorettype = [0];
  const returnsSet = [false];
  const language = [null] as Arr<Ptr>;
  let languageOid: Oid = 0;
  let languageValidator: Oid = 0;
  const transformDefElem = [null] as Arr<Node>;
  const funcname = [null] as Arr<Ptr>;
  let namespaceId: Oid = 0;
  let aclresult: AclResult = 0;
  const parameterTypes = [null] as Arr<oidvector>;
  const parameterTypes_list = [null] as Arr<List>;
  const allParameterTypes = [null] as Arr<ArrayType>;
  const parameterModes = [null] as Arr<ArrayType>;
  const parameterNames = [null] as Arr<ArrayType>;
  const inParameterNames_list = [null] as Arr<List>;
  const parameterDefaults = [null] as Arr<List>;
  const variadicArgType = [0];
  let trftypes_list: List = null;
  let trfoids_list: List = null;
  let trftypes: ArrayType = null;
  const requiredResultType = [0];
  const isWindowFunc = [false];
  const isStrict = [false];
  const security = [false];
  const isLeakProof = [false];
  const volatility = byteBox(0);
  const proconfig = [null] as Arr<ArrayType>;
  const procost = [0];
  const prorows = [0];
  const prosupport = [0];
  let languageTuple: HeapTupleData = null;
  let languageStruct: FormData_pg_language = null;
  const as_clause = [null] as Arr<List>;
  const parallel = byteBox(0);
  // Convert list of names to a name and namespace
  namespaceId = QualifiedNameGetCreationNamespace(stmt.funcname, funcname);
  // Check we have creation rights in target namespace
  aclresult = object_aclcheck(NamespaceRelationId, namespaceId, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(namespaceId));
  }
  // Set default attributes
  as_clause[0] = null;
  language[0] = null;
  isWindowFunc[0] = false;
  isStrict[0] = false;
  security[0] = false;
  isLeakProof[0] = false;
  volatility.$m.i8[volatility.$o] = PROVOLATILE_VOLATILE;
  proconfig[0] = null;
  procost[0] = Math.fround(-1); // indicates not set
  prorows[0] = Math.fround(-1); // indicates not set
  prosupport[0] = InvalidOid;
  parallel.$m.i8[parallel.$o] = PROPARALLEL_UNSAFE;
  // Extract non-default attributes from stmt->options list
  compute_function_attributes(pstate, stmt.is_procedure, stmt.options, as_clause, language, transformDefElem, isWindowFunc, volatility, isStrict, security, isLeakProof, proconfig, procost, prorows, prosupport, parallel);
  if (language[0] === null) {
    if (stmt.sql_body) {
      language[0] = $("sql");
    } else {
      throw ereport(21, $c, 1121, 'CreateFunction')(errcode(50724996), errmsg("no language specified"));
    }
  }
  // Look up the language and validate permissions
  languageTuple = SearchSysCache1(LANGNAME, language[0] ?? 0);
  if (languageTuple === null) {
    throw ereport(21, $c, 1129, 'CreateFunction')(errcode(67137668), errmsg("language \"%s\" does not exist", language[0]), extension_file_exists(language[0]) ? errhint("Use CREATE EXTENSION to load the language into the database.") : 0);
  }
  languageStruct = FormData_pg_language.of(GETSTRUCT(languageTuple));
  languageOid = languageStruct.oid;
  if (languageStruct.lanpltrusted) {
    // if trusted language, need USAGE privilege
    aclresult = object_aclcheck(LanguageRelationId, languageOid, GetUserId(), 256n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_LANGUAGE, languageStruct.lanname.data);
    }
  } else {
    // if untrusted language, must be superuser
    if (!superuser()) {
      aclcheck_error(ACLCHECK_NO_PRIV, OBJECT_LANGUAGE, languageStruct.lanname.data);
    }
  }
  languageValidator = languageStruct.lanvalidator;
  ReleaseSysCache(languageTuple);
  // Only superuser is allowed to create leakproof functions because
  // leakproof functions can see tuples which have not yet been filtered out
  // by security barrier views or row-level security policies.
  if (isLeakProof[0] && !superuser()) {
    throw ereport(21, $c, 1164, 'CreateFunction')(errcode(16797828), errmsg("only superuser can define a leakproof function"));
  }
  if (transformDefElem[0]) {
    let lc: ListCell = null;
    for (let lc__state = { l: transformDefElem[0] as any as List, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      let typeid: Oid = typenameTypeId(null, lc.ptr_value);
      const elt: Oid = get_base_element_type(typeid);
      let transformid: Oid = 0;
      typeid = elt ? elt : typeid;
      transformid = get_transform_oid(typeid, languageOid, false);
      trftypes_list = lappend_oid(trftypes_list, typeid);
      trfoids_list = lappend_oid(trfoids_list, transformid);
    }
  }
  // Convert remaining parameters of CREATE to form wanted by
  // ProcedureCreate.
  interpret_function_parameter_list(pstate, stmt.parameters, languageOid, (stmt.is_procedure ? OBJECT_PROCEDURE : OBJECT_FUNCTION) >>> 0, parameterTypes, parameterTypes_list, allParameterTypes, parameterModes, parameterNames, inParameterNames_list, parameterDefaults, variadicArgType, requiredResultType);
  if (stmt.is_procedure) {
    prorettype[0] = requiredResultType[0] ? requiredResultType[0] : VOIDOID;
    returnsSet[0] = false;
  } else if (stmt.returnType) {
    // explicit RETURNS clause
    compute_return_type(stmt.returnType, languageOid, prorettype, returnsSet);
    if (requiredResultType[0] !== 0 && prorettype[0] !== requiredResultType[0]) {
      throw ereport(21, $c, 1216, 'CreateFunction')(errcode(50724996), errmsg("function result type must be %s because of OUT parameters", format_type_be(requiredResultType[0])));
    }
  } else if (requiredResultType[0] !== 0) {
    // default RETURNS clause from OUT parameters
    prorettype[0] = requiredResultType[0];
    returnsSet[0] = false;
  } else {
    throw ereport(21, $c, 1229, 'CreateFunction')(errcode(50724996), errmsg("function result type must be specified"));
    // Alternative possibility: default to RETURNS VOID
    prorettype[0] = VOIDOID;
    returnsSet[0] = false;
  }
  if (trftypes_list !== null) {
    let lc: ListCell = null;
    let arr: Arr<Datum> = null;
    let i: number = 0;
    arr = newArray<Datum>(list_length(trftypes_list), 0);
    i = 0;
    for (let lc__state = { l: trftypes_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      arr[i++] = ObjectIdGetDatum(lc.oid_value);
    }
    trftypes = construct_array_builtin(arr, list_length(trftypes_list), OIDOID);
  } else {
    // store SQL NULL instead of empty array
    trftypes = null;
  }
  interpret_AS_clause(languageOid, language[0], funcname[0], as_clause[0], stmt.sql_body, parameterTypes_list[0], inParameterNames_list[0], prosrc_str, probin_str, prosqlbody, pstate.p_sourcetext);
  // Set default values for COST and ROWS depending on other parameters;
  // reject ROWS if it's not returnsSet.  NB: pg_dump knows these default
  // values, keep it in sync if you change them.
  if (procost[0] < Math.fround(0)) {
    // SQL and PL-language functions are assumed more expensive
    if (languageOid === INTERNALlanguageId || languageOid === ClanguageId) {
      procost[0] = Math.fround(1);
    } else {
      procost[0] = Math.fround(100);
    }
  }
  if (prorows[0] < Math.fround(0)) {
    if (returnsSet[0]) {
      prorows[0] = Math.fround(1000);
    } else {
      prorows[0] = Math.fround(0); // dummy value if not returnsSet
    }
  } else if (!returnsSet[0]) {
    throw ereport(21, $c, 1282, 'CreateFunction')(errcode(50856066), errmsg("ROWS is not applicable when function does not return a set"));
  }
  // And now that we have all the parameters, and know we're permitted to do
  // so, go ahead and create the function.
  return ProcedureCreate(funcname[0], namespaceId, stmt.replace, returnsSet[0], prorettype[0], GetUserId(), languageOid, languageValidator, prosrc_str[0], probin_str[0], prosqlbody[0], toInt8(stmt.is_procedure ? PROKIND_PROCEDURE : isWindowFunc[0] ? PROKIND_WINDOW : PROKIND_FUNCTION), security[0], isLeakProof[0], isStrict[0], volatility.$m.i8[volatility.$o], parallel.$m.i8[parallel.$o], parameterTypes[0], allParameterTypes[0] ?? 0, parameterModes[0] ?? 0, parameterNames[0] ?? 0, parameterDefaults[0], trftypes ?? 0, trfoids_list, proconfig[0] ?? 0, prosupport[0], procost[0], prorows[0]);
  // converted to text later
  // converted to text later
}

/**
 * Guts of function deletion.
 *
 * Note: this is also used for aggregate deletion, since the OIDs of
 * both functions and aggregates point to pg_proc.
 */
export function RemoveFunctionById(funcOid: Oid): void {
  let relation: RelationData = null;
  let tup: HeapTupleData = null;
  let prokind: number = 0;
  // Delete the pg_proc tuple.
  relation = table_open(ProcedureRelationId, RowExclusiveLock);
  tup = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcOid));
  if (tup === null) { // should not happen
    throw elog(21, $c, 1340, 'RemoveFunctionById')("cache lookup failed for function %u", funcOid);
  }
  prokind = FormData_pg_proc.of(GETSTRUCT(tup)).prokind;
  CatalogTupleDelete(relation, tup.t_self);
  ReleaseSysCache(tup);
  table_close(relation, RowExclusiveLock);
  pgstat_drop_function(funcOid);
  // If there's a pg_aggregate tuple, delete that too.
  if (prokind === PROKIND_AGGREGATE) {
    relation = table_open(AggregateRelationId, RowExclusiveLock);
    tup = SearchSysCache1(AGGFNOID, ObjectIdGetDatum(funcOid));
    if (tup === null) { // should not happen
      throw elog(21, $c, 1361, 'RemoveFunctionById')("cache lookup failed for pg_aggregate tuple for function %u", funcOid);
    }
    CatalogTupleDelete(relation, tup.t_self);
    ReleaseSysCache(tup);
    table_close(relation, RowExclusiveLock);
  }
}

/**
 * Implements the ALTER FUNCTION utility command (except for the
 * RENAME and OWNER clauses, which are handled as part of the generic
 * ALTER framework).
 */
export function AlterFunction(pstate: ParseState, stmt: AlterFunctionStmt): ObjectAddress {
  let tup: HeapTupleData = null;
  let funcOid: Oid = 0;
  let procForm: FormData_pg_proc = null;
  let is_procedure: boolean = false;
  let rel: RelationData = null;
  let l: ListCell = null;
  const volatility_item = [null] as Arr<DefElem>;
  const strict_item = [null] as Arr<DefElem>;
  const security_def_item = [null] as Arr<DefElem>;
  const leakproof_item = [null] as Arr<DefElem>;
  const set_items = [null] as Arr<List>;
  const cost_item = [null] as Arr<DefElem>;
  const rows_item = [null] as Arr<DefElem>;
  const support_item = [null] as Arr<DefElem>;
  const parallel_item = [null] as Arr<DefElem>;
  rel = table_open(ProcedureRelationId, RowExclusiveLock);
  funcOid = LookupFuncWithArgs(stmt.objtype, stmt.func, false);
  const address = new ObjectAddress();
  address.classId = 1255;
  address.objectId = funcOid;
  address.objectSubId = 0;
  tup = SearchSysCacheCopy(PROCOID, ObjectIdGetDatum(funcOid), 0, 0, 0);
  if (tup === null) { // should not happen
    throw elog(21, $c, 1404, 'AlterFunction')("cache lookup failed for function %u", funcOid);
  }
  procForm = FormData_pg_proc.of(GETSTRUCT(tup));
  // Permission check: must own function
  if (!object_ownercheck(ProcedureRelationId, funcOid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, stmt.objtype, NameListToString(stmt.func.objname));
  }
  if (procForm.prokind === PROKIND_AGGREGATE) {
    throw ereport(21, $c, 1414, 'AlterFunction')(errcode(151027844), errmsg("\"%s\" is an aggregate function", NameListToString(stmt.func.objname)));
  }
  is_procedure = procForm.prokind === PROKIND_PROCEDURE;
  // Examine requested actions.
  for (let l__state = { l: stmt.actions, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const defel: DefElem = l.ptr_value;
    if (compute_common_attribute(pstate, is_procedure, defel, volatility_item, strict_item, security_def_item, leakproof_item, set_items, cost_item, rows_item, support_item, parallel_item) === false) {
      throw elog(21, $c, 1438, 'AlterFunction')("option \"%s\" not recognized", defel.defname);
    }
  }
  if (volatility_item[0]) {
    procForm.provolatile = interpret_func_volatility(volatility_item[0]);
  }
  if (strict_item[0]) {
    procForm.proisstrict = (strict_item[0].arg as any as Boolean).boolval;
  }
  if (security_def_item[0]) {
    procForm.prosecdef = (security_def_item[0].arg as any as Boolean).boolval;
  }
  if (leakproof_item[0]) {
    procForm.proleakproof = (leakproof_item[0].arg as any as Boolean).boolval;
    if (procForm.proleakproof && !superuser()) {
      throw ereport(21, $c, 1451, 'AlterFunction')(errcode(16797828), errmsg("only superuser can define a leakproof function"));
    }
  }
  if (cost_item[0]) {
    procForm.procost = Math.fround(defGetNumeric(cost_item[0]));
    if (procForm.procost <= Math.fround(0)) {
      throw ereport(21, $c, 1459, 'AlterFunction')(errcode(50856066), errmsg("COST must be positive"));
    }
  }
  if (rows_item[0]) {
    procForm.prorows = Math.fround(defGetNumeric(rows_item[0]));
    if (procForm.prorows <= Math.fround(0)) {
      throw ereport(21, $c, 1467, 'AlterFunction')(errcode(50856066), errmsg("ROWS must be positive"));
    }
    if (!procForm.proretset) {
      throw ereport(21, $c, 1471, 'AlterFunction')(errcode(50856066), errmsg("ROWS is not applicable when function does not return a set"));
    }
  }
  if (support_item[0]) {
    // interpret_func_support handles the privilege check
    const newsupport: Oid = interpret_func_support(support_item[0]);
    // Add or replace dependency on support function
    if (procForm.prosupport !== 0) {
      if (changeDependencyFor(ProcedureRelationId, funcOid, ProcedureRelationId, procForm.prosupport, newsupport) !== 1) {
        throw elog(21, $c, 1486, 'AlterFunction')("could not change support dependency for function %s", get_func_name(funcOid));
      }
    } else {
      const referenced = new ObjectAddress();
      referenced.classId = ProcedureRelationId;
      referenced.objectId = newsupport;
      referenced.objectSubId = 0;
      recordDependencyOn(address, referenced, DEPENDENCY_NORMAL);
    }
    procForm.prosupport = newsupport;
  }
  if (parallel_item[0]) {
    procForm.proparallel = interpret_func_parallel(parallel_item[0]);
  }
  if (set_items[0]) {
    let datum: Datum = 0;
    const isnull = [false];
    let a: ArrayType = null;
    // extract existing proconfig setting
    datum = SysCacheGetAttr(PROCOID, tup, Anum_pg_proc_proconfig, isnull);
    a = isnull[0] ? null : ArrayType.of(pg_detoast_datum(DatumGetPointer(datum)));
    // update according to each SET or RESET item, left to right
    a = update_proconfig_value(a, set_items[0]);
    const repl_repl = newArray(30, false);
    // update the tuple
    fillAs(repl_repl, "bool", 0, 30);
    repl_repl[Anum_pg_proc_proconfig - 1] = true;
    const repl_null = newArray(30, false);
    const repl_val = newArray<Datum>(30, 0);
    if (a === null) {
      repl_val[Anum_pg_proc_proconfig - 1] = 0;
      repl_null[Anum_pg_proc_proconfig - 1] = true;
    } else {
      repl_val[Anum_pg_proc_proconfig - 1] = a ?? 0;
      repl_null[Anum_pg_proc_proconfig - 1] = false;
    }
    tup = heap_modify_tuple(tup, rel.rd_att, repl_val, repl_null, repl_repl);
  }
  // DO NOT put more touches of procForm below here; it's now dangling.
  // Do the update
  CatalogTupleUpdate(rel, tup.t_self, tup);
  if (object_access_hook) {
    RunObjectPostAlterHook(1255, funcOid, 0, 0, false);
  }
  table_close(rel, NoLock);
  heap_freetuple(tup);
  return address;
}

/** CREATE CAST */
export function CreateCast(stmt: CreateCastStmt): ObjectAddress {
  let sourcetypeid: Oid = 0;
  let targettypeid: Oid = 0;
  let sourcetyptype: number = 0;
  let targettyptype: number = 0;
  let funcid: Oid = 0;
  const incastid = [InvalidOid];
  const outcastid = [InvalidOid];
  let nargs: number = 0;
  let castcontext: number = 0;
  let castmethod: number = 0;
  let tuple: HeapTupleData = null;
  let aclresult: AclResult = 0;
  sourcetypeid = typenameTypeId(null, stmt.sourcetype);
  targettypeid = typenameTypeId(null, stmt.targettype);
  sourcetyptype = get_typtype(sourcetypeid);
  targettyptype = get_typtype(targettypeid);
  // No pseudo-types allowed
  if (sourcetyptype === TYPTYPE_PSEUDO) {
    throw ereport(21, $c, 1578, 'CreateCast')(errcode(151027844), errmsg("source data type %s is a pseudo-type", TypeNameToString(stmt.sourcetype)));
  }
  if (targettyptype === TYPTYPE_PSEUDO) {
    throw ereport(21, $c, 1584, 'CreateCast')(errcode(151027844), errmsg("target data type %s is a pseudo-type", TypeNameToString(stmt.targettype)));
  }
  // Permission check
  if (!object_ownercheck(TypeRelationId, sourcetypeid, GetUserId()) && !object_ownercheck(TypeRelationId, targettypeid, GetUserId())) {
    throw ereport(21, $c, 1592, 'CreateCast')(errcode(16797828), errmsg("must be owner of type %s or type %s", format_type_be(sourcetypeid), format_type_be(targettypeid)));
  }
  aclresult = object_aclcheck(TypeRelationId, sourcetypeid, GetUserId(), 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error_type(aclresult, sourcetypeid);
  }
  aclresult = object_aclcheck(TypeRelationId, targettypeid, GetUserId(), 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error_type(aclresult, targettypeid);
  }
  // Domains are allowed for historical reasons, but we warn
  if (sourcetyptype === TYPTYPE_DOMAIN) {
    ereport(19, $c, 1608, 'CreateCast')?.(errcode(151027844), errmsg("cast will be ignored because the source data type is a domain"));
  } else if (targettyptype === TYPTYPE_DOMAIN) {
    ereport(19, $c, 1613, 'CreateCast')?.(errcode(151027844), errmsg("cast will be ignored because the target data type is a domain"));
  }
  // Determine the cast method
  if (stmt.func !== null) {
    castmethod = COERCION_METHOD_FUNCTION;
  } else if (stmt.inout) {
    castmethod = COERCION_METHOD_INOUT;
  } else {
    castmethod = COERCION_METHOD_BINARY;
  }
  if (castmethod === COERCION_METHOD_FUNCTION) {
    let procstruct: FormData_pg_proc = null;
    funcid = LookupFuncWithArgs(OBJECT_FUNCTION, stmt.func, false);
    tuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
    if (tuple === null) {
      throw elog(21, $c, 1633, 'CreateCast')("cache lookup failed for function %u", funcid);
    }
    procstruct = FormData_pg_proc.of(GETSTRUCT(tuple));
    nargs = procstruct.pronargs;
    if (nargs < 1 || nargs > 3) {
      throw ereport(21, $c, 1638, 'CreateCast')(errcode(117833860), errmsg("cast function must take one to three arguments"));
    }
    if (!IsBinaryCoercibleWithCast(sourcetypeid, procstruct.proargtypes.values$at(0), incastid)) {
      throw ereport(21, $c, 1644, 'CreateCast')(errcode(117833860), errmsg("argument of cast function must match or be binary-coercible from source data type"));
    }
    if (nargs > 1 && procstruct.proargtypes.values$at(1) !== INT4OID) {
      throw ereport(21, $c, 1648, 'CreateCast')(errcode(117833860), errmsg("second argument of cast function must be type %s", "integer"));
    }
    if (nargs > 2 && procstruct.proargtypes.values$at(2) !== BOOLOID) {
      throw ereport(21, $c, 1653, 'CreateCast')(errcode(117833860), errmsg("third argument of cast function must be type %s", "boolean"));
    }
    if (!IsBinaryCoercibleWithCast(procstruct.prorettype, targettypeid, outcastid)) {
      throw ereport(21, $c, 1660, 'CreateCast')(errcode(117833860), errmsg("return data type of cast function must match or be binary-coercible to target data type"));
    }
    // Restricting the volatility of a cast function may or may not be a
    // good idea in the abstract, but it definitely breaks many old
    // user-defined types.  Disable this check --- tgl 2/1/03
    if (procstruct.prokind !== PROKIND_FUNCTION) {
      throw ereport(21, $c, 1676, 'CreateCast')(errcode(117833860), errmsg("cast function must be a normal function"));
    }
    if (procstruct.proretset) {
      throw ereport(21, $c, 1680, 'CreateCast')(errcode(117833860), errmsg("cast function must not return a set"));
    }
    ReleaseSysCache(tuple);
  } else {
    funcid = InvalidOid;
    nargs = 0;
  }
  if (castmethod === COERCION_METHOD_BINARY) {
    const typ1len = [0];
    const typ2len = [0];
    const typ1byval = [false];
    const typ2byval = [false];
    const typ1align = byteBox(0);
    const typ2align = byteBox(0);
    // Must be superuser to create binary-compatible casts, since
    // erroneous casts can easily crash the backend.
    if (!superuser()) {
      throw ereport(21, $c, 1706, 'CreateCast')(errcode(16797828), errmsg("must be superuser to create a cast WITHOUT FUNCTION"));
    }
    // Also, insist that the types match as to size, alignment, and
    // pass-by-value attributes; this provides at least a crude check that
    // they have similar representations.  A pair of types that fail this
    // test should certainly not be equated.
    get_typlenbyvalalign(sourcetypeid, typ1len, typ1byval, typ1align);
    get_typlenbyvalalign(targettypeid, typ2len, typ2byval, typ2align);
    if (typ1len[0] !== typ2len[0] || typ1byval[0] !== typ2byval[0] || typ1align.$m.i8[typ1align.$o] !== typ2align.$m.i8[typ2align.$o]) {
      throw ereport(21, $c, 1721, 'CreateCast')(errcode(117833860), errmsg("source and target data types are not physically compatible"));
    }
    // We know that composite, array, range and enum types are never
    // binary-compatible with each other.  They all have OIDs embedded in
    // them.
    //
    // Theoretically you could build a user-defined base type that is
    // binary-compatible with such a type.  But we disallow it anyway, as
    // in practice such a cast is surely a mistake.  You can always work
    // around that by writing a cast function.
    //
    // NOTE: if we ever have a kind of container type that doesn't need to
    // be rejected for this reason, we'd likely need to recursively apply
    // all of these same checks to the contained type(s).
    if (sourcetyptype === TYPTYPE_COMPOSITE || targettyptype === TYPTYPE_COMPOSITE) {
      throw ereport(21, $c, 1741, 'CreateCast')(errcode(117833860), errmsg("composite data types are not binary-compatible"));
    }
    if (get_element_type(sourcetypeid) !== 0 || get_element_type(targettypeid) !== 0) {
      throw ereport(21, $c, 1747, 'CreateCast')(errcode(117833860), errmsg("array data types are not binary-compatible"));
    }
    if (sourcetyptype === TYPTYPE_RANGE || targettyptype === TYPTYPE_RANGE || sourcetyptype === TYPTYPE_MULTIRANGE || targettyptype === TYPTYPE_MULTIRANGE) {
      throw ereport(21, $c, 1755, 'CreateCast')(errcode(117833860), errmsg("range data types are not binary-compatible"));
    }
    if (sourcetyptype === TYPTYPE_ENUM || targettyptype === TYPTYPE_ENUM) {
      throw ereport(21, $c, 1761, 'CreateCast')(errcode(117833860), errmsg("enum data types are not binary-compatible"));
    }
    // We also disallow creating binary-compatibility casts involving
    // domains.  Casting from a domain to its base type is already
    // allowed, and casting the other way ought to go through domain
    // coercion to permit constraint checking.  Again, if you're intent on
    // having your own semantics for that, create a no-op cast function.
    //
    // NOTE: if we were to relax this, the above checks for composites
    // etc. would have to be modified to look through domains to their
    // base types.
    if (sourcetyptype === TYPTYPE_DOMAIN || targettyptype === TYPTYPE_DOMAIN) {
      throw ereport(21, $c, 1778, 'CreateCast')(errcode(117833860), errmsg("domain data types must not be marked binary-compatible"));
    }
  }
  // Allow source and target types to be same only for length coercion
  // functions.  We assume a multi-arg function does length coercion.
  if (sourcetypeid === targettypeid && nargs < 2) {
    throw ereport(21, $c, 1788, 'CreateCast')(errcode(117833860), errmsg("source data type and target data type are the same"));
  }
  // convert CoercionContext enum to char value for castcontext
  switch (stmt.context) {
    case COERCION_IMPLICIT:
      castcontext = COERCION_CODE_IMPLICIT;
      break;
    case COERCION_ASSIGNMENT:
      castcontext = COERCION_CODE_ASSIGNMENT;
      break;
    // COERCION_PLPGSQL is intentionally not covered here
    case COERCION_EXPLICIT:
      castcontext = COERCION_CODE_EXPLICIT;
      break;
    default:
      throw elog(21, $c, 1806, 'CreateCast')("unrecognized CoercionContext: %d", stmt.context);
      castcontext = 0; // keep compiler quiet
      break;
  }
  let myself = new ObjectAddress();
  assignAs(ObjectAddress, myself, CastCreate(sourcetypeid, targettypeid, funcid, incastid[0], outcastid[0], castcontext, castmethod, DEPENDENCY_NORMAL));
  return myself;
}

export function check_transform_function(procstruct: FormData_pg_proc): void {
  if (procstruct.provolatile === PROVOLATILE_VOLATILE) {
    throw ereport(21, $c, 1821, 'check_transform_function')(errcode(117833860), errmsg("transform function must not be volatile"));
  }
  if (procstruct.prokind !== PROKIND_FUNCTION) {
    throw ereport(21, $c, 1825, 'check_transform_function')(errcode(117833860), errmsg("transform function must be a normal function"));
  }
  if (procstruct.proretset) {
    throw ereport(21, $c, 1829, 'check_transform_function')(errcode(117833860), errmsg("transform function must not return a set"));
  }
  if (procstruct.pronargs !== 1) {
    throw ereport(21, $c, 1833, 'check_transform_function')(errcode(117833860), errmsg("transform function must take one argument"));
  }
  if (procstruct.proargtypes.values$at(0) !== INTERNALOID) {
    throw ereport(21, $c, 1837, 'check_transform_function')(errcode(117833860), errmsg("first argument of transform function must be type %s", "internal"));
  }
}

/** CREATE TRANSFORM */
export function CreateTransform(stmt: CreateTransformStmt): ObjectAddress {
  let typeid: Oid = 0;
  let typtype: number = 0;
  let langid: Oid = 0;
  let fromsqlfuncid: Oid = 0;
  let tosqlfuncid: Oid = 0;
  let aclresult: AclResult = 0;
  let procstruct: FormData_pg_proc = null;
  let transformid: Oid = 0;
  let tuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  let relation: RelationData = null;
  let addrs: ObjectAddresses = null;
  let is_replace: boolean = false;
  // Get the type
  typeid = typenameTypeId(null, stmt.type_name);
  typtype = get_typtype(typeid);
  if (typtype === TYPTYPE_PSEUDO) {
    throw ereport(21, $c, 1876, 'CreateTransform')(errcode(151027844), errmsg("data type %s is a pseudo-type", TypeNameToString(stmt.type_name)));
  }
  if (typtype === TYPTYPE_DOMAIN) {
    throw ereport(21, $c, 1882, 'CreateTransform')(errcode(151027844), errmsg("data type %s is a domain", TypeNameToString(stmt.type_name)));
  }
  if (!object_ownercheck(TypeRelationId, typeid, GetUserId())) {
    aclcheck_error_type(ACLCHECK_NOT_OWNER, typeid);
  }
  aclresult = object_aclcheck(TypeRelationId, typeid, GetUserId(), 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error_type(aclresult, typeid);
  }
  // Get the language
  langid = get_language_oid(stmt.lang, false);
  aclresult = object_aclcheck(LanguageRelationId, langid, GetUserId(), 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_LANGUAGE, stmt.lang);
  }
  // Get the functions
  if (stmt.fromsql) {
    fromsqlfuncid = LookupFuncWithArgs(OBJECT_FUNCTION, stmt.fromsql, false);
    if (!object_ownercheck(ProcedureRelationId, fromsqlfuncid, GetUserId())) {
      aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_FUNCTION, NameListToString(stmt.fromsql.objname));
    }
    aclresult = object_aclcheck(ProcedureRelationId, fromsqlfuncid, GetUserId(), 128n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_FUNCTION, NameListToString(stmt.fromsql.objname));
    }
    tuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(fromsqlfuncid));
    if (tuple === null) {
      throw elog(21, $c, 1919, 'CreateTransform')("cache lookup failed for function %u", fromsqlfuncid);
    }
    procstruct = FormData_pg_proc.of(GETSTRUCT(tuple));
    if (procstruct.prorettype !== INTERNALOID) {
      throw ereport(21, $c, 1922, 'CreateTransform')(errcode(117833860), errmsg("return data type of FROM SQL function must be %s", "internal"));
    }
    check_transform_function(procstruct);
    ReleaseSysCache(tuple);
  } else {
    fromsqlfuncid = InvalidOid;
  }
  if (stmt.tosql) {
    tosqlfuncid = LookupFuncWithArgs(OBJECT_FUNCTION, stmt.tosql, false);
    if (!object_ownercheck(ProcedureRelationId, tosqlfuncid, GetUserId())) {
      aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_FUNCTION, NameListToString(stmt.tosql.objname));
    }
    aclresult = object_aclcheck(ProcedureRelationId, tosqlfuncid, GetUserId(), 128n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_FUNCTION, NameListToString(stmt.tosql.objname));
    }
    tuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(tosqlfuncid));
    if (tuple === null) {
      throw elog(21, $c, 1945, 'CreateTransform')("cache lookup failed for function %u", tosqlfuncid);
    }
    procstruct = FormData_pg_proc.of(GETSTRUCT(tuple));
    if (procstruct.prorettype !== typeid) {
      throw ereport(21, $c, 1948, 'CreateTransform')(errcode(117833860), errmsg("return data type of TO SQL function must be the transform data type"));
    }
    check_transform_function(procstruct);
    ReleaseSysCache(tuple);
  } else {
    tosqlfuncid = InvalidOid;
  }
  const values = newArray<Datum>(5, 0);
  // Ready to go
  values[Anum_pg_transform_trftype - 1] = ObjectIdGetDatum(typeid);
  values[Anum_pg_transform_trflang - 1] = ObjectIdGetDatum(langid);
  values[Anum_pg_transform_trffromsql - 1] = ObjectIdGetDatum(fromsqlfuncid);
  values[Anum_pg_transform_trftosql - 1] = ObjectIdGetDatum(tosqlfuncid);
  relation = table_open(TransformRelationId, RowExclusiveLock);
  tuple = SearchSysCache2(TRFTYPELANG, ObjectIdGetDatum(typeid), ObjectIdGetDatum(langid));
  const nulls = padArray(newArray(5, false), [false]);
  if (tuple !== null) {
    const form: FormData_pg_transform = FormData_pg_transform.of(GETSTRUCT(tuple));
    if (!stmt.replace) {
      throw ereport(21, $c, 1975, 'CreateTransform')(errcode(290948), errmsg("transform for type %s language \"%s\" already exists", format_type_be(typeid), stmt.lang));
    }
    const replaces = padArray(newArray(5, false), [false]);
    replaces[Anum_pg_transform_trffromsql - 1] = true;
    replaces[Anum_pg_transform_trftosql - 1] = true;
    newtuple = heap_modify_tuple(tuple, relation.rd_att, values, nulls, replaces);
    CatalogTupleUpdate(relation, newtuple.t_self, newtuple);
    transformid = form.oid;
    ReleaseSysCache(tuple);
    is_replace = true;
  } else {
    transformid = GetNewOidWithIndex(relation, TransformOidIndexId, Anum_pg_transform_oid);
    values[Anum_pg_transform_oid - 1] = ObjectIdGetDatum(transformid);
    newtuple = heap_form_tuple(relation.rd_att, values, nulls);
    CatalogTupleInsert(relation, newtuple);
    is_replace = false;
  }
  if (is_replace) {
    deleteDependencyRecordsFor(TransformRelationId, transformid, true);
  }
  addrs = new_object_addresses();
  const myself = new ObjectAddress();
  // make dependency entries
  myself.classId = 3576;
  myself.objectId = transformid;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  // dependency on language
  referenced.classId = 2612;
  referenced.objectId = langid;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  // dependency on type
  referenced.classId = 1247;
  referenced.objectId = typeid;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  // dependencies on functions
  if (fromsqlfuncid !== 0) {
    referenced.classId = 1255;
    referenced.objectId = fromsqlfuncid;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  if (tosqlfuncid !== 0) {
    referenced.classId = 1255;
    referenced.objectId = tosqlfuncid;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  record_object_address_dependencies(myself, addrs, DEPENDENCY_NORMAL);
  free_object_addresses(addrs);
  // dependency on extension
  recordDependencyOnCurrentExtension(myself, is_replace);
  // Post creation hook for new transform
  if (object_access_hook) {
    RunObjectPostCreateHook(3576, transformid, 0, false);
  }
  heap_freetuple(newtuple);
  table_close(relation, RowExclusiveLock);
  return myself;
}

/**
 * get_transform_oid - given type OID and language OID, look up a transform OID
 *
 * If missing_ok is false, throw an error if the transform is not found.  If
 * true, just return InvalidOid.
 */
export function get_transform_oid(type_id: Oid, lang_id: Oid, missing_ok: boolean): Oid {
  let oid: Oid = 0;
  oid = GetSysCacheOid(TRFTYPELANG, 1, ObjectIdGetDatum(type_id), ObjectIdGetDatum(lang_id), 0, 0);
  if (oid === 0 && !missing_ok) {
    throw ereport(21, $c, 2061, 'get_transform_oid')(errcode(67137668), errmsg("transform for type %s language \"%s\" does not exist", format_type_be(type_id), get_language_name(lang_id, false)));
  }
  return oid;
}

/**
 * Subroutine for ALTER FUNCTION/AGGREGATE SET SCHEMA/RENAME
 *
 * Is there a function with the given name and signature already in the given
 * namespace?  If so, raise an appropriate error message.
 */
export function IsThereFunctionInNamespace(proname: Ptr, pronargs: number, proargtypes: oidvector, nspOid: Oid): void {
  // check for duplicate name (more friendly than unique-index failure)
  if (SearchSysCacheExists(PROCNAMEARGSNSP, CStringGetDatum(proname), proargtypes ?? 0, ObjectIdGetDatum(nspOid), 0)) {
    throw ereport(21, $c, 2085, 'IsThereFunctionInNamespace')(errcode(50884740), errmsg("function %s already exists in schema \"%s\"", funcname_signature_string(proname, pronargs, null, proargtypes.values), get_namespace_name(nspOid)));
  }
}

/**
 * ExecuteDoStmt
 *   Execute inline procedural-language code
 *
 * See at ExecuteCallStmt() about the atomic argument.
 */
export function ExecuteDoStmt(pstate: ParseState, stmt: DoStmt, atomic: boolean): void {
  const codeblock: InlineCodeBlock = makeNode(InlineCodeBlock, T_InlineCodeBlock);
  let arg: ListCell = null;
  let as_item: DefElem = null;
  let language_item: DefElem = null;
  let language: Ptr = null;
  let laninline: Oid = 0;
  let languageTuple: HeapTupleData = null;
  let languageStruct: FormData_pg_language = null;
  // Process options we got from gram.y
  for (let arg__state = { l: stmt.args, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
    const defel: DefElem = arg.ptr_value;
    if (strcmp(defel.defname, $("as")) === 0) {
      if (as_item) {
        errorConflictingDefElem(defel, pstate);
      }
      as_item = defel;
    } else if (strcmp(defel.defname, $("language")) === 0) {
      if (language_item) {
        errorConflictingDefElem(defel, pstate);
      }
      language_item = defel;
    } else {
      throw elog(21, $c, 2129, 'ExecuteDoStmt')("option \"%s\" not recognized", defel.defname);
    }
  }
  if (as_item) {
    codeblock.source_text = (as_item.arg as any as String).sval;
  } else {
    throw ereport(21, $c, 2136, 'ExecuteDoStmt')(errcode(16801924), errmsg("no inline code specified"));
  }
  // if LANGUAGE option wasn't specified, use the default
  if (language_item) {
    language = (language_item.arg as any as String).sval;
  } else {
    language = $("plpgsql");
  }
  // Look up the language and validate permissions
  languageTuple = SearchSysCache1(LANGNAME, language ?? 0);
  if (languageTuple === null) {
    throw ereport(21, $c, 2149, 'ExecuteDoStmt')(errcode(67137668), errmsg("language \"%s\" does not exist", language), extension_file_exists(language) ? errhint("Use CREATE EXTENSION to load the language into the database.") : 0);
  }
  languageStruct = FormData_pg_language.of(GETSTRUCT(languageTuple));
  codeblock.langOid = languageStruct.oid;
  codeblock.langIsTrusted = languageStruct.lanpltrusted;
  codeblock.atomic = atomic;
  if (languageStruct.lanpltrusted) {
    // if trusted language, need USAGE privilege
    let aclresult: AclResult = 0;
    aclresult = object_aclcheck(LanguageRelationId, codeblock.langOid, GetUserId(), 256n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_LANGUAGE, languageStruct.lanname.data);
    }
  } else {
    // if untrusted language, must be superuser
    if (!superuser()) {
      aclcheck_error(ACLCHECK_NO_PRIV, OBJECT_LANGUAGE, languageStruct.lanname.data);
    }
  }
  // get the handler function's OID
  laninline = languageStruct.laninline;
  if (laninline === 0) {
    throw ereport(21, $c, 2182, 'ExecuteDoStmt')(errcode(1088), errmsg("language \"%s\" does not support inline code execution", languageStruct.lanname.data));
  }
  ReleaseSysCache(languageTuple);
  // execute the inline handler
  OidFunctionCall1Coll(laninline, 0, codeblock ?? 0);
}

/**
 * Execute CALL statement
 *
 * Inside a top-level CALL statement, transaction-terminating commands such as
 * COMMIT or a PL-specific equivalent are allowed.  The terminology in the SQL
 * standard is that CALL establishes a non-atomic execution context.  Most
 * other commands establish an atomic execution context, in which transaction
 * control actions are not allowed.  If there are nested executions of CALL,
 * we want to track the execution context recursively, so that the nested
 * CALLs can also do transaction control.  Note, however, that for example in
 * CALL -> SELECT -> CALL, the second call cannot do transaction control,
 * because the SELECT in between establishes an atomic execution context.
 *
 * So when ExecuteCallStmt() is called from the top level, we pass in atomic =
 * false (recall that that means transactions = yes).  We then create a
 * CallContext node with content atomic = false, which is passed in the
 * fcinfo->context field to the procedure invocation.  The language
 * implementation should then take appropriate measures to allow or prevent
 * transaction commands based on that information, e.g., call
 * SPI_connect_ext(SPI_OPT_NONATOMIC).  The language should also pass on the
 * atomic flag to any nested invocations to CALL.
 *
 * The expression data structures and execution context that we create
 * within this function are children of the portalContext of the Portal
 * that the CALL utility statement runs in.  Therefore, any pass-by-ref
 * values that we're passing to the procedure will survive transaction
 * commits that might occur inside the procedure.
 */
export function ExecuteCallStmt(stmt: CallStmt, params: ParamListInfoData, atomic: boolean, dest: DestReceiver): void {
  const fcinfo: FunctionCallInfoBaseData = callInfo(100);
  let lc: ListCell = null;
  let fexpr: FuncExpr = null;
  let nargs: number = 0;
  let i: number = 0;
  let aclresult: AclResult = 0;
  let callcontext: CallContext = null;
  let estate: EState = null;
  let econtext: ExprContext = null;
  let tp: HeapTupleData = null;
  let retval: Datum = 0;
  fexpr = stmt.funcexpr;
  aclresult = object_aclcheck(ProcedureRelationId, fexpr.funcid, GetUserId(), 128n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_PROCEDURE, get_func_name(fexpr.funcid));
  }
  // Prep the context object we'll pass to the procedure
  callcontext = makeNode(CallContext, T_CallContext);
  callcontext.atomic = atomic;
  tp = SearchSysCache1(PROCOID, ObjectIdGetDatum(fexpr.funcid));
  if (tp === null) {
    throw elog(21, $c, 2252, 'ExecuteCallStmt')("cache lookup failed for function %u", fexpr.funcid);
  }
  // If proconfig is set we can't allow transaction commands because of the
  // way the GUC stacking works: The transaction boundary would have to pop
  // the proconfig setting off the stack.  That restriction could be lifted
  // by redesigning the GUC nesting mechanism a bit.
  if (!heap_attisnull(tp, Anum_pg_proc_proconfig, null)) {
    callcontext.atomic = true;
  }
  // In security definer procedures, we can't allow transaction commands.
  // StartTransaction() insists that the security context stack is empty,
  // and AbortTransaction() resets the security context.  This could be
  // reorganized, but right now it doesn't work.
  if (FormData_pg_proc.of(GETSTRUCT(tp)).prosecdef) {
    callcontext.atomic = true;
  }
  ReleaseSysCache(tp);
  // safety check; see ExecInitFunc()
  nargs = list_length(fexpr.args);
  if (nargs > FUNC_MAX_ARGS) {
    throw ereport(21, $c, 2277, 'ExecuteCallStmt')(errcode(50856197), errmsg_plural($("cannot pass more than %d argument to a procedure"), $("cannot pass more than %d arguments to a procedure"), 100, 100));
  }
  // Initialize function call structure
  if (object_access_hook) {
    RunFunctionExecuteHook(fexpr.funcid);
  }
  const flinfo = new FmgrInfo();
  fmgr_info(fexpr.funcid, flinfo);
  flinfo.fn_expr = fexpr as any as Node;
  fcinfo.flinfo = flinfo;
  fcinfo.context = callcontext as any as Node;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = fexpr.inputcollid;
  fcinfo.isnull = false;
  fcinfo.nargs = toInt16(nargs);
  // Evaluate procedure arguments inside a suitable execution context.  Note
  // we can't free this context till the procedure returns.
  estate = CreateExecutorState();
  estate.es_param_list_info = params;
  econtext = CreateExprContext(estate);
  // If we're called in non-atomic context, we also have to ensure that the
  // argument expressions run with an up-to-date snapshot.  Our caller will
  // have provided a current snapshot in atomic contexts, but not in
  // non-atomic contexts, because the possibility of a COMMIT/ROLLBACK
  // destroying the snapshot makes higher-level management too complicated.
  if (!atomic) {
    PushActiveSnapshot(GetTransactionSnapshot());
  }
  i = 0;
  for (let lc__state = { l: fexpr.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let exprstate: ExprState = null;
    let val: Datum = 0;
    const isnull = [false];
    exprstate = ExecPrepareExpr(lc.ptr_value, estate);
    val = ExecEvalExprSwitchContext(exprstate, econtext, isnull);
    fcinfo.args[i].value = val;
    fcinfo.args[i].isnull = isnull[0];
    i++;
  }
  // Get rid of temporary snapshot for arguments, if we made one
  if (!atomic) {
    PopActiveSnapshot();
  }
  const fcusage = new PgStat_FunctionCallUsage();
  // Here we actually call the procedure
  pgstat_init_function_usage(fcinfo, fcusage);
  retval = fcinfo.flinfo.fn_addr(fcinfo);
  pgstat_end_function_usage(fcusage, true);
  // Handle the procedure's outputs
  if (fexpr.funcresulttype === VOIDOID) {
    // do nothing
  } else if (fexpr.funcresulttype === RECORDOID) {
    // send tuple to client
    let td: HeapTupleHeaderData = null;
    let tupType: Oid = 0;
    let tupTypmod: number = 0;
    let retdesc: TupleDescData = null;
    let tstate: TupOutputState = null;
    let slot: TupleTableSlot = null;
    if (fcinfo.isnull) {
      throw elog(21, $c, 2352, 'ExecuteCallStmt')("procedure returned null record");
    }
    // Ensure there's an active snapshot whilst we execute whatever's
    // involved here.  Note that this is *not* sufficient to make the
    // world safe for TOAST pointers to be included in the returned data:
    // the referenced data could have gone away while we didn't hold a
    // snapshot.  Hence, it's incumbent on PLs that can do COMMIT/ROLLBACK
    // to not return TOAST pointers, unless those pointers were fetched
    // after the last COMMIT/ROLLBACK in the procedure.
    //
    // XXX that is a really nasty, hard-to-test requirement.  Is there a
    // way to remove it?
    EnsurePortalSnapshotExists();
    td = DatumGetHeapTupleHeader(retval);
    tupType = HeapTupleHeaderGetTypeId(td);
    tupTypmod = HeapTupleHeaderGetTypMod(td);
    retdesc = lookup_rowtype_tupdesc(tupType, tupTypmod);
    tstate = begin_tup_output_tupdesc(dest, retdesc, TTSOpsHeapTuple);
    const rettupdata = new HeapTupleData();
    rettupdata.t_len = HeapTupleHeaderGetDatumLength(td);
    ItemPointerSetInvalid(rettupdata.t_self);
    rettupdata.t_tableOid = InvalidOid;
    rettupdata.t_data = td;
    slot = ExecStoreHeapTuple(rettupdata, tstate.slot, false);
    tstate.dest.receiveSlot(slot, tstate.dest);
    end_tup_output(tstate);
    if (retdesc.tdrefcount >= 0) {
      DecrTupleDescRefCount(retdesc);
    }
  } else {
    throw elog(21, $c, 2389, 'ExecuteCallStmt')("unexpected result type for procedure: %u", fexpr.funcresulttype);
  }
  FreeExecutorState(estate);
}

/** Construct the tuple descriptor for a CALL statement return */
export function CallStmtResultDesc(stmt: CallStmt): TupleDescData {
  let fexpr: FuncExpr = null;
  let tuple: HeapTupleData = null;
  let tupdesc: TupleDescData = null;
  fexpr = stmt.funcexpr;
  tuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(fexpr.funcid));
  if (tuple === null) {
    throw elog(21, $c, 2409, 'CallStmtResultDesc')("cache lookup failed for procedure %u", fexpr.funcid);
  }
  tupdesc = build_function_result_tupdesc_t(tuple);
  ReleaseSysCache(tuple);
  // The result of build_function_result_tupdesc_t has the right column
  // names, but it just has the declared output argument types, which is the
  // wrong thing in polymorphic cases.  Get the correct types by examining
  // stmt->outargs.  We intentionally keep the atttypmod as -1 and the
  // attcollation as the type's default, since that's always the appropriate
  // thing for function outputs; there's no point in considering any
  // additional info available from outargs.  Note that tupdesc is null if
  // there are no outargs.
  if (tupdesc) {
    for (let i: number = 0; i < tupdesc.natts; i++) {
      const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
      const outarg: Node = list_nth(stmt.outargs, i);
      TupleDescInitEntry(tupdesc, toInt16(i + 1), att.attname.data, exprType(outarg), -1, 0);
    }
    TupleDescFinalize(tupdesc);
  }
  return tupdesc;
}
