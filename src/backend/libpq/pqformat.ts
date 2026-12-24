// pqformat.c
//   Routines for formatting and parsing frontend/backend messages
//
// Outgoing messages are built up in a StringInfo buffer (which is expansible)
// and then sent in a single call to pq_putmessage.  This module provides data
// formatting/conversion routines that are needed to produce valid messages.
// Note in particular the distinction between "raw data" and "text"; raw data
// is message protocol characters and binary values that are not subject to
// character set conversion, while text is converted by character encoding
// rules.
//
// Incoming messages are similarly read into a StringInfo buffer, via
// pq_getmessage, and then parsed and converted from that using the routines
// in this module.
//
// These same routines support reading and writing of external binary formats
// (typsend/typreceive routines).  The conversion routines for individual
// data types are exactly the same, only initialization and completion
// are different.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/libpq/pqformat.c
import { PqCommMethods } from './pqcomm.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { pg_client_to_server, pg_server_to_client } from '../utils/mb/mbutils.ts';
import { appendBinaryStringInfo, appendBinaryStringInfoNT, appendStringInfoChar, initStringInfo, resetStringInfo } from '../../common/stringinfo.ts';
import { pq_sendint32, pq_sendint64 } from '../../include/libpq/pqformat.inline.ts';
import { pg_bswap16, pg_bswap32, pg_bswap64 } from '../../include/port/pg_bswap.inline.ts';
import { Arr, Mem, Ptr, View, allocator, asView, byteBox, copyAs, memOf, memcpy, offOf, reserve, reserved, samePtr, scalarBox, toInt8, typed } from '../../runtime/c.ts';
import { SET_VARSIZE } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import type { StringInfoData } from '../../include/lib/stringinfo.ts';

export class Anon_pqformat_c_254 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get f(): number { return this.$m.getF32(this.$o); }
  set f(v: number) { this.$m.setF32(this.$o, v); }
  get i(): number { return this.$m.getU32(this.$o); }
  set i(v: number) { this.$m.setU32(this.$o, v); }
  static of(p: any): Anon_pqformat_c_254 { return p === null || p.constructor === Anon_pqformat_c_254 ? p : p.$m !== undefined ? new Anon_pqformat_c_254(p.$m, p.$o) : asView(Anon_pqformat_c_254, p); }
  static at(p: Ptr, i: number): Anon_pqformat_c_254 { return new Anon_pqformat_c_254(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): Anon_pqformat_c_254 { return new Anon_pqformat_c_254(p.$m, p.$o + n); }
  static alloc(n: number = 4): Anon_pqformat_c_254 { const o = reserve(n); return new Anon_pqformat_c_254(reserved, o); }
  static palloc(n: number = 4): Anon_pqformat_c_254 { const o = allocator.take(allocator.current(), n); return new Anon_pqformat_c_254(reserved, o); }
  static $size = 4;
}

export class Anon_pqformat_c_278 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get f(): number { return this.$m.getF64(this.$o); }
  set f(v: number) { this.$m.setF64(this.$o, v); }
  get i(): bigint { return this.$m.getI64(this.$o); }
  set i(v: bigint) { this.$m.setI64(this.$o, v); }
  static of(p: any): Anon_pqformat_c_278 { return p === null || p.constructor === Anon_pqformat_c_278 ? p : p.$m !== undefined ? new Anon_pqformat_c_278(p.$m, p.$o) : asView(Anon_pqformat_c_278, p); }
  static at(p: Ptr, i: number): Anon_pqformat_c_278 { return new Anon_pqformat_c_278(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): Anon_pqformat_c_278 { return new Anon_pqformat_c_278(p.$m, p.$o + n); }
  static alloc(n: number = 8): Anon_pqformat_c_278 { const o = reserve(n); return new Anon_pqformat_c_278(reserved, o); }
  static palloc(n: number = 8): Anon_pqformat_c_278 { const o = allocator.take(allocator.current(), n); return new Anon_pqformat_c_278(reserved, o); }
  static $size = 8;
}

export class Anon_pqformat_c_470 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get f(): number { return this.$m.getF32(this.$o); }
  set f(v: number) { this.$m.setF32(this.$o, v); }
  get i(): number { return this.$m.getU32(this.$o); }
  set i(v: number) { this.$m.setU32(this.$o, v); }
  static of(p: any): Anon_pqformat_c_470 { return p === null || p.constructor === Anon_pqformat_c_470 ? p : p.$m !== undefined ? new Anon_pqformat_c_470(p.$m, p.$o) : asView(Anon_pqformat_c_470, p); }
  static at(p: Ptr, i: number): Anon_pqformat_c_470 { return new Anon_pqformat_c_470(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): Anon_pqformat_c_470 { return new Anon_pqformat_c_470(p.$m, p.$o + n); }
  static alloc(n: number = 4): Anon_pqformat_c_470 { const o = reserve(n); return new Anon_pqformat_c_470(reserved, o); }
  static palloc(n: number = 4): Anon_pqformat_c_470 { const o = allocator.take(allocator.current(), n); return new Anon_pqformat_c_470(reserved, o); }
  static $size = 4;
}

export class Anon_pqformat_c_489 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get f(): number { return this.$m.getF64(this.$o); }
  set f(v: number) { this.$m.setF64(this.$o, v); }
  get i(): bigint { return this.$m.getI64(this.$o); }
  set i(v: bigint) { this.$m.setI64(this.$o, v); }
  static of(p: any): Anon_pqformat_c_489 { return p === null || p.constructor === Anon_pqformat_c_489 ? p : p.$m !== undefined ? new Anon_pqformat_c_489(p.$m, p.$o) : asView(Anon_pqformat_c_489, p); }
  static at(p: Ptr, i: number): Anon_pqformat_c_489 { return new Anon_pqformat_c_489(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): Anon_pqformat_c_489 { return new Anon_pqformat_c_489(p.$m, p.$o + n); }
  static alloc(n: number = 8): Anon_pqformat_c_489 { const o = reserve(n); return new Anon_pqformat_c_489(reserved, o); }
  static palloc(n: number = 8): Anon_pqformat_c_489 { const o = allocator.take(allocator.current(), n); return new Anon_pqformat_c_489(reserved, o); }
  static $size = 8;
}

/** For error reports. */
const $c = 'pqformat.c';

// INTERFACE ROUTINES
// Message assembly and output:
//   pq_beginmessage - initialize StringInfo buffer
//   pq_sendbyte    - append a raw byte to a StringInfo buffer
//   pq_sendint    - append a binary integer to a StringInfo buffer
//   pq_sendint64  - append a binary 8-byte int to a StringInfo buffer
//   pq_sendfloat4  - append a float4 to a StringInfo buffer
//   pq_sendfloat8  - append a float8 to a StringInfo buffer
//   pq_sendbytes  - append raw data to a StringInfo buffer
//   pq_sendcountedtext - append a counted text string (with character set conversion)
//   pq_sendtext    - append a text string (with conversion)
//   pq_sendstring  - append a null-terminated text string (with conversion)
//   pq_send_ascii_string - append a null-terminated text string (without conversion)
//   pq_endmessage  - send the completed message to the frontend
// Note: it is also possible to append data to the StringInfo buffer using
// the regular StringInfo routines, but this is discouraged since required
// character set conversion may not occur.
//
// typsend support (construct a bytea value containing external binary data):
//   pq_begintypsend - initialize StringInfo buffer
//   pq_endtypsend  - return the completed string as a "bytea*"
//
// Special-case message output:
//   pq_puttextmessage - generate a character set-converted message in one step
//   pq_putemptymessage - convenience routine for message with empty body
//
// Message parsing after input:
//   pq_getmsgbyte  - get a raw byte from a message buffer
//   pq_getmsgint  - get a binary integer from a message buffer
//   pq_getmsgint64  - get a binary 8-byte int from a message buffer
//   pq_getmsgfloat4 - get a float4 from a message buffer
//   pq_getmsgfloat8 - get a float8 from a message buffer
//   pq_getmsgbytes  - get raw data from a message buffer
//   pq_copymsgbytes - copy raw data from a message buffer
//   pq_getmsgtext  - get a counted text string (with conversion)
//   pq_getmsgstring - get a null-terminated text string (with conversion)
//   pq_getmsgrawstring - get a null-terminated text string - NO conversion
//   pq_getmsgend  - verify message fully consumed

/** pq_beginmessage    - initialize for sending a message */
export function pq_beginmessage(buf: StringInfoData, msgtype: number): void {
  initStringInfo(buf);
  // We stash the message type into the buffer's cursor field, expecting
  // that the pq_sendXXX routines won't touch it.  We could alternatively
  // make it the first byte of the buffer contents, but this seems easier.
  buf.cursor = msgtype;
}

/**
 *   pq_beginmessage_reuse - initialize for sending a message, reuse buffer
 *
 * This requires the buffer to be allocated in a sufficiently long-lived
 * memory context.
 */
export function pq_beginmessage_reuse(buf: StringInfoData, msgtype: number): void {
  resetStringInfo(buf);
  // We stash the message type into the buffer's cursor field, expecting
  // that the pq_sendXXX routines won't touch it.  We could alternatively
  // make it the first byte of the buffer contents, but this seems easier.
  buf.cursor = msgtype;
}

/** pq_sendbytes  - append raw data to a StringInfo buffer */
export function pq_sendbytes(buf: StringInfoData, data: any, datalen: number): void {
  // use variant that maintains a trailing null-byte, out of caution
  appendBinaryStringInfo(buf, data, datalen);
}

/**
 *   pq_sendcountedtext - append a counted text string (with character set conversion)
 *
 * The data sent to the frontend by this routine is a 4-byte count field
 * followed by the string.  The count does not include itself, as required by
 * protocol version 3.0.  The passed text string need not be null-terminated,
 * and the data sent to the frontend isn't either.
 */
export function pq_sendcountedtext(buf: StringInfoData, str: Ptr, slen: number): void {
  let p: Ptr = null;
  p = pg_server_to_client(str, slen);
  if (!samePtr(p, str)) {
    // actual conversion has been done?
    slen = strlen(p) | 0;
    pq_sendint32(buf, slen >>> 0);
    appendBinaryStringInfoNT(buf, p, slen);
    pfree(p);
  } else {
    pq_sendint32(buf, slen >>> 0);
    appendBinaryStringInfoNT(buf, str, slen);
  }
}

/**
 *   pq_sendtext    - append a text string (with conversion)
 *
 * The passed text string need not be null-terminated, and the data sent
 * to the frontend isn't either.  Note that this is not actually useful
 * for direct frontend transmissions, since there'd be no way for the
 * frontend to determine the string length.  But it is useful for binary
 * format conversions.
 */
export function pq_sendtext(buf: StringInfoData, str: Ptr, slen: number): void {
  let p: Ptr = null;
  p = pg_server_to_client(str, slen);
  if (!samePtr(p, str)) {
    // actual conversion has been done?
    slen = strlen(p) | 0;
    appendBinaryStringInfo(buf, p, slen);
    pfree(p);
  } else {
    appendBinaryStringInfo(buf, str, slen);
  }
}

/**
 *   pq_sendstring  - append a null-terminated text string (with conversion)
 *
 * NB: passed text string must be null-terminated, and so is the data
 * sent to the frontend.
 */
export function pq_sendstring(buf: StringInfoData, str: Ptr): void {
  let slen: number = strlen(str) | 0;
  let p: Ptr = null;
  p = pg_server_to_client(str, slen);
  if (!samePtr(p, str)) {
    // actual conversion has been done?
    slen = strlen(p) | 0;
    appendBinaryStringInfoNT(buf, p, slen + 1);
    pfree(p);
  } else {
    appendBinaryStringInfoNT(buf, str, slen + 1);
  }
}

/**
 *   pq_send_ascii_string  - append a null-terminated text string (without conversion)
 *
 * This function intentionally bypasses encoding conversion, instead just
 * silently replacing any non-7-bit-ASCII characters with question marks.
 * It is used only when we are having trouble sending an error message to
 * the client with normal localization and encoding conversion.  The caller
 * should already have taken measures to ensure the string is just ASCII;
 * the extra work here is just to make certain we don't send a badly encoded
 * string to the client (which might or might not be robust about that).
 *
 * NB: passed text string must be null-terminated, and so is the data
 * sent to the frontend.
 */
export function pq_send_ascii_string(buf: StringInfoData, str_in: Ptr): void {
  let str$ = memOf(str_in), str = offOf(str_in);
  while (str$.i8[str]) {
    let ch: number = str$.i8[str++];
    if (ch & 0xff & 0x80) {
      ch = 63 /* '?' */;
    }
    buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, ch) : (buf.data.$put(buf.len, ch), buf.data.$put(++buf.len, 0 /* \x0 */));
  }
  appendStringInfoChar(buf, 0 /* \x0 */);
}

/**
 *   pq_sendfloat4  - append a float4 to a StringInfo buffer
 *
 * The point of this routine is to localize knowledge of the external binary
 * representation of float4, which is a component of several datatypes.
 *
 * We currently assume that float4 should be byte-swapped in the same way
 * as int4.  This rule is not perfect but it gives us portability across
 * most IEEE-float-using architectures.
 */
export function pq_sendfloat4(buf: StringInfoData, f: number): void {
  const swap = Anon_pqformat_c_254.alloc();
  swap.f = f;
  pq_sendint32(buf, swap.i);
}

/**
 *   pq_sendfloat8  - append a float8 to a StringInfo buffer
 *
 * The point of this routine is to localize knowledge of the external binary
 * representation of float8, which is a component of several datatypes.
 *
 * We currently assume that float8 should be byte-swapped in the same way
 * as int8.  This rule is not perfect but it gives us portability across
 * most IEEE-float-using architectures.
 */
export function pq_sendfloat8(buf: StringInfoData, f: number): void {
  const swap = Anon_pqformat_c_278.alloc();
  swap.f = f;
  pq_sendint64(buf, BigInt.asUintN(64, swap.i));
}

/**
 *   pq_endmessage  - send the completed message to the frontend
 *
 * The data buffer is pfree()d, but if the StringInfo was allocated with
 * makeStringInfo then the caller must still pfree it.
 */
export function pq_endmessage(buf: StringInfoData): void {
  // msgtype was saved in cursor field
  PqCommMethods.putmessage(toInt8(buf.cursor), buf.data, buf.len);
  // no need to complain about any failure, since pqcomm.c already did
  pfree(buf.data);
  buf.data = null;
}

/**
 *   pq_endmessage_reuse  - send the completed message to the frontend
 *
 * The data buffer is *not* freed, allowing to reuse the buffer with
 * pq_beginmessage_reuse.
 */
export function pq_endmessage_reuse(buf: StringInfoData): void {
  // msgtype was saved in cursor field
  PqCommMethods.putmessage(toInt8(buf.cursor), buf.data, buf.len);
}

/** pq_begintypsend    - initialize for constructing a bytea result */
export function pq_begintypsend(buf: StringInfoData): void {
  initStringInfo(buf);
  // Reserve four bytes for the bytea length word
  buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, 0 /* \x0 */) : (buf.data.$put(buf.len, 0 /* \x0 */), buf.data.$put(++buf.len, 0 /* \x0 */));
  buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, 0 /* \x0 */) : (buf.data.$put(buf.len, 0 /* \x0 */), buf.data.$put(++buf.len, 0 /* \x0 */));
  buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, 0 /* \x0 */) : (buf.data.$put(buf.len, 0 /* \x0 */), buf.data.$put(++buf.len, 0 /* \x0 */));
  buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, 0 /* \x0 */) : (buf.data.$put(buf.len, 0 /* \x0 */), buf.data.$put(++buf.len, 0 /* \x0 */));
}

/**
 *   pq_endtypsend  - finish constructing a bytea result
 *
 * The data buffer is returned as the palloc'd bytea value.  (We expect
 * that it will be suitably aligned for this because it has been palloc'd.)
 * We assume the StringInfoData is just a local variable in the caller and
 * need not be pfree'd.
 */
export function pq_endtypsend(buf: StringInfoData): Ptr {
  const result: Ptr = buf.data;
  // Insert correct length into bytea length word
  SET_VARSIZE(result, buf.len);
  return result;
}

/**
 *   pq_puttextmessage - generate a character set-converted message in one step
 *
 *   This is the same as the pqcomm.c routine pq_putmessage, except that
 *   the message body is a null-terminated string to which encoding
 *   conversion applies.
 */
export function pq_puttextmessage(msgtype: number, str: Ptr): void {
  const slen: number = strlen(str) | 0;
  let p: Ptr = null;
  p = pg_server_to_client(str, slen);
  if (!samePtr(p, str)) {
    // actual conversion has been done?
    PqCommMethods.putmessage(msgtype, p, strlen(p) + 1);
    pfree(p);
    return;
  }
  PqCommMethods.putmessage(msgtype, str, slen + 1);
}

/** pq_putemptymessage - convenience routine for message with empty body */
export function pq_putemptymessage(msgtype: number): void {
  PqCommMethods.putmessage(msgtype, null, 0);
}

/** pq_getmsgbyte  - get a raw byte from a message buffer */
export function pq_getmsgbyte(msg: StringInfoData): number {
  if (msg.cursor >= msg.len) {
    throw ereport(21, $c, 401, 'pq_getmsgbyte')(errcode(16908800), errmsg("no data left in message"));
  }
  return msg.data.$i8(msg.cursor++) & 0xff;
}

/**
 *   pq_getmsgint  - get a binary integer from a message buffer
 *
 *   Values are treated as unsigned.
 */
export function pq_getmsgint(msg: StringInfoData, b: number): number {
  if (msg.len - msg.cursor >= b) {
    const m = msg.data.$m, at = msg.data.$o + msg.cursor;
    if (b === 4) {
      msg.cursor += 4;
      return m.dv.getUint32(at);
    }
    if (b === 2) {
      msg.cursor += 2;
      return m.dv.getUint16(at);
    }
  }
  let result: number = 0;
  const n8 = byteBox(0);
  const n16 = scalarBox("u16", 0);
  const n32 = scalarBox("u32", 0);
  switch (b) {
    case 1:
      pq_copymsgbytes(msg, n8, 1);
      result = n8.$m.u8[n8.$o];
      break;
    case 2:
      pq_copymsgbytes(msg, typed(n16, "u16"), 2);
      result = pg_bswap16(n16[0]);
      break;
    case 4:
      pq_copymsgbytes(msg, typed(n32, "u32"), 4);
      result = pg_bswap32(n32[0]);
      break;
    default:
      throw elog(21, $c, 436, 'pq_getmsgint')("unsupported integer size %d", b);
      result = 0; // keep compiler quiet
      break;
  }
  return result;
}

/**
 *   pq_getmsgint64  - get a binary 8-byte int from a message buffer
 *
 * It is tempting to merge this with pq_getmsgint, but we'd have to make the
 * result int64 for all data widths --- that could be a big performance
 * hit on machines where int64 isn't efficient.
 */
export function pq_getmsgint64(msg: StringInfoData): bigint {
  const n64 = scalarBox("u64", 0n);
  pq_copymsgbytes(msg, typed(n64, "u64"), 8);
  return BigInt.asIntN(64, pg_bswap64(n64[0]));
}

/**
 *   pq_getmsgfloat4 - get a float4 from a message buffer
 *
 * See notes for pq_sendfloat4.
 */
export function pq_getmsgfloat4(msg: StringInfoData): number {
  const swap = Anon_pqformat_c_470.alloc();
  swap.i = pq_getmsgint(msg, 4);
  return swap.f;
}

/**
 *   pq_getmsgfloat8 - get a float8 from a message buffer
 *
 * See notes for pq_sendfloat8.
 */
export function pq_getmsgfloat8(msg: StringInfoData): number {
  const swap = Anon_pqformat_c_489.alloc();
  swap.i = pq_getmsgint64(msg);
  return swap.f;
}

/**
 *   pq_getmsgbytes  - get raw data from a message buffer
 *
 *   Returns a pointer directly into the message buffer; note this
 *   may not have any particular alignment.
 */
export function pq_getmsgbytes(msg: StringInfoData, datalen: number): Ptr {
  let result: Ptr = null;
  if (datalen < 0 || datalen > msg.len - msg.cursor) {
    throw ereport(21, $c, 512, 'pq_getmsgbytes')(errcode(16908800), errmsg("insufficient data left in message"));
  }
  result = msg.data.$add(msg.cursor);
  msg.cursor += datalen;
  return result;
}

/**
 *   pq_copymsgbytes - copy raw data from a message buffer
 *
 *   Same as above, except data is copied to caller's buffer.
 */
export function pq_copymsgbytes(msg: StringInfoData, buf: any, datalen: number): void {
  if (datalen < 0 || datalen > msg.len - msg.cursor) {
    throw ereport(21, $c, 530, 'pq_copymsgbytes')(errcode(16908800), errmsg("insufficient data left in message"));
  }
  copyAs(buf, "any", msg.data.$add(msg.cursor), "mem", datalen);
  msg.cursor += datalen;
}

/**
 *   pq_getmsgtext  - get a counted text string (with conversion)
 *
 *   Always returns a pointer to a freshly palloc'd result.
 *   The result has a trailing null, *and* we return its strlen in *nbytes.
 */
export function pq_getmsgtext(msg: StringInfoData, rawbytes: number, nbytes: Arr<number>): Ptr {
  let str: Ptr = null;
  let p: Ptr = null;
  if (rawbytes < 0 || rawbytes > msg.len - msg.cursor) {
    throw ereport(21, $c, 551, 'pq_getmsgtext')(errcode(16908800), errmsg("insufficient data left in message"));
  }
  str = msg.data.$add(msg.cursor);
  msg.cursor += rawbytes;
  p = pg_client_to_server(str, rawbytes);
  if (!samePtr(p, str)) {
    // actual conversion has been done?
    nbytes[0] = strlen(p) | 0;
  } else {
    p = palloc(rawbytes + 1);
    memcpy(p, str, rawbytes);
    p.$m.i8[p.$o + rawbytes] = 0 /* \x0 */;
    nbytes[0] = rawbytes;
  }
  return p;
}

/**
 *   pq_getmsgstring - get a null-terminated text string (with conversion)
 *
 *   May return a pointer directly into the message buffer, or a pointer
 *   to a palloc'd conversion result.
 */
export function pq_getmsgstring(msg: StringInfoData): Ptr {
  let str: Ptr = null;
  let slen: number = 0;
  str = msg.data.$add(msg.cursor);
  // It's safe to use strlen() here because a StringInfo is guaranteed to
  // have a trailing null byte.  But check we found a null inside the
  // message.
  slen = strlen(str) | 0;
  if (msg.cursor + slen >= msg.len) {
    throw ereport(21, $c, 592, 'pq_getmsgstring')(errcode(16908800), errmsg("invalid string in message"));
  }
  msg.cursor += slen + 1;
  return pg_client_to_server(str, slen);
}

/**
 *   pq_getmsgrawstring - get a null-terminated text string - NO conversion
 *
 *   Returns a pointer directly into the message buffer.
 */
export function pq_getmsgrawstring(msg: StringInfoData): Ptr {
  let str: Ptr = null;
  let slen: number = 0;
  str = msg.data.$add(msg.cursor);
  // It's safe to use strlen() here because a StringInfo is guaranteed to
  // have a trailing null byte.  But check we found a null inside the
  // message.
  slen = strlen(str) | 0;
  if (msg.cursor + slen >= msg.len) {
    throw ereport(21, $c, 621, 'pq_getmsgrawstring')(errcode(16908800), errmsg("invalid string in message"));
  }
  msg.cursor += slen + 1;
  return str;
}

/** pq_getmsgend  - verify message fully consumed */
export function pq_getmsgend(msg: StringInfoData): void {
  if (msg.cursor !== msg.len) {
    throw ereport(21, $c, 637, 'pq_getmsgend')(errcode(16908800), errmsg("invalid message format"));
  }
}
