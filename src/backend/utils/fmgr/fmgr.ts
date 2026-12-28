// fmgr.c
//   The Postgres function manager.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/fmgr/fmgr.c
import { detoast_attr, detoast_attr_slice } from '../../access/common/detoast.ts';
import { heap_attisnull } from '../../access/common/heaptuple.ts';
import { aclcheck_error, object_aclcheck } from '../../catalog/aclchk.ts';
import { fmgr_sql } from '../../executor/functions.ts';
import { lappend } from '../../nodes/list.ts';
import { makeConst } from '../../nodes/makefuncs.ts';
import { exprType } from '../../nodes/nodeFuncs.ts';
import { ItemPointerEquals } from '../../storage/page/itemptr.ts';
import { pgstat_end_function_usage, pgstat_init_function_usage } from '../activity/pgstat_function.ts';
import { int4in } from '../adt/int.ts';
import { int8in } from '../adt/int8.ts';
import { pg_strtoint32_safe, pg_strtoint64_safe } from '../adt/numutils.ts';
import { text_to_cstring } from '../adt/varlena.ts';
import { get_base_element_type } from '../cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../cache/syscache.ts';
import { errcode, errhint, errmsg } from '../error/elog.ts';
import { load_external_function, lookup_external_function } from './dfmgr.ts';
import { fmgr_builtin_oid_index, fmgr_builtins, fmgr_last_builtin_oid, fmgr_nbuiltins } from '../fmgrtab.ts';
import { GetUserId, GetUserIdAndSecContext, SetUserIdAndSecContext } from '../init/miscinit.ts';
import { AtEOXact_GUC, NewGUCNestLevel, TransformGUCArray, get_config_handle, set_config_with_handle } from '../misc/guc.ts';
import { superuser } from '../misc/superuser.ts';
import { CurrentMemoryContext, pstrdup } from '../mmgr/mcxt.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { GETSTRUCT, HeapTupleHeaderGetRawXmin } from '../../../include/access/htup_details.inline.ts';
import { FormData_pg_language } from '../../../include/catalog/pg_language.ts';
import { ClanguageId, INTERNALlanguageId, LanguageRelationId, SQLlanguageId } from '../../../include/catalog/pg_language_d.ts';
import { FormData_pg_proc } from '../../../include/catalog/pg_proc.ts';
import { Anum_pg_proc_probin, Anum_pg_proc_proconfig, Anum_pg_proc_prosrc, ProcedureRelationId } from '../../../include/catalog/pg_proc_d.ts';
import { BYTEAOID } from '../../../include/catalog/pg_type_d.ts';
import { LANGOID, PROCOID } from '../../../include/catalog/syscache_ids.ts';
import { FHET_ABORT, FHET_END, FHET_START, FmgrInfo, FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import { SECURITY_LOCAL_USERID_CHANGE } from '../../../include/miscadmin.ts';
import { ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { T_Const, T_DistinctExpr, T_ErrorSaveContext, T_FuncExpr, T_NullIfExpr, T_OpExpr, T_Param, T_ReturnSetInfo, T_ScalarArrayOpExpr, T_WindowFunc } from '../../../include/nodes/nodes.ts';
import { ACL_EXECUTE, ACL_USAGE, OBJECT_FUNCTION, OBJECT_LANGUAGE } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_nth } from '../../../include/nodes/pg_list.inline.ts';
import { PARAM_EXTERN } from '../../../include/nodes/primnodes.ts';
import { PgStat_FunctionCallUsage, TRACK_FUNC_ALL, TRACK_FUNC_OFF, TRACK_FUNC_PL } from '../../../include/pgstat.ts';
import { NullableDatum } from '../../../include/postgres.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ACLCHECK_OK } from '../../../include/utils/acl.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { FmgrBuiltin, InvalidOidBuiltinMapping } from '../../../include/utils/fmgrtab.ts';
import { GUC_ACTION_SAVE, PGC_SUSET, PGC_S_SESSION, PGC_USERSET } from '../../../include/utils/guc.ts';
import { HASHCTL, HASH_BLOBS, HASH_ELEM, HASH_ENTER, HASH_FIND } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, bare, elemAt, fieldBox, firstOf, memcpy, memset, scalarBox, setPlain, sizeof, typed } from '../../../runtime/c.ts';
import { CStringGetDatum, DatumGetCString, DatumGetPointer, Int32GetDatum, Int64GetDatum, ObjectIdGetDatum, VARATT_IS_COMPRESSED, VARATT_IS_EXTENDED, VARATT_IS_EXTERNAL, VARSIZE, callInfo, giveInfo1, giveInfo2, lendInfo1, lendInfo2 } from '../../../runtime/datum.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { hash_create, hash_search } from '../../../runtime/hash.ts';
import { strcmp } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { PGFInfoFunction, PGFunction, Pg_finfo_record, fmgr_hook_type, needs_fmgr_hook_type } from '../../../include/fmgr.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ForEachState, ForThreeState, List } from '../../../include/nodes/pg_list.ts';
import type { Const, FuncExpr, OpExpr, Param, ScalarArrayOpExpr, WindowFunc } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { AclResult } from '../../../include/utils/acl.ts';
import type { GucAction, GucContext, GucSource } from '../../../include/utils/guc.ts';
import type { config_handle } from '../../../include/utils/guc_tables.ts';
import type { HTAB } from '../../../runtime/hash.ts';

/** Hashtable for fast lookup of external C functions */
export class CFuncHashTabEntry extends Struct {
  /** OID of an external C function */
  fn_oid: Oid = 0;
  /** for checking up-to-dateness */
  fn_xmin: TransactionId = 0;
  fn_tid: ItemPointerData = ItemPointerData.alloc();
  /** the function's address */
  user_fn: PGFunction = null;
  /** address of its info record */
  inforec: Pg_finfo_record = null;
  $copy(s: any): void { this.fn_oid = s.fn_oid; this.fn_xmin = s.fn_xmin; this.fn_tid.$set(s.fn_tid); this.user_fn = s.user_fn; this.inforec = s.inforec; }
  $clear(): void { this.fn_oid = 0; this.fn_xmin = 0; memset(this.fn_tid, 0, ItemPointerData.$size); this.user_fn = null; this.inforec = null; }
  static at(p: CFuncHashTabEntry, i: number): CFuncHashTabEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["fn_oid", 0, "u32", 0], ["fn_xmin", 4, "u32", 0], ["fn_tid", 8, "mem", 0, () => ItemPointerData], ["user_fn", 16, "ptr", 0], ["inforec", 24, "ptr", 0]];
}

/**
 * Support for security-definer and proconfig-using functions.  We support
 * both of these features using the same call handler, because they are
 * often used together and it would be inefficient (as well as notationally
 * messy) to have two levels of call handler involved.
 */
export class fmgr_security_definer_cache extends bare(FmgrInfo) {
  /** userid to set, or InvalidOid */
  userid: Oid = 0;
  /** GUC names to set, or NIL */
  configNames$v: List = null;
  configNames$p: Arr<List> = null;
  get configNames(): List { const p = this.configNames$p; return p === null ? this.configNames$v : p[0]; }
  set configNames(v: List) { const p = this.configNames$p; if (p === null) this.configNames$v = v; else p[0] = v; }
  get configNames$(): Arr<List> { return (this.configNames$p ??= fieldBox(this.configNames$v, "ptr")); }
  /** GUC handles to set, or NIL */
  configHandles: List = null;
  /** GUC values to set, or NIL */
  configValues$v: List = null;
  configValues$p: Arr<List> = null;
  get configValues(): List { const p = this.configValues$p; return p === null ? this.configValues$v : p[0]; }
  set configValues(v: List) { const p = this.configValues$p; if (p === null) this.configValues$v = v; else p[0] = v; }
  get configValues$(): Arr<List> { return (this.configValues$p ??= fieldBox(this.configValues$v, "ptr")); }
  /** passthrough argument for plugin modules */
  arg$v: Datum = 0;
  arg$p: Arr<Datum> = null;
  get arg(): Datum { const p = this.arg$p; return p === null ? this.arg$v : p[0]; }
  set arg(v: Datum) { const p = this.arg$p; if (p === null) this.arg$v = v; else p[0] = v; }
  get arg$(): Arr<Datum> { return (this.arg$p ??= fieldBox(this.arg$v, "datum")); }
  constructor() { super(); this.fn_addr = null; this.fn_oid = 0; this.fn_nargs = 0; this.fn_strict = false; this.fn_retset = false; this.fn_stats = 0; this.fn_extra$v = null; this.fn_extra$p = null; this.fn_mcxt = null; this.fn_expr = null; }
  $copy(s: any): void { super.$copy(s); this.userid = s.userid; this.configNames = s.configNames; this.configHandles = s.configHandles; this.configValues = s.configValues; this.arg = s.arg; }
  $clear(): void { super.$clear(); this.userid = 0; this.configNames = null; this.configHandles = null; this.configValues = null; this.arg = 0; }
  static at(p: fmgr_security_definer_cache, i: number): fmgr_security_definer_cache { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["userid", 48, "u32", 0], ["configNames", 56, "ptr", 0], ["configHandles", 64, "ptr", 0], ["configValues", 72, "ptr", 0], ["arg", 80, "datum", 0]];
}

/** For error reports. */
const $c = 'fmgr.c';

// Hooks for function calls
export let needs_fmgr_hook: needs_fmgr_hook_type = null;
export function set_needs_fmgr_hook(v: needs_fmgr_hook_type): needs_fmgr_hook_type { return (needs_fmgr_hook = v); }

export let fmgr_hook: fmgr_hook_type = null;
export function set_fmgr_hook(v: fmgr_hook_type): fmgr_hook_type { return (fmgr_hook = v); }

// Hashtable for fast lookup of external C functions
// fn_oid is the hash key and so must be first!
// OID of an external C function
// for checking up-to-dateness
// the function's address
// address of its info record
export let CFuncHash: HTAB = null;
export function set_CFuncHash(v: HTAB): HTAB { return (CFuncHash = v); }

// extern so it's callable via JIT

/**
 * Lookup routines for builtin-function table.  We can search by either Oid
 * or name, but search by Oid is much faster.
 */
export function fmgr_isbuiltin(id: Oid): FmgrBuiltin {
  let index: number = 0;
  // fast lookup only possible if original oid still assigned
  if (id > fmgr_last_builtin_oid) {
    return null;
  }
  // Lookup function data. If there's a miss in that range it's likely a
  // nonexistent function, returning NULL here will trigger an ERROR later.
  index = fmgr_builtin_oid_index[id];
  if (index === InvalidOidBuiltinMapping) {
    return null;
  }
  return fmgr_builtins[index];
}

/**
 * Lookup a builtin by name.  Note there can be more than one entry in
 * the array with the same name, but they should all point to the same
 * routine.
 */
export function fmgr_lookupByName(name: Ptr): FmgrBuiltin {
  let i: number = 0;
  for (i = 0; i < fmgr_nbuiltins; i++) {
    if (strcmp(name, fmgr_builtins[i].funcName) === 0) {
      return FmgrBuiltin.at(firstOf(fmgr_builtins), i);
    }
  }
  return null;
}

/**
 * This routine fills a FmgrInfo struct, given the OID
 * of the function to be called.
 *
 * The caller's CurrentMemoryContext is used as the fn_mcxt of the info
 * struct; this means that any subsidiary data attached to the info struct
 * (either by fmgr_info itself, or later on by a function call handler)
 * will be allocated in that context.  The caller must ensure that this
 * context is at least as long-lived as the info struct itself.  This is
 * not a problem in typical cases where the info struct is on the stack or
 * in freshly-palloc'd space.  However, if one intends to store an info
 * struct in a long-lived table, it's better to use fmgr_info_cxt.
 */
export function fmgr_info(functionId: Oid, finfo: FmgrInfo): void {
  fmgr_info_cxt_security(functionId, finfo, CurrentMemoryContext, false);
}

/**
 * Fill a FmgrInfo struct, specifying a memory context in which its
 * subsidiary data should go.
 */
export function fmgr_info_cxt(functionId: Oid, finfo: FmgrInfo, mcxt: MemoryContextData): void {
  fmgr_info_cxt_security(functionId, finfo, mcxt, false);
}

/**
 * This one does the actual work.  ignore_security is ordinarily false
 * but is set to true when we need to avoid recursion.
 */
export function fmgr_info_cxt_security(functionId: Oid, finfo: FmgrInfo, mcxt: MemoryContextData, ignore_security: boolean): void {
  let fbp: FmgrBuiltin = null;
  let procedureTuple: HeapTupleData = null;
  let procedureStruct: FormData_pg_proc = null;
  let prosrcdatum: Datum = 0;
  let prosrc: Ptr = null;
  // fn_oid *must* be filled in last.  Some code assumes that if fn_oid is
  // valid, the whole struct is valid.  Some FmgrInfo struct's do survive
  // elogs.
  finfo.fn_oid = InvalidOid;
  finfo.fn_extra = null;
  finfo.fn_mcxt = mcxt;
  finfo.fn_expr = null; // caller may set this later
  if ((fbp = fmgr_isbuiltin(functionId)) !== null) {
    // Fast path for builtin functions: don't bother consulting pg_proc
    finfo.fn_nargs = fbp.nargs;
    finfo.fn_strict = fbp.strict;
    finfo.fn_retset = fbp.retset;
    finfo.fn_stats = TRACK_FUNC_ALL; // ie, never track
    finfo.fn_addr = fbp.func;
    finfo.fn_oid = functionId;
    return;
  }
  // Otherwise we need the pg_proc entry
  procedureTuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(functionId));
  if (procedureTuple === null) {
    throw elog(21, $c, 185, 'fmgr_info_cxt_security')("cache lookup failed for function %u", functionId);
  }
  procedureStruct = FormData_pg_proc.of(GETSTRUCT(procedureTuple));
  finfo.fn_nargs = procedureStruct.pronargs;
  finfo.fn_strict = procedureStruct.proisstrict;
  finfo.fn_retset = procedureStruct.proretset;
  // If it has prosecdef set, non-null proconfig, or if a plugin wants to
  // hook function entry/exit, use fmgr_security_definer call handler ---
  // unless we are being called again by fmgr_security_definer or
  // fmgr_info_other_lang.
  //
  // When using fmgr_security_definer, function stats tracking is always
  // disabled at the outer level, and instead we set the flag properly in
  // fmgr_security_definer's private flinfo and implement the tracking
  // inside fmgr_security_definer.  This loses the ability to charge the
  // overhead of fmgr_security_definer to the function, but gains the
  // ability to set the track_functions GUC as a local GUC parameter of an
  // interesting function and have the right things happen.
  if (!ignore_security && (procedureStruct.prosecdef || !heap_attisnull(procedureTuple, Anum_pg_proc_proconfig, null) || (needs_fmgr_hook === null ? 0 : +needs_fmgr_hook(functionId)) !== 0)) {
    finfo.fn_addr = fmgr_security_definer;
    finfo.fn_stats = TRACK_FUNC_ALL; // ie, never track
    finfo.fn_oid = functionId;
    ReleaseSysCache(procedureTuple);
    return;
  }
  switch (procedureStruct.prolang) {
    case INTERNALlanguageId:
      // For an ordinary builtin function, we should never get here
      // because the fmgr_isbuiltin() search above will have succeeded.
      // However, if the user has done a CREATE FUNCTION to create an
      // alias for a builtin function, we can end up here.  In that case
      // we have to look up the function by name.  The name of the
      // internal function is stored in prosrc (it doesn't have to be
      // the same as the name of the alias!)
      prosrcdatum = SysCacheGetAttrNotNull(PROCOID, procedureTuple, Anum_pg_proc_prosrc);
      prosrc = text_to_cstring(DatumGetPointer(prosrcdatum));
      fbp = fmgr_lookupByName(prosrc);
      if (fbp === null) {
        throw ereport(21, $c, 236, 'fmgr_info_cxt_security')(errcode(52461700), errmsg("internal function \"%s\" is not in internal lookup table", prosrc));
      }
      pfree(prosrc);
      // Should we check that nargs, strict, retset match the table?
      finfo.fn_addr = fbp.func;
      // note this policy is also assumed in fast path above
      finfo.fn_stats = TRACK_FUNC_ALL; // ie, never track
      break;
    case ClanguageId:
      fmgr_info_C_lang(functionId, finfo, procedureTuple);
      finfo.fn_stats = TRACK_FUNC_PL; // ie, track if ALL
      break;
    case SQLlanguageId:
      finfo.fn_addr = fmgr_sql;
      finfo.fn_stats = TRACK_FUNC_PL; // ie, track if ALL
      break;
    default:
      fmgr_info_other_lang(functionId, finfo, procedureTuple);
      finfo.fn_stats = TRACK_FUNC_OFF; // ie, track if not OFF
      break;
  }
  finfo.fn_oid = functionId;
  ReleaseSysCache(procedureTuple);
}

/**
 * Return module and C function name providing implementation of functionId.
 *
 * If *mod == NULL and *fn == NULL, no C symbol is known to implement
 * function.
 *
 * If *mod == NULL and *fn != NULL, the function is implemented by a symbol in
 * the main binary.
 *
 * If *mod != NULL and *fn != NULL the function is implemented in an extension
 * shared object.
 *
 * The returned module and function names are pstrdup'ed into the current
 * memory context.
 */
export function fmgr_symbol(functionId: Oid, mod: Arr<Ptr>, fn: Arr<Ptr>): void {
  let procedureTuple: HeapTupleData = null;
  let procedureStruct: FormData_pg_proc = null;
  let prosrcattr: Datum = 0;
  let probinattr: Datum = 0;
  procedureTuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(functionId));
  if (procedureTuple === null) {
    throw elog(21, $c, 292, 'fmgr_symbol')("cache lookup failed for function %u", functionId);
  }
  procedureStruct = FormData_pg_proc.of(GETSTRUCT(procedureTuple));
  if (procedureStruct.prosecdef || !heap_attisnull(procedureTuple, Anum_pg_proc_proconfig, null) || (needs_fmgr_hook === null ? 0 : +needs_fmgr_hook(functionId)) !== 0) {
    mod[0] = null; // core binary
    fn[0] = pstrdup($("fmgr_security_definer"));
    ReleaseSysCache(procedureTuple);
    return;
  }
  // see fmgr_info_cxt_security for the individual cases
  switch (procedureStruct.prolang) {
    case INTERNALlanguageId:
      prosrcattr = SysCacheGetAttrNotNull(PROCOID, procedureTuple, Anum_pg_proc_prosrc);
      mod[0] = null; // core binary
      fn[0] = text_to_cstring(DatumGetPointer(prosrcattr));
      break;
    case ClanguageId:
      prosrcattr = SysCacheGetAttrNotNull(PROCOID, procedureTuple, Anum_pg_proc_prosrc);
      probinattr = SysCacheGetAttrNotNull(PROCOID, procedureTuple, Anum_pg_proc_probin);
      // No need to check symbol presence / API version here, already
      // checked in fmgr_info_cxt_security.
      mod[0] = text_to_cstring(DatumGetPointer(probinattr));
      fn[0] = text_to_cstring(DatumGetPointer(prosrcattr));
      break;
    case SQLlanguageId:
      mod[0] = null; // core binary
      fn[0] = pstrdup($("fmgr_sql"));
      break;
    default:
      mod[0] = null;
      fn[0] = null; // unknown, pass pointer
      break;
  }
  ReleaseSysCache(procedureTuple);
}

/**
 * Special fmgr_info processing for C-language functions.  Note that
 * finfo->fn_oid is not valid yet.
 */
export function fmgr_info_C_lang(functionId: Oid, finfo: FmgrInfo, procedureTuple: HeapTupleData): void {
  let hashentry: CFuncHashTabEntry = null;
  let user_fn: PGFunction = null;
  let inforec: Pg_finfo_record = null;
  // See if we have the function address cached already
  hashentry = lookup_C_func(procedureTuple);
  if (hashentry) {
    user_fn = hashentry.user_fn;
    inforec = hashentry.inforec;
  } else {
    let prosrcattr: Datum = 0;
    let probinattr: Datum = 0;
    let prosrcstring: Ptr = null;
    let probinstring: Ptr = null;
    const libraryhandle = [null] as Arr<any>;
    // Get prosrc and probin strings (link symbol and library filename).
    // While in general these columns might be null, that's not allowed
    // for C-language functions.
    prosrcattr = SysCacheGetAttrNotNull(PROCOID, procedureTuple, Anum_pg_proc_prosrc);
    prosrcstring = text_to_cstring(DatumGetPointer(prosrcattr));
    probinattr = SysCacheGetAttrNotNull(PROCOID, procedureTuple, Anum_pg_proc_probin);
    probinstring = text_to_cstring(DatumGetPointer(probinattr));
    // Look up the function itself
    user_fn = load_external_function(probinstring, prosrcstring, true, libraryhandle);
    // Get the function information record (real or default)
    inforec = fetch_finfo_record(libraryhandle[0], prosrcstring);
    // Cache the addresses for later calls
    record_C_func(procedureTuple, user_fn, inforec);
    pfree(prosrcstring);
    pfree(probinstring);
  }
  switch (inforec.api_version) {
    case 1:
      // New style: call directly
      finfo.fn_addr = user_fn;
      break;
    default:
      // Shouldn't get here if fetch_finfo_record did its job
      throw elog(21, $c, 409, 'fmgr_info_C_lang')("unrecognized function API version: %d", inforec.api_version);
      break;
  }
}

/**
 * Special fmgr_info processing for other-language functions.  Note
 * that finfo->fn_oid is not valid yet.
 */
export function fmgr_info_other_lang(functionId: Oid, finfo: FmgrInfo, procedureTuple: HeapTupleData): void {
  const procedureStruct: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(procedureTuple));
  const language: Oid = procedureStruct.prolang;
  let languageTuple: HeapTupleData = null;
  let languageStruct: FormData_pg_language = null;
  languageTuple = SearchSysCache1(LANGOID, ObjectIdGetDatum(language));
  if (languageTuple === null) {
    throw elog(21, $c, 430, 'fmgr_info_other_lang')("cache lookup failed for language %u", language);
  }
  languageStruct = FormData_pg_language.of(GETSTRUCT(languageTuple));
  const plfinfo = new FmgrInfo();
  // Look up the language's call handler function, ignoring any attributes
  // that would normally cause insertion of fmgr_security_definer.  We need
  // to get back a bare pointer to the actual C-language function.
  fmgr_info_cxt_security(languageStruct.lanplcallfoid, plfinfo, CurrentMemoryContext, true);
  finfo.fn_addr = plfinfo.fn_addr;
  ReleaseSysCache(languageTuple);
}

/**
 * Fetch and validate the information record for the given external function.
 * The function is specified by a handle for the containing library
 * (obtained from load_external_function) as well as the function name.
 *
 * If no info function exists for the given name an error is raised.
 *
 * This function is broken out of fmgr_info_C_lang so that fmgr_c_validator
 * can validate the information record for a function not yet entered into
 * pg_proc.
 */
export function fetch_finfo_record(filehandle: any, funcname: Ptr): Pg_finfo_record {
  let infofuncname: Ptr = null;
  let infofunc: PGFInfoFunction = null;
  let inforec: Pg_finfo_record = null;
  infofuncname = psprintf("pg_finfo_%s", funcname);
  // Try to look up the info function
  infofunc = lookup_external_function(filehandle, infofuncname);
  if (infofunc === null) {
    throw ereport(21, $c, 470, 'fetch_finfo_record')(errcode(52461700), errmsg("could not find function information for function \"%s\"", funcname), errhint("SQL-callable functions need an accompanying PG_FUNCTION_INFO_V1(funcname)."));
    return null; // silence compiler
  }
  // Found, so call it
  inforec = infofunc();
  // Validate result as best we can
  if (inforec === null) {
    throw elog(21, $c, 483, 'fetch_finfo_record')("null result from info function \"%s\"", infofuncname);
  }
  switch (inforec.api_version) {
    case 1:
      // OK, no additional fields to validate
      break;
    default:
      throw ereport(21, $c, 490, 'fetch_finfo_record')(errcode(50856066), errmsg("unrecognized API version %d reported by info function \"%s\"", inforec.api_version, infofuncname));
      break;
  }
  pfree(infofuncname);
  return inforec;
}

//   Routines for caching lookup information for external C functions.
//
// The routines in dfmgr.c are relatively slow, so we try to avoid running
// them more than once per external function per session.  We use a hash table
// with the function OID as the lookup key.

/**
 * lookup_C_func: try to find a C function in the hash table
 *
 * If an entry exists and is up to date, return it; else return NULL
 */
export function lookup_C_func(procedureTuple: HeapTupleData): CFuncHashTabEntry {
  const fn_oid = scalarBox("u32", FormData_pg_proc.of(GETSTRUCT(procedureTuple)).oid);
  let entry: CFuncHashTabEntry = null;
  if (CFuncHash === null) {
    return null; // no table yet
  }
  entry = hash_search(CFuncHash, typed(fn_oid, "u32"), HASH_FIND, null);
  if (entry === null) {
    return null; // no such entry
  }
  if (entry.fn_xmin === HeapTupleHeaderGetRawXmin(procedureTuple.t_data) && ItemPointerEquals(entry.fn_tid, procedureTuple.t_self)) {
    return entry; // OK
  }
  return null; // entry is out of date
}

/** record_C_func: enter (or update) info about a C function in the hash table */
export function record_C_func(procedureTuple: HeapTupleData, user_fn: PGFunction, inforec: Pg_finfo_record): void {
  const fn_oid = scalarBox("u32", FormData_pg_proc.of(GETSTRUCT(procedureTuple)).oid);
  let entry: CFuncHashTabEntry = null;
  const found = [false];
  // Create the hash table if it doesn't exist yet
  if (CFuncHash === null) {
    const hash_ctl = new HASHCTL();
    hash_ctl.keysize = 4;
    hash_ctl.entrysize = CFuncHashTabEntry.$size, hash_ctl.$entry = CFuncHashTabEntry;
    CFuncHash = hash_create($("CFuncHash"), 100n, hash_ctl, HASH_ELEM | HASH_BLOBS);
  }
  entry = hash_search(CFuncHash, typed(fn_oid, "u32"), HASH_ENTER, found);
  // OID is already filled in
  entry.fn_xmin = HeapTupleHeaderGetRawXmin(procedureTuple.t_data);
  setPlain(entry.fn_tid, procedureTuple.t_self, 6);
  entry.user_fn = user_fn;
  entry.inforec = inforec;
}

/**
 * Copy an FmgrInfo struct
 *
 * This is inherently somewhat bogus since we can't reliably duplicate
 * language-dependent subsidiary info.  We cheat by zeroing fn_extra,
 * instead, meaning that subsidiary info will have to be recomputed.
 */
export function fmgr_info_copy(dstinfo: FmgrInfo, srcinfo: FmgrInfo, destcxt: MemoryContextData): void {
  dstinfo.$set(srcinfo);
  dstinfo.fn_mcxt = destcxt;
  dstinfo.fn_extra = null;
}

/**
 * Specialized lookup routine for fmgr_internal_validator: given the alleged
 * name of an internal function, return the OID of the function.
 * If the name is not recognized, return InvalidOid.
 */
export function fmgr_internal_function(proname: Ptr): Oid {
  const fbp: FmgrBuiltin = fmgr_lookupByName(proname);
  if (fbp === null) {
    return InvalidOid;
  }
  return fbp.foid;
}

// Support for security-definer and proconfig-using functions.  We support
// both of these features using the same call handler, because they are
// often used together and it would be inefficient (as well as notationally
// messy) to have two levels of call handler involved.

// lookup info for target function

// userid to set, or InvalidOid

// GUC names to set, or NIL

// GUC handles to set, or NIL

// GUC values to set, or NIL

// passthrough argument for plugin modules

/**
 * Function handler for security-definer/proconfig/plugin-hooked functions.
 * We extract the OID of the actual function and do a fmgr lookup again.
 * Then we fetch the pg_proc row and copy the owner ID and proconfig fields.
 * (All this info is cached for the duration of the current query.)
 * To execute a call, we temporarily replace the flinfo with the cached
 * and looked-up one, while keeping the outer fcinfo (which contains all
 * the actual arguments, etc.) intact.  This is not re-entrant, but then
 * the fcinfo itself can't be used reentrantly anyway.
 */
export function fmgr_security_definer(fcinfo: FunctionCallInfoBaseData): Datum {
  let result: Datum = 0;
  let fcache: fmgr_security_definer_cache = null;
  let save_flinfo: FmgrInfo = null;
  const save_userid = [0];
  const save_sec_context = [0];
  let lc1: ListCell = null;
  let lc2: ListCell = null;
  let lc3: ListCell = null;
  let save_nestlevel: number = 0;
  if (fcinfo.flinfo.fn_extra === null) {
    let tuple: HeapTupleData = null;
    let procedureStruct: FormData_pg_proc = null;
    let datum: Datum = 0;
    const isnull = [false];
    let oldcxt: MemoryContextData = null;
    fcache = new fmgr_security_definer_cache();
    fmgr_info_cxt_security(fcinfo.flinfo.fn_oid, fcache, fcinfo.flinfo.fn_mcxt, true);
    fcache.fn_expr = fcinfo.flinfo.fn_expr;
    tuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(fcinfo.flinfo.fn_oid));
    if (tuple === null) {
      throw elog(21, $c, 665, 'fmgr_security_definer')("cache lookup failed for function %u", fcinfo.flinfo.fn_oid);
    }
    procedureStruct = FormData_pg_proc.of(GETSTRUCT(tuple));
    if (procedureStruct.prosecdef) {
      fcache.userid = procedureStruct.proowner;
    }
    datum = SysCacheGetAttr(PROCOID, tuple, Anum_pg_proc_proconfig, isnull);
    if (!isnull[0]) {
      let array: ArrayType = null;
      let lc: ListCell = null;
      oldcxt = MemoryContextSwitchTo(fcinfo.flinfo.fn_mcxt);
      array = ArrayType.of(pg_detoast_datum(DatumGetPointer(datum)));
      TransformGUCArray(array, fcache.configNames$, fcache.configValues$);
      // transform names to config handles to avoid lookup cost
      fcache.configHandles = null;
      for (let lc__state = { l: fcache.configNames, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const name: Ptr = lc.ptr_value;
        fcache.configHandles = lappend(fcache.configHandles, get_config_handle(name));
      }
      MemoryContextSwitchTo(oldcxt);
    }
    ReleaseSysCache(tuple);
    fcinfo.flinfo.fn_extra = fcache;
  } else {
    fcache = fcinfo.flinfo.fn_extra;
  }
  // GetUserIdAndSecContext is cheap enough that no harm in a wasted call
  GetUserIdAndSecContext(save_userid, save_sec_context);
  if (fcache.configNames !== null) {
    // Need a new GUC nesting level
    save_nestlevel = NewGUCNestLevel();
  } else {
    save_nestlevel = 0; // keep compiler quiet
  }
  if (fcache.userid !== 0) {
    SetUserIdAndSecContext(fcache.userid, save_sec_context[0] | SECURITY_LOCAL_USERID_CHANGE);
  }
  for (let lc1__state = { l1: fcache.configNames, l2: fcache.configHandles, l3: fcache.configValues, i: 0 } as ForThreeState; (lc1 = lc1__state.l1 !== null && lc1__state.i < lc1__state.l1.length ? ListCell.at(lc1__state.l1.elements, lc1__state.i) : null, lc2 = lc1__state.l2 !== null && lc1__state.i < lc1__state.l2.length ? ListCell.at(lc1__state.l2.elements, lc1__state.i) : null, lc3 = lc1__state.l3 !== null && lc1__state.i < lc1__state.l3.length ? ListCell.at(lc1__state.l3.elements, lc1__state.i) : null, lc1 !== null && lc2 !== null && lc3 !== null); lc1__state.i++) {
    const context: GucContext = (superuser() ? PGC_SUSET : PGC_USERSET) >>> 0;
    const source: GucSource = PGC_S_SESSION;
    const action: GucAction = GUC_ACTION_SAVE;
    const name: Ptr = lc1.ptr_value;
    const handle: config_handle = lc2.ptr_value;
    const value: Ptr = lc3.ptr_value;
    set_config_with_handle(name, handle, value, context, source, GetUserId(), action, true, 0, false);
  }
  // function manager hook
  if (fmgr_hook) {
    fmgr_hook(FHET_START, fcache, fcache.arg$);
  }
  // We don't need to restore GUC or userid settings on error, because the
  // ensuing xact or subxact abort will do that.  The PG_TRY block is only
  // needed to clean up the flinfo link.
  save_flinfo = fcinfo.flinfo;
  const fcusage = new PgStat_FunctionCallUsage();
  const $ctx1 = tryStart();
  try {
    {
      fcinfo.flinfo = fcache;
      // See notes in fmgr_info_cxt_security
      pgstat_init_function_usage(fcinfo, fcusage);
      result = fcinfo.flinfo.fn_addr(fcinfo);
      // We could be calling either a regular or a set-returning function,
      // so we have to test to see what finalize flag to use.
      pgstat_end_function_usage(fcusage, fcinfo.resultinfo === null || fcinfo.resultinfo.type !== T_ReturnSetInfo || (fcinfo.resultinfo as any as ReturnSetInfo).isDone !== ExprMultipleResult);
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      fcinfo.flinfo = save_flinfo;
      if (fmgr_hook) {
        fmgr_hook(FHET_ABORT, fcache, fcache.arg$);
      }
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  fcinfo.flinfo = save_flinfo;
  if (fcache.configNames !== null) {
    AtEOXact_GUC(true, save_nestlevel);
  }
  if (fcache.userid !== 0) {
    SetUserIdAndSecContext(save_userid[0], save_sec_context[0]);
  }
  if (fmgr_hook) {
    fmgr_hook(FHET_END, fcache, fcache.arg$);
  }
  return result;
}

// Support routines for callers of fmgr-compatible functions

/**
 * These are for invocation of a specifically named function with a
 * directly-computed parameter list.  Note that neither arguments nor result
 * are allowed to be NULL.  Also, the function cannot be one that needs to
 * look at FmgrInfo, since there won't be any.
 */
export function DirectFunctionCall1Coll(func: PGFunction, collation: Oid, arg1: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(1);
  let result: Datum = 0;
  fcinfo.flinfo = null;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 1;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  result = func(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 808, 'DirectFunctionCall1Coll')("function %p returned NULL", func);
  }
  return result;
}

export function DirectFunctionCall2Coll(func: PGFunction, collation: Oid, arg1: Datum, arg2: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(2);
  let result: Datum = 0;
  fcinfo.flinfo = null;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 2;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = arg2;
  fcinfo.args[1].isnull = false;
  result = func(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 830, 'DirectFunctionCall2Coll')("function %p returned NULL", func);
  }
  return result;
}

export function DirectFunctionCall3Coll(func: PGFunction, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(3);
  let result: Datum = 0;
  fcinfo.flinfo = null;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 3;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = arg2;
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = arg3;
  fcinfo.args[2].isnull = false;
  result = func(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 855, 'DirectFunctionCall3Coll')("function %p returned NULL", func);
  }
  return result;
}

export function DirectFunctionCall4Coll(func: PGFunction, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(4);
  let result: Datum = 0;
  fcinfo.flinfo = null;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 4;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = arg2;
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = arg3;
  fcinfo.args[2].isnull = false;
  fcinfo.args[3].value = arg4;
  fcinfo.args[3].isnull = false;
  result = func(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 882, 'DirectFunctionCall4Coll')("function %p returned NULL", func);
  }
  return result;
}

export function DirectFunctionCall5Coll(func: PGFunction, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum, arg5: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(5);
  let result: Datum = 0;
  fcinfo.flinfo = null;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 5;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = arg2;
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = arg3;
  fcinfo.args[2].isnull = false;
  fcinfo.args[3].value = arg4;
  fcinfo.args[3].isnull = false;
  fcinfo.args[4].value = arg5;
  fcinfo.args[4].isnull = false;
  result = func(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 911, 'DirectFunctionCall5Coll')("function %p returned NULL", func);
  }
  return result;
}

export function DirectFunctionCall6Coll(func: PGFunction, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum, arg5: Datum, arg6: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(6);
  let result: Datum = 0;
  fcinfo.flinfo = null;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 6;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = arg2;
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = arg3;
  fcinfo.args[2].isnull = false;
  fcinfo.args[3].value = arg4;
  fcinfo.args[3].isnull = false;
  fcinfo.args[4].value = arg5;
  fcinfo.args[4].isnull = false;
  fcinfo.args[5].value = arg6;
  fcinfo.args[5].isnull = false;
  result = func(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 943, 'DirectFunctionCall6Coll')("function %p returned NULL", func);
  }
  return result;
}

export function DirectFunctionCall7Coll(func: PGFunction, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum, arg5: Datum, arg6: Datum, arg7: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(7);
  let result: Datum = 0;
  fcinfo.flinfo = null;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 7;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = arg2;
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = arg3;
  fcinfo.args[2].isnull = false;
  fcinfo.args[3].value = arg4;
  fcinfo.args[3].isnull = false;
  fcinfo.args[4].value = arg5;
  fcinfo.args[4].isnull = false;
  fcinfo.args[5].value = arg6;
  fcinfo.args[5].isnull = false;
  fcinfo.args[6].value = arg7;
  fcinfo.args[6].isnull = false;
  result = func(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 977, 'DirectFunctionCall7Coll')("function %p returned NULL", func);
  }
  return result;
}

export function DirectFunctionCall8Coll(func: PGFunction, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum, arg5: Datum, arg6: Datum, arg7: Datum, arg8: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(8);
  let result: Datum = 0;
  fcinfo.flinfo = null;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 8;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = arg2;
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = arg3;
  fcinfo.args[2].isnull = false;
  fcinfo.args[3].value = arg4;
  fcinfo.args[3].isnull = false;
  fcinfo.args[4].value = arg5;
  fcinfo.args[4].isnull = false;
  fcinfo.args[5].value = arg6;
  fcinfo.args[5].isnull = false;
  fcinfo.args[6].value = arg7;
  fcinfo.args[6].isnull = false;
  fcinfo.args[7].value = arg8;
  fcinfo.args[7].isnull = false;
  result = func(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 1013, 'DirectFunctionCall8Coll')("function %p returned NULL", func);
  }
  return result;
}

export function DirectFunctionCall9Coll(func: PGFunction, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum, arg5: Datum, arg6: Datum, arg7: Datum, arg8: Datum, arg9: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(9);
  let result: Datum = 0;
  fcinfo.flinfo = null;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 9;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = arg2;
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = arg3;
  fcinfo.args[2].isnull = false;
  fcinfo.args[3].value = arg4;
  fcinfo.args[3].isnull = false;
  fcinfo.args[4].value = arg5;
  fcinfo.args[4].isnull = false;
  fcinfo.args[5].value = arg6;
  fcinfo.args[5].isnull = false;
  fcinfo.args[6].value = arg7;
  fcinfo.args[6].isnull = false;
  fcinfo.args[7].value = arg8;
  fcinfo.args[7].isnull = false;
  fcinfo.args[8].value = arg9;
  fcinfo.args[8].isnull = false;
  result = func(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 1052, 'DirectFunctionCall9Coll')("function %p returned NULL", func);
  }
  return result;
}

/**
 * These functions work like the DirectFunctionCall functions except that
 * they use the flinfo parameter to initialise the fcinfo for the call.
 * It's recommended that the callee only use the fn_extra and fn_mcxt
 * fields, as other fields will typically describe the calling function
 * not the callee.  Conversely, the calling function should not have
 * used fn_extra, unless its use is known to be compatible with the callee's.
 */
export function CallerFInfoFunctionCall1(func: PGFunction, flinfo: FmgrInfo, collation: Oid, arg1: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(1);
  let result: Datum = 0;
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 1;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  result = func(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 1081, 'CallerFInfoFunctionCall1')("function %p returned NULL", func);
  }
  return result;
}

export function CallerFInfoFunctionCall2(func: PGFunction, flinfo: FmgrInfo, collation: Oid, arg1: Datum, arg2: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(2);
  let result: Datum = 0;
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 2;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = arg2;
  fcinfo.args[1].isnull = false;
  result = func(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 1103, 'CallerFInfoFunctionCall2')("function %p returned NULL", func);
  }
  return result;
}

/**
 * These are for invocation of a previously-looked-up function with a
 * directly-computed parameter list.  Note that neither arguments nor result
 * are allowed to be NULL.
 */
export function FunctionCall0Coll(flinfo: FmgrInfo, collation: Oid): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(0);
  let result: Datum = 0;
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 0;
  result = fcinfo.flinfo.fn_addr(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 1125, 'FunctionCall0Coll')("function %u returned NULL", flinfo.fn_oid);
  }
  return result;
}

export function FunctionCall1Coll(flinfo: FmgrInfo, collation: Oid, arg1: Datum): Datum {
  const fcinfo = lendInfo1(), a = fcinfo.args[0];
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 1;
  a.value = arg1;
  a.isnull = false;
  const result = flinfo.fn_addr(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 1145, 'FunctionCall1Coll')("function %u returned NULL", flinfo.fn_oid);
  }
  giveInfo1(fcinfo);
  return result;
}

export function FunctionCall2Coll(flinfo: FmgrInfo, collation: Oid, arg1: Datum, arg2: Datum): Datum {
  const fcinfo = lendInfo2(), a = fcinfo.args[0], b = fcinfo.args[1];
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 2;
  a.value = arg1;
  a.isnull = false;
  b.value = arg2;
  b.isnull = false;
  const result = flinfo.fn_addr(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 1167, 'FunctionCall2Coll')("function %u returned NULL", flinfo.fn_oid);
  }
  giveInfo2(fcinfo);
  return result;
}

export function FunctionCall3Coll(flinfo: FmgrInfo, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(3);
  let result: Datum = 0;
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 3;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = arg2;
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = arg3;
  fcinfo.args[2].isnull = false;
  result = fcinfo.flinfo.fn_addr(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 1192, 'FunctionCall3Coll')("function %u returned NULL", flinfo.fn_oid);
  }
  return result;
}

export function FunctionCall4Coll(flinfo: FmgrInfo, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(4);
  let result: Datum = 0;
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 4;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = arg2;
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = arg3;
  fcinfo.args[2].isnull = false;
  fcinfo.args[3].value = arg4;
  fcinfo.args[3].isnull = false;
  result = fcinfo.flinfo.fn_addr(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 1219, 'FunctionCall4Coll')("function %u returned NULL", flinfo.fn_oid);
  }
  return result;
}

export function FunctionCall5Coll(flinfo: FmgrInfo, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum, arg5: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(5);
  let result: Datum = 0;
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 5;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = arg2;
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = arg3;
  fcinfo.args[2].isnull = false;
  fcinfo.args[3].value = arg4;
  fcinfo.args[3].isnull = false;
  fcinfo.args[4].value = arg5;
  fcinfo.args[4].isnull = false;
  result = fcinfo.flinfo.fn_addr(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 1248, 'FunctionCall5Coll')("function %u returned NULL", flinfo.fn_oid);
  }
  return result;
}

export function FunctionCall6Coll(flinfo: FmgrInfo, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum, arg5: Datum, arg6: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(6);
  let result: Datum = 0;
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 6;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = arg2;
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = arg3;
  fcinfo.args[2].isnull = false;
  fcinfo.args[3].value = arg4;
  fcinfo.args[3].isnull = false;
  fcinfo.args[4].value = arg5;
  fcinfo.args[4].isnull = false;
  fcinfo.args[5].value = arg6;
  fcinfo.args[5].isnull = false;
  result = fcinfo.flinfo.fn_addr(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 1280, 'FunctionCall6Coll')("function %u returned NULL", flinfo.fn_oid);
  }
  return result;
}

export function FunctionCall7Coll(flinfo: FmgrInfo, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum, arg5: Datum, arg6: Datum, arg7: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(7);
  let result: Datum = 0;
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 7;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = arg2;
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = arg3;
  fcinfo.args[2].isnull = false;
  fcinfo.args[3].value = arg4;
  fcinfo.args[3].isnull = false;
  fcinfo.args[4].value = arg5;
  fcinfo.args[4].isnull = false;
  fcinfo.args[5].value = arg6;
  fcinfo.args[5].isnull = false;
  fcinfo.args[6].value = arg7;
  fcinfo.args[6].isnull = false;
  result = fcinfo.flinfo.fn_addr(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 1314, 'FunctionCall7Coll')("function %u returned NULL", flinfo.fn_oid);
  }
  return result;
}

export function FunctionCall8Coll(flinfo: FmgrInfo, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum, arg5: Datum, arg6: Datum, arg7: Datum, arg8: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(8);
  let result: Datum = 0;
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 8;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = arg2;
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = arg3;
  fcinfo.args[2].isnull = false;
  fcinfo.args[3].value = arg4;
  fcinfo.args[3].isnull = false;
  fcinfo.args[4].value = arg5;
  fcinfo.args[4].isnull = false;
  fcinfo.args[5].value = arg6;
  fcinfo.args[5].isnull = false;
  fcinfo.args[6].value = arg7;
  fcinfo.args[6].isnull = false;
  fcinfo.args[7].value = arg8;
  fcinfo.args[7].isnull = false;
  result = fcinfo.flinfo.fn_addr(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 1350, 'FunctionCall8Coll')("function %u returned NULL", flinfo.fn_oid);
  }
  return result;
}

export function FunctionCall9Coll(flinfo: FmgrInfo, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum, arg5: Datum, arg6: Datum, arg7: Datum, arg8: Datum, arg9: Datum): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(9);
  let result: Datum = 0;
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 9;
  fcinfo.args[0].value = arg1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = arg2;
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = arg3;
  fcinfo.args[2].isnull = false;
  fcinfo.args[3].value = arg4;
  fcinfo.args[3].isnull = false;
  fcinfo.args[4].value = arg5;
  fcinfo.args[4].isnull = false;
  fcinfo.args[5].value = arg6;
  fcinfo.args[5].isnull = false;
  fcinfo.args[6].value = arg7;
  fcinfo.args[6].isnull = false;
  fcinfo.args[7].value = arg8;
  fcinfo.args[7].isnull = false;
  fcinfo.args[8].value = arg9;
  fcinfo.args[8].isnull = false;
  result = fcinfo.flinfo.fn_addr(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 1389, 'FunctionCall9Coll')("function %u returned NULL", flinfo.fn_oid);
  }
  return result;
}

/**
 * These are for invocation of a function identified by OID with a
 * directly-computed parameter list.  Note that neither arguments nor result
 * are allowed to be NULL.  These are essentially fmgr_info() followed
 * by FunctionCallN().  If the same function is to be invoked repeatedly,
 * do the fmgr_info() once and then use FunctionCallN().
 */
export function OidFunctionCall0Coll(functionId: Oid, collation: Oid): Datum {
  const flinfo = new FmgrInfo();
  fmgr_info(functionId, flinfo);
  return FunctionCall0Coll(flinfo, collation);
}

export function OidFunctionCall1Coll(functionId: Oid, collation: Oid, arg1: Datum): Datum {
  const flinfo = new FmgrInfo();
  fmgr_info(functionId, flinfo);
  return FunctionCall1Coll(flinfo, collation, arg1);
}

export function OidFunctionCall2Coll(functionId: Oid, collation: Oid, arg1: Datum, arg2: Datum): Datum {
  const flinfo = new FmgrInfo();
  fmgr_info(functionId, flinfo);
  return FunctionCall2Coll(flinfo, collation, arg1, arg2);
}

export function OidFunctionCall3Coll(functionId: Oid, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum): Datum {
  const flinfo = new FmgrInfo();
  fmgr_info(functionId, flinfo);
  return FunctionCall3Coll(flinfo, collation, arg1, arg2, arg3);
}

export function OidFunctionCall4Coll(functionId: Oid, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum): Datum {
  const flinfo = new FmgrInfo();
  fmgr_info(functionId, flinfo);
  return FunctionCall4Coll(flinfo, collation, arg1, arg2, arg3, arg4);
}

export function OidFunctionCall5Coll(functionId: Oid, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum, arg5: Datum): Datum {
  const flinfo = new FmgrInfo();
  fmgr_info(functionId, flinfo);
  return FunctionCall5Coll(flinfo, collation, arg1, arg2, arg3, arg4, arg5);
}

export function OidFunctionCall6Coll(functionId: Oid, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum, arg5: Datum, arg6: Datum): Datum {
  const flinfo = new FmgrInfo();
  fmgr_info(functionId, flinfo);
  return FunctionCall6Coll(flinfo, collation, arg1, arg2, arg3, arg4, arg5, arg6);
}

export function OidFunctionCall7Coll(functionId: Oid, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum, arg5: Datum, arg6: Datum, arg7: Datum): Datum {
  const flinfo = new FmgrInfo();
  fmgr_info(functionId, flinfo);
  return FunctionCall7Coll(flinfo, collation, arg1, arg2, arg3, arg4, arg5, arg6, arg7);
}

export function OidFunctionCall8Coll(functionId: Oid, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum, arg5: Datum, arg6: Datum, arg7: Datum, arg8: Datum): Datum {
  const flinfo = new FmgrInfo();
  fmgr_info(functionId, flinfo);
  return FunctionCall8Coll(flinfo, collation, arg1, arg2, arg3, arg4, arg5, arg6, arg7, arg8);
}

export function OidFunctionCall9Coll(functionId: Oid, collation: Oid, arg1: Datum, arg2: Datum, arg3: Datum, arg4: Datum, arg5: Datum, arg6: Datum, arg7: Datum, arg8: Datum, arg9: Datum): Datum {
  const flinfo = new FmgrInfo();
  fmgr_info(functionId, flinfo);
  return FunctionCall9Coll(flinfo, collation, arg1, arg2, arg3, arg4, arg5, arg6, arg7, arg8, arg9);
}

// Special cases for convenient invocation of datatype I/O functions.

/**
 * Call a previously-looked-up datatype input function.
 *
 * "str" may be NULL to indicate we are reading a NULL.  In this case
 * the caller should assume the result is NULL, but we'll call the input
 * function anyway if it's not strict.  So this is almost but not quite
 * the same as FunctionCall3.
 */
export function InputFunctionCall(flinfo: FmgrInfo, str: Ptr, typioparam: Oid, typmod: number): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(3);
  let result: Datum = 0;
  if (str === null && flinfo.fn_strict) {
    return 0; // just return null result
  }
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = 0;
  fcinfo.isnull = false;
  fcinfo.nargs = 3;
  fcinfo.args[0].value = CStringGetDatum(str);
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = ObjectIdGetDatum(typioparam);
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = Int32GetDatum(typmod);
  fcinfo.args[2].isnull = false;
  result = fcinfo.flinfo.fn_addr(fcinfo);
  // Should get null result if and only if str is NULL
  if (str === null) {
    if (!fcinfo.isnull) {
      throw elog(21, $c, 1555, 'InputFunctionCall')("input function %u returned non-NULL", flinfo.fn_oid);
    }
  } else {
    if (fcinfo.isnull) {
      throw elog(21, $c, 1561, 'InputFunctionCall')("input function %u returned NULL", flinfo.fn_oid);
    }
  }
  return result;
}

/**
 * Call a previously-looked-up datatype input function, with non-exception
 * handling of "soft" errors.
 *
 * This is basically like InputFunctionCall, but the converted Datum is
 * returned into *result while the function result is true for success or
 * false for failure.  Also, the caller may pass an ErrorSaveContext node.
 *
 * If escontext points to an ErrorSaveContext, any "soft" errors detected by
 * the input function will be reported by filling the escontext struct and
 * returning false.  (The caller can choose to test SOFT_ERROR_OCCURRED(),
 * but checking the function result instead is usually cheaper.)
 *
 * If escontext does not point to an ErrorSaveContext, errors are reported
 * via ereport(ERROR), so that there is no functional difference from
 * InputFunctionCall; the result will always be true if control returns.
 */
export function InputFunctionCallSafe(flinfo: FmgrInfo, str: Ptr, typioparam: Oid, typmod: number, escontext: Node, result: Arr<Datum>): boolean {
  // The built-in integer input functions use only the string and error context.
  if (str !== null && escontext === null) {
    if (flinfo.fn_addr === int4in) {
      result[0] = Int32GetDatum(pg_strtoint32_safe(str, null));
      return true;
    }
    if (flinfo.fn_addr === int8in) {
      result[0] = Int64GetDatum(pg_strtoint64_safe(str, null));
      return true;
    }
  }
  const fcinfo: FunctionCallInfoBaseData = callInfo(3);
  if (str === null && flinfo.fn_strict) {
    result[0] = 0; // just return null result
    return true;
  }
  fcinfo.flinfo = flinfo;
  fcinfo.context = escontext;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = 0;
  fcinfo.isnull = false;
  fcinfo.nargs = 3;
  fcinfo.args[0].value = CStringGetDatum(str);
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = ObjectIdGetDatum(typioparam);
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = Int32GetDatum(typmod);
  fcinfo.args[2].isnull = false;
  result[0] = fcinfo.flinfo.fn_addr(fcinfo);
  // Result value is garbage, and could be null, if an error was reported
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return false;
  }
  // Otherwise, should get null result if and only if str is NULL
  if (str === null) {
    if (!fcinfo.isnull) {
      throw elog(21, $c, 1618, 'InputFunctionCallSafe')("input function %u returned non-NULL", flinfo.fn_oid);
    }
  } else {
    if (fcinfo.isnull) {
      throw elog(21, $c, 1624, 'InputFunctionCallSafe')("input function %u returned NULL", flinfo.fn_oid);
    }
  }
  return true;
}

/**
 * Call a directly-named datatype input function, with non-exception
 * handling of "soft" errors.
 *
 * This is like InputFunctionCallSafe, except that it is given a direct
 * pointer to the C function to call.  We assume that that function is
 * strict.  Also, the function cannot be one that needs to
 * look at FmgrInfo, since there won't be any.
 */
export function DirectInputFunctionCallSafe(func: PGFunction, str: Ptr, typioparam: Oid, typmod: number, escontext: Node, result: Arr<Datum>): boolean {
  const fcinfo: FunctionCallInfoBaseData = callInfo(3);
  if (str === null) {
    result[0] = 0; // just return null result
    return true;
  }
  fcinfo.flinfo = null;
  fcinfo.context = escontext;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = 0;
  fcinfo.isnull = false;
  fcinfo.nargs = 3;
  fcinfo.args[0].value = CStringGetDatum(str);
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = ObjectIdGetDatum(typioparam);
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = Int32GetDatum(typmod);
  fcinfo.args[2].isnull = false;
  result[0] = func(fcinfo);
  // Result value is garbage, and could be null, if an error was reported
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return false;
  }
  // Otherwise, shouldn't get null result
  if (fcinfo.isnull) {
    throw elog(21, $c, 1671, 'DirectInputFunctionCallSafe')("input function %p returned NULL", func);
  }
  return true;
}

/**
 * Call a previously-looked-up datatype output function.
 *
 * Do not call this on NULL datums.
 *
 * This is currently little more than window dressing for FunctionCall1.
 */
export function OutputFunctionCall(flinfo: FmgrInfo, val: Datum): Ptr {
  return DatumGetCString(FunctionCall1Coll(flinfo, 0, val));
}

/**
 * Call a previously-looked-up datatype binary-input function.
 *
 * "buf" may be NULL to indicate we are reading a NULL.  In this case
 * the caller should assume the result is NULL, but we'll call the receive
 * function anyway if it's not strict.  So this is almost but not quite
 * the same as FunctionCall3.
 */
export function ReceiveFunctionCall(flinfo: FmgrInfo, buf: StringInfoData, typioparam: Oid, typmod: number): Datum {
  const fcinfo: FunctionCallInfoBaseData = callInfo(3);
  let result: Datum = 0;
  if (buf === null && flinfo.fn_strict) {
    return 0; // just return null result
  }
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = 0;
  fcinfo.isnull = false;
  fcinfo.nargs = 3;
  fcinfo.args[0].value = buf ?? 0;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = ObjectIdGetDatum(typioparam);
  fcinfo.args[1].isnull = false;
  fcinfo.args[2].value = Int32GetDatum(typmod);
  fcinfo.args[2].isnull = false;
  result = fcinfo.flinfo.fn_addr(fcinfo);
  // Should get null result if and only if buf is NULL
  if (buf === null) {
    if (!fcinfo.isnull) {
      throw elog(21, $c, 1722, 'ReceiveFunctionCall')("receive function %u returned non-NULL", flinfo.fn_oid);
    }
  } else {
    if (fcinfo.isnull) {
      throw elog(21, $c, 1728, 'ReceiveFunctionCall')("receive function %u returned NULL", flinfo.fn_oid);
    }
  }
  return result;
}

/**
 * Call a previously-looked-up datatype binary-output function.
 *
 * Do not call this on NULL datums.
 *
 * This is little more than window dressing for FunctionCall1, but it does
 * guarantee a non-toasted result, which strictly speaking the underlying
 * function doesn't.
 */
export function SendFunctionCall(flinfo: FmgrInfo, val: Datum): Ptr {
  return pg_detoast_datum(DatumGetPointer(FunctionCall1Coll(flinfo, 0, val)));
}

/**
 * As above, for I/O functions identified by OID.  These are only to be used
 * in seldom-executed code paths.  They are not only slow but leak memory.
 */
export function OidInputFunctionCall(functionId: Oid, str: Ptr, typioparam: Oid, typmod: number): Datum {
  const flinfo = new FmgrInfo();
  fmgr_info(functionId, flinfo);
  return InputFunctionCall(flinfo, str, typioparam, typmod);
}

export function OidOutputFunctionCall(functionId: Oid, val: Datum): Ptr {
  const flinfo = new FmgrInfo();
  fmgr_info(functionId, flinfo);
  return OutputFunctionCall(flinfo, val);
}

export function OidReceiveFunctionCall(functionId: Oid, buf: StringInfoData, typioparam: Oid, typmod: number): Datum {
  const flinfo = new FmgrInfo();
  fmgr_info(functionId, flinfo);
  return ReceiveFunctionCall(flinfo, buf, typioparam, typmod);
}

export function OidSendFunctionCall(functionId: Oid, val: Datum): Ptr {
  const flinfo = new FmgrInfo();
  fmgr_info(functionId, flinfo);
  return SendFunctionCall(flinfo, val);
}

/** Support routines for toastable datatypes */
export function pg_detoast_datum(datum: Ptr): Ptr {
  if (VARATT_IS_EXTENDED(datum)) {
    return detoast_attr(datum);
  } else {
    return datum;
  }
}

export function pg_detoast_datum_copy(datum: Ptr): Ptr {
  if (VARATT_IS_EXTENDED(datum)) {
    return detoast_attr(datum);
  } else {
    // Make a modifiable copy of the varlena object
    const len: number = VARSIZE(datum);
    const result: Ptr = palloc(len);
    memcpy(result, datum, len);
    return result;
  }
}

export function pg_detoast_datum_slice(datum: Ptr, first: number, count: number): Ptr {
  // Only get the specified portion from the toast rel
  return detoast_attr_slice(datum, first, count);
}

export function pg_detoast_datum_packed(datum: Ptr): Ptr {
  if (VARATT_IS_COMPRESSED(datum) || VARATT_IS_EXTERNAL(datum)) {
    return detoast_attr(datum);
  } else {
    return datum;
  }
}

//   Support routines for extracting info from fn_expr parse tree
//
// These are needed by polymorphic functions, which accept multiple possible
// input types and need help from the parser to know what they've got.
// Also, some functions might be interested in whether a parameter is constant.
// Functions taking VARIADIC ANY also need to know about the VARIADIC keyword.

/**
 * Get the actual type OID of the function return type
 *
 * Returns InvalidOid if information is not available
 */
export function get_fn_expr_rettype(flinfo: FmgrInfo): Oid {
  let expr: Node = null;
  // can't return anything useful if we have no FmgrInfo or if its fn_expr
  // node has not been initialized
  if (flinfo === null || flinfo.fn_expr === null) {
    return InvalidOid;
  }
  expr = flinfo.fn_expr;
  return exprType(expr);
}

/**
 * Get the actual type OID of a specific function argument (counting from 0)
 *
 * Returns InvalidOid if information is not available
 */
export function get_fn_expr_argtype(flinfo: FmgrInfo, argnum: number): Oid {
  // can't return anything useful if we have no FmgrInfo or if its fn_expr
  // node has not been initialized
  if (flinfo === null || flinfo.fn_expr === null) {
    return InvalidOid;
  }
  return get_call_expr_argtype(flinfo.fn_expr, argnum);
}

/**
 * Get the actual type OID of a specific function argument (counting from 0),
 * but working from the calling expression tree instead of FmgrInfo
 *
 * Returns InvalidOid if information is not available
 */
export function get_call_expr_argtype(expr: Node, argnum: number): Oid {
  let args: List = null;
  let argtype: Oid = 0;
  if (expr === null) {
    return InvalidOid;
  }
  if (expr.type === T_FuncExpr) {
    args = (expr as any as FuncExpr).args;
  } else if (expr.type === T_OpExpr) {
    args = (expr as any as OpExpr).args;
  } else if (expr.type === T_DistinctExpr) {
    args = (expr as any as OpExpr).args;
  } else if (expr.type === T_ScalarArrayOpExpr) {
    args = (expr as any as ScalarArrayOpExpr).args;
  } else if (expr.type === T_NullIfExpr) {
    args = (expr as any as OpExpr).args;
  } else if (expr.type === T_WindowFunc) {
    args = (expr as any as WindowFunc).args;
  } else {
    return InvalidOid;
  }
  if (argnum < 0 || argnum >= list_length(args)) {
    return InvalidOid;
  }
  argtype = exprType(list_nth(args, argnum));
  // special hack for ScalarArrayOpExpr: what the underlying function will
  // actually get passed is the element type of the array.
  if (expr.type === T_ScalarArrayOpExpr && argnum === 1) {
    argtype = get_base_element_type(argtype);
  }
  return argtype;
}

/**
 * Find out whether a specific function argument is constant for the
 * duration of a query
 *
 * Returns false if information is not available
 */
export function get_fn_expr_arg_stable(flinfo: FmgrInfo, argnum: number): boolean {
  // can't return anything useful if we have no FmgrInfo or if its fn_expr
  // node has not been initialized
  if (flinfo === null || flinfo.fn_expr === null) {
    return false;
  }
  return get_call_expr_arg_stable(flinfo.fn_expr, argnum);
}

/**
 * Find out whether a specific function argument is constant for the
 * duration of a query, but working from the calling expression tree
 *
 * Returns false if information is not available
 */
export function get_call_expr_arg_stable(expr: Node, argnum: number): boolean {
  let args: List = null;
  let arg: Node = null;
  if (expr === null) {
    return false;
  }
  if (expr.type === T_FuncExpr) {
    args = (expr as any as FuncExpr).args;
  } else if (expr.type === T_OpExpr) {
    args = (expr as any as OpExpr).args;
  } else if (expr.type === T_DistinctExpr) {
    args = (expr as any as OpExpr).args;
  } else if (expr.type === T_ScalarArrayOpExpr) {
    args = (expr as any as ScalarArrayOpExpr).args;
  } else if (expr.type === T_NullIfExpr) {
    args = (expr as any as OpExpr).args;
  } else if (expr.type === T_WindowFunc) {
    args = (expr as any as WindowFunc).args;
  } else {
    return false;
  }
  if (argnum < 0 || argnum >= list_length(args)) {
    return false;
  }
  arg = list_nth(args, argnum);
  // Either a true Const or an external Param will have a value that doesn't
  // change during the execution of the query.  In future we might want to
  // consider other cases too, e.g. now().
  if (arg.type === T_Const) {
    return true;
  }
  if (arg.type === T_Param && (arg as any as Param).paramkind === PARAM_EXTERN) {
    return true;
  }
  return false;
}

/**
 * Get the VARIADIC flag from the function invocation
 *
 * Returns false (the default assumption) if information is not available
 *
 * Note this is generally only of interest to VARIADIC ANY functions
 */
export function get_fn_expr_variadic(flinfo: FmgrInfo): boolean {
  let expr: Node = null;
  // can't return anything useful if we have no FmgrInfo or if its fn_expr
  // node has not been initialized
  if (flinfo === null || flinfo.fn_expr === null) {
    return false;
  }
  expr = flinfo.fn_expr;
  if (expr.type === T_FuncExpr) {
    return (expr as any as FuncExpr).funcvariadic;
  } else {
    return false;
  }
}

/**
 * Set options to FmgrInfo of opclass support function.
 *
 * Opclass support functions are called outside of expressions.  Thanks to that
 * we can use fn_expr to store opclass options as bytea constant.
 */
export function set_fn_opclass_options(flinfo: FmgrInfo, options: Ptr): void {
  flinfo.fn_expr = makeConst(BYTEAOID, -1, InvalidOid, -1, options ?? 0, options === null, false) as any as Node;
}

/** Check if options are defined for opclass support function. */
export function has_fn_opclass_options(flinfo: FmgrInfo): boolean {
  if (flinfo !== null && flinfo.fn_expr !== null && flinfo.fn_expr.type === T_Const) {
    const expr: Const = flinfo.fn_expr as any as Const;
    if (expr.consttype === BYTEAOID) {
      return !expr.constisnull;
    }
  }
  return false;
}

/** Get options for opclass support function. */
export function get_fn_opclass_options(flinfo: FmgrInfo): Ptr {
  if (flinfo !== null && flinfo.fn_expr !== null && flinfo.fn_expr.type === T_Const) {
    const expr: Const = flinfo.fn_expr as any as Const;
    if (expr.consttype === BYTEAOID) {
      return expr.constisnull ? null : pg_detoast_datum(DatumGetPointer(expr.constvalue));
    }
  }
  throw ereport(21, $c, 2073, 'get_fn_opclass_options')(errcode(50856066), errmsg("operator class options info is absent in function call context"));
  return null;
}

// Support routines for procedural language implementations

/**
 * Verify that a validator is actually associated with the language of a
 * particular function and that the user has access to both the language and
 * the function.  All validators should call this before doing anything
 * substantial.  Doing so ensures a user cannot achieve anything with explicit
 * calls to validators that he could not achieve with CREATE FUNCTION or by
 * simply calling an existing function.
 *
 * When this function returns false, callers should skip all validation work
 * and call PG_RETURN_VOID().  This never happens at present; it is reserved
 * for future expansion.
 *
 * In particular, checking that the validator corresponds to the function's
 * language allows untrusted language validators to assume they process only
 * superuser-chosen source code.  (Untrusted language call handlers, by
 * definition, do assume that.)  A user lacking the USAGE language privilege
 * would be unable to reach the validator through CREATE FUNCTION, so we check
 * that to block explicit calls as well.  Checking the EXECUTE privilege on
 * the function is often superfluous, because most users can clone the
 * function to get an executable copy.  It is meaningful against users with no
 * database TEMP right and no permanent schema CREATE right, thereby unable to
 * create any function.  Also, if the function tracks persistent state by
 * function OID or name, validating the original function might permit more
 * mischief than creating and validating a clone thereof.
 */
export function CheckFunctionValidatorAccess(validatorOid: Oid, functionOid: Oid): boolean {
  let procTup: HeapTupleData = null;
  let langTup: HeapTupleData = null;
  let procStruct: FormData_pg_proc = null;
  let langStruct: FormData_pg_language = null;
  let aclresult: AclResult = 0;
  // Get the function's pg_proc entry.  Throw a user-facing error for bad
  // OID, because validators can be called with user-specified OIDs.
  procTup = SearchSysCache1(PROCOID, ObjectIdGetDatum(functionOid));
  if (procTup === null) {
    throw ereport(21, $c, 2125, 'CheckFunctionValidatorAccess')(errcode(52461700), errmsg("function with OID %u does not exist", functionOid));
  }
  procStruct = FormData_pg_proc.of(GETSTRUCT(procTup));
  // Fetch pg_language entry to know if this is the correct validation
  // function for that pg_proc entry.
  langTup = SearchSysCache1(LANGOID, ObjectIdGetDatum(procStruct.prolang));
  if (langTup === null) {
    throw elog(21, $c, 2136, 'CheckFunctionValidatorAccess')("cache lookup failed for language %u", procStruct.prolang);
  }
  langStruct = FormData_pg_language.of(GETSTRUCT(langTup));
  if (langStruct.lanvalidator !== validatorOid) {
    throw ereport(21, $c, 2140, 'CheckFunctionValidatorAccess')(errcode(16797828), errmsg("language validation function %u called for language %u instead of %u", validatorOid, procStruct.prolang, langStruct.lanvalidator));
  }
  // first validate that we have permissions to use the language
  aclresult = object_aclcheck(LanguageRelationId, procStruct.prolang, GetUserId(), 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_LANGUAGE, langStruct.lanname.data);
  }
  // Check whether we are allowed to execute the function itself. If we can
  // execute it, there should be no possible side-effect of
  // compiling/validation that execution can't have.
  aclresult = object_aclcheck(ProcedureRelationId, functionOid, GetUserId(), 128n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_FUNCTION, procStruct.proname.data);
  }
  ReleaseSysCache(procTup);
  ReleaseSysCache(langTup);
  return true;
}
