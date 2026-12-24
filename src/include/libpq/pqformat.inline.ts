import { pg_server_to_client } from '../../backend/utils/mb/mbutils.ts';
import { enlargeStringInfo } from '../../common/stringinfo.ts';
import { pg_bswap16, pg_bswap32, pg_bswap64 } from '../port/pg_bswap.inline.ts';
import { Ptr, byteBox, memcpy, poke, samePtr, scalarBox } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import type { StringInfoData } from '../lib/stringinfo.ts';

/**
 * Append a [u]int8 to a StringInfo buffer, which already has enough space
 * preallocated.
 *
 * The use of pg_restrict allows the compiler to optimize the code based on
 * the assumption that buf, buf->len, buf->data and *buf->data don't
 * overlap. Without the annotation buf->len etc cannot be kept in a register
 * over subsequent pq_writeintN calls.
 *
 * The use of StringInfoData * rather than StringInfo is due to MSVC being
 * overly picky and demanding a * before a restrict.
 */
export function pq_writeint8(buf: StringInfoData, i: number): void {
  const d = buf.data, o = d.$o + buf.len;
  d.$m.dv.setInt8(o, i);
  buf.len += 1;
}

/**
 * Append a [u]int16 to a StringInfo buffer, which already has enough space
 * preallocated.
 */
export function pq_writeint16(buf: StringInfoData, i: number): void {
  const d = buf.data, o = d.$o + buf.len;
  d.$m.dv.setInt16(o, i);
  buf.len += 2;
}

/**
 * Append a [u]int32 to a StringInfo buffer, which already has enough space
 * preallocated.
 */
export function pq_writeint32(buf: StringInfoData, i: number): void {
  const d = buf.data, o = d.$o + buf.len;
  d.$m.dv.setInt32(o, i);
  buf.len += 4;
}

/**
 * Append a [u]int64 to a StringInfo buffer, which already has enough space
 * preallocated.
 */
export function pq_writeint64(buf: StringInfoData, i: bigint): void {
  const d = buf.data, o = d.$o + buf.len;
  d.$m.dv.setBigInt64(o, i);
  buf.len += 8;
}

/**
 * Append a null-terminated text string (with conversion) to a buffer with
 * preallocated space.
 *
 * NB: The pre-allocated space needs to be sufficient for the string after
 * converting to client encoding.
 *
 * NB: passed text string must be null-terminated, and so is the data
 * sent to the frontend.
 */
export function pq_writestring(buf: StringInfoData, str: Ptr): void {
  let slen: number = strlen(str) | 0;
  let p: Ptr = null;
  p = pg_server_to_client(str, slen);
  if (!samePtr(p, str)) {
    slen = strlen(p) | 0;
  }
  memcpy(buf.data.$add(buf.len), p, slen + 1);
  buf.len += slen + 1;
  if (!samePtr(p, str)) {
    pfree(p);
  }
}

/** append a binary [u]int8 to a StringInfo buffer */
export function pq_sendint8(buf: StringInfoData, i: number): void {
  enlargeStringInfo(buf, 1);
  pq_writeint8(buf, i);
}

/** append a binary [u]int16 to a StringInfo buffer */
export function pq_sendint16(buf: StringInfoData, i: number): void {
  enlargeStringInfo(buf, 2);
  pq_writeint16(buf, i);
}

/** append a binary [u]int32 to a StringInfo buffer */
export function pq_sendint32(buf: StringInfoData, i: number): void {
  enlargeStringInfo(buf, 4);
  pq_writeint32(buf, i);
}

/** append a binary [u]int64 to a StringInfo buffer */
export function pq_sendint64(buf: StringInfoData, i: bigint): void {
  enlargeStringInfo(buf, 8);
  pq_writeint64(buf, i);
}

/** append a binary byte to a StringInfo buffer */
export function pq_sendbyte(buf: StringInfoData, byt: number): void {
  pq_sendint8(buf, byt);
}

/**
 * Append a binary integer to a StringInfo buffer
 *
 * This function is deprecated; prefer use of the functions above.
 */
export function pq_sendint(buf: StringInfoData, i: number, b: number): void {
  switch (b) {
    case 1:
      pq_sendint8(buf, i & 0xff);
      break;
    case 2:
      pq_sendint16(buf, i & 0xffff);
      break;
    case 4:
      pq_sendint32(buf, i);
      break;
    default:
      throw elog(21, 'pqformat.h', 185, 'pq_sendint')("unsupported integer size %d", b);
      break;
  }
}
