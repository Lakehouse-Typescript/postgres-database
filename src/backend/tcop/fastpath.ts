// fastpath.c
//   routines to handle function requests from the frontend
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/tcop/fastpath.c
//
// NOTES
//   This cruft is the server side of PQfn.
import { IsAbortedTransactionBlockState } from '../access/transam/xact.ts';
import { aclcheck_error, object_aclcheck } from '../catalog/aclchk.ts';
import { RunFunctionExecuteHook, RunNamespaceSearchHook, object_access_hook } from '../catalog/objectaccess.ts';
import { pq_beginmessage, pq_endmessage, pq_getmsgbytes, pq_getmsgend, pq_getmsgint, pq_sendbytes, pq_sendcountedtext } from '../libpq/pqformat.ts';
import { check_log_duration, log_statement } from './postgres.ts';
import { getTypeBinaryInputInfo, getTypeBinaryOutputInfo, getTypeInputInfo, getTypeOutputInfo, get_func_name, get_namespace_name } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../utils/cache/syscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { OidInputFunctionCall, OidOutputFunctionCall, OidReceiveFunctionCall, OidSendFunctionCall, fmgr_info } from '../utils/fmgr/fmgr.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { pg_client_to_server } from '../utils/mb/mbutils.ts';
import { GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot } from '../utils/time/snapmgr.ts';
import { appendBinaryStringInfo, initStringInfo, resetStringInfo } from '../../common/stringinfo.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { FormData_pg_proc } from '../../include/catalog/pg_proc.ts';
import { PROKIND_FUNCTION, ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { PROCOID } from '../../include/catalog/syscache_ids.ts';
import { FmgrInfo, FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { pq_sendint32 } from '../../include/libpq/pqformat.inline.ts';
import { PqMsg_FunctionCallResponse } from '../../include/libpq/protocol.ts';
import { ACL_EXECUTE, ACL_USAGE, OBJECT_FUNCTION, OBJECT_SCHEMA } from '../../include/nodes/parsenodes.ts';
import { FUNC_MAX_ARGS, NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { NullableDatum } from '../../include/postgres.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { LOGSTMT_ALL } from '../../include/tcop/tcopprot.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { Arr, Datum, Layout, Ptr, Struct, copyNumbers, elemAt, newBytes, numbers, samePtr, setArr, toInt16, zeroArr } from '../../runtime/c.ts';
import { ObjectIdGetDatum, VARDATA, VARSIZE, callInfo } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strlcpy, strlen } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';

/**
 * Formerly, this code attempted to cache the function and type info
 * looked up by fetch_fp_info, but only for the duration of a single
 * transaction command (since in theory the info could change between
 * commands).  This was utterly useless, because postgres.c executes
 * each fastpath call as a separate transaction command, and so the
 * cached data could never actually have been reused.  If it had worked
 * as intended, it would have had problems anyway with dangling references
 * in the FmgrInfo struct.  So, forget about caching and just repeat the
 * syscache fetches on each usage.  They're not *that* expensive.
 */
export class fp_info extends Struct {
  funcid: Oid = 0;
  /** function lookup info for funcid */
  flinfo: FmgrInfo = new FmgrInfo();
  /** other stuff from pg_proc */
  namespace: Oid = 0;
  rettype: Oid = 0;
  argtypes: Arr<Oid> = numbers(Uint32Array, 100);
  /** function name for logging */
  fname: Ptr = newBytes(64);
  $copy(s: any): void { this.funcid = s.funcid; this.flinfo.$set(s.flinfo); this.namespace = s.namespace; this.rettype = s.rettype; setArr(this.argtypes, s.argtypes, 100); setArr(this.fname, s.fname, 64); }
  $clear(): void { this.funcid = 0; this.flinfo.$zero(); this.namespace = 0; this.rettype = 0; zeroArr(this.argtypes, "u32", 100, null); zeroArr(this.fname, "mem", 64, null); }
  static at(p: fp_info, i: number): fp_info { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 528;
  static $layout: Layout = [["funcid", 0, "u32", 0], ["flinfo", 8, "obj", 0, () => FmgrInfo], ["namespace", 56, "u32", 0], ["rettype", 60, "u32", 0], ["argtypes", 64, "u32[]", 100], ["fname", 464, "mem[]", 64]];
}

/** For error reports. */
const $c = 'fastpath.c';

// Formerly, this code attempted to cache the function and type info
// looked up by fetch_fp_info, but only for the duration of a single
// transaction command (since in theory the info could change between
// commands).  This was utterly useless, because postgres.c executes
// each fastpath call as a separate transaction command, and so the
// cached data could never actually have been reused.  If it had worked
// as intended, it would have had problems anyway with dangling references
// in the FmgrInfo struct.  So, forget about caching and just repeat the
// syscache fetches on each usage.  They're not *that* expensive.

// function lookup info for funcid

// other stuff from pg_proc

// function name for logging

/** SendFunctionResult */
export function SendFunctionResult(retval: Datum, isnull: boolean, rettype: Oid, format: number): void {
  const buf = new StringInfoData();
  pq_beginmessage(buf, PqMsg_FunctionCallResponse);
  if (isnull) {
    pq_sendint32(buf, 4294967295);
  } else {
    if (format === 0) {
      const typoutput = [0];
      const typisvarlena = [false];
      let outputstr: Ptr = null;
      getTypeOutputInfo(rettype, typoutput, typisvarlena);
      outputstr = OidOutputFunctionCall(typoutput[0], retval);
      pq_sendcountedtext(buf, outputstr, strlen(outputstr) | 0);
      pfree(outputstr);
    } else if (format === 1) {
      const typsend = [0];
      const typisvarlena = [false];
      let outputbytes: Ptr = null;
      getTypeBinaryOutputInfo(rettype, typsend, typisvarlena);
      outputbytes = OidSendFunctionCall(typsend[0], retval);
      pq_sendint32(buf, VARSIZE(outputbytes) - VARHDRSZ >>> 0);
      pq_sendbytes(buf, VARDATA(outputbytes), VARSIZE(outputbytes) - VARHDRSZ | 0);
      pfree(outputbytes);
    } else {
      throw ereport(21, $c, 104, 'SendFunctionResult')(errcode(50856066), errmsg("unsupported format code: %d", format));
    }
  }
  pq_endmessage(buf);
}

/**
 * fetch_fp_info
 *
 * Performs catalog lookups to load a struct fp_info 'fip' for the
 * function 'func_id'.
 */
export function fetch_fp_info(func_id: Oid, fip: fp_info): void {
  let func_htp: HeapTupleData = null;
  let pp: FormData_pg_proc = null;
  // Since the validity of this structure is determined by whether the
  // funcid is OK, we clear the funcid here.  It must not be set to the
  // correct value until we are about to return with a good struct fp_info,
  // since we can be interrupted (i.e., with an ereport(ERROR, ...)) at any
  // time.  [No longer really an issue since we don't save the struct
  // fp_info across transactions anymore, but keep it anyway.]
  fip.$zero();
  fip.funcid = InvalidOid;
  func_htp = SearchSysCache1(PROCOID, ObjectIdGetDatum(func_id));
  if (func_htp === null) {
    throw ereport(21, $c, 139, 'fetch_fp_info')(errcode(52461700), errmsg("function with OID %u does not exist", func_id));
  }
  pp = FormData_pg_proc.of(GETSTRUCT(func_htp));
  // reject pg_proc entries that are unsafe to call via fastpath
  if (pp.prokind !== PROKIND_FUNCTION || pp.proretset) {
    throw ereport(21, $c, 146, 'fetch_fp_info')(errcode(1088), errmsg("cannot call function \"%s\" via fastpath interface", pp.proname.data));
  }
  // watch out for catalog entries with more than FUNC_MAX_ARGS args
  if (pp.pronargs > FUNC_MAX_ARGS) {
    throw elog(21, $c, 153, 'fetch_fp_info')("function %s has more than %d arguments", pp.proname.data, 100);
  }
  fip.namespace = pp.pronamespace;
  fip.rettype = pp.prorettype;
  copyNumbers(fip.argtypes, 0, pp.proargtypes.values, 0, "u32", pp.pronargs * 4);
  strlcpy(fip.fname, pp.proname.data, NAMEDATALEN);
  ReleaseSysCache(func_htp);
  fmgr_info(func_id, fip.flinfo);
  // This must be last!
  fip.funcid = func_id;
}

/**
 * HandleFunctionRequest
 *
 * Server side of PQfn (fastpath function calls from the frontend).
 * This corresponds to the libpq protocol symbol "F".
 *
 * INPUT:
 *   postgres.c has already read the message body and will pass it in
 *   msgBuf.
 *
 * Note: palloc()s done here and in the called function do not need to be
 * cleaned up explicitly.  We are called from PostgresMain() in the
 * MessageContext memory context, which will be automatically reset when
 * control returns to PostgresMain.
 */
export function HandleFunctionRequest(msgBuf: StringInfoData): void {
  const fcinfo: FunctionCallInfoBaseData = callInfo(100);
  let fid: Oid = 0;
  let aclresult: AclResult = 0;
  let rformat: number = 0;
  let retval: Datum = 0;
  let fip: fp_info = null;
  let callit: boolean = false;
  let was_logged: boolean = false;
  // We only accept COMMIT/ABORT if we are in an aborted transaction, and
  // COMMIT/ABORT cannot be executed through the fastpath interface.
  if (IsAbortedTransactionBlockState()) {
    throw ereport(21, $c, 206, 'HandleFunctionRequest')(errcode(33685826), errmsg("current transaction is aborted, commands ignored until end of transaction block"));
  }
  // Now that we know we are in a valid transaction, set snapshot in case
  // needed by function itself or one of the datatype I/O routines.
  PushActiveSnapshot(GetTransactionSnapshot());
  // Begin parsing the buffer contents.
  fid = pq_getmsgint(msgBuf, 4); // function oid
  const my_fp = new fp_info();
  // There used to be a lame attempt at caching lookup info here. Now we
  // just do the lookups on every call.
  fip = my_fp;
  fetch_fp_info(fid, fip);
  // Log as soon as we have the function OID and name
  if (log_statement === LOGSTMT_ALL) {
    ereport(15, $c, 232, 'HandleFunctionRequest')?.(errmsg("fastpath function call: \"%s\" (OID %u)", fip.fname, fid));
    was_logged = true;
  }
  // Check permission to access and call function.  Since we didn't go
  // through a normal name lookup, we need to check schema usage too.
  aclresult = object_aclcheck(NamespaceRelationId, fip.namespace, GetUserId(), 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(fip.namespace));
  }
  object_access_hook === null ? 1 : +RunNamespaceSearchHook(fip.namespace, true);
  aclresult = object_aclcheck(ProcedureRelationId, fid, GetUserId(), 128n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(fid));
  }
  if (object_access_hook) {
    RunFunctionExecuteHook(fid);
  }
  // Prepare function call info block and insert arguments.
  //
  // Note: for now we pass collation = InvalidOid, so collation-sensitive
  // functions can't be called this way.  Perhaps we should pass
  // DEFAULT_COLLATION_OID, instead?
  fcinfo.flinfo = fip.flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = 0;
  fcinfo.isnull = false;
  fcinfo.nargs = 0;
  rformat = parse_fcall_arguments(msgBuf, fip, fcinfo);
  // Verify we reached the end of the message where expected.
  pq_getmsgend(msgBuf);
  // If func is strict, must not call it for null args.
  callit = true;
  if (fip.flinfo.fn_strict) {
    let i: number = 0;
    for (i = 0; i < fcinfo.nargs; i++) {
      if (fcinfo.args[i].isnull) {
        callit = false;
        break;
      }
    }
  }
  if (callit) {
    // Okay, do it ...
    retval = fcinfo.flinfo.fn_addr(fcinfo);
  } else {
    fcinfo.isnull = true;
    retval = 0;
  }
  // ensure we do at least one CHECK_FOR_INTERRUPTS per function call
  CHECK_FOR_INTERRUPTS();
  SendFunctionResult(retval, fcinfo.isnull, fip.rettype, rformat);
  // We no longer need the snapshot
  PopActiveSnapshot();
  const msec_str = newBytes(32);
  // Emit duration logging if appropriate.
  switch (check_log_duration(msec_str, was_logged)) {
    case 1:
      ereport(15, $c, 311, 'HandleFunctionRequest')?.(errmsg("duration: %s ms", msec_str));
      break;
    case 2:
      ereport(15, $c, 315, 'HandleFunctionRequest')?.(errmsg("duration: %s ms  fastpath function call: \"%s\" (OID %u)", msec_str, fip.fname, fid));
      break;
  }
}

/**
 * Parse function arguments in a 3.0 protocol message
 *
 * Argument values are loaded into *fcinfo, and the desired result format
 * is returned.
 */
export function parse_fcall_arguments(msgBuf: StringInfoData, fip: fp_info, fcinfo: FunctionCallInfoBaseData): number {
  let nargs: number = 0;
  let i: number = 0;
  let numAFormats: number = 0;
  let aformats: Arr<number> = null;
  // Get the argument format codes
  numAFormats = pq_getmsgint(msgBuf, 2) | 0;
  if (numAFormats > 0) {
    aformats = numbers(Int16Array, numAFormats);
    for (i = 0; i < numAFormats; i++) {
      aformats[i] = toInt16(pq_getmsgint(msgBuf, 2));
    }
  }
  nargs = pq_getmsgint(msgBuf, 2) | 0; // # of arguments
  if (fip.flinfo.fn_nargs !== nargs || nargs > FUNC_MAX_ARGS) {
    throw ereport(21, $c, 350, 'parse_fcall_arguments')(errcode(16908800), errmsg("function call message contains %d arguments but function requires %d", nargs, fip.flinfo.fn_nargs));
  }
  fcinfo.nargs = toInt16(nargs);
  if (numAFormats > 1 && numAFormats !== nargs) {
    throw ereport(21, $c, 358, 'parse_fcall_arguments')(errcode(16908800), errmsg("function call message contains %d argument formats but %d arguments", numAFormats, nargs));
  }
  const abuf = new StringInfoData();
  initStringInfo(abuf);
  // Copy supplied arguments into arg vector.
  for (i = 0; i < nargs; ++i) {
    let argsize: number = 0;
    let aformat: number = 0;
    argsize = pq_getmsgint(msgBuf, 4) | 0;
    if (argsize === -1) {
      fcinfo.args[i].isnull = true;
    } else {
      fcinfo.args[i].isnull = false;
      if (argsize < 0) {
        throw ereport(21, $c, 382, 'parse_fcall_arguments')(errcode(16908800), errmsg("invalid argument size %d in function call message", argsize));
      }
      // Reset abuf to empty, and insert raw data into it
      resetStringInfo(abuf);
      appendBinaryStringInfo(abuf, pq_getmsgbytes(msgBuf, argsize), argsize);
    }
    if (numAFormats > 1) {
      aformat = aformats[i];
    } else if (numAFormats > 0) {
      aformat = aformats[0];
    } else {
      aformat = 0; // default = text
    }
    if (aformat === 0) {
      const typinput = [0];
      const typioparam = [0];
      let pstring: Ptr = null;
      getTypeInputInfo(fip.argtypes[i], typinput, typioparam);
      // Since stringinfo.c keeps a trailing null in place even for
      // binary data, the contents of abuf are a valid C string.  We
      // have to do encoding conversion before calling the typinput
      // routine, though.
      if (argsize === -1) {
        pstring = null;
      } else {
        pstring = pg_client_to_server(abuf.data, argsize);
      }
      fcinfo.args[i].value = OidInputFunctionCall(typinput[0], pstring, typioparam[0], -1);
      // Free result of encoding conversion, if any
      if (pstring !== null && !samePtr(pstring, abuf.data)) {
        pfree(pstring);
      }
    } else if (aformat === 1) {
      const typreceive = [0];
      const typioparam = [0];
      let bufptr: StringInfoData = null;
      // Call the argument type's binary input converter
      getTypeBinaryInputInfo(fip.argtypes[i], typreceive, typioparam);
      if (argsize === -1) {
        bufptr = null;
      } else {
        bufptr = abuf;
      }
      fcinfo.args[i].value = OidReceiveFunctionCall(typreceive[0], bufptr, typioparam[0], -1);
      // Trouble if it didn't eat the whole buffer
      if (argsize !== -1 && abuf.cursor !== abuf.len) {
        throw ereport(21, $c, 445, 'parse_fcall_arguments')(errcode(50462850), errmsg("incorrect binary data format in function argument %d", i + 1));
      }
    } else {
      throw ereport(21, $c, 451, 'parse_fcall_arguments')(errcode(50856066), errmsg("unsupported format code: %d", aformat));
    }
  }
  // Return result format code
  return toInt16(pq_getmsgint(msgBuf, 2));
}
