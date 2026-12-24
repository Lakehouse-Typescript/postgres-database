// domains.c
//   I/O functions for domain types.
//
// The output functions for a domain type are just the same ones provided
// by its underlying base type.  The input functions, however, must be
// prepared to apply any constraints defined by the type.  So, we create
// special input functions that invoke the base type's input function
// and then check the constraints.
//
// The overhead required for constraint checking can be high, since examining
// the catalogs to discover the constraints for a given domain is not cheap.
// We have three mechanisms for minimizing this cost:
// 1.  We rely on the typcache to keep up-to-date copies of the constraints.
// 2.  In a nest of domains, we flatten the checking of all the levels
//   into just one operation (the typcache does this for us).
// 3.  If there are CHECK constraints, we cache a standalone ExprContext
//   to evaluate them in.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/domains.c
import { ExecCheck } from '../../executor/execExpr.ts';
import { CreateStandaloneExprContext, ReScanExprContext } from '../../executor/execUtils.ts';
import { MakeExpandedObjectReadOnlyInternal } from './expandeddatum.ts';
import { format_type_be } from './format_type.ts';
import { getTypeBinaryInputInfo, getTypeInputInfo, get_namespace_name } from '../cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../cache/syscache.ts';
import { InitDomainConstraintRef, UpdateDomainConstraintRef, lookup_type_cache } from '../cache/typcache.ts';
import { err_generic_string, errcode, errmsg } from '../error/elog.ts';
import { InputFunctionCallSafe, ReceiveFunctionCall, fmgr_info_cxt } from '../fmgr/fmgr.ts';
import { CurrentMemoryContext } from '../mmgr/mcxt.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { FormData_pg_type } from '../../../include/catalog/pg_type.ts';
import { TYPTYPE_DOMAIN } from '../../../include/catalog/pg_type_d.ts';
import { TYPEOID } from '../../../include/catalog/syscache_ids.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { DOM_CONSTRAINT_CHECK, DOM_CONSTRAINT_NOTNULL } from '../../../include/nodes/execnodes.ts';
import { T_ErrorSaveContext } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { PG_DIAG_CONSTRAINT_NAME, PG_DIAG_DATATYPE_NAME, PG_DIAG_SCHEMA_NAME } from '../../../include/postgres_ext.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { DomainConstraintRef, TYPECACHE_DOMAIN_BASE_INFO } from '../../../include/utils/typcache.ts';
import { Arr, Datum, Layout, Ptr, Struct, elemAt, fieldBox } from '../../../runtime/c.ts';
import { DatumGetCString, DatumGetObjectId, DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';
import type { DomainConstraintState, ExprContext } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ForEachState } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

/** structure to cache state across multiple calls */
export class DomainIOData extends Struct {
  domain_type: Oid = 0;
  typiofunc$v: Oid = 0;
  typiofunc$p: Arr<Oid> = null;
  get typiofunc(): Oid { const p = this.typiofunc$p; return p === null ? this.typiofunc$v : p[0]; }
  set typiofunc(v: Oid) { const p = this.typiofunc$p; if (p === null) this.typiofunc$v = v; else p[0] = v; }
  get typiofunc$(): Arr<Oid> { return (this.typiofunc$p ??= fieldBox(this.typiofunc$v, "u32")); }
  typioparam$v: Oid = 0;
  typioparam$p: Arr<Oid> = null;
  get typioparam(): Oid { const p = this.typioparam$p; return p === null ? this.typioparam$v : p[0]; }
  set typioparam(v: Oid) { const p = this.typioparam$p; if (p === null) this.typioparam$v = v; else p[0] = v; }
  get typioparam$(): Arr<Oid> { return (this.typioparam$p ??= fieldBox(this.typioparam$v, "u32")); }
  typtypmod: number = 0;
  proc: FmgrInfo = new FmgrInfo();
  constraint_ref: DomainConstraintRef = new DomainConstraintRef();
  econtext: ExprContext = null;
  mcxt: MemoryContextData = null;
  $copy(s: any): void { this.domain_type = s.domain_type; this.typiofunc = s.typiofunc; this.typioparam = s.typioparam; this.typtypmod = s.typtypmod; this.proc.$set(s.proc); this.constraint_ref.$set(s.constraint_ref); this.econtext = s.econtext; this.mcxt = s.mcxt; }
  $clear(): void { this.domain_type = 0; this.typiofunc = 0; this.typioparam = 0; this.typtypmod = 0; this.proc.$zero(); this.constraint_ref.$zero(); this.econtext = null; this.mcxt = null; }
  static at(p: DomainIOData, i: number): DomainIOData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["domain_type", 0, "u32", 0], ["typiofunc", 4, "u32", 0], ["typioparam", 8, "u32", 0], ["typtypmod", 12, "i32", 0], ["proc", 16, "obj", 0, () => FmgrInfo], ["constraint_ref", 64, "obj", 0, () => DomainConstraintRef], ["econtext", 128, "ptr", 0], ["mcxt", 136, "ptr", 0]];
}

/** For error reports. */
const $c = 'domains.c';

// structure to cache state across multiple calls

// Data needed to call base type's input function

// Reference to cached list of constraint items to check

// Context for evaluating CHECK constraints in

// Memory context this cache is in

/**
 * domain_state_setup - initialize the cache for a new domain type.
 *
 * Note: we can't re-use the same cache struct for a new domain type,
 * since there's no provision for releasing the DomainConstraintRef.
 * If a call site needs to deal with a new domain type, we just leak
 * the old struct for the duration of the query.
 */
export function domain_state_setup(domainType: Oid, binary: boolean, mcxt: MemoryContextData): DomainIOData {
  let my_extra: DomainIOData = null;
  let typentry: TypeCacheEntry = null;
  let baseType: Oid = 0;
  my_extra = new DomainIOData();
  // Verify that domainType represents a valid domain type.  We need to be
  // careful here because domain_in and domain_recv can be called from SQL,
  // possibly with incorrect arguments.  We use lookup_type_cache mainly
  // because it will throw a clean user-facing error for a bad OID; but also
  // it can cache the underlying base type info.
  typentry = lookup_type_cache(domainType, TYPECACHE_DOMAIN_BASE_INFO);
  if (typentry.typtype !== TYPTYPE_DOMAIN) {
    throw ereport(21, $c, 93, 'domain_state_setup')(errcode(67141764), errmsg("type %s is not a domain", format_type_be(domainType)));
  }
  // Find out the base type
  baseType = typentry.domainBaseType;
  my_extra.typtypmod = typentry.domainBaseTypmod;
  // Look up underlying I/O function
  if (binary) {
    getTypeBinaryInputInfo(baseType, my_extra.typiofunc$, my_extra.typioparam$);
  } else {
    getTypeInputInfo(baseType, my_extra.typiofunc$, my_extra.typioparam$);
  }
  fmgr_info_cxt(my_extra.typiofunc, my_extra.proc, mcxt);
  // Look up constraints for domain
  InitDomainConstraintRef(domainType, my_extra.constraint_ref, mcxt, true);
  // We don't make an ExprContext until needed
  my_extra.econtext = null;
  my_extra.mcxt = mcxt;
  // Mark cache valid
  my_extra.domain_type = domainType;
  return my_extra;
}

/**
 * domain_check_input - apply the cached checks.
 *
 * This is roughly similar to the handling of CoerceToDomain nodes in
 * execExpr*.c, but we execute each constraint separately, rather than
 * compiling them in-line within a larger expression.
 *
 * If escontext points to an ErrorSaveContext, any failures are reported
 * there, otherwise they are ereport'ed.  Note that we do not attempt to do
 * soft reporting of errors raised during execution of CHECK constraints.
 */
export function domain_check_input(value: Datum, isnull: boolean, my_extra: DomainIOData, escontext: Node): void {
  let econtext: ExprContext = null;
  let l: ListCell = null;
  fail: {
    econtext = my_extra.econtext;
    // Make sure we have up-to-date constraints
    UpdateDomainConstraintRef(my_extra.constraint_ref);
    for (let l__state = { l: my_extra.constraint_ref.constraints, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const con: DomainConstraintState = l.ptr_value;
      switch (con.constrainttype) {
        case DOM_CONSTRAINT_NOTNULL:
          if (isnull) {
            errsave(escontext, $c, 156, 'domain_check_input')?.(errcode(33575106), errmsg("domain %s does not allow null values", format_type_be(my_extra.domain_type)), errdatatype(my_extra.domain_type));
            break fail;
          }
          break;
        case DOM_CONSTRAINT_CHECK:
          {
            // Make the econtext if we didn't already
            if (econtext === null) {
              let oldcontext: MemoryContextData = null;
              oldcontext = MemoryContextSwitchTo(my_extra.mcxt);
              econtext = CreateStandaloneExprContext();
              MemoryContextSwitchTo(oldcontext);
              my_extra.econtext = econtext;
            }
            // Set up value to be returned by CoerceToDomainValue
            // nodes.  Unlike in the generic expression case, this
            // econtext couldn't be shared with anything else, so no
            // need to save and restore fields.  But we do need to
            // protect the passed-in value against being changed by
            // called functions.  (It couldn't be a R/W expanded
            // object for most uses, but that seems possible for
            // domain_check().)
            econtext.domainValue_datum = isnull || my_extra.constraint_ref.tcache.typlen !== -1 ? value : MakeExpandedObjectReadOnlyInternal(value);
            econtext.domainValue_isNull = isnull;
            if (!ExecCheck(con.check_exprstate, econtext)) {
              errsave(escontext, $c, 194, 'domain_check_input')?.(errcode(67391682), errmsg("value for domain %s violates check constraint \"%s\"", format_type_be(my_extra.domain_type), con.name), errdomainconstraint(my_extra.domain_type, con.name));
              break fail;
            }
            break;
          }
        default:
          throw elog(21, $c, 206, 'domain_check_input')("unrecognized constraint type: %d", con.constrainttype | 0);
          break;
      }
    }
  }
  // Before exiting, call any shutdown callbacks and reset econtext's
  // per-tuple memory.  This avoids leaking non-memory resources, if
  // anything in the expression(s) has any.
  if (econtext) {
    ReScanExprContext(econtext);
  }
}

/** domain_in    - input routine for any domain type. */
export function domain_in(fcinfo: FunctionCallInfoBaseData): Datum {
  let string: Ptr = null;
  let domainType: Oid = 0;
  const escontext: Node = fcinfo.context;
  let my_extra: DomainIOData = null;
  const value: Datum[] = [0];
  // Since domain_in is not strict, we have to check for null inputs. The
  // typioparam argument should never be null in normal system usage, but it
  // could be null in a manual invocation --- if so, just return null.
  if (fcinfo.args[0].isnull) {
    string = null;
  } else {
    string = DatumGetCString(fcinfo.args[0].value);
  }
  if (fcinfo.args[1].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  domainType = DatumGetObjectId(fcinfo.args[1].value);
  // We arrange to look up the needed info just once per series of calls,
  // assuming the domain type doesn't change underneath us (which really
  // shouldn't happen, but cope if it does).
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null || my_extra.domain_type !== domainType) {
    my_extra = domain_state_setup(domainType, false, fcinfo.flinfo.fn_mcxt);
    fcinfo.flinfo.fn_extra = my_extra;
  }
  // Invoke the base type's typinput procedure to convert the data.
  if (!InputFunctionCallSafe(my_extra.proc, string, my_extra.typioparam, my_extra.typtypmod, escontext, value)) {
    fcinfo.isnull = true;
    return 0;
  }
  // Do the necessary checks to ensure it's a valid domain value.
  domain_check_input(value[0], string === null, my_extra, escontext);
  if (string === null) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return value[0];
  }
}

/** domain_recv    - binary input routine for any domain type. */
export function domain_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  let buf: StringInfoData = null;
  let domainType: Oid = 0;
  let my_extra: DomainIOData = null;
  let value: Datum = 0;
  // Since domain_recv is not strict, we have to check for null inputs. The
  // typioparam argument should never be null in normal system usage, but it
  // could be null in a manual invocation --- if so, just return null.
  if (fcinfo.args[0].isnull) {
    buf = null;
  } else {
    buf = DatumGetPointer(fcinfo.args[0].value);
  }
  if (fcinfo.args[1].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  domainType = DatumGetObjectId(fcinfo.args[1].value);
  // We arrange to look up the needed info just once per series of calls,
  // assuming the domain type doesn't change underneath us (which really
  // shouldn't happen, but cope if it does).
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null || my_extra.domain_type !== domainType) {
    my_extra = domain_state_setup(domainType, true, fcinfo.flinfo.fn_mcxt);
    fcinfo.flinfo.fn_extra = my_extra;
  }
  // Invoke the base type's typreceive procedure to convert the data.
  value = ReceiveFunctionCall(my_extra.proc, buf, my_extra.typioparam, my_extra.typtypmod);
  // Do the necessary checks to ensure it's a valid domain value.
  domain_check_input(value, buf === null, my_extra, null);
  if (buf === null) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return value;
  }
}

/**
 * domain_check - check that a datum satisfies the constraints of a
 * domain.  extra and mcxt can be passed if they are available from,
 * say, a FmgrInfo structure, or they can be NULL, in which case the
 * setup is repeated for each call.
 */
export function domain_check(value: Datum, isnull: boolean, domainType: Oid, extra: Arr<any>, mcxt: MemoryContextData): void {
  domain_check_internal(value, isnull, domainType, extra, mcxt, null);
}

/** Error-safe variant of domain_check(). */
export function domain_check_safe(value: Datum, isnull: boolean, domainType: Oid, extra: Arr<any>, mcxt: MemoryContextData, escontext: Node): boolean {
  return domain_check_internal(value, isnull, domainType, extra, mcxt, escontext);
}

/**
 * domain_check_internal
 *     Workhorse for domain_check() and domain_check_safe()
 *
 * Returns false if an error occurred in domain_check_input() and 'escontext'
 * points to an ErrorSaveContext, true otherwise.
 */
export function domain_check_internal(value: Datum, isnull: boolean, domainType: Oid, extra: Arr<any>, mcxt: MemoryContextData, escontext: Node): boolean {
  let my_extra: DomainIOData = null;
  if (mcxt === null) {
    mcxt = CurrentMemoryContext;
  }
  // We arrange to look up the needed info just once per series of calls,
  // assuming the domain type doesn't change underneath us (which really
  // shouldn't happen, but cope if it does).
  if (extra) {
    my_extra = extra[0];
  }
  if (my_extra === null || my_extra.domain_type !== domainType) {
    my_extra = domain_state_setup(domainType, true, mcxt);
    if (extra) {
      extra[0] = my_extra;
    }
  }
  // Do the necessary checks to ensure it's a valid domain value.
  domain_check_input(value, isnull, my_extra, escontext);
  return !(escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred);
}

/**
 * errdatatype --- stores schema_name and datatype_name of a datatype
 * within the current errordata.
 */
export function errdatatype(datatypeOid: Oid): number {
  let tup: HeapTupleData = null;
  let typtup: FormData_pg_type = null;
  tup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(datatypeOid));
  if (tup === null) {
    throw elog(21, $c, 414, 'errdatatype')("cache lookup failed for type %u", datatypeOid);
  }
  typtup = FormData_pg_type.of(GETSTRUCT(tup));
  err_generic_string(PG_DIAG_SCHEMA_NAME, get_namespace_name(typtup.typnamespace));
  err_generic_string(PG_DIAG_DATATYPE_NAME, typtup.typname.data);
  ReleaseSysCache(tup);
  return 0; // return value does not matter
}

/**
 * errdomainconstraint --- stores schema_name, datatype_name and
 * constraint_name of a domain-related constraint within the current errordata.
 */
export function errdomainconstraint(datatypeOid: Oid, conname: Ptr): number {
  errdatatype(datatypeOid);
  err_generic_string(PG_DIAG_CONSTRAINT_NAME, conname);
  return 0; // return value does not matter
}
