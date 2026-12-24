// aggregatecmds.c
//
//   Routines for aggregate-manipulation commands
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/aggregatecmds.c
//
// DESCRIPTION
//   The "DefineAggregate" routine takes the parse tree and picks out the
//   appropriate arguments/flags, passing the results to the
//   "AggregateCreate" routine (in src/backend/catalog), which does the
//   actual catalog-munging.  DefineAggregate also verifies the permission of
//   the user to execute the command.
import { aclcheck_error, object_aclcheck } from '../catalog/aclchk.ts';
import { QualifiedNameGetCreationNamespace } from '../catalog/namespace.ts';
import { AggregateCreate } from '../catalog/pg_aggregate.ts';
import { defGetBoolean, defGetInt32, defGetQualifiedName, defGetString, defGetTypeName } from './define.ts';
import { interpret_function_parameter_list } from './functioncmds.ts';
import { TypeNameToString, typenameTypeId } from '../parser/parse_type.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { buildoidvector } from '../utils/adt/oid.ts';
import { getTypeInputInfo, get_namespace_name, get_typtype } from '../utils/cache/lsyscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { OidInputFunctionCall } from '../utils/fmgr/fmgr.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { AGGKIND_HYPOTHETICAL, AGGKIND_NORMAL, AGGKIND_ORDERED_SET, AGGMODIFY_READ_ONLY, AGGMODIFY_READ_WRITE, AGGMODIFY_SHAREABLE } from '../../include/catalog/pg_aggregate_d.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { PROPARALLEL_RESTRICTED, PROPARALLEL_SAFE, PROPARALLEL_UNSAFE } from '../../include/catalog/pg_proc_d.ts';
import { INTERNALOID, TYPTYPE_PSEUDO } from '../../include/catalog/pg_type_d.ts';
import { ACL_CREATE, OBJECT_AGGREGATE, OBJECT_SCHEMA } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Ptr, toInt8 } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import type { oidvector } from '../../include/c.ts';
import type { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import type { DefElem, TypeName } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { ArrayType } from '../../include/utils/array.ts';

/** For error reports. */
const $c = 'aggregatecmds.c';

/**
 * DefineAggregate
 *
 * "oldstyle" signals the old (pre-8.2) style where the aggregate input type
 * is specified by a BASETYPE element in the parameters.  Otherwise,
 * "args" is a pair, whose first element is a list of FunctionParameter structs
 * defining the agg's arguments (both direct and aggregated), and whose second
 * element is an Integer node with the number of direct args, or -1 if this
 * isn't an ordered-set aggregate.
 * "parameters" is a list of DefElem representing the agg's definition clauses.
 */
export function DefineAggregate(pstate: ParseState, name: List, args: List, oldstyle: boolean, parameters: List, replace: boolean): ObjectAddress {
  const aggName = [null] as Arr<Ptr>;
  let aggNamespace: Oid = 0;
  let aclresult: AclResult = 0;
  let aggKind: number = AGGKIND_NORMAL;
  let transfuncName: List = null;
  let finalfuncName: List = null;
  let combinefuncName: List = null;
  let serialfuncName: List = null;
  let deserialfuncName: List = null;
  let mtransfuncName: List = null;
  let minvtransfuncName: List = null;
  let mfinalfuncName: List = null;
  let finalfuncExtraArgs: boolean = false;
  let mfinalfuncExtraArgs: boolean = false;
  let finalfuncModify: number = 0;
  let mfinalfuncModify: number = 0;
  let sortoperatorName: List = null;
  let supportfuncName: List = null;
  let baseType: TypeName = null;
  let transType: TypeName = null;
  let mtransType: TypeName = null;
  let transSpace: number = 0;
  let mtransSpace: number = 0;
  let initval: Ptr = null;
  let minitval: Ptr = null;
  let parallel: Ptr = null;
  let numArgs: number = 0;
  let numDirectArgs: number = 0;
  const parameterTypes = [null] as Arr<oidvector>;
  const allParameterTypes = [null] as Arr<ArrayType>;
  const parameterModes = [null] as Arr<ArrayType>;
  const parameterNames = [null] as Arr<ArrayType>;
  const parameterDefaults = [null] as Arr<List>;
  const variadicArgType = [0];
  let transTypeId: Oid = 0;
  let mtransTypeId: Oid = InvalidOid;
  let transTypeType: number = 0;
  let mtransTypeType: number = 0;
  let proparallel: number = PROPARALLEL_UNSAFE;
  let pl: ListCell = null;
  // Convert list of names to a name and namespace
  aggNamespace = QualifiedNameGetCreationNamespace(name, aggName);
  // Check we have creation rights in target namespace
  aclresult = object_aclcheck(NamespaceRelationId, aggNamespace, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(aggNamespace));
  }
  // Deconstruct the output of the aggr_args grammar production
  if (!oldstyle) {
    numDirectArgs = list_nth_cell(args, 1).ptr_value.ival;
    if (numDirectArgs >= 0) {
      aggKind = AGGKIND_ORDERED_SET;
    } else {
      numDirectArgs = 0;
    }
    args = list_nth_cell(args, 0).ptr_value;
  }
  // Examine aggregate's definition clauses
  for (let pl__state = { l: parameters, i: 0 } as ForEachState; pl__state.l !== null && pl__state.i < pl__state.l.length ? (pl = ListCell.at(pl__state.l.elements, pl__state.i), 1) : (pl = null, 0); pl__state.i++) {
    const defel: DefElem = pl.ptr_value;
    // sfunc1, stype1, and initcond1 are accepted as obsolete spellings
    // for sfunc, stype, initcond.
    if (strcmp(defel.defname, $("sfunc")) === 0) {
      transfuncName = defGetQualifiedName(defel);
    } else if (strcmp(defel.defname, $("sfunc1")) === 0) {
      transfuncName = defGetQualifiedName(defel);
    } else if (strcmp(defel.defname, $("finalfunc")) === 0) {
      finalfuncName = defGetQualifiedName(defel);
    } else if (strcmp(defel.defname, $("combinefunc")) === 0) {
      combinefuncName = defGetQualifiedName(defel);
    } else if (strcmp(defel.defname, $("serialfunc")) === 0) {
      serialfuncName = defGetQualifiedName(defel);
    } else if (strcmp(defel.defname, $("deserialfunc")) === 0) {
      deserialfuncName = defGetQualifiedName(defel);
    } else if (strcmp(defel.defname, $("msfunc")) === 0) {
      mtransfuncName = defGetQualifiedName(defel);
    } else if (strcmp(defel.defname, $("minvfunc")) === 0) {
      minvtransfuncName = defGetQualifiedName(defel);
    } else if (strcmp(defel.defname, $("mfinalfunc")) === 0) {
      mfinalfuncName = defGetQualifiedName(defel);
    } else if (strcmp(defel.defname, $("finalfunc_extra")) === 0) {
      finalfuncExtraArgs = defGetBoolean(defel);
    } else if (strcmp(defel.defname, $("mfinalfunc_extra")) === 0) {
      mfinalfuncExtraArgs = defGetBoolean(defel);
    } else if (strcmp(defel.defname, $("finalfunc_modify")) === 0) {
      finalfuncModify = extractModify(defel);
    } else if (strcmp(defel.defname, $("mfinalfunc_modify")) === 0) {
      mfinalfuncModify = extractModify(defel);
    } else if (strcmp(defel.defname, $("sortop")) === 0) {
      sortoperatorName = defGetQualifiedName(defel);
    } else if (strcmp(defel.defname, $("support")) === 0) {
      supportfuncName = defGetQualifiedName(defel);
    } else if (strcmp(defel.defname, $("basetype")) === 0) {
      baseType = defGetTypeName(defel);
    } else if (strcmp(defel.defname, $("hypothetical")) === 0) {
      if (defGetBoolean(defel)) {
        if (aggKind === AGGKIND_NORMAL) {
          throw ereport(21, $c, 168, 'DefineAggregate')(errcode(50724996), errmsg("only ordered-set aggregates can be hypothetical"));
        }
        aggKind = AGGKIND_HYPOTHETICAL;
      }
    } else if (strcmp(defel.defname, $("stype")) === 0) {
      transType = defGetTypeName(defel);
    } else if (strcmp(defel.defname, $("stype1")) === 0) {
      transType = defGetTypeName(defel);
    } else if (strcmp(defel.defname, $("sspace")) === 0) {
      transSpace = defGetInt32(defel);
    } else if (strcmp(defel.defname, $("mstype")) === 0) {
      mtransType = defGetTypeName(defel);
    } else if (strcmp(defel.defname, $("msspace")) === 0) {
      mtransSpace = defGetInt32(defel);
    } else if (strcmp(defel.defname, $("initcond")) === 0) {
      initval = defGetString(defel);
    } else if (strcmp(defel.defname, $("initcond1")) === 0) {
      initval = defGetString(defel);
    } else if (strcmp(defel.defname, $("minitcond")) === 0) {
      minitval = defGetString(defel);
    } else if (strcmp(defel.defname, $("parallel")) === 0) {
      parallel = defGetString(defel);
    } else {
      ereport(19, $c, 193, 'DefineAggregate')?.(errcode(16801924), errmsg("aggregate attribute \"%s\" not recognized", defel.defname));
    }
  }
  // make sure we have our required definitions
  if (transType === null) {
    throw ereport(21, $c, 203, 'DefineAggregate')(errcode(50724996), errmsg("aggregate stype must be specified"));
  }
  if (transfuncName === null) {
    throw ereport(21, $c, 207, 'DefineAggregate')(errcode(50724996), errmsg("aggregate sfunc must be specified"));
  }
  // if mtransType is given, mtransfuncName and minvtransfuncName must be as
  // well; if not, then none of the moving-aggregate options should have
  // been given.
  if (mtransType !== null) {
    if (mtransfuncName === null) {
      throw ereport(21, $c, 219, 'DefineAggregate')(errcode(50724996), errmsg("aggregate msfunc must be specified when mstype is specified"));
    }
    if (minvtransfuncName === null) {
      throw ereport(21, $c, 223, 'DefineAggregate')(errcode(50724996), errmsg("aggregate minvfunc must be specified when mstype is specified"));
    }
  } else {
    if (mtransfuncName !== null) {
      throw ereport(21, $c, 230, 'DefineAggregate')(errcode(50724996), errmsg("aggregate msfunc must not be specified without mstype"));
    }
    if (minvtransfuncName !== null) {
      throw ereport(21, $c, 234, 'DefineAggregate')(errcode(50724996), errmsg("aggregate minvfunc must not be specified without mstype"));
    }
    if (mfinalfuncName !== null) {
      throw ereport(21, $c, 238, 'DefineAggregate')(errcode(50724996), errmsg("aggregate mfinalfunc must not be specified without mstype"));
    }
    if (mtransSpace !== 0) {
      throw ereport(21, $c, 242, 'DefineAggregate')(errcode(50724996), errmsg("aggregate msspace must not be specified without mstype"));
    }
    if (minitval !== null) {
      throw ereport(21, $c, 246, 'DefineAggregate')(errcode(50724996), errmsg("aggregate minitcond must not be specified without mstype"));
    }
  }
  // Default values for modify flags can only be determined once we know the
  // aggKind.
  if (finalfuncModify === 0) {
    finalfuncModify = toInt8(aggKind === AGGKIND_NORMAL ? AGGMODIFY_READ_ONLY : AGGMODIFY_READ_WRITE);
  }
  if (mfinalfuncModify === 0) {
    mfinalfuncModify = toInt8(aggKind === AGGKIND_NORMAL ? AGGMODIFY_READ_ONLY : AGGMODIFY_READ_WRITE);
  }
  // look up the aggregate's input datatype(s).
  if (oldstyle) {
    // Old style: use basetype parameter.  This supports aggregates of
    // zero or one input, with input type ANY meaning zero inputs.
    //
    // Historically we allowed the command to look like basetype = 'ANY'
    // so we must do a case-insensitive comparison for the name ANY. Ugh.
    if (baseType === null) {
      throw ereport(21, $c, 275, 'DefineAggregate')(errcode(50724996), errmsg("aggregate input type must be specified"));
    }
    const aggArgTypes = new Uint32Array(1);
    if (pg_strcasecmp(TypeNameToString(baseType), $("ANY")) === 0) {
      numArgs = 0;
      aggArgTypes[0] = InvalidOid;
    } else {
      numArgs = 1;
      aggArgTypes[0] = typenameTypeId(null, baseType);
    }
    parameterTypes[0] = buildoidvector(aggArgTypes, numArgs);
    allParameterTypes[0] = null;
    parameterModes[0] = null;
    parameterNames[0] = null;
    parameterDefaults[0] = null;
    variadicArgType[0] = InvalidOid;
  } else {
    // New style: args is a list of FunctionParameters (possibly zero of
    // 'em).  We share functioncmds.c's code for processing them.
    const requiredResultType = [0];
    if (baseType !== null) {
      throw ereport(21, $c, 305, 'DefineAggregate')(errcode(50724996), errmsg("basetype is redundant with aggregate input type specification"));
    }
    numArgs = list_length(args);
    interpret_function_parameter_list(pstate, args, InvalidOid, OBJECT_AGGREGATE, parameterTypes, null, allParameterTypes, parameterModes, parameterNames, null, parameterDefaults, variadicArgType, requiredResultType);
    // Parameter defaults are not currently allowed by the grammar
    // There shouldn't have been any OUT parameters, either
  }
  // look up the aggregate's transtype.
  //
  // transtype can't be a pseudo-type, since we need to be able to store
  // values of the transtype.  However, we can allow polymorphic transtype
  // in some cases (AggregateCreate will check).  Also, we allow "internal"
  // for functions that want to pass pointers to private data structures;
  // but allow that only to superusers, since you could crash the system (or
  // worse) by connecting up incompatible internal-using functions in an
  // aggregate.
  transTypeId = typenameTypeId(null, transType);
  transTypeType = get_typtype(transTypeId);
  if (transTypeType === TYPTYPE_PSEUDO && !(transTypeId === 2283 || transTypeId === 2277 || transTypeId === 2776 || transTypeId === 3500 || transTypeId === 3831 || transTypeId === 4537 || (transTypeId === 5077 || transTypeId === 5078 || transTypeId === 5079 || transTypeId === 5080 || transTypeId === 4538))) {
    if (transTypeId === INTERNALOID && superuser()) {
    } else {
      // okay
      throw ereport(21, $c, 348, 'DefineAggregate')(errcode(50724996), errmsg("aggregate transition data type cannot be %s", format_type_be(transTypeId)));
    }
  }
  if (serialfuncName !== null && deserialfuncName !== null) {
    // Serialization is only needed/allowed for transtype INTERNAL.
    if (transTypeId !== INTERNALOID) {
      throw ereport(21, $c, 360, 'DefineAggregate')(errcode(50724996), errmsg("serialization functions may be specified only when the aggregate transition data type is %s", format_type_be(2281)));
    }
  } else if (serialfuncName !== null || deserialfuncName !== null) {
    // Cannot specify one function without the other.
    throw ereport(21, $c, 370, 'DefineAggregate')(errcode(50724996), errmsg("must specify both or neither of serialization and deserialization functions"));
  }
  // If a moving-aggregate transtype is specified, look that up.  Same
  // restrictions as for transtype.
  if (mtransType) {
    mtransTypeId = typenameTypeId(null, mtransType);
    mtransTypeType = get_typtype(mtransTypeId);
    if (mtransTypeType === TYPTYPE_PSEUDO && !(mtransTypeId === 2283 || mtransTypeId === 2277 || mtransTypeId === 2776 || mtransTypeId === 3500 || mtransTypeId === 3831 || mtransTypeId === 4537 || (mtransTypeId === 5077 || mtransTypeId === 5078 || mtransTypeId === 5079 || mtransTypeId === 5080 || mtransTypeId === 4538))) {
      if (mtransTypeId === INTERNALOID && superuser()) {
      } else {
        // okay
        throw ereport(21, $c, 389, 'DefineAggregate')(errcode(50724996), errmsg("aggregate transition data type cannot be %s", format_type_be(mtransTypeId)));
      }
    }
  }
  // If we have an initval, and it's not for a pseudotype (particularly a
  // polymorphic type), make sure it's acceptable to the type's input
  // function.  We will store the initval as text, because the input
  // function isn't necessarily immutable (consider "now" for timestamp),
  // and we want to use the runtime not creation-time interpretation of the
  // value.  However, if it's an incorrect value it seems much more
  // user-friendly to complain at CREATE AGGREGATE time.
  if (initval !== null && transTypeType !== TYPTYPE_PSEUDO) {
    const typinput = [0];
    const typioparam = [0];
    getTypeInputInfo(transTypeId, typinput, typioparam);
    OidInputFunctionCall(typinput[0], initval, typioparam[0], -1);
  }
  // Likewise for moving-aggregate initval.
  if (minitval !== null && mtransTypeType !== TYPTYPE_PSEUDO) {
    const typinput = [0];
    const typioparam = [0];
    getTypeInputInfo(mtransTypeId, typinput, typioparam);
    OidInputFunctionCall(typinput[0], minitval, typioparam[0], -1);
  }
  if (parallel) {
    if (strcmp(parallel, $("safe")) === 0) {
      proparallel = PROPARALLEL_SAFE;
    } else if (strcmp(parallel, $("restricted")) === 0) {
      proparallel = PROPARALLEL_RESTRICTED;
    } else if (strcmp(parallel, $("unsafe")) === 0) {
      proparallel = PROPARALLEL_UNSAFE;
    } else {
      throw ereport(21, $c, 435, 'DefineAggregate')(errcode(16801924), errmsg("parameter \"parallel\" must be SAFE, RESTRICTED, or UNSAFE"));
    }
  }
  // Most of the argument-checking is done inside of AggregateCreate
  return AggregateCreate(aggName[0], aggNamespace, replace, aggKind, numArgs, numDirectArgs, parameterTypes[0], allParameterTypes[0] ?? 0, parameterModes[0] ?? 0, parameterNames[0] ?? 0, parameterDefaults[0], variadicArgType[0], transfuncName, finalfuncName, combinefuncName, serialfuncName, deserialfuncName, mtransfuncName, minvtransfuncName, mfinalfuncName, finalfuncExtraArgs, mfinalfuncExtraArgs, finalfuncModify, mfinalfuncModify, sortoperatorName, supportfuncName, transTypeId, transSpace, mtransTypeId, mtransSpace, initval, minitval, proparallel);
  // aggregate name
  // namespace
  // step function name
  // final function name
  // combine function name
  // serial function name
  // deserial function name
  // fwd trans function name
  // inv trans function name
  // final function name
  // sort operator name
  // planner support func name
  // transition data type
  // transition space
  // transition data type
  // transition space
  // initial condition
  // initial condition
  // parallel safe?
}

/** Convert the string form of [m]finalfunc_modify to the catalog representation */
export function extractModify(defel: DefElem): number {
  const val: Ptr = defGetString(defel);
  if (strcmp(val, $("read_only")) === 0) {
    return AGGMODIFY_READ_ONLY;
  }
  if (strcmp(val, $("shareable")) === 0) {
    return AGGMODIFY_SHAREABLE;
  }
  if (strcmp(val, $("read_write")) === 0) {
    return AGGMODIFY_READ_WRITE;
  }
  throw ereport(21, $c, 492, 'extractModify')(errcode(16801924), errmsg("parameter \"%s\" must be READ_ONLY, SHAREABLE, or READ_WRITE", defel.defname));
  return 0; // keep compiler quiet
}
