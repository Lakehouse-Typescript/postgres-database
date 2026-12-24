// params.c
//   Support for finding the values associated with Param nodes.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/nodes/params.c
import { IsAbortedTransactionBlockState } from '../access/transam/xact.ts';
import { datumCopy, datumEstimateSpace, datumRestore, datumSerialize } from '../utils/adt/datum.ts';
import { getTypeOutputInfo, get_typcollation, get_typlenbyval } from '../utils/cache/lsyscache.ts';
import { errcontext_msg } from '../utils/error/elog.ts';
import { OidOutputFunctionCall } from '../utils/fmgr/fmgr.ts';
import { appendStringInfoStringQuoted } from '../utils/mb/stringinfo_mb.ts';
import { CurrentMemoryContext, MemoryContextDelete, add_size } from '../utils/mmgr/mcxt.ts';
import { appendStringInfo, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { T_Param } from '../../include/nodes/nodes.ts';
import { ParamExternData, ParamListInfoData } from '../../include/nodes/params.ts';
import { PARAM_EXTERN, Param } from '../../include/nodes/primnodes.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Ptr, allocSome, makeNode, peek, poke, scalarBox } from '../../runtime/c.ts';
import { AllocSetContextCreateInternal } from '../../runtime/memory.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamsErrorCbData } from '../../include/nodes/params.ts';
import type { ParamRef } from '../../include/nodes/parsenodes.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/**
 * Allocate and initialize a new ParamListInfo structure.
 *
 * To make a new structure for the "dynamic" way (with hooks), pass 0 for
 * numParams and set numParams manually.
 *
 * A default parserSetup function is supplied automatically.  Callers may
 * override it if they choose.  (Note that most use-cases for ParamListInfos
 * will never use the parserSetup function anyway.)
 */
export function makeParamList(numParams: number): ParamListInfoData {
  let retval: ParamListInfoData = null;
  let size: number = 0;
  size = 64 /* params */ + numParams * ParamExternData.$size;
  retval = allocSome(ParamListInfoData, size);
  retval.paramFetch = null;
  retval.paramFetchArg = null;
  retval.paramCompile = null;
  retval.paramCompileArg = null;
  retval.parserSetup = paramlist_parser_setup;
  retval.parserSetupArg = retval;
  retval.paramValuesStr = null;
  retval.numParams = numParams;
  return retval;
}

/**
 * Copy a ParamListInfo structure.
 *
 * The result is allocated in CurrentMemoryContext.
 *
 * Note: the intent of this function is to make a static, self-contained
 * set of parameter values.  If dynamic parameter hooks are present, we
 * intentionally do not copy them into the result.  Rather, we forcibly
 * instantiate all available parameter values and copy the datum values.
 *
 * paramValuesStr is not copied, either.
 */
export function copyParamList(from: ParamListInfoData): ParamListInfoData {
  let retval: ParamListInfoData = null;
  if (from === null || from.numParams <= 0) {
    return null;
  }
  retval = makeParamList(from.numParams);
  for (let i: number = 0; i < from.numParams; i++) {
    let oprm: ParamExternData = null;
    const nprm: ParamExternData = retval.params[i];
    const typLen = [0];
    const typByVal = [false];
    // give hook a chance in case parameter is dynamic
    if (from.paramFetch !== null) {
      const prmdata = new ParamExternData();
      oprm = from.paramFetch(from, i + 1, false, prmdata);
    } else {
      oprm = from.params[i];
    }
    // flat-copy the parameter info
    nprm.$set(oprm);
    // need datumCopy in case it's a pass-by-reference datatype
    if (nprm.isnull || nprm.ptype === 0) {
      continue;
    }
    get_typlenbyval(nprm.ptype, typLen, typByVal);
    nprm.value = datumCopy(nprm.value, typByVal[0], typLen[0]);
  }
  return retval;
}

/**
 * Set up to parse a query containing references to parameters
 * sourced from a ParamListInfo.
 */
export function paramlist_parser_setup(pstate: ParseState, arg: any): void {
  pstate.p_paramref_hook = paramlist_param_ref;
  // no need to use p_coerce_param_hook
  pstate.p_ref_hook_state = arg;
}

/** Transform a ParamRef using parameter type data from a ParamListInfo. */
export function paramlist_param_ref(pstate: ParseState, pref: ParamRef): Node {
  const paramLI: ParamListInfoData = pstate.p_ref_hook_state;
  const paramno: number = pref.number;
  let prm: ParamExternData = null;
  let param: Param = null;
  // check parameter number is valid
  if (paramno <= 0 || paramno > paramLI.numParams) {
    return null;
  }
  // give hook a chance in case parameter is dynamic
  if (paramLI.paramFetch !== null) {
    const prmdata = new ParamExternData();
    prm = paramLI.paramFetch(paramLI, paramno, false, prmdata);
  } else {
    prm = paramLI.params[paramno - 1];
  }
  if (prm.ptype === 0) {
    return null;
  }
  param = makeNode(Param, T_Param);
  param.paramkind = PARAM_EXTERN;
  param.paramid = paramno;
  param.paramtype = prm.ptype;
  param.paramtypmod = -1;
  param.paramcollid = get_typcollation(param.paramtype);
  param.location = pref.location;
  return param as any as Node;
}

/** Estimate the amount of space required to serialize a ParamListInfo. */
export function EstimateParamListSpace(paramLI: ParamListInfoData): number {
  let sz: number = 4;
  if (paramLI === null || paramLI.numParams <= 0) {
    return sz;
  }
  for (let i: number = 0; i < paramLI.numParams; i++) {
    let prm: ParamExternData = null;
    let typeOid: Oid = 0;
    const typLen = [0];
    const typByVal = [false];
    // give hook a chance in case parameter is dynamic
    if (paramLI.paramFetch !== null) {
      const prmdata = new ParamExternData();
      prm = paramLI.paramFetch(paramLI, i + 1, false, prmdata);
    } else {
      prm = paramLI.params[i];
    }
    typeOid = prm.ptype;
    sz = add_size(sz, 4); // space for type OID
    sz = add_size(sz, 2); // space for pflags
    // space for datum/isnull
    if (typeOid !== 0) {
      get_typlenbyval(typeOid, typLen, typByVal);
    } else {
      // If no type OID, assume by-value, like copyParamList does.
      typLen[0] = 8;
      typByVal[0] = true;
    }
    sz = add_size(sz, datumEstimateSpace(prm.value, prm.isnull, typByVal[0], typLen[0]));
  }
  return sz;
}

/**
 * Serialize a ParamListInfo structure into caller-provided storage.
 *
 * We write the number of parameters first, as a 4-byte integer, and then
 * write details for each parameter in turn.  The details for each parameter
 * consist of a 4-byte type OID, 2 bytes of flags, and then the datum as
 * serialized by datumSerialize().  The caller is responsible for ensuring
 * that there is enough storage to store the number of bytes that will be
 * written; use EstimateParamListSpace to find out how many will be needed.
 * *start_address is updated to point to the byte immediately following those
 * written.
 *
 * RestoreParamList can be used to recreate a ParamListInfo based on the
 * serialized representation; this will be a static, self-contained copy
 * just as copyParamList would create.
 *
 * paramValuesStr is not included.
 */
export function SerializeParamList(paramLI: ParamListInfoData, start_address: Arr<Ptr>): void {
  const nparams = scalarBox("i32", 0);
  // Write number of parameters.
  if (paramLI === null || paramLI.numParams <= 0) {
    nparams[0] = 0;
  } else {
    nparams[0] = paramLI.numParams;
  }
  poke(start_address[0], "i32", nparams[0]);
  start_address[0] = start_address[0].$add(4);
  // Write each parameter in turn.
  for (let i: number = 0; i < nparams[0]; i++) {
    let prm: ParamExternData = null;
    const typeOid = scalarBox("u32", 0);
    const typLen = [0];
    const typByVal = [false];
    // give hook a chance in case parameter is dynamic
    if (paramLI.paramFetch !== null) {
      const prmdata = new ParamExternData();
      prm = paramLI.paramFetch(paramLI, i + 1, false, prmdata);
    } else {
      prm = paramLI.params[i];
    }
    typeOid[0] = prm.ptype;
    // Write type OID.
    poke(start_address[0], "u32", typeOid[0]);
    start_address[0] = start_address[0].$add(4);
    // Write flags.
    poke(start_address[0], "u16", prm.pflags);
    start_address[0] = start_address[0].$add(2);
    // Write datum/isnull.
    if (typeOid[0] !== 0) {
      get_typlenbyval(typeOid[0], typLen, typByVal);
    } else {
      // If no type OID, assume by-value, like copyParamList does.
      typLen[0] = 8;
      typByVal[0] = true;
    }
    datumSerialize(prm.value, prm.isnull, typByVal[0], typLen[0], start_address);
  }
}

/**
 * Copy a ParamListInfo structure.
 *
 * The result is allocated in CurrentMemoryContext.
 *
 * Note: the intent of this function is to make a static, self-contained
 * set of parameter values.  If dynamic parameter hooks are present, we
 * intentionally do not copy them into the result.  Rather, we forcibly
 * instantiate all available parameter values and copy the datum values.
 */
export function RestoreParamList(start_address: Arr<Ptr>): ParamListInfoData {
  let paramLI: ParamListInfoData = null;
  const nparams = scalarBox("i32", 0);
  nparams[0] = peek(start_address[0], "i32");
  start_address[0] = start_address[0].$add(4);
  paramLI = makeParamList(nparams[0]);
  for (let i: number = 0; i < nparams[0]; i++) {
    const prm: ParamExternData = paramLI.params[i];
    // Read type OID.
    prm.ptype = peek(start_address[0], "u32");
    start_address[0] = start_address[0].$add(4);
    // Read flags.
    prm.pflags = peek(start_address[0], "u16");
    start_address[0] = start_address[0].$add(2);
    // Read datum/isnull.
    prm.value = datumRestore(start_address, prm.isnull$);
  }
  return paramLI;
}

/**
 * BuildParamLogString
 *   Return a string that represents the parameter list, for logging.
 *
 * If caller already knows textual representations for some parameters, it can
 * pass an array of exactly params->numParams values as knownTextValues, which
 * can contain NULLs for any unknown individual values.  NULL can be given if
 * no parameters are known.
 *
 * If maxlen is >= 0, that's the maximum number of bytes of any one
 * parameter value to be printed; an ellipsis is added if the string is
 * longer.  (Added quotes are not considered in this calculation.)
 */
export function BuildParamLogString(params: ParamListInfoData, knownTextValues: Arr<Ptr>, maxlen: number): Ptr {
  let tmpCxt: MemoryContextData = null;
  let oldCxt: MemoryContextData = null;
  // NB: think not of returning params->paramValuesStr!  It may have been
  // generated with a different maxlen, and so be unsuitable.  Besides that,
  // this is the function used to create that string.
  // No work if the param fetch hook is in use.  Also, it's not possible to
  // do this in an aborted transaction.  (It might be possible to improve on
  // this last point when some knownTextValues exist, but it seems tricky.)
  if (params.paramFetch !== null || IsAbortedTransactionBlockState()) {
    return null;
  }
  const buf = new StringInfoData();
  // Initialize the output stringinfo, in caller's memory context
  initStringInfo(buf);
  // Use a temporary context to call output functions, just in case
  tmpCxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("BuildParamLogString"), 0, 8192, 8388608);
  oldCxt = MemoryContextSwitchTo(tmpCxt);
  for (let paramno: number = 0; paramno < params.numParams; paramno++) {
    const param: ParamExternData = params.params[paramno];
    appendStringInfo(buf, "%s$%d = ", paramno > 0 ? $(", ") : $(""), paramno + 1);
    if (param.isnull || param.ptype === 0) {
      appendStringInfoString(buf, $("NULL"));
    } else {
      if (knownTextValues !== null && knownTextValues[paramno] !== null) {
        appendStringInfoStringQuoted(buf, knownTextValues[paramno], maxlen);
      } else {
        const typoutput = [0];
        const typisvarlena = [false];
        let pstring: Ptr = null;
        getTypeOutputInfo(param.ptype, typoutput, typisvarlena);
        pstring = OidOutputFunctionCall(typoutput[0], param.value);
        appendStringInfoStringQuoted(buf, pstring, maxlen);
      }
    }
  }
  MemoryContextSwitchTo(oldCxt);
  MemoryContextDelete(tmpCxt);
  return buf.data;
}

/**
 * ParamsErrorCallback - callback for printing parameters in error context
 *
 * Note that this is a no-op unless BuildParamLogString has been called
 * beforehand.
 */
export function ParamsErrorCallback(arg: any): void {
  const data: ParamsErrorCbData = arg;
  if (data === null || data.params === null || data.params.paramValuesStr === null) {
    return;
  }
  if (data.portalName !== null && data.portalName.$i8(0) !== 0 /* \x0 */) {
    errcontext_msg("portal \"%s\" with parameters: %s", data.portalName, data.params.paramValuesStr);
  } else {
    errcontext_msg("unnamed portal with parameters: %s", data.params.paramValuesStr);
  }
}
