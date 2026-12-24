// parse_node.c
//   various routines that make nodes for querytrees
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/parser/parse_node.c
import { table_close } from '../access/table/table.ts';
import { makeConst } from '../nodes/makefuncs.ts';
import { exprLocation } from '../nodes/nodeFuncs.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { numeric_in } from '../utils/adt/numeric.ts';
import { pg_strtoint64_safe } from '../utils/adt/numutils.ts';
import { bit_in } from '../utils/adt/varbit.ts';
import { getBaseTypeAndTypmod, getSubscriptingRoutines } from '../utils/cache/lsyscache.ts';
import { errcode, errmsg, error_context_stack, errposition, geterrcode, set_error_context_stack } from '../utils/error/elog.ts';
import { DirectFunctionCall3Coll } from '../utils/fmgr/fmgr.ts';
import { pg_mbstrlen_with_len } from '../utils/mb/mbutils.ts';
import { MaxTupleAttributeNumber } from '../../include/access/htup_details.ts';
import { BITOID, BOOLOID, INT2ARRAYOID, INT2VECTOROID, INT4OID, INT8OID, NUMERICOID, OIDARRAYOID, OIDVECTOROID, UNKNOWNOID } from '../../include/catalog/pg_type_d.ts';
import { ErrorSaveContext } from '../../include/nodes/miscnodes.ts';
import { T_BitString, T_Boolean, T_ErrorSaveContext, T_Float, T_Integer, T_String, T_SubscriptingRef } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { SubscriptingRef } from '../../include/nodes/primnodes.ts';
import { ParseCallbackState, ParseState } from '../../include/parser/parse_node.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { NoLock } from '../../include/storage/lockdefs.ts';
import { ERRCODE_QUERY_CANCELED } from '../../include/utils/errcodes.ts';
import { Arr, Datum, makeNode } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, Int32GetDatum, Int64GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { A_Const, A_Indices } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Const, Expr } from '../../include/nodes/primnodes.ts';
import type { SubscriptRoutines } from '../../include/nodes/subscripting.ts';
import type { Boolean, Integer, String } from '../../include/nodes/value.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'parse_node.c';

/**
 * make_parsestate
 *   Allocate and initialize a new ParseState.
 *
 * Caller should eventually release the ParseState via free_parsestate().
 */
export function make_parsestate(parentParseState: ParseState): ParseState {
  let pstate: ParseState = null;
  pstate = new ParseState();
  pstate.parentParseState = parentParseState;
  // Fill in fields that don't start at null/false/zero
  pstate.p_next_resno = 1;
  pstate.p_resolve_unknowns = true;
  if (parentParseState) {
    pstate.p_sourcetext = parentParseState.p_sourcetext;
    // all hooks are copied from parent
    pstate.p_pre_columnref_hook = parentParseState.p_pre_columnref_hook;
    pstate.p_post_columnref_hook = parentParseState.p_post_columnref_hook;
    pstate.p_paramref_hook = parentParseState.p_paramref_hook;
    pstate.p_coerce_param_hook = parentParseState.p_coerce_param_hook;
    pstate.p_ref_hook_state = parentParseState.p_ref_hook_state;
    // query environment stays in context for the whole parse analysis
    pstate.p_queryEnv = parentParseState.p_queryEnv;
  }
  return pstate;
}

/**
 * free_parsestate
 *   Release a ParseState and any subsidiary resources.
 */
export function free_parsestate(pstate: ParseState): void {
  // Check that we did not produce too many resnos; at the very least we
  // cannot allow more than 2^16, since that would exceed the range of a
  // AttrNumber. It seems safest to use MaxTupleAttributeNumber.
  if (pstate.p_next_resno - 1 > MaxTupleAttributeNumber) {
    throw ereport(21, $c, 80, 'free_parsestate')(errcode(17039621), errmsg("target lists can have at most %d entries", 1664));
  }
  if (pstate.p_target_relation !== null) {
    table_close(pstate.p_target_relation, NoLock);
  }
  pfree(pstate);
}

/**
 * parser_errposition
 *   Report a parse-analysis-time cursor position, if possible.
 *
 * This is expected to be used within an ereport() call.  The return value
 * is a dummy (always 0, in fact).
 *
 * The locations stored in raw parsetrees are byte offsets into the source
 * string.  We have to convert them to 1-based character indexes for reporting
 * to clients.  (We do things this way to avoid unnecessary overhead in the
 * normal non-error case: computing character indexes would be much more
 * expensive than storing token offsets.)
 */
export function parser_errposition(pstate: ParseState, location: number): number {
  let pos: number = 0;
  // No-op if location was not provided
  if (location < 0) {
    return 0;
  }
  // Can't do anything if source text is not available
  if (pstate === null || pstate.p_sourcetext === null) {
    return 0;
  }
  // Convert offset to character number
  pos = pg_mbstrlen_with_len(pstate.p_sourcetext, location) + 1;
  // And pass it to the ereport mechanism
  return errposition(pos);
}

/**
 * setup_parser_errposition_callback
 *   Arrange for non-parser errors to report an error position
 *
 * Sometimes the parser calls functions that aren't part of the parser
 * subsystem and can't reasonably be passed a ParseState; yet we would
 * like any errors thrown in those functions to be tagged with a parse
 * error location.  Use this function to set up an error context stack
 * entry that will accomplish that.  Usage pattern:
 *
 *   declare a local variable "ParseCallbackState pcbstate"
 *   ...
 *   setup_parser_errposition_callback(&pcbstate, pstate, location);
 *   call function that might throw error;
 *   cancel_parser_errposition_callback(&pcbstate);
 */
export function setup_parser_errposition_callback(pcbstate: ParseCallbackState, pstate: ParseState, location: number): void {
  // Setup error traceback support for ereport()
  pcbstate.pstate = pstate;
  pcbstate.location = location;
  pcbstate.errcallback.callback = pcb_error_callback;
  pcbstate.errcallback.arg = pcbstate;
  pcbstate.errcallback.previous = error_context_stack;
  set_error_context_stack(pcbstate.errcallback);
}

/** Cancel a previously-set-up errposition callback. */
export function cancel_parser_errposition_callback(pcbstate: ParseCallbackState): void {
  // Pop the error context stack
  set_error_context_stack(pcbstate.errcallback.previous);
}

/**
 * Error context callback for inserting parser error location.
 *
 * Note that this will be called for *any* error occurring while the
 * callback is installed.  We avoid inserting an irrelevant error location
 * if the error is a query cancel --- are there any other important cases?
 */
export function pcb_error_callback(arg: any): void {
  const pcbstate: ParseCallbackState = arg;
  if (geterrcode() !== ERRCODE_QUERY_CANCELED) {
    parser_errposition(pcbstate.pstate, pcbstate.location);
  }
}

/**
 * transformContainerType()
 *   Identify the actual container type for a subscripting operation.
 *
 * containerType/containerTypmod are modified if necessary to identify
 * the actual container type and typmod.  This mainly involves smashing
 * any domain to its base type, but there are some special considerations.
 * Note that caller still needs to check if the result type is a container.
 */
export function transformContainerType(containerType: Arr<Oid>, containerTypmod: Arr<number>): void {
  // If the input is a domain, smash to base type, and extract the actual
  // typmod to be applied to the base type. Subscripting a domain is an
  // operation that necessarily works on the base container type, not the
  // domain itself. (Note that we provide no method whereby the creator of a
  // domain over a container type could hide its ability to be subscripted.)
  containerType[0] = getBaseTypeAndTypmod(containerType[0], containerTypmod);
  // We treat int2vector and oidvector as though they were domains over
  // int2[] and oid[].  This is needed because array slicing could create an
  // array that doesn't satisfy the dimensionality constraints of the
  // xxxvector type; so we want the result of a slice operation to be
  // considered to be of the more general type.
  if (containerType[0] === INT2VECTOROID) {
    containerType[0] = INT2ARRAYOID;
  } else if (containerType[0] === OIDVECTOROID) {
    containerType[0] = OIDARRAYOID;
  }
}

/**
 * transformContainerSubscripts()
 *   Transform container (array, etc) subscripting.  This is used for both
 *   container fetch and container assignment.
 *
 * In a container fetch, we are given a source container value and we produce
 * an expression that represents the result of extracting a single container
 * element or a container slice.
 *
 * Container assignments are treated basically the same as container fetches
 * here.  The caller will modify the result node to insert the source value
 * that is to be assigned to the element or slice that a fetch would have
 * retrieved.  The execution result will be a new container value with
 * the source value inserted into the right part of the container.
 *
 * For both cases, if the source is of a domain-over-container type, the
 * result is the same as if it had been of the container type; essentially,
 * we must fold a domain to its base type before applying subscripting.
 * (Note that int2vector and oidvector are treated as domains here.)
 *
 * pstate      Parse state
 * containerBase  Already-transformed expression for the container as a whole
 * containerType  OID of container's datatype (should match type of
 *         containerBase, or be the base type of containerBase's
 *         domain type)
 * containerTypMod  typmod for the container
 * indirection    Untransformed list of subscripts (must not be NIL)
 * isAssignment    True if this will become a container assignment.
 */
export function transformContainerSubscripts(pstate: ParseState, containerBase: Node, containerType_in: Oid, containerTypMod_in: number, indirection: List, isAssignment: boolean): SubscriptingRef {
  const containerType = [containerType_in];
  const containerTypMod = [containerTypMod_in];
  let sbsref: SubscriptingRef = null;
  let sbsroutines: SubscriptRoutines = null;
  const elementType = [0];
  let isSlice: boolean = false;
  let idx: ListCell = null;
  // Determine the actual container type, smashing any domain.  In the
  // assignment case the caller already did this, since it also needs to
  // know the actual container type.
  if (!isAssignment) {
    transformContainerType(containerType, containerTypMod);
  }
  // Verify that the container type is subscriptable, and get its support
  // functions and typelem.
  sbsroutines = getSubscriptingRoutines(containerType[0], elementType);
  if (sbsroutines === null) {
    throw ereport(21, $c, 270, 'transformContainerSubscripts')(errcode(67141764), errmsg("cannot subscript type %s because it does not support subscripting", format_type_be(containerType[0])), parser_errposition(pstate, exprLocation(containerBase)));
  }
  // Detect whether any of the indirection items are slice specifiers.
  //
  // A list containing only simple subscripts refers to a single container
  // element.  If any of the items are slice specifiers (lower:upper), then
  // the subscript expression means a container slice operation.
  for (let idx__state = { l: indirection, i: 0 } as ForEachState; idx__state.l !== null && idx__state.i < idx__state.l.length ? (idx = ListCell.at(idx__state.l.elements, idx__state.i), 1) : (idx = null, 0); idx__state.i++) {
    const ai: A_Indices = idx.ptr_value;
    if (ai.is_slice) {
      isSlice = true;
      break;
    }
  }
  // Ready to build the SubscriptingRef node.
  sbsref = makeNode(SubscriptingRef, T_SubscriptingRef);
  sbsref.refcontainertype = containerType[0];
  sbsref.refelemtype = elementType[0];
  // refrestype is to be set by container-specific logic
  sbsref.reftypmod = containerTypMod[0];
  // refcollid will be set by parse_collate.c
  // refupperindexpr, reflowerindexpr are to be set by container logic
  sbsref.refexpr = containerBase as any as Expr;
  sbsref.refassgnexpr = null; // caller will fill if it's an assignment
  // Call the container-type-specific logic to transform the subscripts and
  // determine the subscripting result type.
  sbsroutines.transform(sbsref, indirection, pstate, isSlice, isAssignment);
  // Verify we got a valid type (this defends, for example, against someone
  // using array_subscript_handler as typsubscript without setting typelem).
  if (sbsref.refrestype === 0) {
    throw ereport(21, $c, 320, 'transformContainerSubscripts')(errcode(67141764), errmsg("cannot subscript type %s because it does not support subscripting", format_type_be(containerType[0])));
  }
  return sbsref;
}

/**
 * make_const
 *
 * Convert an A_Const node (as returned by the grammar) to a Const node
 * of the "natural" type for the constant.  Note that this routine is
 * only used when there is no explicit cast for the constant, so we
 * have to guess what type is wanted.
 *
 * For string literals we produce a constant of type UNKNOWN ---- whose
 * representation is the same as cstring, but it indicates to later type
 * resolution that we're not sure yet what type it should be considered.
 * Explicit "NULL" constants are also typed as UNKNOWN.
 *
 * For integers and floats we produce int4, int8, or numeric depending
 * on the value of the number.  XXX We should produce int2 as well,
 * but additional cleanup is needed before we can do that; there are
 * too many examples that fail if we try.
 */
export function make_const(pstate: ParseState, aconst: A_Const): Const {
  let con: Const = null;
  let val: Datum = 0;
  let typeid: Oid = 0;
  let typelen: number = 0;
  let typebyval: boolean = false;
  if (aconst.isnull) {
    // return a null const
    con = makeConst(UNKNOWNOID, -1, InvalidOid, -2, 0, true, false);
    con.location = aconst.location;
    return con;
  }
  const pcbstate = new ParseCallbackState();
  switch ((aconst.val as any as Node).type) {
    case T_Integer:
      val = Int32GetDatum((aconst.val as any as Integer).ival);
      typeid = INT4OID;
      typelen = 4;
      typebyval = true;
      break;
    case T_Float:
      {
        // could be an oversize integer as well as a float ...
        const escontext = new ErrorSaveContext();
        escontext.type = T_ErrorSaveContext;
        let val64: bigint = 0n;
        val64 = pg_strtoint64_safe(aconst.val.fval, escontext as any as Node);
        if (!escontext.error_occurred) {
          // It might actually fit in int32. Probably only INT_MIN
          // can occur, but we'll code the test generally just to be
          // sure.
          const val32: number = Number(BigInt.asIntN(32, val64));
          if (val64 === BigInt(val32)) {
            val = Int32GetDatum(val32);
            typeid = INT4OID;
            typelen = 4;
            typebyval = true;
          } else {
            val = Int64GetDatum(val64);
            typeid = INT8OID;
            typelen = 8;
            typebyval = true;
          }
        } else {
          // arrange to report location if numeric_in() fails
          setup_parser_errposition_callback(pcbstate, pstate, aconst.location);
          val = DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum(aconst.val.fval), ObjectIdGetDatum(0), Int32GetDatum(-1));
          cancel_parser_errposition_callback(pcbstate);
          typeid = NUMERICOID;
          typelen = -1; // variable len
          typebyval = false;
        }
        break;
      }
    case T_Boolean:
      val = BoolGetDatum((aconst.val as any as Boolean).boolval);
      typeid = BOOLOID;
      typelen = 1;
      typebyval = true;
      break;
    case T_String:
      // We assume here that UNKNOWN's internal representation is the
      // same as CSTRING
      val = CStringGetDatum((aconst.val as any as String).sval);
      typeid = UNKNOWNOID; // will be coerced later
      typelen = -2; // cstring-style varwidth type
      typebyval = false;
      break;
    case T_BitString:
      // arrange to report location if bit_in() fails
      setup_parser_errposition_callback(pcbstate, pstate, aconst.location);
      val = DirectFunctionCall3Coll(bit_in, 0, CStringGetDatum(aconst.val.bsval), ObjectIdGetDatum(0), Int32GetDatum(-1));
      cancel_parser_errposition_callback(pcbstate);
      typeid = BITOID;
      typelen = -1;
      typebyval = false;
      break;
    default:
      throw elog(21, $c, 466, 'make_const')("unrecognized node type: %d", (aconst.val as any as Node).type | 0);
      return null; // keep compiler quiet
  }
  con = makeConst(typeid, -1, InvalidOid, typelen, val, false, typebyval);
  // typmod -1 is OK for all cases
  // all cases are uncollatable types
  con.location = aconst.location;
  return con;
}
