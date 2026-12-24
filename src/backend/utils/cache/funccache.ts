// funccache.c
//   Function cache management.
//
// funccache.c manages a cache of function execution data.  The cache
// is used by SQL-language and PL/pgSQL functions, and could be used by
// other function languages.  Each cache entry is specific to the execution
// of a particular function (identified by OID) with specific input data
// types; so a polymorphic function could have many associated cache entries.
// Trigger functions similarly have a cache entry per trigger.  These rules
// allow the cached data to be specific to the particular data types the
// function call will be dealing with.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/cache/funccache.c
import { CreateTupleDescCopy, FreeTupleDesc, equalRowTypes, hashRowType } from '../../access/common/tupdesc.ts';
import { ItemPointerEquals } from '../../storage/page/itemptr.ts';
import { ReleaseSysCache, SearchSysCache1 } from './syscache.ts';
import { errcode, errmsg, errmsg_plural } from '../error/elog.ts';
import { get_call_expr_argtype } from '../fmgr/fmgr.ts';
import { get_call_result_type, resolve_polymorphic_argtypes } from '../fmgr/funcapi.ts';
import { TopMemoryContext } from '../mmgr/mcxt.ts';
import { GETSTRUCT, HeapTupleHeaderGetRawXmin } from '../../../include/access/htup_details.inline.ts';
import { FormData_pg_proc } from '../../../include/catalog/pg_proc.ts';
import { PROARGMODE_IN, PROARGMODE_OUT, PROARGMODE_TABLE } from '../../../include/catalog/pg_proc_d.ts';
import { ANYARRAYOID, ANYCOMPATIBLEARRAYOID, ANYCOMPATIBLEMULTIRANGEOID, ANYCOMPATIBLENONARRAYOID, ANYCOMPATIBLEOID, ANYCOMPATIBLERANGEOID, ANYELEMENTOID, ANYENUMOID, ANYMULTIRANGEOID, ANYNONARRAYOID, ANYRANGEOID, INT4ARRAYOID, INT4MULTIRANGEOID, INT4OID, INT4RANGEOID, RECORDARRAYOID, RECORDOID } from '../../../include/catalog/pg_type_d.ts';
import { PROCOID } from '../../../include/catalog/syscache_ids.ts';
import { hash_any, hash_combine } from '../../../include/common/hashfn.inline.ts';
import { TYPEFUNC_COMPOSITE, TYPEFUNC_COMPOSITE_DOMAIN } from '../../../include/funcapi.ts';
import { T_EventTriggerData, T_TriggerData } from '../../../include/nodes/nodes.ts';
import { FUNC_MAX_ARGS } from '../../../include/pg_config_manual.ts';
import { CachedFunction, CachedFunctionHashKey } from '../../../include/utils/funccache.ts';
import { HASHCTL, HASH_COMPARE, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_FUNCTION, HASH_REMOVE } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Layout, Ptr, allocSome, bare, bytesOf, compareAs, copyNumbers, elemAt, fillAs, numbers, objBytes, setPlain, sizeof, toInt8 } from '../../../runtime/c.ts';
import { DatumGetUInt32, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { hash_create, hash_search } from '../../../runtime/hash.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { TriggerData } from '../../../include/commands/trigger.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { CachedFunctionCompileCallback, CachedFunctionDeleteCallback } from '../../../include/utils/funccache.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const FUNCS_PER_USER = 128;

export class CachedFunctionHashEntry extends bare(CachedFunctionHashKey) {
  /** points to data of language-specific size */
  function: CachedFunction = null;
  constructor() { super(); this.funcOid = 0; this.isTrigger = false; this.isEventTrigger = false; this.cacheEntrySize = 0; this.trigOid = 0; this.inputCollation = 0; this.nargs = 0; this.callResultType = null; this.argtypes = numbers(Uint32Array, 100); }
  $copy(s: any): void { super.$copy(s); this.function = s.function; }
  $clear(): void { super.$clear(); this.function = null; }
  static at(p: CachedFunctionHashEntry, i: number): CachedFunctionHashEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 448;
  static $layout: Layout = [["function", 440, "ptr", 0]];
}

/** For error reports. */
const $c = 'funccache.c';

// Hash table for cached functions
export let cfunc_hashtable: HTAB = null;
export function set_cfunc_hashtable(v: HTAB): HTAB { return (cfunc_hashtable = v); }

// hash key, must be first

// points to data of language-specific size

// initial table size

/**
 * Initialize the hash table on first use.
 *
 * The hash table will be in TopMemoryContext regardless of caller's context.
 */
export function cfunc_hashtable_init(): void {
  // don't allow double-initialization
  const ctl = new HASHCTL();
  ctl.keysize = CachedFunctionHashKey.$size;
  ctl.entrysize = sizeof(CachedFunctionHashEntry), ctl.$entry = CachedFunctionHashEntry;
  ctl.hash = cfunc_hash;
  ctl.match = cfunc_match;
  cfunc_hashtable = hash_create($("Cached function hash"), 128n, ctl, HASH_ELEM | HASH_FUNCTION | HASH_COMPARE);
}

/**
 * cfunc_hash: hash function for cfunc hash table
 *
 * We need special hash and match functions to deal with the optional
 * presence of a TupleDesc in the hash keys.  As long as we have to do
 * that, we might as well also be smart about not comparing unused
 * elements of the argtypes arrays.
 */
export function cfunc_hash(key: any, keysize: number): number {
  const k: CachedFunctionHashKey = key;
  let h: number = 0;
  // Hash all the fixed fields except callResultType
  h = DatumGetUInt32(hash_any(objBytes(k, 32 /* callResultType */), 32 /* callResultType */));
  // Incorporate input argument types
  if (k.nargs > 0) {
    h = hash_combine(h, DatumGetUInt32(hash_any(bytesOf(k.argtypes, "u32"), k.nargs * 4 | 0)));
  }
  // Incorporate callResultType if present
  if (k.callResultType) {
    h = hash_combine(h, hashRowType(k.callResultType));
  }
  return h;
}

/** cfunc_match: match function to use with cfunc_hash */
export function cfunc_match(key1: any, key2: any, keysize: number): number {
  const k1: CachedFunctionHashKey = key1;
  const k2: CachedFunctionHashKey = key2;
  // Compare all the fixed fields except callResultType
  if (compareAs(k1, "obj", k2, "obj", 32 /* callResultType */) !== 0) {
    return 1; // not equal
  }
  // Compare input argument types (we just verified that nargs matches)
  if (k1.nargs > 0 && compareAs(k1.argtypes, "u32", k2.argtypes, "u32", k1.nargs * 4) !== 0) {
    return 1; // not equal
  }
  // Compare callResultType
  if (k1.callResultType) {
    if (k2.callResultType) {
      if (!equalRowTypes(k1.callResultType, k2.callResultType)) {
        return 1; // not equal
      }
    } else {
      return 1; // not equal
    }
  } else {
    if (k2.callResultType) {
      return 1; // not equal
    }
  }
  return 0; // equal
}

/**
 * Look up the CachedFunction for the given hash key.
 * Returns NULL if not present.
 */
export function cfunc_hashtable_lookup(func_key: CachedFunctionHashKey): CachedFunction {
  let hentry: CachedFunctionHashEntry = null;
  if (cfunc_hashtable === null) {
    return null;
  }
  hentry = hash_search(cfunc_hashtable, func_key, HASH_FIND, null);
  if (hentry) {
    return hentry.function;
  } else {
    return null;
  }
}

/** Insert a hash table entry. */
export function cfunc_hashtable_insert(function_: CachedFunction, func_key: CachedFunctionHashKey): void {
  let hentry: CachedFunctionHashEntry = null;
  const found = [false];
  if (cfunc_hashtable === null) {
    cfunc_hashtable_init();
  }
  hentry = hash_search(cfunc_hashtable, func_key, HASH_ENTER, found);
  if (found[0]) {
    elog(19, $c, 181, 'cfunc_hashtable_insert')?.("trying to insert a function that already exists");
  }
  // If there's a callResultType, copy it into TopMemoryContext.  If we're
  // unlucky enough for that to fail, leave the entry with null
  // callResultType, which will probably never match anything.
  if (func_key.callResultType) {
    const oldcontext: MemoryContextData = MemoryContextSwitchTo(TopMemoryContext);
    hentry.callResultType = null;
    hentry.callResultType = CreateTupleDescCopy(func_key.callResultType);
    MemoryContextSwitchTo(oldcontext);
  }
  hentry.function = function_;
  // Set back-link from function to hashtable key
  function_.fn_hashkey = hentry;
}

/** Delete a hash table entry. */
export function cfunc_hashtable_delete(function_: CachedFunction): void {
  let hentry: CachedFunctionHashEntry = null;
  let tupdesc: TupleDescData = null;
  // do nothing if not in table
  if (function_.fn_hashkey === null) {
    return;
  }
  // We need to free the callResultType if present, which is slightly tricky
  // because it has to be valid during the hashtable search.  Fortunately,
  // because we have the hashkey back-link, we can grab that pointer before
  // deleting the hashtable entry.
  tupdesc = function_.fn_hashkey.callResultType;
  hentry = hash_search(cfunc_hashtable, function_.fn_hashkey, HASH_REMOVE, null);
  if (hentry === null) {
    elog(19, $c, 229, 'cfunc_hashtable_delete')?.("trying to delete function that does not exist");
  }
  // Remove back link, which no longer points to allocated storage
  function_.fn_hashkey = null;
  // Release the callResultType if present
  if (tupdesc) {
    FreeTupleDesc(tupdesc);
  }
}

/**
 * Compute the hashkey for a given function invocation
 *
 * The hashkey is returned into the caller-provided storage at *hashkey.
 * Note however that if a callResultType is incorporated, we've not done
 * anything about copying that.
 *
 * See comments for cached_function_compile() about how much of *fcinfo
 * we're allowed to consider when forValidator is true.
 */
export function compute_function_hashkey(fcinfo: FunctionCallInfoBaseData, procStruct: FormData_pg_proc, hashkey: CachedFunctionHashKey, cacheEntrySize: number, includeResultType: boolean, forValidator: boolean): void {
  // Make sure pad bytes within fixed part of the struct are zero
  fillAs(hashkey, "obj", 0, 40 /* argtypes */);
  // get function OID
  hashkey.funcOid = fcinfo.flinfo.fn_oid;
  // get call context
  hashkey.isTrigger = fcinfo.context !== null && fcinfo.context.type === T_TriggerData;
  hashkey.isEventTrigger = fcinfo.context !== null && fcinfo.context.type === T_EventTriggerData;
  // record cacheEntrySize so multiple languages can share hash table
  hashkey.cacheEntrySize = cacheEntrySize;
  // If DML trigger, include trigger's OID in the hash, so that each trigger
  // usage gets a different hash entry, allowing for e.g. different relation
  // rowtypes or transition table names.  In validation mode we do not know
  // what relation or transition table names are intended to be used, so we
  // leave trigOid zero; the hash entry built in this case will never be
  // used for any actual calls.
  //
  // We don't currently need to distinguish different event trigger usages
  // in the same way, since the special parameter variables don't vary in
  // type in that case.
  if (hashkey.isTrigger && !forValidator) {
    const trigdata: TriggerData = fcinfo.context as any as TriggerData;
    hashkey.trigOid = trigdata.tg_trigger.tgoid;
  }
  // get input collation, if known
  hashkey.inputCollation = fcinfo.fncollation;
  // We include only input arguments in the hash key, since output argument
  // types can be deduced from those, and it would require extra cycles to
  // include the output arguments.  But we have to resolve any polymorphic
  // argument types to the real types for the call.
  if (procStruct.pronargs > 0) {
    // Protect against overrun of fixed-size hashkey->argtypes array. This
    // also protects later code in places such as PL/pgSQL. Ordinarily the
    // parser would have checked this long since, but it's possible that
    // we are looking at a pg_proc entry that was made by a server
    // executable with a different value of FUNC_MAX_ARGS.
    if (procStruct.pronargs > FUNC_MAX_ARGS) {
      throw ereport(21, $c, 308, 'compute_function_hashkey')(errcode(50856197), errmsg_plural($("cannot pass more than %d argument to a function"), $("cannot pass more than %d arguments to a function"), 100, 100));
    }
    hashkey.nargs = procStruct.pronargs;
    copyNumbers(hashkey.argtypes, 0, procStruct.proargtypes.values, 0, "u32", procStruct.pronargs * 4);
    cfunc_resolve_polymorphic_argtypes(procStruct.pronargs, hashkey.argtypes, null, fcinfo.flinfo.fn_expr, forValidator, procStruct.proname.data);
    // all args are inputs
  }
  // While regular OUT arguments are sufficiently represented by the
  // resolved input arguments, a function returning composite has additional
  // variability: ALTER TABLE/ALTER TYPE could affect what it returns. Also,
  // a function returning RECORD may depend on a column definition list to
  // determine its output rowtype.  If the caller needs the exact result
  // type to be part of the hash lookup key, we must run
  // get_call_result_type() to find that out.  However, in validation mode
  // the supplied fcinfo will likely not be complete enough for that to
  // work, so leave callResultType unfilled (implying that the resulting
  // hash entry will never match any actual calls for such functions).
  if (includeResultType && !forValidator) {
    const resultTypeId = [0];
    const tupdesc = [null] as Arr<TupleDescData>;
    switch (get_call_result_type(fcinfo, resultTypeId, tupdesc)) {
      case TYPEFUNC_COMPOSITE:
      case TYPEFUNC_COMPOSITE_DOMAIN:
        hashkey.callResultType = tupdesc[0];
        break;
      default:
        // scalar result, or indeterminate rowtype
        break;
    }
  }
}

/**
 * This is the same as the standard resolve_polymorphic_argtypes() function,
 * except that:
 * 1. We go ahead and report the error if we can't resolve the types.
 * 2. We treat RECORD-type input arguments (not output arguments) as if
 *    they were polymorphic, replacing their types with the actual input
 *    types if we can determine those.  This allows us to create a separate
 *    function cache entry for each named composite type passed to such an
 *    argument.
 * 3. In validation mode, we have no inputs to look at, so assume that
 *    polymorphic arguments are integer, integer-array or integer-range.
 */
export function cfunc_resolve_polymorphic_argtypes(numargs: number, argtypes: Arr<Oid>, argmodes: Ptr, call_expr: Node, forValidator: boolean, proname: Ptr): void {
  let i: number = 0;
  if (!forValidator) {
    let inargno: number = 0;
    // normal case, pass to standard routine
    if (!resolve_polymorphic_argtypes(numargs, argtypes, argmodes, call_expr)) {
      throw ereport(21, $c, 382, 'cfunc_resolve_polymorphic_argtypes')(errcode(1088), errmsg("could not determine actual argument type for polymorphic function \"%s\"", proname));
    }
    // also, treat RECORD inputs (but not outputs) as polymorphic
    inargno = 0;
    for (i = 0; i < numargs; i++) {
      const argmode: number = toInt8(argmodes ? argmodes.$m.i8[argmodes.$o + i] : PROARGMODE_IN);
      if (argmode === PROARGMODE_OUT || argmode === PROARGMODE_TABLE) {
        continue;
      }
      if (argtypes[i] === RECORDOID || argtypes[i] === RECORDARRAYOID) {
        const resolvedtype: Oid = get_call_expr_argtype(call_expr, inargno);
        if (resolvedtype !== 0) {
          argtypes[i] = resolvedtype;
        }
      }
      inargno++;
    }
  } else {
    // special validation case (no need to do anything for RECORD)
    for (i = 0; i < numargs; i++) {
      switch (argtypes[i]) {
        case ANYELEMENTOID:
        case ANYNONARRAYOID:
        case ANYENUMOID: // XXX dubious
        case ANYCOMPATIBLEOID:
        case ANYCOMPATIBLENONARRAYOID:
          argtypes[i] = INT4OID;
          break;
        case ANYARRAYOID:
        case ANYCOMPATIBLEARRAYOID:
          argtypes[i] = INT4ARRAYOID;
          break;
        case ANYRANGEOID:
        case ANYCOMPATIBLERANGEOID:
          argtypes[i] = INT4RANGEOID;
          break;
        case ANYMULTIRANGEOID:
        case ANYCOMPATIBLEMULTIRANGEOID:
          argtypes[i] = INT4MULTIRANGEOID;
          break;
        default:
          break;
      }
    }
  }
}

/**
 * delete_function - clean up as much as possible of a stale function cache
 *
 * We can't release the CachedFunction struct itself, because of the
 * possibility that there are fn_extra pointers to it.  We can release
 * the subsidiary storage, but only if there are no active evaluations
 * in progress.  Otherwise we'll just leak that storage.  Since the
 * case would only occur if a pg_proc update is detected during a nested
 * recursive call on the function, a leak seems acceptable.
 *
 * Note that this can be called more than once if there are multiple fn_extra
 * pointers to the same function cache.  Hence be careful not to do things
 * twice.
 */
export function delete_function(func: CachedFunction): void {
  // remove function from hash table (might be done already)
  cfunc_hashtable_delete(func);
  // release the function's storage if safe and not done already
  if (func.use_count === 0n && func.dcallback !== null) {
    func.dcallback(func);
    func.dcallback = null;
  }
}

/**
 * Compile a cached function, if no existing cache entry is suitable.
 *
 * fcinfo is the current call information.
 *
 * function should be NULL or the result of a previous call of
 * cached_function_compile() for the same fcinfo.  The caller will
 * typically save the result in fcinfo->flinfo->fn_extra, or in a
 * field of a struct pointed to by fn_extra, to re-use in later
 * calls within the same query.
 *
 * ccallback and dcallback are function-language-specific callbacks to
 * compile and delete a cached function entry.  dcallback can be NULL
 * if there's nothing for it to do.
 *
 * cacheEntrySize is the function-language-specific size of the cache entry
 * (which embeds a CachedFunction struct and typically has many more fields
 * after that).
 *
 * If includeResultType is true and the function returns composite,
 * include the actual result descriptor in the cache lookup key.
 *
 * If forValidator is true, we're only compiling for validation purposes,
 * and so some checks are skipped.  In this case the passed fcinfo need
 * only provide the function OID and indications of whether the function
 * is a trigger or event trigger (as tested via CALLED_AS_TRIGGER or
 * CALLED_AS_EVENT_TRIGGER).
 *
 * Note: it's important for this to fall through quickly if the function
 * has already been compiled.
 *
 * Note: this function leaves the "use_count" field as zero.  The caller
 * is expected to increment the use_count and decrement it when done with
 * the cache entry.
 */
export function cached_function_compile(fcinfo: FunctionCallInfoBaseData, function_: CachedFunction, ccallback: CachedFunctionCompileCallback, dcallback: CachedFunctionDeleteCallback, cacheEntrySize: number, includeResultType: boolean, forValidator: boolean): CachedFunction {
  let funcOid: Oid = 0;
  let procTup: HeapTupleData = null;
  let procStruct: FormData_pg_proc = null;
  let hashkey: CachedFunctionHashKey;
  let function_valid: boolean = false;
  let hashkey_valid: boolean = false;
  let new_function: boolean = false;
  funcOid = fcinfo.flinfo.fn_oid;
  hashkey = new CachedFunctionHashKey();
  function_valid = false;
  hashkey_valid = false;
  new_function = false;
  // Lookup the pg_proc tuple by Oid; we'll need it in any case
  procTup = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcOid));
  if (procTup === null) {
    throw elog(21, $c, 525, 'cached_function_compile')("cache lookup failed for function %u", funcOid);
  }
  procStruct = FormData_pg_proc.of(GETSTRUCT(procTup));
  recheck$again: for (;;) {
    // Do we already have a cache entry for the current FmgrInfo?  If not, try
    // to find one in the hash table.
    if (function_ === null) {
      // Compute hashkey using function signature and actual arg types
      compute_function_hashkey(fcinfo, procStruct, hashkey, cacheEntrySize, includeResultType, forValidator);
      hashkey_valid = true;
      // And do the lookup
      function_ = cfunc_hashtable_lookup(hashkey);
    }
    if (function_) {
      // We have a compiled function, but is it still valid?
      if (function_.fn_xmin === HeapTupleHeaderGetRawXmin(procTup.t_data) && ItemPointerEquals(function_.fn_tid, procTup.t_self)) {
        function_valid = true;
      } else {
        // Nope, so remove it from hashtable and try to drop associated
        // storage (if not done already).
        delete_function(function_);
        // If the function isn't in active use then we can overwrite the
        // func struct with new data, allowing any other existing fn_extra
        // pointers to make use of the new definition on their next use.
        // If it is in use then just leave it alone and make a new one.
        // (The active invocations will run to completion using the
        // previous definition, and then the cache entry will just be
        // leaked; doesn't seem worth adding code to clean it up, given
        // what a corner case this is.)
        //
        // If we found the function struct via fn_extra then it's possible
        // a replacement has already been made, so go back and recheck the
        // hashtable.
        if (function_.use_count !== 0n) {
          function_ = null;
          if (!hashkey_valid) {
            continue recheck$again;
          }
        }
      }
    }
    // If the function wasn't found or was out-of-date, we have to compile it.
    if (!function_valid) {
      // Calculate hashkey if we didn't already; we'll need it to store the
      // completed function.
      if (!hashkey_valid) {
        compute_function_hashkey(fcinfo, procStruct, hashkey, cacheEntrySize, includeResultType, forValidator);
      }
      // Create the new function struct, if not done already.  The function
      // cache entry will be kept for the life of the backend, so put it in
      // TopMemoryContext.
      if (function_ === null) {
        function_ = allocSome(CachedFunction, cacheEntrySize);
        new_function = true;
      } else {
        // re-using a previously existing struct, so clear it out
        fillAs(function_, "obj", 0, cacheEntrySize);
      }
      // However, if function compilation fails, we'd like not to leak the
      // function struct, so use a PG_TRY block to prevent that.  (It's up
      // to the compile callback function to avoid its own internal leakage
      // in such cases.)  Unfortunately, freeing the struct is only safe if
      // we just allocated it: otherwise there are probably fn_extra
      // pointers to it.
      const $ctx1 = tryStart();
      try {
        {
          // Do the hard, language-specific part.
          ccallback(fcinfo, procTup, hashkey, function_, forValidator);
        }
      } catch ($e) {
        catchError($e, $ctx1);
        {
          if (new_function) {
            pfree(function_);
          }
          throw rethrow();
        }
      }
      tryEnd($ctx1);
      // Fill in the CachedFunction part.  (We do this last to prevent the
      // function from looking valid before it's fully built.)  fn_hashkey
      // will be set by cfunc_hashtable_insert; use_count remains zero.
      function_.fn_xmin = HeapTupleHeaderGetRawXmin(procTup.t_data);
      setPlain(function_.fn_tid, procTup.t_self, 6);
      function_.dcallback = dcallback;
      // Add the completed struct to the hash table.
      cfunc_hashtable_insert(function_, hashkey);
    }
    ReleaseSysCache(procTup);
    // Finally return the compiled function
    return function_;
  }
}
