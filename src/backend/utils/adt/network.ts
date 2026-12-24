// PostgreSQL type definitions for the INET and CIDR types.
//
// src/backend/utils/adt/network.c
//
// Jon Postel RIP 16 Oct 1998
import { addHyperLogLog, estimateHyperLogLog, initHyperLogLog } from '../../lib/hyperloglog.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgbyte } from '../../libpq/pqformat.ts';
import { lappend, list_make1_impl } from '../../nodes/list.ts';
import { makeConst, make_opclause } from '../../nodes/makefuncs.ts';
import { pg_inet_cidr_ntop } from './inet_cidr_ntop.ts';
import { pg_inet_net_pton } from './inet_net_pton.ts';
import { int4in } from './int.ts';
import { cstring_to_text } from './varlena.ts';
import { get_opfamily_member_for_cmptype } from '../cache/lsyscache.ts';
import { errcode, errdetail, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall2Coll } from '../fmgr/fmgr.ts';
import { MyProcPort } from '../init/globals.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { ssup_datum_unsigned_cmp, trace_sort } from '../sort/tuplesort.ts';
import { pg_getnameinfo_all } from '../../../common/ip.ts';
import { COMPARE_GE, COMPARE_GT, COMPARE_LE } from '../../../include/access/cmptype.ts';
import { BOOLOID, CIDROID, INETOID, MACADDR8OID, MACADDROID } from '../../../include/catalog/pg_type_d.ts';
import { hash_any, hash_any_extended, hash_uint32 } from '../../../include/common/hashfn.inline.ts';
import { hyperLogLogState } from '../../../include/lib/hyperloglog.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendbyte } from '../../../include/libpq/pqformat.inline.ts';
import { is_funcclause, is_opclause } from '../../../include/nodes/nodeFuncs.inline.ts';
import { T_Const, T_List, T_SupportRequestIndexCondition } from '../../../include/nodes/nodes.ts';
import { list_make_ptr_cell, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { BITS_PER_BYTE } from '../../../include/pg_config_manual.ts';
import { pg_bswap32, pg_bswap64 } from '../../../include/port/pg_bswap.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AF_INET, AF_INET6, NI_NUMERICHOST, NI_NUMERICSERV } from '../../../include/system.ts';
import { F_NETWORK_SUB, F_NETWORK_SUBEQ, F_NETWORK_SUP, F_NETWORK_SUPEQ } from '../../../include/utils/fmgroids.ts';
import { PGSQL_AF_INET, PGSQL_AF_INET6, inet, inet_struct } from '../../../include/utils/inet.ts';
import { DatumGetInetPP, DatumGetMacaddr8P, DatumGetMacaddrP, InetPGetDatum } from '../../../include/utils/inet.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { pg_inet_net_ntop } from '../../../port/inet_net_ntop.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, copyAs, elemAt, memcmp, memcpy, newBytes, peek, scalarBox, toInt8 } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetCString, DatumGetInt32, DatumGetInt64, DatumGetPointer, DatumGetUInt32, DatumGetUInt64, Int32GetDatum, Int64GetDatum, SET_VARSIZE, UInt64GetDatum, VARDATA_ANY, VARSIZE_ANY, keyHash, networkShortKey } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { strchr, strlen } from '../../../runtime/libc.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Port } from '../../../include/libpq/libpq-be.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { Const, Expr, FuncExpr, OpExpr } from '../../../include/nodes/primnodes.ts';
import type { SupportRequestIndexCondition } from '../../../include/nodes/supportnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { macaddr, macaddr8 } from '../../../include/utils/inet.ts';
import type { SortSupportData } from '../../../include/utils/sortsupport.ts';

export const ABBREV_BITS_INET4_NETMASK_SIZE = 6;
export const ABBREV_BITS_INET4_SUBNET = 25;

/** sortsupport for inet/cidr */
export class network_sortsupport_state extends Struct {
  /** number of non-null values seen */
  input_count: bigint = 0n;
  /** true if estimating cardinality */
  estimating: boolean = false;
  /** cardinality estimator */
  abbr_card: hyperLogLogState = new hyperLogLogState();
  $copy(s: any): void { this.input_count = s.input_count; this.estimating = s.estimating; this.abbr_card.$set(s.abbr_card); }
  $clear(): void { this.input_count = 0n; this.estimating = false; this.abbr_card.$zero(); }
  static at(p: network_sortsupport_state, i: number): network_sortsupport_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["input_count", 0, "i64", 0], ["estimating", 8, "bool", 0], ["abbr_card", 16, "obj", 0, () => hyperLogLogState]];
}

/** For error reports. */
const $c = 'network.c';

// An IPv4 netmask size is a value in the range of 0 - 32, which is
// represented with 6 bits in inet/cidr abbreviated keys where possible.
//
// An IPv4 inet/cidr abbreviated key can use up to 25 bits for subnet
// component.

// sortsupport for inet/cidr

// number of non-null values seen

// true if estimating cardinality

// cardinality estimator

/** Common INET/CIDR input routine */
export function network_in(src: Ptr, is_cidr: boolean, escontext: Node): inet {
  let bits: number = 0;
  let dst: inet = null;
  dst = inet.palloc();
  // First, check to see if this is an IPv6 or IPv4 address.  IPv6 addresses
  // will have a : somewhere in them (several, in fact) so if there is one
  // present, assume it's V6, otherwise assume it's V4.
  if (strchr(src, 58 /* ':' */) !== null) {
    inet_struct.of(VARDATA_ANY(dst)).family = PGSQL_AF_INET6;
  } else {
    inet_struct.of(VARDATA_ANY(dst)).family = PGSQL_AF_INET;
  }
  bits = pg_inet_net_pton(inet_struct.of(VARDATA_ANY(dst)).family, src, inet_struct.of(VARDATA_ANY(dst)).ipaddr, is_cidr ? inet_struct.of(VARDATA_ANY(dst)).family === 2 ? 4 : 16 : -1);
  if (bits < 0 || bits > (inet_struct.of(VARDATA_ANY(dst)).family === 2 ? 32 : 128)) {
    errsave(escontext, $c, 94, 'network_in')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", is_cidr ? $("cidr") : $("inet"), src));
    return null;
  }
  // translator: first %s is inet or cidr
  // Error check: CIDR values must not have any bits set beyond the masklen.
  if (is_cidr) {
    if (!addressOK(inet_struct.of(VARDATA_ANY(dst)).ipaddr, bits, inet_struct.of(VARDATA_ANY(dst)).family)) {
      errsave(escontext, $c, 106, 'network_in')?.(errcode(33685634), errmsg("invalid cidr value: \"%s\"", src), errdetail("Value has bits set to right of mask."));
      return null;
    }
  }
  inet_struct.of(VARDATA_ANY(dst)).bits = bits & 0xff;
  SET_VARSIZE(dst, 6 + (inet_struct.of(VARDATA_ANY(dst)).family === 2 ? 4 : 16));
  return dst;
}

export function inet_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: Ptr = DatumGetCString(fcinfo.args[0].value);
  return InetPGetDatum(network_in(src, false, fcinfo.context));
}

export function cidr_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: Ptr = DatumGetCString(fcinfo.args[0].value);
  return InetPGetDatum(network_in(src, true, fcinfo.context));
}

/** Common INET/CIDR output routine */
export function network_out(src: inet, is_cidr: boolean): Ptr {
  let dst: Ptr = null;
  let len: number = 0;
  const tmp = newBytes(50);
  dst = pg_inet_net_ntop(inet_struct.of(VARDATA_ANY(src)).family, inet_struct.of(VARDATA_ANY(src)).ipaddr, inet_struct.of(VARDATA_ANY(src)).bits, tmp, 50);
  if (dst === null) {
    throw ereport(21, $c, 148, 'network_out')(errcode(50462850), errmsg("could not format inet value: %m"));
  }
  // For CIDR, add /n if not present
  if (is_cidr && strchr(tmp, 47 /* \x2f */) === null) {
    len = strlen(tmp) | 0;
    pg_snprintf(tmp.$add(len), 50 - len, "/%u", inet_struct.of(VARDATA_ANY(src)).bits);
  }
  return pstrdup(tmp);
}

export function inet_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: inet = DatumGetInetPP(fcinfo.args[0].value);
  return CStringGetDatum(network_out(src, false));
}

export function cidr_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: inet = DatumGetInetPP(fcinfo.args[0].value);
  return CStringGetDatum(network_out(src, true));
}

/**
 *   network_recv    - converts external binary format to inet
 *
 * The external representation is (one byte apiece for)
 * family, bits, is_cidr, address length, address in network byte order.
 *
 * Presence of is_cidr is largely for historical reasons, though it might
 * allow some code-sharing on the client side.  We send it correctly on
 * output, but ignore the value on input.
 */
export function network_recv(buf: StringInfoData, is_cidr: boolean): inet {
  let addr: inet = null;
  let addrptr: Ptr = null;
  let bits: number = 0;
  let nb: number = 0;
  let i: number = 0;
  // make sure any unused bits in a CIDR value are zeroed
  addr = inet.palloc();
  inet_struct.of(VARDATA_ANY(addr)).family = pq_getmsgbyte(buf) & 0xff;
  if (inet_struct.of(VARDATA_ANY(addr)).family !== PGSQL_AF_INET && inet_struct.of(VARDATA_ANY(addr)).family !== PGSQL_AF_INET6) {
    throw ereport(21, $c, 204, 'network_recv')(errcode(50462850), errmsg("invalid address family in external \"%s\" value", is_cidr ? $("cidr") : $("inet")));
  }
  // translator: %s is inet or cidr
  bits = pq_getmsgbyte(buf);
  if (bits < 0 || bits > (inet_struct.of(VARDATA_ANY(addr)).family === 2 ? 32 : 128)) {
    throw ereport(21, $c, 211, 'network_recv')(errcode(50462850), errmsg("invalid bits in external \"%s\" value", is_cidr ? $("cidr") : $("inet")));
  }
  // translator: %s is inet or cidr
  inet_struct.of(VARDATA_ANY(addr)).bits = bits & 0xff;
  i = pq_getmsgbyte(buf); // ignore is_cidr
  nb = pq_getmsgbyte(buf);
  if (nb !== (inet_struct.of(VARDATA_ANY(addr)).family === 2 ? 4 : 16)) {
    throw ereport(21, $c, 220, 'network_recv')(errcode(50462850), errmsg("invalid length in external \"%s\" value", is_cidr ? $("cidr") : $("inet")));
  }
  // translator: %s is inet or cidr
  addrptr = inet_struct.of(VARDATA_ANY(addr)).ipaddr;
  for (i = 0; i < nb; i++) {
    addrptr.$m.i8[addrptr.$o + i] = toInt8(pq_getmsgbyte(buf));
  }
  // Error check: CIDR values must not have any bits set beyond the masklen.
  if (is_cidr) {
    if (!addressOK(inet_struct.of(VARDATA_ANY(addr)).ipaddr, bits, inet_struct.of(VARDATA_ANY(addr)).family)) {
      throw ereport(21, $c, 236, 'network_recv')(errcode(50462850), errmsg("invalid external \"cidr\" value"), errdetail("Value has bits set to right of mask."));
    }
  }
  SET_VARSIZE(addr, 6 + (inet_struct.of(VARDATA_ANY(addr)).family === 2 ? 4 : 16));
  return addr;
}

export function inet_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  return InetPGetDatum(network_recv(buf, false));
}

export function cidr_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  return InetPGetDatum(network_recv(buf, true));
}

/** network_send    - converts inet to binary format */
export function network_send(addr: inet, is_cidr: boolean): Ptr {
  let addrptr: Ptr = null;
  let nb: number = 0;
  let i: number = 0;
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendbyte(buf, inet_struct.of(VARDATA_ANY(addr)).family);
  pq_sendbyte(buf, inet_struct.of(VARDATA_ANY(addr)).bits);
  pq_sendbyte(buf, +is_cidr);
  nb = inet_struct.of(VARDATA_ANY(addr)).family === 2 ? 4 : 16;
  pq_sendbyte(buf, nb & 0xff);
  addrptr = inet_struct.of(VARDATA_ANY(addr)).ipaddr;
  for (i = 0; i < nb; i++) {
    pq_sendbyte(buf, addrptr.$m.i8[addrptr.$o + i] & 0xff);
  }
  return pq_endtypsend(buf);
}

export function inet_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr: inet = DatumGetInetPP(fcinfo.args[0].value);
  return network_send(addr, false) ?? 0;
}

export function cidr_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr: inet = DatumGetInetPP(fcinfo.args[0].value);
  return network_send(addr, true) ?? 0;
}

export function inet_to_cidr(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: inet = DatumGetInetPP(fcinfo.args[0].value);
  let bits: number = 0;
  bits = inet_struct.of(VARDATA_ANY(src)).bits;
  // safety check
  if (bits < 0 || bits > (inet_struct.of(VARDATA_ANY(src)).family === 2 ? 32 : 128)) {
    throw elog(21, $c, 314, 'inet_to_cidr')("invalid inet bit length: %d", bits);
  }
  return InetPGetDatum(cidr_set_masklen_internal(src, bits));
}

export function inet_set_masklen(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: inet = DatumGetInetPP(fcinfo.args[0].value);
  let bits: number = DatumGetInt32(fcinfo.args[1].value);
  let dst: inet = null;
  if (bits === -1) {
    bits = inet_struct.of(VARDATA_ANY(src)).family === 2 ? 32 : 128;
  }
  if (bits < 0 || bits > (inet_struct.of(VARDATA_ANY(src)).family === 2 ? 32 : 128)) {
    throw ereport(21, $c, 330, 'inet_set_masklen')(errcode(50856066), errmsg("invalid mask length: %d", bits));
  }
  // clone the original data
  dst = inet.palloc(VARSIZE_ANY(src));
  memcpy(dst, src, VARSIZE_ANY(src));
  inet_struct.of(VARDATA_ANY(dst)).bits = bits & 0xff;
  return InetPGetDatum(dst);
}

export function cidr_set_masklen(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: inet = DatumGetInetPP(fcinfo.args[0].value);
  let bits: number = DatumGetInt32(fcinfo.args[1].value);
  if (bits === -1) {
    bits = inet_struct.of(VARDATA_ANY(src)).family === 2 ? 32 : 128;
  }
  if (bits < 0 || bits > (inet_struct.of(VARDATA_ANY(src)).family === 2 ? 32 : 128)) {
    throw ereport(21, $c, 353, 'cidr_set_masklen')(errcode(50856066), errmsg("invalid mask length: %d", bits));
  }
  return InetPGetDatum(cidr_set_masklen_internal(src, bits));
}

/** Copy src and set mask length to 'bits' (which must be valid for the family) */
export function cidr_set_masklen_internal(src: inet, bits: number): inet {
  const dst: inet = inet.palloc();
  inet_struct.of(VARDATA_ANY(dst)).family = inet_struct.of(VARDATA_ANY(src)).family;
  inet_struct.of(VARDATA_ANY(dst)).bits = bits & 0xff;
  if (bits > 0) {
    // Clone appropriate bytes of the address, leaving the rest 0
    memcpy(inet_struct.of(VARDATA_ANY(dst)).ipaddr, inet_struct.of(VARDATA_ANY(src)).ipaddr, Math.trunc((bits + 7) / 8));
    // Clear any unwanted bits in the last partial byte
    if (bits % 8) {
      inet_struct.of(VARDATA_ANY(dst)).ipaddr$put(Math.trunc(bits / 8), (inet_struct.of(VARDATA_ANY(dst)).ipaddr$at(Math.trunc(bits / 8)) & ~(0xff >> bits % 8)) & 0xff);
    }
  }
  // Set varlena header correctly
  SET_VARSIZE(dst, 6 + (inet_struct.of(VARDATA_ANY(dst)).family === 2 ? 4 : 16));
  return dst;
}

/**
 * Basic comparison function for sorting and inet/cidr comparisons.
 *
 * Comparison is first on the common bits of the network part, then on
 * the length of the network part, and then on the whole unmasked address.
 * The effect is that the network part is the major sort key, and for
 * equal network parts we sort on the host part.  Note this is only sane
 * for CIDR if address bits to the right of the mask are guaranteed zero;
 * otherwise logically-equal CIDRs might compare different.
 */
export function network_cmp_internal(a1: inet, a2: inet): number {
  if (inet_struct.of(VARDATA_ANY(a1)).family === inet_struct.of(VARDATA_ANY(a2)).family) {
    let order: number = 0;
    order = bitncmp(inet_struct.of(VARDATA_ANY(a1)).ipaddr, inet_struct.of(VARDATA_ANY(a2)).ipaddr, inet_struct.of(VARDATA_ANY(a1)).bits < inet_struct.of(VARDATA_ANY(a2)).bits ? inet_struct.of(VARDATA_ANY(a1)).bits : inet_struct.of(VARDATA_ANY(a2)).bits);
    if (order !== 0) {
      return order;
    }
    order = inet_struct.of(VARDATA_ANY(a1)).bits - inet_struct.of(VARDATA_ANY(a2)).bits;
    if (order !== 0) {
      return order;
    }
    return bitncmp(inet_struct.of(VARDATA_ANY(a1)).ipaddr, inet_struct.of(VARDATA_ANY(a2)).ipaddr, inet_struct.of(VARDATA_ANY(a1)).family === 2 ? 32 : 128);
  }
  return inet_struct.of(VARDATA_ANY(a1)).family - inet_struct.of(VARDATA_ANY(a2)).family;
}

export function network_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: inet = DatumGetInetPP(fcinfo.args[0].value);
  const a2: inet = DatumGetInetPP(fcinfo.args[1].value);
  return Int32GetDatum(network_cmp_internal(a1, a2));
}

/** SortSupport strategy routine */
export function network_sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  ssup.comparator = network_fast_cmp;
  ssup.ssup_extra = null;
  if (ssup.abbreviate) {
    let uss: network_sortsupport_state = null;
    let oldcontext: MemoryContextData = null;
    oldcontext = MemoryContextSwitchTo(ssup.ssup_cxt);
    uss = new network_sortsupport_state();
    uss.input_count = 0n;
    uss.estimating = true;
    initHyperLogLog(uss.abbr_card, 10);
    ssup.ssup_extra = uss;
    ssup.comparator = ssup_datum_unsigned_cmp;
    ssup.abbrev_converter = network_abbrev_convert;
    ssup.abbrev_abort = network_abbrev_abort;
    ssup.abbrev_full_comparator = network_fast_cmp;
    MemoryContextSwitchTo(oldcontext);
  }
  return 0;
}

/** SortSupport comparison func */
export function network_fast_cmp(x: Datum, y: Datum, ssup: SortSupportData): number {
  const arg1: inet = DatumGetInetPP(x);
  const arg2: inet = DatumGetInetPP(y);
  return network_cmp_internal(arg1, arg2);
}

/**
 * Callback for estimating effectiveness of abbreviated key optimization.
 *
 * We pay no attention to the cardinality of the non-abbreviated data, because
 * there is no equality fast-path within authoritative inet comparator.
 */
export function network_abbrev_abort(memtupcount: number, ssup: SortSupportData): boolean {
  const uss: network_sortsupport_state = ssup.ssup_extra;
  let abbr_card: number = 0;
  if (memtupcount < 10000 || uss.input_count < 10000n || !uss.estimating) {
    return false;
  }
  abbr_card = estimateHyperLogLog(uss.abbr_card);
  // If we have >100k distinct values, then even if we were sorting many
  // billion rows we'd likely still break even, and the penalty of undoing
  // that many rows of abbrevs would probably not be worth it. At this point
  // we stop counting because we know that we're now fully committed.
  if (abbr_card > 100000) {
    if (trace_sort) {
      elog(15, $c, 503, 'network_abbrev_abort')?.("network_abbrev: estimation ends at cardinality %f after %ld values (%d rows)", abbr_card, uss.input_count, memtupcount);
    }
    uss.estimating = false;
    return false;
  }
  // Target minimum cardinality is 1 per ~2k of non-null inputs. 0.5 row
  // fudge factor allows us to abort earlier on genuinely pathological data
  // where we've had exactly one abbreviated value in the first 2k
  // (non-null) rows.
  if (abbr_card < Number(uss.input_count) / 2000 + 0.5) {
    if (trace_sort) {
      elog(15, $c, 520, 'network_abbrev_abort')?.("network_abbrev: aborting abbreviation at cardinality %f below threshold %f after %ld values (%d rows)", abbr_card, Number(uss.input_count) / 2000 + 0.5, uss.input_count, memtupcount);
    }
    return true;
  }
  if (trace_sort) {
    elog(15, $c, 529, 'network_abbrev_abort')?.("network_abbrev: cardinality %f after %ld values (%d rows)", abbr_card, uss.input_count, memtupcount);
  }
  return false;
}

/**
 * SortSupport conversion routine. Converts original inet/cidr representation
 * to abbreviated key representation that works with simple 3-way unsigned int
 * comparisons. The network_cmp_internal() rules for sorting inet/cidr datums
 * are followed by abbreviated comparisons by an encoding scheme that
 * conditions keys through careful use of padding.
 *
 * Some background: inet values have three major components (take for example
 * the address 1.2.3.4/24):
 *
 *     * A network, or netmasked bits (1.2.3.0).
 *     * A netmask size (/24).
 *     * A subnet, or bits outside of the netmask (0.0.0.4).
 *
 * cidr values are the same except that with only the first two components --
 * all their subnet bits *must* be zero (1.2.3.0/24).
 *
 * IPv4 and IPv6 are identical in this makeup, with the difference being that
 * IPv4 addresses have a maximum of 32 bits compared to IPv6's 128 bits, so in
 * IPv6 each part may be larger.
 *
 * inet/cidr types compare using these sorting rules. If inequality is detected
 * at any step, comparison is finished. If any rule is a tie, the algorithm
 * drops through to the next to break it:
 *
 *     1. IPv4 always appears before IPv6.
 *     2. Network bits are compared.
 *     3. Netmask size is compared.
 *     4. All bits are compared (having made it here, we know that both
 *        netmasked bits and netmask size are equal, so we're in effect only
 *        comparing subnet bits).
 *
 * When generating abbreviated keys for SortSupport, we pack as much as we can
 * into a datum while ensuring that when comparing those keys as integers,
 * these rules will be respected. Exact contents depend on IP family:
 *
 * IPv4
 *
 * We have space to store all netmasked bits, followed by the netmask size,
 * followed by 25 bits of the subnet (25 bits is usually more than enough in
 * practice). cidr datums always have all-zero subnet bits.
 *
 * +----------+-----------------------+--------------+--------------------+
 * | 1 bit IP |    32 bits network    |    6 bits    |   25 bits subnet   |
 * |  family  |        (full)         | network size |    (truncated)     |
 * +----------+-----------------------+--------------+--------------------+
 *
 * IPv6
 *
 * +----------+---------------------------------+
 * | 1 bit IP |         63 bits network         |    (up to 65 bits
 * |  family  |           (truncated)           |   network omitted)
 * +----------+---------------------------------+
 */
export function network_abbrev_convert(original: Datum, ssup: SortSupportData): Datum {
  const uss: network_sortsupport_state = ssup.ssup_extra;
  const authoritative: inet = DatumGetInetPP(original);
  const data = inet_struct.of(VARDATA_ANY(authoritative));
  const res = networkShortKey(data.family === PGSQL_AF_INET, data.ipaddr, data.bits);
  uss.input_count = BigInt.asIntN(64, uss.input_count + 1n);
  if (uss.estimating) {
    addHyperLogLog(uss.abbr_card, DatumGetUInt32(hash_uint32(keyHash(res * 32))));
  }
  return res;
}

/** Boolean ordering tests. */
export function network_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: inet = DatumGetInetPP(fcinfo.args[0].value);
  const a2: inet = DatumGetInetPP(fcinfo.args[1].value);
  return BoolGetDatum(network_cmp_internal(a1, a2) < 0);
}

export function network_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: inet = DatumGetInetPP(fcinfo.args[0].value);
  const a2: inet = DatumGetInetPP(fcinfo.args[1].value);
  return BoolGetDatum(network_cmp_internal(a1, a2) <= 0);
}

export function network_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: inet = DatumGetInetPP(fcinfo.args[0].value);
  const a2: inet = DatumGetInetPP(fcinfo.args[1].value);
  return BoolGetDatum(network_cmp_internal(a1, a2) === 0);
}

export function network_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: inet = DatumGetInetPP(fcinfo.args[0].value);
  const a2: inet = DatumGetInetPP(fcinfo.args[1].value);
  return BoolGetDatum(network_cmp_internal(a1, a2) >= 0);
}

export function network_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: inet = DatumGetInetPP(fcinfo.args[0].value);
  const a2: inet = DatumGetInetPP(fcinfo.args[1].value);
  return BoolGetDatum(network_cmp_internal(a1, a2) > 0);
}

export function network_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: inet = DatumGetInetPP(fcinfo.args[0].value);
  const a2: inet = DatumGetInetPP(fcinfo.args[1].value);
  return BoolGetDatum(network_cmp_internal(a1, a2) !== 0);
}

/** MIN/MAX support functions. */
export function network_smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: inet = DatumGetInetPP(fcinfo.args[0].value);
  const a2: inet = DatumGetInetPP(fcinfo.args[1].value);
  if (network_cmp_internal(a1, a2) < 0) {
    return InetPGetDatum(a1);
  } else {
    return InetPGetDatum(a2);
  }
}

export function network_larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: inet = DatumGetInetPP(fcinfo.args[0].value);
  const a2: inet = DatumGetInetPP(fcinfo.args[1].value);
  if (network_cmp_internal(a1, a2) > 0) {
    return InetPGetDatum(a1);
  } else {
    return InetPGetDatum(a2);
  }
}

/** Support function for hash indexes on inet/cidr. */
export function hashinet(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr: inet = DatumGetInetPP(fcinfo.args[0].value);
  const addrsize: number = inet_struct.of(VARDATA_ANY(addr)).family === 2 ? 4 : 16;
  // XXX this assumes there are no pad bytes in the data structure
  return hash_any(VARDATA_ANY(addr), addrsize + 2);
}

export function hashinetextended(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr: inet = DatumGetInetPP(fcinfo.args[0].value);
  const addrsize: number = inet_struct.of(VARDATA_ANY(addr)).family === 2 ? 4 : 16;
  return hash_any_extended(VARDATA_ANY(addr), addrsize + 2, BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
}

/** Boolean network-inclusion tests. */
export function network_sub(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: inet = DatumGetInetPP(fcinfo.args[0].value);
  const a2: inet = DatumGetInetPP(fcinfo.args[1].value);
  if (inet_struct.of(VARDATA_ANY(a1)).family === inet_struct.of(VARDATA_ANY(a2)).family) {
    return BoolGetDatum(inet_struct.of(VARDATA_ANY(a1)).bits > inet_struct.of(VARDATA_ANY(a2)).bits && bitncmp(inet_struct.of(VARDATA_ANY(a1)).ipaddr, inet_struct.of(VARDATA_ANY(a2)).ipaddr, inet_struct.of(VARDATA_ANY(a2)).bits) === 0);
  }
  return BoolGetDatum(false);
}

export function network_subeq(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: inet = DatumGetInetPP(fcinfo.args[0].value);
  const a2: inet = DatumGetInetPP(fcinfo.args[1].value);
  if (inet_struct.of(VARDATA_ANY(a1)).family === inet_struct.of(VARDATA_ANY(a2)).family) {
    return BoolGetDatum(inet_struct.of(VARDATA_ANY(a1)).bits >= inet_struct.of(VARDATA_ANY(a2)).bits && bitncmp(inet_struct.of(VARDATA_ANY(a1)).ipaddr, inet_struct.of(VARDATA_ANY(a2)).ipaddr, inet_struct.of(VARDATA_ANY(a2)).bits) === 0);
  }
  return BoolGetDatum(false);
}

export function network_sup(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: inet = DatumGetInetPP(fcinfo.args[0].value);
  const a2: inet = DatumGetInetPP(fcinfo.args[1].value);
  if (inet_struct.of(VARDATA_ANY(a1)).family === inet_struct.of(VARDATA_ANY(a2)).family) {
    return BoolGetDatum(inet_struct.of(VARDATA_ANY(a1)).bits < inet_struct.of(VARDATA_ANY(a2)).bits && bitncmp(inet_struct.of(VARDATA_ANY(a1)).ipaddr, inet_struct.of(VARDATA_ANY(a2)).ipaddr, inet_struct.of(VARDATA_ANY(a1)).bits) === 0);
  }
  return BoolGetDatum(false);
}

export function network_supeq(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: inet = DatumGetInetPP(fcinfo.args[0].value);
  const a2: inet = DatumGetInetPP(fcinfo.args[1].value);
  if (inet_struct.of(VARDATA_ANY(a1)).family === inet_struct.of(VARDATA_ANY(a2)).family) {
    return BoolGetDatum(inet_struct.of(VARDATA_ANY(a1)).bits <= inet_struct.of(VARDATA_ANY(a2)).bits && bitncmp(inet_struct.of(VARDATA_ANY(a1)).ipaddr, inet_struct.of(VARDATA_ANY(a2)).ipaddr, inet_struct.of(VARDATA_ANY(a1)).bits) === 0);
  }
  return BoolGetDatum(false);
}

export function network_overlap(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: inet = DatumGetInetPP(fcinfo.args[0].value);
  const a2: inet = DatumGetInetPP(fcinfo.args[1].value);
  if (inet_struct.of(VARDATA_ANY(a1)).family === inet_struct.of(VARDATA_ANY(a2)).family) {
    return BoolGetDatum(bitncmp(inet_struct.of(VARDATA_ANY(a1)).ipaddr, inet_struct.of(VARDATA_ANY(a2)).ipaddr, inet_struct.of(VARDATA_ANY(a1)).bits < inet_struct.of(VARDATA_ANY(a2)).bits ? inet_struct.of(VARDATA_ANY(a1)).bits : inet_struct.of(VARDATA_ANY(a2)).bits) === 0);
  }
  return BoolGetDatum(false);
}

/** Planner support function for network subset/superset operators */
export function network_subset_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestIndexCondition) {
    // Try to convert operator/function call to index conditions
    const req: SupportRequestIndexCondition = rawreq as any as SupportRequestIndexCondition;
    if (is_opclause(req.node)) {
      const clause: OpExpr = req.node as any as OpExpr;
      ret = match_network_function(list_nth_cell(clause.args, 0).ptr_value, list_nth_cell(clause.args, 1).ptr_value, req.indexarg, req.funcid, req.opfamily) as any as Node;
    } else if (is_funcclause(req.node)) {
      // be paranoid
      const clause: FuncExpr = req.node as any as FuncExpr;
      ret = match_network_function(list_nth_cell(clause.args, 0).ptr_value, list_nth_cell(clause.args, 1).ptr_value, req.indexarg, req.funcid, req.opfamily) as any as Node;
    }
  }
  return ret ?? 0;
}

/**
 * match_network_function
 *   Try to generate an indexqual for a network subset/superset function.
 *
 * This layer is just concerned with identifying the function and swapping
 * the arguments if necessary.
 */
export function match_network_function(leftop: Node, rightop: Node, indexarg: number, funcid: Oid, opfamily: Oid): List {
  switch (funcid) {
    case F_NETWORK_SUB:
      // indexkey must be on the left
      if (indexarg !== 0) {
        return null;
      }
      return match_network_subset(leftop, rightop, false, opfamily);
    case F_NETWORK_SUBEQ:
      // indexkey must be on the left
      if (indexarg !== 0) {
        return null;
      }
      return match_network_subset(leftop, rightop, true, opfamily);
    case F_NETWORK_SUP:
      // indexkey must be on the right
      if (indexarg !== 1) {
        return null;
      }
      return match_network_subset(rightop, leftop, false, opfamily);
    case F_NETWORK_SUPEQ:
      // indexkey must be on the right
      if (indexarg !== 1) {
        return null;
      }
      return match_network_subset(rightop, leftop, true, opfamily);
    default:
      // We'd only get here if somebody attached this support function
      // to an unexpected function.  Maybe we should complain, but for
      // now, do nothing.
      return null;
  }
}

/**
 * match_network_subset
 *   Try to generate an indexqual for a network subset function.
 */
export function match_network_subset(leftop: Node, rightop: Node, is_eq: boolean, opfamily: Oid): List {
  let result: List = null;
  let rightopval: Datum = 0;
  const datatype: Oid = INETOID;
  let opr1oid: Oid = 0;
  let opr2oid: Oid = 0;
  let opr1right: Datum = 0;
  let opr2right: Datum = 0;
  let expr: Expr = null;
  // Can't do anything with a non-constant or NULL comparison value.
  //
  // Note that since we restrict ourselves to cases with a hard constant on
  // the RHS, it's a-fortiori a pseudoconstant, and we don't need to worry
  // about verifying that.
  if (rightop.type !== T_Const || (rightop as any as Const).constisnull) {
    return null;
  }
  rightopval = (rightop as any as Const).constvalue;
  // create clause "key >= network_scan_first( rightopval )", or ">" if the
  // operator disallows equality.
  opr1oid = get_opfamily_member_for_cmptype(opfamily, datatype, datatype, (is_eq ? COMPARE_GE : COMPARE_GT) >>> 0);
  if (opr1oid === InvalidOid) {
    return null;
  }
  opr1right = network_scan_first(rightopval);
  expr = make_opclause(opr1oid, BOOLOID, false, leftop as any as Expr, makeConst(datatype, -1, InvalidOid, -1, opr1right, false, false), InvalidOid, InvalidOid);
  // not collatable
  result = list_make1_impl(T_List, list_make_ptr_cell(expr));
  // create clause "key <= network_scan_last( rightopval )"
  opr2oid = get_opfamily_member_for_cmptype(opfamily, datatype, datatype, COMPARE_LE);
  if (opr2oid === InvalidOid) {
    return null;
  }
  opr2right = network_scan_last(rightopval);
  expr = make_opclause(opr2oid, BOOLOID, false, leftop as any as Expr, makeConst(datatype, -1, InvalidOid, -1, opr2right, false, false), InvalidOid, InvalidOid);
  // not collatable
  result = lappend(result, expr);
  return result;
}

/** Extract data from a network datatype. */
export function network_host(fcinfo: FunctionCallInfoBaseData): Datum {
  const ip: inet = DatumGetInetPP(fcinfo.args[0].value);
  let ptr: Ptr = null;
  const tmp = newBytes(50);
  // force display of max bits, regardless of masklen...
  if (pg_inet_net_ntop(inet_struct.of(VARDATA_ANY(ip)).family, inet_struct.of(VARDATA_ANY(ip)).ipaddr, inet_struct.of(VARDATA_ANY(ip)).family === 2 ? 32 : 128, tmp, 50) === null) {
    throw ereport(21, $c, 1115, 'network_host')(errcode(50462850), errmsg("could not format inet value: %m"));
  }
  // Suppress /n if present (shouldn't happen now)
  if ((ptr = strchr(tmp, 47 /* \x2f */)) !== null) {
    ptr.$m.i8[ptr.$o] = 0 /* \x0 */;
  }
  return cstring_to_text(tmp) ?? 0;
}

/**
 * network_show implements the inet and cidr casts to text.  This is not
 * quite the same behavior as network_out, hence we can't drop it in favor
 * of CoerceViaIO.
 */
export function network_show(fcinfo: FunctionCallInfoBaseData): Datum {
  const ip: inet = DatumGetInetPP(fcinfo.args[0].value);
  let len: number = 0;
  const tmp = newBytes(50);
  if (pg_inet_net_ntop(inet_struct.of(VARDATA_ANY(ip)).family, inet_struct.of(VARDATA_ANY(ip)).ipaddr, inet_struct.of(VARDATA_ANY(ip)).family === 2 ? 32 : 128, tmp, 50) === null) {
    errsave(fcinfo.context, $c, 1140, 'network_show')?.(errcode(50462850), errmsg("could not format inet value: %m"));
    return 0;
  }
  // Add /n if not present (which it won't be)
  if (strchr(tmp, 47 /* \x2f */) === null) {
    len = strlen(tmp) | 0;
    pg_snprintf(tmp.$add(len), 50 - len, "/%u", inet_struct.of(VARDATA_ANY(ip)).bits);
  }
  return cstring_to_text(tmp) ?? 0;
}

export function inet_abbrev(fcinfo: FunctionCallInfoBaseData): Datum {
  const ip: inet = DatumGetInetPP(fcinfo.args[0].value);
  let dst: Ptr = null;
  const tmp = newBytes(50);
  dst = pg_inet_net_ntop(inet_struct.of(VARDATA_ANY(ip)).family, inet_struct.of(VARDATA_ANY(ip)).ipaddr, inet_struct.of(VARDATA_ANY(ip)).bits, tmp, 50);
  if (dst === null) {
    throw ereport(21, $c, 1165, 'inet_abbrev')(errcode(50462850), errmsg("could not format inet value: %m"));
  }
  return cstring_to_text(tmp) ?? 0;
}

export function cidr_abbrev(fcinfo: FunctionCallInfoBaseData): Datum {
  const ip: inet = DatumGetInetPP(fcinfo.args[0].value);
  let dst: Ptr = null;
  const tmp = newBytes(50);
  dst = pg_inet_cidr_ntop(inet_struct.of(VARDATA_ANY(ip)).family, inet_struct.of(VARDATA_ANY(ip)).ipaddr, inet_struct.of(VARDATA_ANY(ip)).bits, tmp, 50);
  if (dst === null) {
    throw ereport(21, $c, 1183, 'cidr_abbrev')(errcode(50462850), errmsg("could not format cidr value: %m"));
  }
  return cstring_to_text(tmp) ?? 0;
}

export function network_masklen(fcinfo: FunctionCallInfoBaseData): Datum {
  const ip: inet = DatumGetInetPP(fcinfo.args[0].value);
  return Int32GetDatum(inet_struct.of(VARDATA_ANY(ip)).bits);
}

export function network_family(fcinfo: FunctionCallInfoBaseData): Datum {
  const ip: inet = DatumGetInetPP(fcinfo.args[0].value);
  switch (inet_struct.of(VARDATA_ANY(ip)).family) {
    case PGSQL_AF_INET:
      return Int32GetDatum(4);
      break;
    case PGSQL_AF_INET6:
      return Int32GetDatum(6);
      break;
    default:
      return Int32GetDatum(0);
      break;
  }
}

export function network_broadcast(fcinfo: FunctionCallInfoBaseData): Datum {
  const ip: inet = DatumGetInetPP(fcinfo.args[0].value);
  let dst: inet = null;
  let byte: number = 0;
  let bits: number = 0;
  let maxbytes: number = 0;
  let mask: number = 0;
  let a: Ptr = null;
  let b: Ptr = null;
  // make sure any unused bits are zeroed
  dst = inet.palloc();
  maxbytes = inet_struct.of(VARDATA_ANY(ip)).family === 2 ? 4 : 16;
  bits = inet_struct.of(VARDATA_ANY(ip)).bits;
  a = inet_struct.of(VARDATA_ANY(ip)).ipaddr;
  b = inet_struct.of(VARDATA_ANY(dst)).ipaddr;
  for (byte = 0; byte < maxbytes; byte++) {
    if (bits >= 8) {
      mask = 0x0;
      bits -= 8;
    } else if (bits === 0) {
      mask = 0xff;
    } else {
      mask = 0xff >> bits & 0xff;
      bits = 0;
    }
    b.$m.u8[b.$o + byte] = (a.$m.u8[a.$o + byte] | mask) & 0xff;
  }
  inet_struct.of(VARDATA_ANY(dst)).family = inet_struct.of(VARDATA_ANY(ip)).family;
  inet_struct.of(VARDATA_ANY(dst)).bits = inet_struct.of(VARDATA_ANY(ip)).bits;
  SET_VARSIZE(dst, 6 + (inet_struct.of(VARDATA_ANY(dst)).family === 2 ? 4 : 16));
  return InetPGetDatum(dst);
}

export function network_network(fcinfo: FunctionCallInfoBaseData): Datum {
  const ip: inet = DatumGetInetPP(fcinfo.args[0].value);
  let dst: inet = null;
  let byte: number = 0;
  let bits: number = 0;
  let mask: number = 0;
  let a: Ptr = null;
  let b: Ptr = null;
  // make sure any unused bits are zeroed
  dst = inet.palloc();
  bits = inet_struct.of(VARDATA_ANY(ip)).bits;
  a = inet_struct.of(VARDATA_ANY(ip)).ipaddr;
  b = inet_struct.of(VARDATA_ANY(dst)).ipaddr;
  byte = 0;
  while (bits) {
    if (bits >= 8) {
      mask = 0xff;
      bits -= 8;
    } else {
      mask = 0xff << 8 - bits & 0xff;
      bits = 0;
    }
    b.$m.u8[b.$o + byte] = (a.$m.u8[a.$o + byte] & mask) & 0xff;
    byte++;
  }
  inet_struct.of(VARDATA_ANY(dst)).family = inet_struct.of(VARDATA_ANY(ip)).family;
  inet_struct.of(VARDATA_ANY(dst)).bits = inet_struct.of(VARDATA_ANY(ip)).bits;
  SET_VARSIZE(dst, 6 + (inet_struct.of(VARDATA_ANY(dst)).family === 2 ? 4 : 16));
  return InetPGetDatum(dst);
}

export function network_netmask(fcinfo: FunctionCallInfoBaseData): Datum {
  const ip: inet = DatumGetInetPP(fcinfo.args[0].value);
  let dst: inet = null;
  let byte: number = 0;
  let bits: number = 0;
  let mask: number = 0;
  let b: Ptr = null;
  // make sure any unused bits are zeroed
  dst = inet.palloc();
  bits = inet_struct.of(VARDATA_ANY(ip)).bits;
  b = inet_struct.of(VARDATA_ANY(dst)).ipaddr;
  byte = 0;
  while (bits) {
    if (bits >= 8) {
      mask = 0xff;
      bits -= 8;
    } else {
      mask = 0xff << 8 - bits & 0xff;
      bits = 0;
    }
    b.$m.u8[b.$o + byte] = mask;
    byte++;
  }
  inet_struct.of(VARDATA_ANY(dst)).family = inet_struct.of(VARDATA_ANY(ip)).family;
  inet_struct.of(VARDATA_ANY(dst)).bits = (inet_struct.of(VARDATA_ANY(ip)).family === 2 ? 32 : 128) & 0xff;
  SET_VARSIZE(dst, 6 + (inet_struct.of(VARDATA_ANY(dst)).family === 2 ? 4 : 16));
  return InetPGetDatum(dst);
}

export function network_hostmask(fcinfo: FunctionCallInfoBaseData): Datum {
  const ip: inet = DatumGetInetPP(fcinfo.args[0].value);
  let dst: inet = null;
  let byte: number = 0;
  let bits: number = 0;
  let maxbytes: number = 0;
  let mask: number = 0;
  let b: Ptr = null;
  // make sure any unused bits are zeroed
  dst = inet.palloc();
  maxbytes = inet_struct.of(VARDATA_ANY(ip)).family === 2 ? 4 : 16;
  bits = (inet_struct.of(VARDATA_ANY(ip)).family === 2 ? 32 : 128) - inet_struct.of(VARDATA_ANY(ip)).bits;
  b = inet_struct.of(VARDATA_ANY(dst)).ipaddr;
  byte = maxbytes - 1;
  while (bits) {
    if (bits >= 8) {
      mask = 0xff;
      bits -= 8;
    } else {
      mask = 0xff >> 8 - bits & 0xff;
      bits = 0;
    }
    b.$m.u8[b.$o + byte] = mask;
    byte--;
  }
  inet_struct.of(VARDATA_ANY(dst)).family = inet_struct.of(VARDATA_ANY(ip)).family;
  inet_struct.of(VARDATA_ANY(dst)).bits = (inet_struct.of(VARDATA_ANY(ip)).family === 2 ? 32 : 128) & 0xff;
  SET_VARSIZE(dst, 6 + (inet_struct.of(VARDATA_ANY(dst)).family === 2 ? 4 : 16));
  return InetPGetDatum(dst);
}

/**
 * Returns true if the addresses are from the same family, or false.  Used to
 * check that we can create a network which contains both of the networks.
 */
export function inet_same_family(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: inet = DatumGetInetPP(fcinfo.args[0].value);
  const a2: inet = DatumGetInetPP(fcinfo.args[1].value);
  return BoolGetDatum(inet_struct.of(VARDATA_ANY(a1)).family === inet_struct.of(VARDATA_ANY(a2)).family);
}

/** Returns the smallest CIDR which contains both of the inputs. */
export function inet_merge(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: inet = DatumGetInetPP(fcinfo.args[0].value);
  const a2: inet = DatumGetInetPP(fcinfo.args[1].value);
  let commonbits: number = 0;
  if (inet_struct.of(VARDATA_ANY(a1)).family !== inet_struct.of(VARDATA_ANY(a2)).family) {
    throw ereport(21, $c, 1416, 'inet_merge')(errcode(50856066), errmsg("cannot merge addresses from different families"));
  }
  commonbits = bitncommon(inet_struct.of(VARDATA_ANY(a1)).ipaddr, inet_struct.of(VARDATA_ANY(a2)).ipaddr, inet_struct.of(VARDATA_ANY(a1)).bits < inet_struct.of(VARDATA_ANY(a2)).bits ? inet_struct.of(VARDATA_ANY(a1)).bits : inet_struct.of(VARDATA_ANY(a2)).bits);
  return InetPGetDatum(cidr_set_masklen_internal(a1, commonbits));
}

/**
 * Convert a value of a network datatype to an approximate scalar value.
 * This is used for estimating selectivities of inequality operators
 * involving network types.
 *
 * On failure (e.g., unsupported typid), set *failure to true;
 * otherwise, that variable is not changed.
 */
export function convert_network_to_scalar(value: Datum, typid: Oid, failure: Arr<boolean>): number {
  switch (typid) {
    case INETOID:
    case CIDROID:
      {
        const ip: inet = DatumGetInetPP(value);
        let len: number = 0;
        let res: number = 0;
        let i: number = 0;
        // Note that we don't use the full address for IPv6.
        if (inet_struct.of(VARDATA_ANY(ip)).family === PGSQL_AF_INET) {
          len = 4;
        } else {
          len = 5;
        }
        res = inet_struct.of(VARDATA_ANY(ip)).family;
        for (i = 0; i < len; i++) {
          res *= 256;
          res += inet_struct.of(VARDATA_ANY(ip)).ipaddr$at(i);
        }
        return res;
      }
    case MACADDROID:
      {
        const mac: macaddr = DatumGetMacaddrP(value);
        let res: number = 0;
        res = mac.a << 16 | mac.b << 8 | mac.c;
        res *= 16777216;
        res += mac.d << 16 | mac.e << 8 | mac.f;
        return res;
      }
    case MACADDR8OID:
      {
        const mac: macaddr8 = DatumGetMacaddr8P(value);
        let res: number = 0;
        res = mac.a << 24 | mac.b << 16 | mac.c << 8 | mac.d;
        res *= 256 * 256 * 256 * 256;
        res += mac.e << 24 | mac.f << 16 | mac.g << 8 | mac.h;
        return res;
      }
  }
  failure[0] = true;
  return 0;
}

/**
 * int
 * bitncmp(l, r, n)
 *   compare bit masks l and r, for n bits.
 * return:
 *   <0, >0, or 0 in the libc tradition.
 * note:
 *   network byte order assumed.  this means 192.5.5.240/28 has
 *   0x11110000 in its fourth octet.
 * author:
 *   Paul Vixie (ISC), June 1996
 */
export function bitncmp(l: Ptr, r: Ptr, n: number): number {
  let lb: number = 0;
  let rb: number = 0;
  let x: number = 0;
  let b: number = 0;
  b = Math.trunc(n / 8);
  x = memcmp(l, r, b);
  if (x !== 0 || n % 8 === 0) {
    return x;
  }
  lb = l.$m.u8[l.$o + b];
  rb = r.$m.u8[r.$o + b];
  for (b = n % 8; b > 0; b--) {
    if ((lb & 0xff & 0x80) !== (rb & 0xff & 0x80)) {
      if (lb & 0xff & 0x80) {
        return 1;
      }
      return -1;
    }
    lb = (lb << 1) >>> 0;
    rb = (rb << 1) >>> 0;
  }
  return 0;
}

/**
 * bitncommon: compare bit masks l and r, for up to n bits.
 *
 * Returns the number of leading bits that match (0 to n).
 */
export function bitncommon(l: Ptr, r: Ptr, n: number): number {
  let byte: number = 0;
  let nbits: number = 0;
  // number of bits to examine in last byte
  nbits = n % 8;
  // check whole bytes
  for (byte = 0; byte < Math.trunc(n / 8); byte++) {
    if (l.$m.u8[l.$o + byte] !== r.$m.u8[r.$o + byte]) {
      // at least one bit in the last byte is not common
      nbits = 7;
      break;
    }
  }
  // check bits in last partial byte
  if (nbits !== 0) {
    // calculate diff of first non-matching bytes
    const diff: number = (l.$m.u8[l.$o + byte] ^ r.$m.u8[r.$o + byte]) >>> 0;
    // compare the bits from the most to the least
    while (diff >>> 8 - nbits !== 0) {
      nbits--;
    }
  }
  return 8 * byte + nbits;
}

/** Verify a CIDR address is OK (doesn't have bits set past the masklen) */
export function addressOK(a: Ptr, bits: number, family: number): boolean {
  let byte: number = 0;
  let nbits: number = 0;
  let maxbits: number = 0;
  let maxbytes: number = 0;
  let mask: number = 0;
  if (family === PGSQL_AF_INET) {
    maxbits = 32;
    maxbytes = 4;
  } else {
    maxbits = 128;
    maxbytes = 16;
  }
  if (bits === maxbits) {
    return true;
  }
  byte = Math.trunc(bits / 8);
  nbits = bits % 8;
  mask = 0xff;
  if (bits !== 0) {
    mask = mask >> nbits & 0xff;
  }
  while (byte < maxbytes) {
    if ((a.$m.u8[a.$o + byte] & mask) !== 0) {
      return false;
    }
    mask = 0xff;
    byte++;
  }
  return true;
}

// These functions are used by planner to generate indexscan limits
// for clauses a << b and a <<= b

/** return the minimal value for an IP on a given network */
export function network_scan_first(in_: Datum): Datum {
  return DirectFunctionCall1Coll(network_network, 0, in_);
}

/**
 * return "last" IP on a given network. It's the broadcast address,
 * however, masklen has to be set to its max bits, since
 * 192.168.0.255/24 is considered less than 192.168.0.255/32
 *
 * inet_set_masklen() hacked to max out the masklength to 128 for IPv6
 * and 32 for IPv4 when given '-1' as argument.
 */
export function network_scan_last(in_: Datum): Datum {
  return DirectFunctionCall2Coll(inet_set_masklen, 0, DirectFunctionCall1Coll(network_broadcast, 0, in_), Int32GetDatum(-1));
}

/** IP address that the client is connecting from (NULL if Unix socket) */
export function inet_client_addr(fcinfo: FunctionCallInfoBaseData): Datum {
  const port: Port = MyProcPort;
  let ret: number = 0;
  if (port === null) {
    fcinfo.isnull = true;
    return 0;
  }
  switch (port.raddr.ss_family) {
    case AF_INET:
    case AF_INET6:
      break;
    default:
      fcinfo.isnull = true;
      return 0;
  }
  const remote_host = newBytes(1025);
  remote_host.$m.i8[remote_host.$o] = 0 /* \x0 */;
  ret = pg_getnameinfo_all(port.raddr, port.raddr.salen | 0, remote_host, 1025, null, 0, NI_NUMERICHOST | NI_NUMERICSERV);
  if (ret !== 0) {
    fcinfo.isnull = true;
    return 0;
  }
  clean_ipv6_addr(port.raddr.ss_family, remote_host);
  return InetPGetDatum(network_in(remote_host, false, null));
}

/** port that the client is connecting from (NULL if Unix socket) */
export function inet_client_port(fcinfo: FunctionCallInfoBaseData): Datum {
  const port: Port = MyProcPort;
  let ret: number = 0;
  if (port === null) {
    fcinfo.isnull = true;
    return 0;
  }
  switch (port.raddr.ss_family) {
    case AF_INET:
    case AF_INET6:
      break;
    default:
      fcinfo.isnull = true;
      return 0;
  }
  const remote_port = newBytes(32);
  remote_port.$m.i8[remote_port.$o] = 0 /* \x0 */;
  ret = pg_getnameinfo_all(port.raddr, port.raddr.salen | 0, null, 0, remote_port, 32, NI_NUMERICHOST | NI_NUMERICSERV);
  if (ret !== 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return DirectFunctionCall1Coll(int4in, 0, CStringGetDatum(remote_port));
}

/** IP address that the server accepted the connection on (NULL if Unix socket) */
export function inet_server_addr(fcinfo: FunctionCallInfoBaseData): Datum {
  const port: Port = MyProcPort;
  let ret: number = 0;
  if (port === null) {
    fcinfo.isnull = true;
    return 0;
  }
  switch (port.laddr.ss_family) {
    case AF_INET:
    case AF_INET6:
      break;
    default:
      fcinfo.isnull = true;
      return 0;
  }
  const local_host = newBytes(1025);
  local_host.$m.i8[local_host.$o] = 0 /* \x0 */;
  ret = pg_getnameinfo_all(port.laddr, port.laddr.salen | 0, local_host, 1025, null, 0, NI_NUMERICHOST | NI_NUMERICSERV);
  if (ret !== 0) {
    fcinfo.isnull = true;
    return 0;
  }
  clean_ipv6_addr(port.laddr.ss_family, local_host);
  return InetPGetDatum(network_in(local_host, false, null));
}

/** port that the server accepted the connection on (NULL if Unix socket) */
export function inet_server_port(fcinfo: FunctionCallInfoBaseData): Datum {
  const port: Port = MyProcPort;
  let ret: number = 0;
  if (port === null) {
    fcinfo.isnull = true;
    return 0;
  }
  switch (port.laddr.ss_family) {
    case AF_INET:
    case AF_INET6:
      break;
    default:
      fcinfo.isnull = true;
      return 0;
  }
  const local_port = newBytes(32);
  local_port.$m.i8[local_port.$o] = 0 /* \x0 */;
  ret = pg_getnameinfo_all(port.laddr, port.laddr.salen | 0, null, 0, local_port, 32, NI_NUMERICHOST | NI_NUMERICSERV);
  if (ret !== 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return DirectFunctionCall1Coll(int4in, 0, CStringGetDatum(local_port));
}

export function inetnot(fcinfo: FunctionCallInfoBaseData): Datum {
  const ip: inet = DatumGetInetPP(fcinfo.args[0].value);
  let dst: inet = null;
  dst = inet.palloc();
  {
    let nb: number = inet_struct.of(VARDATA_ANY(ip)).family === 2 ? 4 : 16;
    const pip: Ptr = inet_struct.of(VARDATA_ANY(ip)).ipaddr;
    const pdst: Ptr = inet_struct.of(VARDATA_ANY(dst)).ipaddr;
    while (--nb >= 0) {
      pdst.$m.u8[pdst.$o + nb] = ~pip.$m.u8[pip.$o + nb] & 0xff;
    }
  }
  inet_struct.of(VARDATA_ANY(dst)).bits = inet_struct.of(VARDATA_ANY(ip)).bits;
  inet_struct.of(VARDATA_ANY(dst)).family = inet_struct.of(VARDATA_ANY(ip)).family;
  SET_VARSIZE(dst, 6 + (inet_struct.of(VARDATA_ANY(dst)).family === 2 ? 4 : 16));
  return InetPGetDatum(dst);
}

export function inetand(fcinfo: FunctionCallInfoBaseData): Datum {
  const ip: inet = DatumGetInetPP(fcinfo.args[0].value);
  const ip2: inet = DatumGetInetPP(fcinfo.args[1].value);
  let dst: inet = null;
  dst = inet.palloc();
  if (inet_struct.of(VARDATA_ANY(ip)).family !== inet_struct.of(VARDATA_ANY(ip2)).family) {
    throw ereport(21, $c, 1824, 'inetand')(errcode(50856066), errmsg("cannot AND inet values of different sizes"));
  } else {
    let nb: number = inet_struct.of(VARDATA_ANY(ip)).family === 2 ? 4 : 16;
    const pip: Ptr = inet_struct.of(VARDATA_ANY(ip)).ipaddr;
    const pip2: Ptr = inet_struct.of(VARDATA_ANY(ip2)).ipaddr;
    const pdst: Ptr = inet_struct.of(VARDATA_ANY(dst)).ipaddr;
    while (--nb >= 0) {
      pdst.$m.u8[pdst.$o + nb] = (pip.$m.u8[pip.$o + nb] & pip2.$m.u8[pip2.$o + nb]) & 0xff;
    }
  }
  inet_struct.of(VARDATA_ANY(dst)).bits = (inet_struct.of(VARDATA_ANY(ip)).bits > inet_struct.of(VARDATA_ANY(ip2)).bits ? inet_struct.of(VARDATA_ANY(ip)).bits : inet_struct.of(VARDATA_ANY(ip2)).bits) & 0xff;
  inet_struct.of(VARDATA_ANY(dst)).family = inet_struct.of(VARDATA_ANY(ip)).family;
  SET_VARSIZE(dst, 6 + (inet_struct.of(VARDATA_ANY(dst)).family === 2 ? 4 : 16));
  return InetPGetDatum(dst);
}

export function inetor(fcinfo: FunctionCallInfoBaseData): Datum {
  const ip: inet = DatumGetInetPP(fcinfo.args[0].value);
  const ip2: inet = DatumGetInetPP(fcinfo.args[1].value);
  let dst: inet = null;
  dst = inet.palloc();
  if (inet_struct.of(VARDATA_ANY(ip)).family !== inet_struct.of(VARDATA_ANY(ip2)).family) {
    throw ereport(21, $c, 1856, 'inetor')(errcode(50856066), errmsg("cannot OR inet values of different sizes"));
  } else {
    let nb: number = inet_struct.of(VARDATA_ANY(ip)).family === 2 ? 4 : 16;
    const pip: Ptr = inet_struct.of(VARDATA_ANY(ip)).ipaddr;
    const pip2: Ptr = inet_struct.of(VARDATA_ANY(ip2)).ipaddr;
    const pdst: Ptr = inet_struct.of(VARDATA_ANY(dst)).ipaddr;
    while (--nb >= 0) {
      pdst.$m.u8[pdst.$o + nb] = (pip.$m.u8[pip.$o + nb] | pip2.$m.u8[pip2.$o + nb]) & 0xff;
    }
  }
  inet_struct.of(VARDATA_ANY(dst)).bits = (inet_struct.of(VARDATA_ANY(ip)).bits > inet_struct.of(VARDATA_ANY(ip2)).bits ? inet_struct.of(VARDATA_ANY(ip)).bits : inet_struct.of(VARDATA_ANY(ip2)).bits) & 0xff;
  inet_struct.of(VARDATA_ANY(dst)).family = inet_struct.of(VARDATA_ANY(ip)).family;
  SET_VARSIZE(dst, 6 + (inet_struct.of(VARDATA_ANY(dst)).family === 2 ? 4 : 16));
  return InetPGetDatum(dst);
}

export function internal_inetpl(ip: inet, addend: bigint): inet {
  let dst: inet = null;
  dst = inet.palloc();
  {
    let nb: number = inet_struct.of(VARDATA_ANY(ip)).family === 2 ? 4 : 16;
    const pip: Ptr = inet_struct.of(VARDATA_ANY(ip)).ipaddr;
    const pdst: Ptr = inet_struct.of(VARDATA_ANY(dst)).ipaddr;
    let carry: number = 0;
    while (--nb >= 0) {
      carry = pip.$m.u8[pip.$o + nb] + Number(BigInt.asIntN(32, addend & 255n)) + carry;
      pdst.$m.u8[pdst.$o + nb] = (carry & 0xff) & 0xff;
      carry >>= 8;
      // We have to be careful about right-shifting addend because
      // right-shift isn't portable for negative values, while simply
      // dividing by 256 doesn't work (the standard rounding is in the
      // wrong direction, besides which there may be machines out there
      // that round the wrong way).  So, explicitly clear the low-order
      // byte to remove any doubt about the correct result of the
      // division, and then divide rather than shift.
      addend = addend & -256n;
      addend = addend / 256n;
    }
    // At this point we should have addend and carry both zero if original
    // addend was >= 0, or addend -1 and carry 1 if original addend was <
    // 0.  Anything else means overflow.
    if (!(addend === 0n && carry === 0 || addend === -1n && carry === 1)) {
      throw ereport(21, $c, 1917, 'internal_inetpl')(errcode(50331778), errmsg("result is out of range"));
    }
  }
  inet_struct.of(VARDATA_ANY(dst)).bits = inet_struct.of(VARDATA_ANY(ip)).bits;
  inet_struct.of(VARDATA_ANY(dst)).family = inet_struct.of(VARDATA_ANY(ip)).family;
  SET_VARSIZE(dst, 6 + (inet_struct.of(VARDATA_ANY(dst)).family === 2 ? 4 : 16));
  return dst;
}

export function inetpl(fcinfo: FunctionCallInfoBaseData): Datum {
  const ip: inet = DatumGetInetPP(fcinfo.args[0].value);
  const addend: bigint = DatumGetInt64(fcinfo.args[1].value);
  return InetPGetDatum(internal_inetpl(ip, addend));
}

export function inetmi_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const ip: inet = DatumGetInetPP(fcinfo.args[0].value);
  const addend: bigint = DatumGetInt64(fcinfo.args[1].value);
  return InetPGetDatum(internal_inetpl(ip, BigInt.asIntN(64, -addend)));
}

export function inetmi(fcinfo: FunctionCallInfoBaseData): Datum {
  const ip: inet = DatumGetInetPP(fcinfo.args[0].value);
  const ip2: inet = DatumGetInetPP(fcinfo.args[1].value);
  let res: bigint = 0n;
  if (inet_struct.of(VARDATA_ANY(ip)).family !== inet_struct.of(VARDATA_ANY(ip2)).family) {
    throw ereport(21, $c, 1958, 'inetmi')(errcode(50856066), errmsg("cannot subtract inet values of different sizes"));
  } else {
    // We form the difference using the traditional complement, increment,
    // and add rule, with the increment part being handled by starting the
    // carry off at 1.  If you don't think integer arithmetic is done in
    // two's complement, too bad.
    let nb: number = inet_struct.of(VARDATA_ANY(ip)).family === 2 ? 4 : 16;
    let byte: number = 0;
    const pip: Ptr = inet_struct.of(VARDATA_ANY(ip)).ipaddr;
    const pip2: Ptr = inet_struct.of(VARDATA_ANY(ip2)).ipaddr;
    let carry: number = 1;
    while (--nb >= 0) {
      let lobyte: number = 0;
      carry = pip.$m.u8[pip.$o + nb] + (~pip2.$m.u8[pip2.$o + nb] & 0xff) + carry;
      lobyte = carry & 0xff;
      if (byte < 8) {
        res = res | BigInt.asIntN(64, BigInt(lobyte) << BigInt(byte * 8 & 63));
      } else {
        // Input wider than int64: check for overflow.  All bytes to
        // the left of what will fit should be 0 or 0xFF, depending on
        // sign of the now-complete result.
        if (res < 0n ? lobyte !== 0xff : lobyte !== 0) {
          throw ereport(21, $c, 1993, 'inetmi')(errcode(50331778), errmsg("result is out of range"));
        }
      }
      carry >>= 8;
      byte++;
    }
    // If input is narrower than int64, overflow is not possible, but we
    // have to do proper sign extension.
    if (carry === 0 && byte < 8) {
      res = BigInt.asIntN(64, res | BigInt.asUintN(64, 18446744073709551615n << BigInt(byte * 8 & 63)));
    }
  }
  return Int64GetDatum(res);
}

/**
 * clean_ipv6_addr --- remove any '%zone' part from an IPv6 address string
 *
 * XXX This should go away someday!
 *
 * This is a kluge needed because we don't yet support zones in stored inet
 * values.  Since the result of getnameinfo() might include a zone spec,
 * call this to remove it anywhere we want to feed getnameinfo's output to
 * network_in.  Beats failing entirely.
 *
 * An alternative approach would be to let network_in ignore %-parts for
 * itself, but that would mean we'd silently drop zone specs in user input,
 * which seems not such a good idea.
 */
export function clean_ipv6_addr(addr_family: number, addr: Ptr): void {
  if (addr_family === AF_INET6) {
    const pct: Ptr = strchr(addr, 37 /* '%' */);
    if (pct) {
      pct.$m.i8[pct.$o] = 0 /* \x0 */;
    }
  }
}
