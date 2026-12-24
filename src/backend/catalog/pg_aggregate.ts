// pg_aggregate.c
//   routines to support manipulation of the pg_aggregate relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_aggregate.c
import { heap_form_tuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { aclcheck_error, aclcheck_error_type, object_aclcheck } from './aclchk.ts';
import { add_exact_object_address, free_object_addresses, new_object_addresses, record_object_address_dependencies } from './dependency.ts';
import { CatalogTupleInsert, CatalogTupleUpdate } from './indexing.ts';
import { NameListToString } from './namespace.ts';
import { ProcedureCreate } from './pg_proc.ts';
import { IsBinaryCoercible, check_valid_internal_signature, check_valid_polymorphic_signature, enforce_generic_type_consistency } from '../parser/parse_coerce.ts';
import { func_get_detail, func_signature_string } from '../parser/parse_func.ts';
import { LookupOperName } from '../parser/parse_oper.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { func_strict, get_func_name } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errdetail_internal, errmsg, errmsg_plural } from '../utils/error/elog.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_aggregate } from '../../include/catalog/pg_aggregate.ts';
import { AGGKIND_HYPOTHETICAL, AggregateRelationId, Anum_pg_aggregate_aggcombinefn, Anum_pg_aggregate_aggdeserialfn, Anum_pg_aggregate_aggfinalextra, Anum_pg_aggregate_aggfinalfn, Anum_pg_aggregate_aggfinalmodify, Anum_pg_aggregate_aggfnoid, Anum_pg_aggregate_agginitval, Anum_pg_aggregate_aggkind, Anum_pg_aggregate_aggmfinalextra, Anum_pg_aggregate_aggmfinalfn, Anum_pg_aggregate_aggmfinalmodify, Anum_pg_aggregate_aggminitval, Anum_pg_aggregate_aggminvtransfn, Anum_pg_aggregate_aggmtransfn, Anum_pg_aggregate_aggmtransspace, Anum_pg_aggregate_aggmtranstype, Anum_pg_aggregate_aggnumdirectargs, Anum_pg_aggregate_aggserialfn, Anum_pg_aggregate_aggsortop, Anum_pg_aggregate_aggtransfn, Anum_pg_aggregate_aggtransspace, Anum_pg_aggregate_aggtranstype, Natts_pg_aggregate } from '../../include/catalog/pg_aggregate_d.ts';
import { INTERNALlanguageId } from '../../include/catalog/pg_language_d.ts';
import { FormData_pg_proc } from '../../include/catalog/pg_proc.ts';
import { PROKIND_AGGREGATE, PROVOLATILE_IMMUTABLE, ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { ANYOID, BYTEAOID, INTERNALOID, TypeRelationId } from '../../include/catalog/pg_type_d.ts';
import { AGGFNOID, PROCOID } from '../../include/catalog/syscache_ids.ts';
import { ACL_EXECUTE, ACL_USAGE, OBJECT_FUNCTION } from '../../include/nodes/parsenodes.ts';
import { FUNCDETAIL_NORMAL } from '../../include/parser/parse_func.ts';
import { FUNC_MAX_ARGS } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { $, Arr, Datum, Ptr, assignAs, compareAs, copyNumbers, newArray, numbers, subArr, toInt16 } from '../../runtime/c.ts';
import { BoolGetDatum, CharGetDatum, Int16GetDatum, Int32GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import type { ObjectAddresses } from './dependency.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { oidvector } from '../../include/c.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { FuncDetailCode } from '../../include/parser/parse_func.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'pg_aggregate.c';

/** AggregateCreate */
export function AggregateCreate(aggName: Ptr, aggNamespace: Oid, replace: boolean, aggKind: number, numArgs: number, numDirectArgs: number, parameterTypes: oidvector, allParameterTypes: Datum, parameterModes: Datum, parameterNames: Datum, parameterDefaults: List, variadicArgType: Oid, aggtransfnName: List, aggfinalfnName: List, aggcombinefnName: List, aggserialfnName: List, aggdeserialfnName: List, aggmtransfnName: List, aggminvtransfnName: List, aggmfinalfnName: List, finalfnExtraArgs: boolean, mfinalfnExtraArgs: boolean, finalfnModify: number, mfinalfnModify: number, aggsortopName: List, aggsupportfuncName: List, aggTransType: Oid, aggTransSpace: number, aggmTransType: Oid, aggmTransSpace: number, agginitval: Ptr, aggminitval: Ptr, proparallel: number): ObjectAddress {
  let aggdesc: RelationData = null;
  let tup: HeapTupleData = null;
  let oldtup: HeapTupleData = null;
  let proc: FormData_pg_proc = null;
  let transfn: Oid = 0;
  let finalfn: Oid = InvalidOid; // can be omitted
  let combinefn: Oid = InvalidOid; // can be omitted
  let serialfn: Oid = InvalidOid; // can be omitted
  let deserialfn: Oid = InvalidOid; // can be omitted
  let mtransfn: Oid = InvalidOid; // can be omitted
  let minvtransfn: Oid = InvalidOid; // can be omitted
  let mfinalfn: Oid = InvalidOid; // can be omitted
  let sortop: Oid = InvalidOid; // can be omitted
  let supportfn: Oid = InvalidOid; // can be omitted
  const aggArgTypes: Arr<Oid> = parameterTypes.values;
  let mtransIsStrict: boolean = false;
  const rettype = [0];
  const finaltype = [0];
  let nargs_transfn: number = 0;
  let nargs_finalfn: number = 0;
  let procOid: Oid = 0;
  let tupDesc: TupleDescData = null;
  let detailmsg: Ptr = null;
  let i: number = 0;
  let addrs: ObjectAddresses = null;
  let aclresult: AclResult = 0;
  // sanity checks (caller should have caught these)
  if (aggName === null) {
    throw elog(21, $c, 115, 'AggregateCreate')("no aggregate name supplied");
  }
  if (aggtransfnName === null) {
    throw elog(21, $c, 118, 'AggregateCreate')("aggregate must have a transition function");
  }
  if (numDirectArgs < 0 || numDirectArgs > numArgs) {
    throw elog(21, $c, 121, 'AggregateCreate')("incorrect number of direct arguments for aggregate");
  }
  // Aggregates can have at most FUNC_MAX_ARGS-1 args, else the transfn
  // and/or finalfn will be unrepresentable in pg_proc.  We must check now
  // to protect fixed-size arrays here and possibly in called functions.
  if (numArgs < 0 || numArgs > FUNC_MAX_ARGS - 1) {
    throw ereport(21, $c, 129, 'AggregateCreate')(errcode(50856197), errmsg_plural($("aggregates cannot have more than %d argument"), $("aggregates cannot have more than %d arguments"), 99, 99));
  }
  // If transtype is polymorphic, must have polymorphic argument also; else
  // we will have no way to deduce the actual transtype.
  detailmsg = check_valid_polymorphic_signature(aggTransType, aggArgTypes, numArgs);
  if (detailmsg) {
    throw ereport(21, $c, 144, 'AggregateCreate')(errcode(50724996), errmsg("cannot determine transition data type"), errdetail_internal("%s", detailmsg));
  }
  // Likewise for moving-aggregate transtype, if any
  if (aggmTransType !== 0) {
    detailmsg = check_valid_polymorphic_signature(aggmTransType, aggArgTypes, numArgs);
    if (detailmsg) {
      throw ereport(21, $c, 158, 'AggregateCreate')(errcode(50724996), errmsg("cannot determine transition data type"), errdetail_internal("%s", detailmsg));
    }
  }
  // An ordered-set aggregate that is VARIADIC must be VARIADIC ANY.  In
  // principle we could support regular variadic types, but it would make
  // things much more complicated because we'd have to assemble the correct
  // subsets of arguments into array values.  Since no standard aggregates
  // have use for such a case, we aren't bothering for now.
  if (aggKind !== 110 /* 'n' */ && variadicArgType !== 0 && variadicArgType !== ANYOID) {
    throw ereport(21, $c, 173, 'AggregateCreate')(errcode(1088), errmsg("a variadic ordered-set aggregate must use VARIADIC type ANY"));
  }
  // If it's a hypothetical-set aggregate, there must be at least as many
  // direct arguments as aggregated ones, and the last N direct arguments
  // must match the aggregated ones in type.  (We have to check this again
  // when the aggregate is called, in case ANY is involved, but it makes
  // sense to reject the aggregate definition now if the declared arg types
  // don't match up.)  It's unconditionally OK if numDirectArgs == numArgs,
  // indicating that the grammar merged identical VARIADIC entries from both
  // lists.  Otherwise, if the agg is VARIADIC, then we had VARIADIC only on
  // the aggregated side, which is not OK.  Otherwise, insist on the last N
  // parameter types on each side matching exactly.
  if (aggKind === AGGKIND_HYPOTHETICAL && numDirectArgs < numArgs) {
    const numAggregatedArgs: number = numArgs - numDirectArgs;
    if (variadicArgType !== 0 || numDirectArgs < numAggregatedArgs || compareAs(subArr(aggArgTypes, numDirectArgs - numAggregatedArgs), "u32", subArr(aggArgTypes, numDirectArgs), "u32", numAggregatedArgs * 4) !== 0) {
      throw ereport(21, $c, 199, 'AggregateCreate')(errcode(50724996), errmsg("a hypothetical-set aggregate must have direct arguments matching its aggregated arguments"));
    }
  }
  const fnArgs = numbers(Uint32Array, 100);
  // Find the transfn.  For ordinary aggs, it takes the transtype plus all
  // aggregate arguments.  For ordered-set aggs, it takes the transtype plus
  // all aggregated args, but not direct args.  However, we have to treat
  // specially the case where a trailing VARIADIC item is considered to
  // cover both direct and aggregated args.
  if (aggKind !== 110 /* 'n' */) {
    if (numDirectArgs < numArgs) {
      nargs_transfn = numArgs - numDirectArgs + 1;
    } else {
      // special case with VARIADIC last arg
      nargs_transfn = 2;
    }
    fnArgs[0] = aggTransType;
    copyNumbers(fnArgs, 1, aggArgTypes, numArgs - (nargs_transfn - 1), "u32", (nargs_transfn - 1) * 4);
  } else {
    nargs_transfn = numArgs + 1;
    fnArgs[0] = aggTransType;
    copyNumbers(fnArgs, 1, aggArgTypes, 0, "u32", numArgs * 4);
  }
  transfn = lookup_agg_function(aggtransfnName, nargs_transfn, fnArgs, variadicArgType, rettype);
  // Return type of transfn (possibly after refinement by
  // enforce_generic_type_consistency, if transtype isn't polymorphic) must
  // exactly match declared transtype.
  //
  // In the non-polymorphic-transtype case, it might be okay to allow a
  // rettype that's binary-coercible to transtype, but I'm not quite
  // convinced that it's either safe or useful.  When transtype is
  // polymorphic we *must* demand exact equality.
  if (rettype[0] !== aggTransType) {
    throw ereport(21, $c, 246, 'AggregateCreate')(errcode(67141764), errmsg("return type of transition function %s is not %s", NameListToString(aggtransfnName), format_type_be(aggTransType)));
  }
  tup = SearchSysCache1(PROCOID, ObjectIdGetDatum(transfn));
  if (tup === null) {
    throw elog(21, $c, 254, 'AggregateCreate')("cache lookup failed for function %u", transfn);
  }
  proc = FormData_pg_proc.of(GETSTRUCT(tup));
  // If the transfn is strict and the initval is NULL, make sure first input
  // type and transtype are the same (or at least binary-compatible), so
  // that it's OK to use the first input value as the initial transValue.
  if (proc.proisstrict && agginitval === null) {
    if (numArgs < 1 || !IsBinaryCoercible(aggArgTypes[0], aggTransType)) {
      throw ereport(21, $c, 266, 'AggregateCreate')(errcode(50724996), errmsg("must not omit initial value when transition function is strict and transition type is not compatible with input type"));
    }
  }
  ReleaseSysCache(tup);
  // handle moving-aggregate transfn, if supplied
  if (aggmtransfnName) {
    // The arguments are the same as for the regular transfn, except that
    // the transition data type might be different.  So re-use the fnArgs
    // values set up above, except for that one.
    fnArgs[0] = aggmTransType;
    mtransfn = lookup_agg_function(aggmtransfnName, nargs_transfn, fnArgs, variadicArgType, rettype);
    // As above, return type must exactly match declared mtranstype.
    if (rettype[0] !== aggmTransType) {
      throw ereport(21, $c, 290, 'AggregateCreate')(errcode(67141764), errmsg("return type of transition function %s is not %s", NameListToString(aggmtransfnName), format_type_be(aggmTransType)));
    }
    tup = SearchSysCache1(PROCOID, ObjectIdGetDatum(mtransfn));
    if (tup === null) {
      throw elog(21, $c, 298, 'AggregateCreate')("cache lookup failed for function %u", mtransfn);
    }
    proc = FormData_pg_proc.of(GETSTRUCT(tup));
    // If the mtransfn is strict and the minitval is NULL, check first
    // input type and mtranstype are binary-compatible.
    if (proc.proisstrict && aggminitval === null) {
      if (numArgs < 1 || !IsBinaryCoercible(aggArgTypes[0], aggmTransType)) {
        throw ereport(21, $c, 309, 'AggregateCreate')(errcode(50724996), errmsg("must not omit initial value when transition function is strict and transition type is not compatible with input type"));
      }
    }
    // Remember if mtransfn is strict; we may need this below
    mtransIsStrict = proc.proisstrict;
    ReleaseSysCache(tup);
  }
  // handle minvtransfn, if supplied
  if (aggminvtransfnName) {
    // This must have the same number of arguments with the same types as
    // the forward transition function, so just re-use the fnArgs data.
    minvtransfn = lookup_agg_function(aggminvtransfnName, nargs_transfn, fnArgs, variadicArgType, rettype);
    // As above, return type must exactly match declared mtranstype.
    if (rettype[0] !== aggmTransType) {
      throw ereport(21, $c, 335, 'AggregateCreate')(errcode(67141764), errmsg("return type of inverse transition function %s is not %s", NameListToString(aggminvtransfnName), format_type_be(aggmTransType)));
    }
    tup = SearchSysCache1(PROCOID, ObjectIdGetDatum(minvtransfn));
    if (tup === null) {
      throw elog(21, $c, 343, 'AggregateCreate')("cache lookup failed for function %u", minvtransfn);
    }
    proc = FormData_pg_proc.of(GETSTRUCT(tup));
    // We require the strictness settings of the forward and inverse
    // transition functions to agree.  This saves having to handle
    // assorted special cases at execution time.
    if (proc.proisstrict !== mtransIsStrict) {
      throw ereport(21, $c, 352, 'AggregateCreate')(errcode(50724996), errmsg("strictness of aggregate's forward and inverse transition functions must match"));
    }
    ReleaseSysCache(tup);
  }
  // handle finalfn, if supplied
  if (aggfinalfnName) {
    // If finalfnExtraArgs is specified, the transfn takes the transtype
    // plus all args; otherwise, it just takes the transtype plus any
    // direct args.  (Non-direct args are useless at runtime, and are
    // actually passed as NULLs, but we may need them in the function
    // signature to allow resolution of a polymorphic agg's result type.)
    let ffnVariadicArgType: Oid = variadicArgType;
    fnArgs[0] = aggTransType;
    copyNumbers(fnArgs, 1, aggArgTypes, 0, "u32", numArgs * 4);
    if (finalfnExtraArgs) {
      nargs_finalfn = numArgs + 1;
    } else {
      nargs_finalfn = numDirectArgs + 1;
      if (numDirectArgs < numArgs) {
        // variadic argument doesn't affect finalfn
        ffnVariadicArgType = InvalidOid;
      }
    }
    finalfn = lookup_agg_function(aggfinalfnName, nargs_finalfn, fnArgs, ffnVariadicArgType, finaltype);
    // When finalfnExtraArgs is specified, the finalfn will certainly be
    // passed at least one null argument, so complain if it's strict.
    // Nothing bad would happen at runtime (you'd just get a null result),
    // but it's surely not what the user wants, so let's complain now.
    if (finalfnExtraArgs && func_strict(finalfn)) {
      throw ereport(21, $c, 396, 'AggregateCreate')(errcode(50724996), errmsg("final function with extra arguments must not be declared STRICT"));
    }
  } else {
    // If no finalfn, aggregate result type is type of the state value
    finaltype[0] = aggTransType;
  }
  // handle the combinefn, if supplied
  if (aggcombinefnName) {
    const combineType = [0];
    // Combine function must have 2 arguments, each of which is the trans
    // type.  VARIADIC doesn't affect it.
    fnArgs[0] = aggTransType;
    fnArgs[1] = aggTransType;
    combinefn = lookup_agg_function(aggcombinefnName, 2, fnArgs, InvalidOid, combineType);
    // Ensure the return type matches the aggregate's trans type
    if (combineType[0] !== aggTransType) {
      throw ereport(21, $c, 427, 'AggregateCreate')(errcode(67141764), errmsg("return type of combine function %s is not %s", NameListToString(aggcombinefnName), format_type_be(aggTransType)));
    }
    // A combine function to combine INTERNAL states must accept nulls and
    // ensure that the returned state is in the correct memory context. We
    // cannot directly check the latter, but we can check the former.
    if (aggTransType === INTERNALOID && func_strict(combinefn)) {
      throw ereport(21, $c, 439, 'AggregateCreate')(errcode(50724996), errmsg("combine function with transition type %s must not be declared STRICT", format_type_be(aggTransType)));
    }
  }
  // Validate the serialization function, if present.
  if (aggserialfnName) {
    // signature is always serialize(internal) returns bytea
    fnArgs[0] = INTERNALOID;
    serialfn = lookup_agg_function(aggserialfnName, 1, fnArgs, InvalidOid, rettype);
    if (rettype[0] !== BYTEAOID) {
      throw ereport(21, $c, 458, 'AggregateCreate')(errcode(67141764), errmsg("return type of serialization function %s is not %s", NameListToString(aggserialfnName), format_type_be(17)));
    }
  }
  // Validate the deserialization function, if present.
  if (aggdeserialfnName) {
    // signature is always deserialize(bytea, internal) returns internal
    fnArgs[0] = BYTEAOID;
    fnArgs[1] = INTERNALOID; // dummy argument for type safety
    deserialfn = lookup_agg_function(aggdeserialfnName, 2, fnArgs, InvalidOid, rettype);
    if (rettype[0] !== INTERNALOID) {
      throw ereport(21, $c, 479, 'AggregateCreate')(errcode(67141764), errmsg("return type of deserialization function %s is not %s", NameListToString(aggdeserialfnName), format_type_be(2281)));
    }
  }
  // If finaltype (i.e. aggregate return type) is polymorphic, inputs must
  // be polymorphic also, else parser will fail to deduce result type.
  // (Note: given the previous test on transtype and inputs, this cannot
  // happen, unless someone has snuck a finalfn definition into the catalogs
  // that itself violates the rule against polymorphic result with no
  // polymorphic input.)
  detailmsg = check_valid_polymorphic_signature(finaltype[0], aggArgTypes, numArgs);
  if (detailmsg) {
    throw ereport(21, $c, 498, 'AggregateCreate')(errcode(67141764), errmsg("cannot determine result data type"), errdetail_internal("%s", detailmsg));
  }
  // Also, the return type can't be INTERNAL unless there's at least one
  // INTERNAL argument.  This is the same type-safety restriction we enforce
  // for regular functions, but at the level of aggregates.  We must test
  // this explicitly because we allow INTERNAL as the transtype.
  detailmsg = check_valid_internal_signature(finaltype[0], aggArgTypes, numArgs);
  if (detailmsg) {
    throw ereport(21, $c, 513, 'AggregateCreate')(errcode(50724996), errmsg("unsafe use of pseudo-type \"internal\""), errdetail_internal("%s", detailmsg));
  }
  // If a moving-aggregate implementation is supplied, look up its finalfn
  // if any, and check that the implied aggregate result type matches the
  // plain implementation.
  if (aggmTransType !== 0) {
    // handle finalfn, if supplied
    if (aggmfinalfnName) {
      // The arguments are figured the same way as for the regular
      // finalfn, but using aggmTransType and mfinalfnExtraArgs.
      let ffnVariadicArgType: Oid = variadicArgType;
      fnArgs[0] = aggmTransType;
      copyNumbers(fnArgs, 1, aggArgTypes, 0, "u32", numArgs * 4);
      if (mfinalfnExtraArgs) {
        nargs_finalfn = numArgs + 1;
      } else {
        nargs_finalfn = numDirectArgs + 1;
        if (numDirectArgs < numArgs) {
          // variadic argument doesn't affect finalfn
          ffnVariadicArgType = InvalidOid;
        }
      }
      mfinalfn = lookup_agg_function(aggmfinalfnName, nargs_finalfn, fnArgs, ffnVariadicArgType, rettype);
      // As above, check strictness if mfinalfnExtraArgs is given
      if (mfinalfnExtraArgs && func_strict(mfinalfn)) {
        throw ereport(21, $c, 554, 'AggregateCreate')(errcode(50724996), errmsg("final function with extra arguments must not be declared STRICT"));
      }
    } else {
      // If no finalfn, aggregate result type is type of the state value
      rettype[0] = aggmTransType;
    }
    if (rettype[0] !== finaltype[0]) {
      throw ereport(21, $c, 567, 'AggregateCreate')(errcode(50724996), errmsg("moving-aggregate implementation returns type %s, but plain implementation returns type %s", format_type_be(rettype[0]), format_type_be(finaltype[0])));
    }
  }
  // handle sortop, if supplied
  if (aggsortopName) {
    if (numArgs !== 1) {
      throw ereport(21, $c, 578, 'AggregateCreate')(errcode(50724996), errmsg("sort operator can only be specified for single-argument aggregates"));
    }
    sortop = LookupOperName(null, aggsortopName, aggArgTypes[0], aggArgTypes[0], false, -1);
  }
  // Validate the planner support function, if present.
  if (aggsupportfuncName) {
    // signature is always support(internal) returns internal
    fnArgs[0] = INTERNALOID;
    supportfn = lookup_agg_function(aggsupportfuncName, 1, fnArgs, InvalidOid, rettype);
    if (rettype[0] !== INTERNALOID) {
      throw ereport(21, $c, 599, 'AggregateCreate')(errcode(67141764), errmsg("return type of support function %s is not %s", NameListToString(aggsupportfuncName), format_type_be(2281)));
    }
    // Specifying a support function requires superuser, same as in CREATE
    // FUNCTION.
    if (!superuser()) {
      throw ereport(21, $c, 610, 'AggregateCreate')(errcode(16797828), errmsg("must be superuser to specify a support function"));
    }
  }
  // permission checks on used types
  for (i = 0; i < numArgs; i++) {
    aclresult = object_aclcheck(TypeRelationId, aggArgTypes[i], GetUserId(), 256n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error_type(aclresult, aggArgTypes[i]);
    }
  }
  aclresult = object_aclcheck(TypeRelationId, aggTransType, GetUserId(), 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error_type(aclresult, aggTransType);
  }
  if (aggmTransType !== 0) {
    aclresult = object_aclcheck(TypeRelationId, aggmTransType, GetUserId(), 256n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error_type(aclresult, aggmTransType);
    }
  }
  aclresult = object_aclcheck(TypeRelationId, finaltype[0], GetUserId(), 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error_type(aclresult, finaltype[0]);
  }
  let myself = new ObjectAddress();
  // Everything looks okay.  Try to create the pg_proc entry for the
  // aggregate.  (This could fail if there's already a conflicting entry.)
  assignAs(ObjectAddress, myself, ProcedureCreate(aggName, aggNamespace, replace, false, finaltype[0], GetUserId(), INTERNALlanguageId, InvalidOid, $("aggregate_dummy"), null, null, PROKIND_AGGREGATE, false, false, false, PROVOLATILE_IMMUTABLE, proparallel, parameterTypes, allParameterTypes, parameterModes, parameterNames, parameterDefaults, 0, null, 0, supportfn, Math.fround(1), Math.fround(0)));
  // maybe replacement
  // doesn't return a set
  // returnType
  // proowner
  // languageObjectId
  // no validator
  // placeholder (no such proc)
  // probin
  // prosqlbody
  // security invoker (currently not
  // definable for agg)
  // isLeakProof
  // isStrict (not needed for agg)
  // volatility (not needed
  // for agg)
  // paramTypes
  // allParamTypes
  // parameterModes
  // parameterNames
  // parameterDefaults
  // trftypes
  // trfoids
  // proconfig
  // prosupport
  // procost
  // prorows
  procOid = myself.objectId;
  // Okay to create the pg_aggregate entry.
  aggdesc = table_open(AggregateRelationId, RowExclusiveLock);
  tupDesc = aggdesc.rd_att;
  const replaces = newArray(22, false);
  const values = newArray<Datum>(22, 0);
  const nulls = newArray(22, false);
  // initialize nulls and values
  for (i = 0; i < Natts_pg_aggregate; i++) {
    nulls[i] = false;
    values[i] = 0;
    replaces[i] = true;
  }
  values[Anum_pg_aggregate_aggfnoid - 1] = ObjectIdGetDatum(procOid);
  values[Anum_pg_aggregate_aggkind - 1] = CharGetDatum(aggKind);
  values[Anum_pg_aggregate_aggnumdirectargs - 1] = Int16GetDatum(toInt16(numDirectArgs));
  values[Anum_pg_aggregate_aggtransfn - 1] = ObjectIdGetDatum(transfn);
  values[Anum_pg_aggregate_aggfinalfn - 1] = ObjectIdGetDatum(finalfn);
  values[Anum_pg_aggregate_aggcombinefn - 1] = ObjectIdGetDatum(combinefn);
  values[Anum_pg_aggregate_aggserialfn - 1] = ObjectIdGetDatum(serialfn);
  values[Anum_pg_aggregate_aggdeserialfn - 1] = ObjectIdGetDatum(deserialfn);
  values[Anum_pg_aggregate_aggmtransfn - 1] = ObjectIdGetDatum(mtransfn);
  values[Anum_pg_aggregate_aggminvtransfn - 1] = ObjectIdGetDatum(minvtransfn);
  values[Anum_pg_aggregate_aggmfinalfn - 1] = ObjectIdGetDatum(mfinalfn);
  values[Anum_pg_aggregate_aggfinalextra - 1] = BoolGetDatum(finalfnExtraArgs);
  values[Anum_pg_aggregate_aggmfinalextra - 1] = BoolGetDatum(mfinalfnExtraArgs);
  values[Anum_pg_aggregate_aggfinalmodify - 1] = CharGetDatum(finalfnModify);
  values[Anum_pg_aggregate_aggmfinalmodify - 1] = CharGetDatum(mfinalfnModify);
  values[Anum_pg_aggregate_aggsortop - 1] = ObjectIdGetDatum(sortop);
  values[Anum_pg_aggregate_aggtranstype - 1] = ObjectIdGetDatum(aggTransType);
  values[Anum_pg_aggregate_aggtransspace - 1] = Int32GetDatum(aggTransSpace);
  values[Anum_pg_aggregate_aggmtranstype - 1] = ObjectIdGetDatum(aggmTransType);
  values[Anum_pg_aggregate_aggmtransspace - 1] = Int32GetDatum(aggmTransSpace);
  if (agginitval) {
    values[Anum_pg_aggregate_agginitval - 1] = cstring_to_text(agginitval) ?? 0;
  } else {
    nulls[Anum_pg_aggregate_agginitval - 1] = true;
  }
  if (aggminitval) {
    values[Anum_pg_aggregate_aggminitval - 1] = cstring_to_text(aggminitval) ?? 0;
  } else {
    nulls[Anum_pg_aggregate_aggminitval - 1] = true;
  }
  if (replace) {
    oldtup = SearchSysCache1(AGGFNOID, ObjectIdGetDatum(procOid));
  } else {
    oldtup = null;
  }
  if (oldtup !== null) {
    const oldagg: FormData_pg_aggregate = FormData_pg_aggregate.of(GETSTRUCT(oldtup));
    // If we're replacing an existing entry, we need to validate that
    // we're not changing anything that would break callers. Specifically
    // we must not change aggkind or aggnumdirectargs, which affect how an
    // aggregate call is treated in parse analysis.
    if (aggKind !== oldagg.aggkind) {
      throw ereport(21, $c, 736, 'AggregateCreate')(errcode(151027844), errmsg("cannot change routine kind"), oldagg.aggkind === 110 /* 'n' */ ? errdetail("\"%s\" is an ordinary aggregate function.", aggName) : oldagg.aggkind === 111 /* 'o' */ ? errdetail("\"%s\" is an ordered-set aggregate.", aggName) : oldagg.aggkind === 104 /* 'h' */ ? errdetail("\"%s\" is a hypothetical-set aggregate.", aggName) : 0);
    }
    if (numDirectArgs !== oldagg.aggnumdirectargs) {
      throw ereport(21, $c, 747, 'AggregateCreate')(errcode(50724996), errmsg("cannot change number of direct arguments of an aggregate function"));
    }
    replaces[Anum_pg_aggregate_aggfnoid - 1] = false;
    replaces[Anum_pg_aggregate_aggkind - 1] = false;
    replaces[Anum_pg_aggregate_aggnumdirectargs - 1] = false;
    tup = heap_modify_tuple(oldtup, tupDesc, values, nulls, replaces);
    CatalogTupleUpdate(aggdesc, tup.t_self, tup);
    ReleaseSysCache(oldtup);
  } else {
    tup = heap_form_tuple(tupDesc, values, nulls);
    CatalogTupleInsert(aggdesc, tup);
  }
  table_close(aggdesc, RowExclusiveLock);
  // Create dependencies for the aggregate (above and beyond those already
  // made by ProcedureCreate).  Note: we don't need an explicit dependency
  // on aggTransType since we depend on it indirectly through transfn.
  // Likewise for aggmTransType using the mtransfn, if it exists.
  //
  // If we're replacing an existing definition, ProcedureCreate deleted all
  // our existing dependencies, so we have to do the same things here either
  // way.
  addrs = new_object_addresses();
  const referenced = new ObjectAddress();
  // Depends on transition function
  referenced.classId = 1255;
  referenced.objectId = transfn;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  // Depends on final function, if any
  if (finalfn !== 0) {
    referenced.classId = 1255;
    referenced.objectId = finalfn;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // Depends on combine function, if any
  if (combinefn !== 0) {
    referenced.classId = 1255;
    referenced.objectId = combinefn;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // Depends on serialization function, if any
  if (serialfn !== 0) {
    referenced.classId = 1255;
    referenced.objectId = serialfn;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // Depends on deserialization function, if any
  if (deserialfn !== 0) {
    referenced.classId = 1255;
    referenced.objectId = deserialfn;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // Depends on forward transition function, if any
  if (mtransfn !== 0) {
    referenced.classId = 1255;
    referenced.objectId = mtransfn;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // Depends on inverse transition function, if any
  if (minvtransfn !== 0) {
    referenced.classId = 1255;
    referenced.objectId = minvtransfn;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // Depends on final function, if any
  if (mfinalfn !== 0) {
    referenced.classId = 1255;
    referenced.objectId = mfinalfn;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // Depends on sort operator, if any
  if (sortop !== 0) {
    referenced.classId = 2617;
    referenced.objectId = sortop;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  record_object_address_dependencies(myself, addrs, DEPENDENCY_NORMAL);
  free_object_addresses(addrs);
  return myself;
}

/**
 * lookup_agg_function
 * common code for finding aggregate support functions
 *
 * fnName: possibly-schema-qualified function name
 * nargs, input_types: expected function argument types
 * variadicArgType: type of variadic argument if any, else InvalidOid
 *
 * Returns OID of function, and stores its return type into *rettype
 *
 * NB: must not scribble on input_types[], as we may re-use those
 */
export function lookup_agg_function(fnName: List, nargs: number, input_types: Arr<Oid>, variadicArgType: Oid, rettype: Arr<Oid>): Oid {
  const fnOid = [0];
  const retset = [false];
  const nvargs = [0];
  const vatype = [0];
  const true_oid_array = [null] as Arr<Arr<Oid>>;
  let fdresult: FuncDetailCode = 0;
  const fgc_flags = [0];
  let aclresult: AclResult = 0;
  let i: number = 0;
  // func_get_detail looks up the function in the catalogs, does
  // disambiguation for polymorphic functions, handles inheritance, and
  // returns the funcid and type and set or singleton status of the
  // function's return value.  it also returns the true argument types to
  // the function.
  fdresult = func_get_detail(fnName, null, null, nargs, input_types, false, false, false, fgc_flags, fnOid, rettype, retset, nvargs, vatype, true_oid_array, null);
  // only valid case is a normal function not returning a set
  if (fdresult !== FUNCDETAIL_NORMAL || fnOid[0] === 0) {
    throw ereport(21, $c, 890, 'lookup_agg_function')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(fnName, nargs, null, input_types)));
  }
  if (retset[0]) {
    throw ereport(21, $c, 896, 'lookup_agg_function')(errcode(67141764), errmsg("function %s returns a set", func_signature_string(fnName, nargs, null, input_types)));
  }
  // If the agg is declared to take VARIADIC ANY, the underlying functions
  // had better be declared that way too, else they may receive too many
  // parameters; but func_get_detail would have been happy with plain ANY.
  // (Probably nothing very bad would happen, but it wouldn't work as the
  // user expects.)  Other combinations should work without any special
  // pushups, given that we told func_get_detail not to expand VARIADIC.
  if (variadicArgType === ANYOID && vatype[0] !== ANYOID) {
    throw ereport(21, $c, 911, 'lookup_agg_function')(errcode(67141764), errmsg("function %s must accept VARIADIC ANY to be used in this aggregate", func_signature_string(fnName, nargs, null, input_types)));
  }
  // If there are any polymorphic types involved, enforce consistency, and
  // possibly refine the result type.  It's OK if the result is still
  // polymorphic at this point, though.
  rettype[0] = enforce_generic_type_consistency(input_types, true_oid_array[0], nargs, rettype[0], true);
  // func_get_detail will find functions requiring run-time argument type
  // coercion, but nodeAgg.c isn't prepared to deal with that
  for (i = 0; i < nargs; i++) {
    if (!IsBinaryCoercible(input_types[i], true_oid_array[0][i])) {
      throw ereport(21, $c, 935, 'lookup_agg_function')(errcode(67141764), errmsg("function %s requires run-time type coercion", func_signature_string(fnName, nargs, null, true_oid_array[0])));
    }
  }
  // Check aggregate creator has permission to call the function
  aclresult = object_aclcheck(ProcedureRelationId, fnOid[0], GetUserId(), 128n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(fnOid[0]));
  }
  return fnOid[0];
}
