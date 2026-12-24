// printtup.c
//   Routines to print out tuples to the destination (both frontend
//   clients and standalone backends are supported here).
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/common/printtup.c
import { pq_beginmessage_reuse, pq_endmessage_reuse, pq_sendbytes, pq_sendcountedtext } from '../../libpq/pqformat.ts';
import { FetchPortalTargetList } from '../../tcop/pquery.ts';
import { getBaseTypeAndTypmod, getTypeBinaryOutputInfo, getTypeOutputInfo } from '../../utils/cache/lsyscache.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { OidOutputFunctionCall, OutputFunctionCall, SendFunctionCall, fmgr_info, pg_detoast_datum_packed } from '../../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { enlargeStringInfo, initStringInfo } from '../../../common/stringinfo.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { slot_getallattrs, slot_getattr } from '../../../include/executor/tuptable.inline.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint16, pq_sendint32, pq_writeint16, pq_writeint32, pq_writestring } from '../../../include/libpq/pqformat.inline.ts';
import { PqMsg_DataRow, PqMsg_RowDescription } from '../../../include/libpq/protocol.ts';
import { MAX_CONVERSION_GROWTH } from '../../../include/mb/pg_wchar.ts';
import { list_head, lnext } from '../../../include/nodes/pg_list.inline.ts';
import { NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { DestReceiver, DestRemote } from '../../../include/tcop/dest.ts';
import { F_BPCHAROUT, F_INT4OUT, F_TEXTOUT, F_VARCHAROUT } from '../../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocObjs, bare, elemAt, fieldBox, sizeof, toInt16, upToNul } from '../../../runtime/c.ts';
import { VARDATA, VARDATA_ANY, VARSIZE, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { pg_printf } from '../../../runtime/stdio.ts';
import { pq_sendnumber } from '../../../runtime/text.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { List, ListCell } from '../../../include/nodes/pg_list.ts';
import type { TargetEntry } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { CommandDest } from '../../../include/tcop/dest.ts';
import type { PortalData } from '../../../include/utils/portal.ts';

/**
 *   Private state for a printtup destination object
 *
 * NOTE: finfo is the lookup info for either typoutput or typsend, whichever
 * we are using for this column.
 */
export class PrinttupAttrInfo extends Struct {
  /** Oid for the type's text output fn */
  typoutput$v: Oid = 0;
  typoutput$p: Arr<Oid> = null;
  get typoutput(): Oid { const p = this.typoutput$p; return p === null ? this.typoutput$v : p[0]; }
  set typoutput(v: Oid) { const p = this.typoutput$p; if (p === null) this.typoutput$v = v; else p[0] = v; }
  get typoutput$(): Arr<Oid> { return (this.typoutput$p ??= fieldBox(this.typoutput$v, "u32")); }
  /** Oid for the type's binary output fn */
  typsend$v: Oid = 0;
  typsend$p: Arr<Oid> = null;
  get typsend(): Oid { const p = this.typsend$p; return p === null ? this.typsend$v : p[0]; }
  set typsend(v: Oid) { const p = this.typsend$p; if (p === null) this.typsend$v = v; else p[0] = v; }
  get typsend$(): Arr<Oid> { return (this.typsend$p ??= fieldBox(this.typsend$v, "u32")); }
  /** is it varlena (ie possibly toastable)? */
  typisvarlena$v: boolean = false;
  typisvarlena$p: Arr<boolean> = null;
  get typisvarlena(): boolean { const p = this.typisvarlena$p; return p === null ? this.typisvarlena$v : p[0]; }
  set typisvarlena(v: boolean) { const p = this.typisvarlena$p; if (p === null) this.typisvarlena$v = v; else p[0] = v; }
  get typisvarlena$(): Arr<boolean> { return (this.typisvarlena$p ??= fieldBox(this.typisvarlena$v, "bool")); }
  /** format code for this column */
  format: number = 0;
  /** Precomputed call info for output fn */
  finfo: FmgrInfo = new FmgrInfo();
  $copy(s: any): void { this.typoutput = s.typoutput; this.typsend = s.typsend; this.typisvarlena = s.typisvarlena; this.format = s.format; this.finfo.$set(s.finfo); }
  $clear(): void { this.typoutput = 0; this.typsend = 0; this.typisvarlena = false; this.format = 0; this.finfo.$zero(); }
  static at(p: PrinttupAttrInfo, i: number): PrinttupAttrInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["typoutput", 0, "u32", 0], ["typsend", 4, "u32", 0], ["typisvarlena", 8, "bool", 0], ["format", 10, "i16", 0], ["finfo", 16, "obj", 0, () => FmgrInfo]];
}

export class DR_printtup extends bare(DestReceiver) {
  /** the Portal we are printing from */
  portal: PortalData = null;
  /** send RowDescription at startup? */
  sendDescrip: boolean = false;
  /** The attr info we are set up for */
  attrinfo: TupleDescData = null;
  nattrs: number = 0;
  /** Cached info about each attr */
  myinfo: PrinttupAttrInfo = null;
  /** output buffer (*not* in tmpcontext) */
  buf: StringInfoData = new StringInfoData();
  /** Memory context for per-row workspace */
  tmpcontext: MemoryContextData = null;
  constructor() { super(); this.receiveSlot = null; this.rStartup = null; this.rShutdown = null; this.rDestroy = null; this.mydest = 0; }
  $copy(s: any): void { super.$copy(s); this.portal = s.portal; this.sendDescrip = s.sendDescrip; this.attrinfo = s.attrinfo; this.nattrs = s.nattrs; this.myinfo = s.myinfo; this.buf.$set(s.buf); this.tmpcontext = s.tmpcontext; }
  $clear(): void { super.$clear(); this.portal = null; this.sendDescrip = false; this.attrinfo = null; this.nattrs = 0; this.myinfo = null; this.buf.$zero(); this.tmpcontext = null; }
  static at(p: DR_printtup, i: number): DR_printtup { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["portal", 40, "ptr", 0], ["sendDescrip", 48, "bool", 0], ["attrinfo", 56, "ptr", 0], ["nattrs", 64, "i32", 0], ["myinfo", 72, "ptr", 0], ["buf", 80, "obj", 0, () => StringInfoData], ["tmpcontext", 104, "ptr", 0]];
}

/** For error reports. */
const $c = 'printtup.c';

// printtup / debugtup support

//   Private state for a printtup destination object
//
// NOTE: finfo is the lookup info for either typoutput or typsend, whichever
// we are using for this column.

// Per-attribute information

// Oid for the type's text output fn

// Oid for the type's binary output fn

// is it varlena (ie possibly toastable)?

// format code for this column

// Precomputed call info for output fn

// publicly-known function pointers

// the Portal we are printing from

// send RowDescription at startup?

// The attr info we are set up for

// Cached info about each attr

// output buffer (*not* in tmpcontext)

// Memory context for per-row workspace

/** Initialize: create a DestReceiver for printtup */
export function printtup_create_DR(dest: CommandDest): DestReceiver {
  const self: DR_printtup = new DR_printtup();
  self.receiveSlot = printtup; // might get changed later
  self.rStartup = printtup_startup;
  self.rShutdown = printtup_shutdown;
  self.rDestroy = printtup_destroy;
  self.mydest = dest;
  // Send T message automatically if DestRemote, but not if
  // DestRemoteExecute
  self.sendDescrip = dest === DestRemote;
  self.attrinfo = null;
  self.nattrs = 0;
  self.myinfo = null;
  self.buf.data = null;
  self.tmpcontext = null;
  return self;
}

/** Set parameters for a DestRemote (or DestRemoteExecute) receiver */
export function SetRemoteDestReceiverParams(self: DestReceiver, portal: PortalData): void {
  const myState: DR_printtup = self as any as DR_printtup;
  myState.portal = portal;
}

export function printtup_startup(self: DestReceiver, operation: number, typeinfo: TupleDescData): void {
  const myState: DR_printtup = self as any as DR_printtup;
  const portal: PortalData = myState.portal;
  // Create I/O buffer to be used for all messages.  This cannot be inside
  // tmpcontext, since we want to re-use it across rows.
  initStringInfo(myState.buf);
  // Create a temporary memory context that we can reset once per row to
  // recover palloc'd memory.  This avoids any problems with leaks inside
  // datatype output routines, and should be faster than retail pfree's
  // anyway.
  myState.tmpcontext = AllocSetContextCreateInternal(CurrentMemoryContext, $("printtup"), 0, 8192, 8388608);
  // If we are supposed to emit row descriptions, then send the tuple
  // descriptor of the tuples.
  if (myState.sendDescrip) {
    SendRowDescriptionMessage(myState.buf, typeinfo, FetchPortalTargetList(portal), portal.formats);
  }
  // We could set up the derived attr info at this time, but we postpone it
  // until the first call of printtup, for 2 reasons:
  // 1. We don't waste time (compared to the old way) if there are no
  //   tuples at all to output.
  // 2. Checking in printtup allows us to handle the case that the tuples
  //   change type midway through (although this probably can't happen in
  //   the current executor).
}

/**
 * SendRowDescriptionMessage --- send a RowDescription message to the frontend
 *
 * Notes: the TupleDesc has typically been manufactured by ExecTypeFromTL()
 * or some similar function; it does not contain a full set of fields.
 * The targetlist will be NIL when executing a utility function that does
 * not have a plan.  If the targetlist isn't NIL then it is a Query node's
 * targetlist; it is up to us to ignore resjunk columns in it.  The formats[]
 * array pointer might be NULL (if we are doing Describe on a prepared stmt);
 * send zeroes for the format codes in that case.
 */
export function SendRowDescriptionMessage(buf: StringInfoData, typeinfo: TupleDescData, targetlist: List, formats: Arr<number>): void {
  const natts: number = typeinfo.natts;
  let i: number = 0;
  let tlist_item: ListCell = list_head(targetlist);
  // tuple descriptor message type
  pq_beginmessage_reuse(buf, PqMsg_RowDescription);
  // # of attrs in tuples
  pq_sendint16(buf, natts & 0xffff);
  // Preallocate memory for the entire message to be sent. That allows to
  // use the significantly faster inline pqformat.h functions and to avoid
  // reallocations.
  //
  // Have to overestimate the size of the column-names, to account for
  // character set overhead.
  enlargeStringInfo(buf, 274 * natts | 0);
  // attname
  // resorigtbl
  // resorigcol
  // atttypid
  // attlen
  // attypmod
  // format
  for (i = 0; i < natts; ++i) {
    const att: FormData_pg_attribute = TupleDescAttr(typeinfo, i);
    let atttypid: Oid = att.atttypid;
    const atttypmod = [att.atttypmod];
    let resorigtbl: Oid = 0;
    let resorigcol: AttrNumber = 0;
    let format: number = 0;
    // If column is a domain, send the base type and typmod instead.
    // Lookup before sending any ints, for efficiency.
    atttypid = getBaseTypeAndTypmod(atttypid, atttypmod);
    // Do we have a non-resjunk tlist item?
    while (tlist_item !== null && tlist_item.ptr_value.resjunk) {
      tlist_item = lnext(targetlist, tlist_item);
    }
    if (tlist_item) {
      const tle: TargetEntry = tlist_item.ptr_value;
      resorigtbl = tle.resorigtbl;
      resorigcol = tle.resorigcol;
      tlist_item = lnext(targetlist, tlist_item);
    } else {
      // No info available, so send zeroes
      resorigtbl = 0;
      resorigcol = 0;
    }
    if (formats) {
      format = formats[i];
    } else {
      format = 0;
    }
    pq_writestring(buf, att.attname.data);
    pq_writeint32(buf, resorigtbl);
    pq_writeint16(buf, resorigcol & 0xffff);
    pq_writeint32(buf, atttypid);
    pq_writeint16(buf, att.attlen & 0xffff);
    pq_writeint32(buf, atttypmod[0] >>> 0);
    pq_writeint16(buf, format & 0xffff);
  }
  pq_endmessage_reuse(buf);
}

/** Get the lookup info that printtup() needs */
export function printtup_prepare_info(myState: DR_printtup, typeinfo: TupleDescData, numAttrs: number): void {
  const formats: Arr<number> = myState.portal.formats;
  let i: number = 0;
  // get rid of any old data
  if (myState.myinfo) {
    pfree(myState.myinfo);
  }
  myState.myinfo = null;
  myState.attrinfo = typeinfo;
  myState.nattrs = numAttrs;
  if (numAttrs <= 0) {
    return;
  }
  myState.myinfo = allocObjs(PrinttupAttrInfo, numAttrs);
  for (i = 0; i < numAttrs; i++) {
    const thisState: PrinttupAttrInfo = PrinttupAttrInfo.at(myState.myinfo, i);
    const format: number = toInt16(formats ? formats[i] : 0);
    const attr: FormData_pg_attribute = TupleDescAttr(typeinfo, i);
    thisState.format = format;
    if (format === 0) {
      getTypeOutputInfo(attr.atttypid, thisState.typoutput$, thisState.typisvarlena$);
      fmgr_info(thisState.typoutput, thisState.finfo);
    } else if (format === 1) {
      getTypeBinaryOutputInfo(attr.atttypid, thisState.typsend$, thisState.typisvarlena$);
      fmgr_info(thisState.typsend, thisState.finfo);
    } else {
      throw ereport(21, $c, 291, 'printtup_prepare_info')(errcode(50856066), errmsg("unsupported format code: %d", format));
    }
  }
}

/**
 *   printtup --- send a tuple to the client
 *
 * Note: if you change this function, see also serializeAnalyzeReceive
 * in explain.c, which is meant to replicate the computations done here.
 */
export function printtup(slot: TupleTableSlot, self: DestReceiver): boolean {
  const typeinfo: TupleDescData = slot.tts_tupleDescriptor;
  const myState: DR_printtup = self as any as DR_printtup;
  let oldcontext: MemoryContextData = null;
  const buf: StringInfoData = myState.buf;
  const natts: number = typeinfo.natts;
  let i: number = 0;
  // Set or update my derived attribute info, if needed
  if (myState.attrinfo !== typeinfo || myState.nattrs !== natts) {
    printtup_prepare_info(myState, typeinfo, natts);
  }
  // Make sure the tuple is fully deconstructed
  slot_getallattrs(slot);
  // Switch into per-row context so we can recover memory below
  oldcontext = MemoryContextSwitchTo(myState.tmpcontext);
  // Prepare a DataRow message (note buffer is in per-query context)
  pq_beginmessage_reuse(buf, PqMsg_DataRow);
  pq_sendint16(buf, natts & 0xffff);
  // send the attributes of this tuple
  for (i = 0; i < natts; ++i) {
    const thisState: PrinttupAttrInfo = PrinttupAttrInfo.at(myState.myinfo, i);
    const attr: Datum = slot.tts_values[i];
    if (slot.tts_isnull[i]) {
      pq_sendint32(buf, 4294967295);
      continue;
    }
    // Here we catch undefined bytes in datums that are returned to the
    // client without hitting disk; see comments at the related check in
    // PageAddItem().  This test is most useful for uncompressed,
    // non-external datums, but we're quite likely to see such here when
    // testing new C functions.
    if (thisState.typisvarlena) {
    }
    if (thisState.format === 0) {
      // Text output
      switch (thisState.finfo.fn_oid) {
        case F_INT4OUT:
          pq_sendnumber(buf, attr | 0);
          break;
        case F_TEXTOUT:
        case F_VARCHAROUT:
        case F_BPCHAROUT: {
          const t = pg_detoast_datum_packed(attr);
          const text = VARDATA_ANY(t);
          pq_sendcountedtext(buf, text, upToNul(text, VARSIZE_ANY_EXHDR(t)));
          break;
        }
        default: {
          const outputstr = OutputFunctionCall(thisState.finfo, attr);
          pq_sendcountedtext(buf, outputstr, strlen(outputstr) | 0);
        }
      }
    } else {
      // Binary output
      let outputbytes: Ptr = null;
      outputbytes = SendFunctionCall(thisState.finfo, attr);
      pq_sendint32(buf, VARSIZE(outputbytes) - VARHDRSZ >>> 0);
      pq_sendbytes(buf, VARDATA(outputbytes), VARSIZE(outputbytes) - VARHDRSZ | 0);
    }
  }
  pq_endmessage_reuse(buf);
  // Return to caller's context, and flush row's temporary memory
  MemoryContextSwitchTo(oldcontext);
  MemoryContextReset(myState.tmpcontext);
  return true;
}

/** printtup_shutdown */
export function printtup_shutdown(self: DestReceiver): void {
  const myState: DR_printtup = self as any as DR_printtup;
  if (myState.myinfo) {
    pfree(myState.myinfo);
  }
  myState.myinfo = null;
  myState.attrinfo = null;
  if (myState.buf.data) {
    pfree(myState.buf.data);
  }
  myState.buf.data = null;
  if (myState.tmpcontext) {
    MemoryContextDelete(myState.tmpcontext);
  }
  myState.tmpcontext = null;
}

/** printtup_destroy */
export function printtup_destroy(self: DestReceiver): void {
  pfree(self);
}

/** printatt */
export function printatt(attributeId: number, attributeP: FormData_pg_attribute, value: Ptr): void {
  pg_printf("\t%2d: %s%s%s%s\t(typeid = %u, len = %d, typmod = %d, byval = %c)\n", attributeId, attributeP.attname.data, value !== null ? $(" = \"") : $(""), value !== null ? value : $(""), value !== null ? $("\"") : $(""), attributeP.atttypid, attributeP.attlen, attributeP.atttypmod, attributeP.attbyval ? 116 /* 't' */ : 102 /* 'f' */);
}

/** debugStartup - prepare to print tuples for an interactive backend */
export function debugStartup(self: DestReceiver, operation: number, typeinfo: TupleDescData): void {
  const natts: number = typeinfo.natts;
  let i: number = 0;
  // show the return type of the tuples
  for (i = 0; i < natts; ++i) {
    printatt(((i >>> 0) + 1) >>> 0, TupleDescAttr(typeinfo, i), null);
  }
  pg_printf("\t----\n");
}

/** debugtup - print one tuple for an interactive backend */
export function debugtup(slot: TupleTableSlot, self: DestReceiver): boolean {
  const typeinfo: TupleDescData = slot.tts_tupleDescriptor;
  const natts: number = typeinfo.natts;
  let i: number = 0;
  let attr: Datum = 0;
  let value: Ptr = null;
  const isnull = [false];
  const typoutput = [0];
  const typisvarlena = [false];
  for (i = 0; i < natts; ++i) {
    attr = slot_getattr(slot, i + 1, isnull);
    if (isnull[0]) {
      continue;
    }
    getTypeOutputInfo(TupleDescAttr(typeinfo, i).atttypid, typoutput, typisvarlena);
    value = OidOutputFunctionCall(typoutput[0], attr);
    printatt(((i >>> 0) + 1) >>> 0, TupleDescAttr(typeinfo, i), value);
  }
  pg_printf("\t----\n");
  return true;
}
