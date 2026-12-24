// network_gist.c
//   GiST support for network types.
//
// The key thing to understand about this code is the definition of the
// "union" of a set of INET/CIDR values.  It works like this:
// 1. If the values are not all of the same IP address family, the "union"
// is a dummy value with family number zero, minbits zero, commonbits zero,
// address all zeroes.  Otherwise:
// 2. The union has the common IP address family number.
// 3. The union's minbits value is the smallest netmask length ("ip_bits")
// of all the input values.
// 4. Let C be the number of leading address bits that are in common among
// all the input values (C ranges from 0 to ip_maxbits for the family).
// 5. The union's commonbits value is C.
// 6. The union's address value is the same as the common prefix for its
// first C bits, and is zeroes to the right of that.  The physical width
// of the address value is ip_maxbits for the address family.
//
// In a leaf index entry (representing a single key), commonbits is equal to
// ip_maxbits for the address family, minbits is the same as the represented
// value's ip_bits, and the address is equal to the represented address.
// Although it may appear that we're wasting a byte by storing the union
// format and not just the represented INET/CIDR value in leaf keys, the
// extra byte is actually "free" because of alignment considerations.
//
// Note that this design tracks minbits and commonbits independently; in any
// given union value, either might be smaller than the other.  This does not
// help us much when descending the tree, because of the way inet comparison
// is defined: at non-leaf nodes we can't compare more than minbits bits
// even if we know them.  However, it greatly improves the quality of split
// decisions.  Preliminary testing suggests that searches are as much as
// twice as fast as for a simpler design in which a single field doubles as
// the common prefix length and the minimum ip_bits value.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/network_gist.c
import { bitncmp, bitncommon } from './network.ts';
import { GISTENTRY, GISTPageOpaqueData } from '../../../include/access/gist.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { FirstOffsetNumber } from '../../../include/storage/off.ts';
import { inet, inet_struct } from '../../../include/utils/inet.ts';
import { DatumGetInetPP, InetPGetDatum } from '../../../include/utils/inet.inline.ts';
import { Arr, Datum, Mem, Ptr, View, allocArr, allocator, asArr, asView, firstOf, memcmp, memcpy, reserve, reserved, setArr } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetPointer, DatumGetUInt16, SET_VARSIZE, SET_VARSIZE_SHORT, VARDATA_ANY } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import type { GIST_SPLITVEC, GistEntryVector } from '../../../include/access/gist.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';

export const INETSTRAT_LT = 20;
export const INETSTRAT_LE = 21;
export const INETSTRAT_GE = 23;
export const INETSTRAT_GT = 22;
export const INETSTRAT_NE = 19;
export const INETSTRAT_SUB = 24;
export const INETSTRAT_SUBEQ = 25;
export const INETSTRAT_SUPEQ = 27;
export const INETSTRAT_EQ = 18;
export const INETSTRAT_SUP = 26;
export const INETSTRAT_OVERLAPS = 3;

/**
 * Representation of a GiST INET/CIDR index key.  This is not identical to
 * INET/CIDR because we need to keep track of the length of the common address
 * prefix as well as the minimum netmask length.  However, as long as it
 * follows varlena header rules, the core GiST code won't know the difference.
 * For simplicity we always use 1-byte-header varlena format.
 */
export class GistInetKey extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header --- don't touch directly */
  get va_header(): number { return this.$m.getU8(this.$o); }
  set va_header(v: number) { this.$m.setU8(this.$o, v); }
  /** PGSQL_AF_INET, PGSQL_AF_INET6, or zero */
  get family(): number { return this.$m.getU8(this.$o + 1); }
  set family(v: number) { this.$m.setU8(this.$o + 1, v); }
  /** minimum number of bits in netmask */
  get minbits(): number { return this.$m.getU8(this.$o + 2); }
  set minbits(v: number) { this.$m.setU8(this.$o + 2, v); }
  /** number of common prefix bits in addresses */
  get commonbits(): number { return this.$m.getU8(this.$o + 3); }
  set commonbits(v: number) { this.$m.setU8(this.$o + 3, v); }
  /** up to 128 bits of common address */
  ipaddr$at(i: number): number { return this.$m.getU8(this.$o + 4 + i); }
  ipaddr$put(i: number, v: number): number { this.$m.setU8(this.$o + 4 + i, v); return v; }
  get ipaddr(): Ptr { return new Ptr(this.$m, this.$o + 4); }
  set ipaddr(v: Ptr) { setArr(this.ipaddr, v, 16); }
  static of(p: any): GistInetKey { return p === null || p.constructor === GistInetKey ? p : p.$m !== undefined ? new GistInetKey(p.$m, p.$o) : asView(GistInetKey, p); }
  static at(p: Ptr, i: number): GistInetKey { return new GistInetKey(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): GistInetKey { return new GistInetKey(p.$m, p.$o + n); }
  static alloc(n: number = 20): GistInetKey { const o = reserve(n); return new GistInetKey(reserved, o); }
  static palloc(n: number = 20): GistInetKey { const o = allocator.take(allocator.current(), n); return new GistInetKey(reserved, o); }
  static $size = 20;
}

/** For error reports. */
const $c = 'network_gist.c';

// Operator strategy numbers used in the GiST inet_ops opclass

// Representation of a GiST INET/CIDR index key.  This is not identical to
// INET/CIDR because we need to keep track of the length of the common address
// prefix as well as the minimum netmask length.  However, as long as it
// follows varlena header rules, the core GiST code won't know the difference.
// For simplicity we always use 1-byte-header varlena format.

// varlena header --- don't touch directly

// PGSQL_AF_INET, PGSQL_AF_INET6, or zero

// minimum number of bits in netmask

// number of common prefix bits in addresses

// up to 128 bits of common address

// Access macros; not really exciting, but we use these for notational
// consistency with access to INET/CIDR values.  Note that family-zero values
// are stored with 4 bytes of address, not 16.

// These require that the family field has been set:

/** The GiST query consistency check */
export function inet_gist_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const ent: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const query: inet = DatumGetInetPP(fcinfo.args[1].value);
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[4].value), "bool");
  const key: GistInetKey = GistInetKey.of(DatumGetPointer(ent.key));
  let minbits: number = 0;
  let order: number = 0;
  // All operators served by this function are exact.
  recheck[0] = false;
  // Check 0: different families
  //
  // If key represents multiple address families, its children could match
  // anything.  This can only happen on an inner index page.
  if (key.family === 0) {
    return BoolGetDatum(true);
  }
  // Check 1: different families
  //
  // Matching families do not help any of the strategies.
  if (key.family !== inet_struct.of(VARDATA_ANY(query)).family) {
    switch (strategy) {
      case INETSTRAT_LT:
      case INETSTRAT_LE:
        if (key.family < inet_struct.of(VARDATA_ANY(query)).family) {
          return BoolGetDatum(true);
        }
        break;
      case INETSTRAT_GE:
      case INETSTRAT_GT:
        if (key.family > inet_struct.of(VARDATA_ANY(query)).family) {
          return BoolGetDatum(true);
        }
        break;
      case INETSTRAT_NE:
        return BoolGetDatum(true);
    }
    // For all other cases, we can be sure there is no match
    return BoolGetDatum(false);
  }
  // Check 2: network bit count
  //
  // Network bit count (ip_bits) helps to check leaves for sub network and
  // sup network operators.  At non-leaf nodes, we know every child value
  // has ip_bits >= gk_ip_minbits(key), so we can avoid descending in some
  // cases too.
  switch (strategy) {
    case INETSTRAT_SUB:
      if ((GISTPageOpaqueData.of((PageValidateSpecialPointer(ent.page), ent.page.$add(PageHeaderData.of(ent.page).pd_special))).flags & 1) !== 0 && key.minbits <= inet_struct.of(VARDATA_ANY(query)).bits) {
        return BoolGetDatum(false);
      }
      break;
    case INETSTRAT_SUBEQ:
      if ((GISTPageOpaqueData.of((PageValidateSpecialPointer(ent.page), ent.page.$add(PageHeaderData.of(ent.page).pd_special))).flags & 1) !== 0 && key.minbits < inet_struct.of(VARDATA_ANY(query)).bits) {
        return BoolGetDatum(false);
      }
      break;
    case INETSTRAT_SUPEQ:
    case INETSTRAT_EQ:
      if (key.minbits > inet_struct.of(VARDATA_ANY(query)).bits) {
        return BoolGetDatum(false);
      }
      break;
    case INETSTRAT_SUP:
      if (key.minbits >= inet_struct.of(VARDATA_ANY(query)).bits) {
        return BoolGetDatum(false);
      }
      break;
  }
  // Check 3: common network bits
  //
  // Compare available common prefix bits to the query, but not beyond
  // either the query's netmask or the minimum netmask among the represented
  // values.  If these bits don't match the query, we have our answer (and
  // may or may not need to descend, depending on the operator).  If they do
  // match, and we are not at a leaf, we descend in all cases.
  //
  // Note this is the final check for operators that only consider the
  // network part of the address.
  minbits = key.commonbits < key.minbits ? key.commonbits : key.minbits;
  minbits = minbits < inet_struct.of(VARDATA_ANY(query)).bits ? minbits : inet_struct.of(VARDATA_ANY(query)).bits;
  order = bitncmp(key.ipaddr, inet_struct.of(VARDATA_ANY(query)).ipaddr, minbits);
  switch (strategy) {
    case INETSTRAT_SUB:
    case INETSTRAT_SUBEQ:
    case INETSTRAT_OVERLAPS:
    case INETSTRAT_SUPEQ:
    case INETSTRAT_SUP:
      return BoolGetDatum(order === 0);
    case INETSTRAT_LT:
    case INETSTRAT_LE:
      if (order > 0) {
        return BoolGetDatum(false);
      }
      if (order < 0 || (GISTPageOpaqueData.of((PageValidateSpecialPointer(ent.page), ent.page.$add(PageHeaderData.of(ent.page).pd_special))).flags & 1) === 0) {
        return BoolGetDatum(true);
      }
      break;
    case INETSTRAT_EQ:
      if (order !== 0) {
        return BoolGetDatum(false);
      }
      if ((GISTPageOpaqueData.of((PageValidateSpecialPointer(ent.page), ent.page.$add(PageHeaderData.of(ent.page).pd_special))).flags & 1) === 0) {
        return BoolGetDatum(true);
      }
      break;
    case INETSTRAT_GE:
    case INETSTRAT_GT:
      if (order < 0) {
        return BoolGetDatum(false);
      }
      if (order > 0 || (GISTPageOpaqueData.of((PageValidateSpecialPointer(ent.page), ent.page.$add(PageHeaderData.of(ent.page).pd_special))).flags & 1) === 0) {
        return BoolGetDatum(true);
      }
      break;
    case INETSTRAT_NE:
      if (order !== 0 || (GISTPageOpaqueData.of((PageValidateSpecialPointer(ent.page), ent.page.$add(PageHeaderData.of(ent.page).pd_special))).flags & 1) === 0) {
        return BoolGetDatum(true);
      }
      break;
  }
  // Remaining checks are only for leaves and basic comparison strategies.
  // See network_cmp_internal() in network.c for the implementation we need
  // to match.  Note that in a leaf key, commonbits should equal the address
  // length, so we compared the whole network parts above.
  // Check 4: network bit count
  //
  // Next step is to compare netmask widths.
  switch (strategy) {
    case INETSTRAT_LT:
    case INETSTRAT_LE:
      if (key.minbits < inet_struct.of(VARDATA_ANY(query)).bits) {
        return BoolGetDatum(true);
      }
      if (key.minbits > inet_struct.of(VARDATA_ANY(query)).bits) {
        return BoolGetDatum(false);
      }
      break;
    case INETSTRAT_EQ:
      if (key.minbits !== inet_struct.of(VARDATA_ANY(query)).bits) {
        return BoolGetDatum(false);
      }
      break;
    case INETSTRAT_GE:
    case INETSTRAT_GT:
      if (key.minbits > inet_struct.of(VARDATA_ANY(query)).bits) {
        return BoolGetDatum(true);
      }
      if (key.minbits < inet_struct.of(VARDATA_ANY(query)).bits) {
        return BoolGetDatum(false);
      }
      break;
    case INETSTRAT_NE:
      if (key.minbits !== inet_struct.of(VARDATA_ANY(query)).bits) {
        return BoolGetDatum(true);
      }
      break;
  }
  // Check 5: whole address
  //
  // Netmask bit counts are the same, so check all the address bits.
  order = bitncmp(key.ipaddr, inet_struct.of(VARDATA_ANY(query)).ipaddr, key.family === 3 ? 128 : 32);
  switch (strategy) {
    case INETSTRAT_LT:
      return BoolGetDatum(order < 0);
    case INETSTRAT_LE:
      return BoolGetDatum(order <= 0);
    case INETSTRAT_EQ:
      return BoolGetDatum(order === 0);
    case INETSTRAT_GE:
      return BoolGetDatum(order >= 0);
    case INETSTRAT_GT:
      return BoolGetDatum(order > 0);
    case INETSTRAT_NE:
      return BoolGetDatum(order !== 0);
  }
  throw elog(21, $c, 328, 'inet_gist_consistent')("unknown strategy for inet GiST");
  return BoolGetDatum(false); // keep compiler quiet
}

/**
 * Calculate parameters of the union of some GistInetKeys.
 *
 * Examine the keys in elements m..n inclusive of the GISTENTRY array,
 * and compute these output parameters:
 * *minfamily_p = minimum IP address family number
 * *maxfamily_p = maximum IP address family number
 * *minbits_p = minimum netmask width
 * *commonbits_p = number of leading bits in common among the addresses
 *
 * minbits and commonbits are forced to zero if there's more than one
 * address family.
 */
export function calc_inet_union_params(ent: GISTENTRY, m: number, n: number, minfamily_p: Arr<number>, maxfamily_p: Arr<number>, minbits_p: Arr<number>, commonbits_p: Arr<number>): void {
  let minfamily: number = 0;
  let maxfamily: number = 0;
  let minbits: number = 0;
  let commonbits: number = 0;
  let addr: Ptr = null;
  let tmp: GistInetKey = null;
  let i: number = 0;
  // Must be at least one key.
  // Initialize variables using the first key.
  tmp = GistInetKey.of(DatumGetPointer(GISTENTRY.at(ent, m).key));
  minfamily = maxfamily = tmp.family;
  minbits = tmp.minbits;
  commonbits = tmp.commonbits;
  addr = tmp.ipaddr;
  // Scan remaining keys.
  for (i = m + 1; i <= n; i++) {
    tmp = GistInetKey.of(DatumGetPointer(GISTENTRY.at(ent, i).key));
    // Determine range of family numbers
    if (minfamily > tmp.family) {
      minfamily = tmp.family;
    }
    if (maxfamily < tmp.family) {
      maxfamily = tmp.family;
    }
    // Find minimum minbits
    if (minbits > tmp.minbits) {
      minbits = tmp.minbits;
    }
    // Find minimum number of bits in common
    if (commonbits > tmp.commonbits) {
      commonbits = tmp.commonbits;
    }
    if (commonbits > 0) {
      commonbits = bitncommon(addr, tmp.ipaddr, commonbits);
    }
  }
  // Force minbits/commonbits to zero if more than one family.
  if (minfamily !== maxfamily) {
    minbits = commonbits = 0;
  }
  minfamily_p[0] = minfamily;
  maxfamily_p[0] = maxfamily;
  minbits_p[0] = minbits;
  commonbits_p[0] = commonbits;
}

/**
 * Same as above, but the GISTENTRY elements to examine are those with
 * indices listed in the offsets[] array.
 */
export function calc_inet_union_params_indexed(ent: GISTENTRY, offsets: Arr<OffsetNumber>, noffsets: number, minfamily_p: Arr<number>, maxfamily_p: Arr<number>, minbits_p: Arr<number>, commonbits_p: Arr<number>): void {
  let minfamily: number = 0;
  let maxfamily: number = 0;
  let minbits: number = 0;
  let commonbits: number = 0;
  let addr: Ptr = null;
  let tmp: GistInetKey = null;
  let i: number = 0;
  // Must be at least one key.
  // Initialize variables using the first key.
  tmp = GistInetKey.of(DatumGetPointer(GISTENTRY.at(ent, offsets[0]).key));
  minfamily = maxfamily = tmp.family;
  minbits = tmp.minbits;
  commonbits = tmp.commonbits;
  addr = tmp.ipaddr;
  // Scan remaining keys.
  for (i = 1; i < noffsets; i++) {
    tmp = GistInetKey.of(DatumGetPointer(GISTENTRY.at(ent, offsets[i]).key));
    // Determine range of family numbers
    if (minfamily > tmp.family) {
      minfamily = tmp.family;
    }
    if (maxfamily < tmp.family) {
      maxfamily = tmp.family;
    }
    // Find minimum minbits
    if (minbits > tmp.minbits) {
      minbits = tmp.minbits;
    }
    // Find minimum number of bits in common
    if (commonbits > tmp.commonbits) {
      commonbits = tmp.commonbits;
    }
    if (commonbits > 0) {
      commonbits = bitncommon(addr, tmp.ipaddr, commonbits);
    }
  }
  // Force minbits/commonbits to zero if more than one family.
  if (minfamily !== maxfamily) {
    minbits = commonbits = 0;
  }
  minfamily_p[0] = minfamily;
  maxfamily_p[0] = maxfamily;
  minbits_p[0] = minbits;
  commonbits_p[0] = commonbits;
}

/**
 * Construct a GistInetKey representing a union value.
 *
 * Inputs are the family/minbits/commonbits values to use, plus a pointer to
 * the address field of one of the union inputs.  (Since we're going to copy
 * just the bits-in-common, it doesn't matter which one.)
 */
export function build_inet_union_key(family: number, minbits: number, commonbits: number, addr: Ptr): GistInetKey {
  let result: GistInetKey = null;
  // Make sure any unused bits are zeroed.
  result = GistInetKey.palloc();
  result.family = family & 0xff;
  result.minbits = minbits & 0xff;
  result.commonbits = commonbits & 0xff;
  // Clone appropriate bytes of the address.
  if (commonbits > 0) {
    memcpy(result.ipaddr, addr, Math.trunc((commonbits + 7) / 8));
  }
  // Clean any unwanted bits in the last partial byte.
  if (commonbits % 8 !== 0) {
    result.ipaddr$put(Math.trunc(commonbits / 8), (result.ipaddr$at(Math.trunc(commonbits / 8)) & ~(0xff >> commonbits % 8)) & 0xff);
  }
  // Set varlena header correctly.
  SET_VARSIZE_SHORT(result, 4 /* ipaddr */ + (result.family === 3 ? 16 : 4));
  return result;
}

/**
 * The GiST union function
 *
 * See comments at head of file for the definition of the union.
 */
export function inet_gist_union(fcinfo: FunctionCallInfoBaseData): Datum {
  const entryvec: GistEntryVector = DatumGetPointer(fcinfo.args[0].value);
  const ent: GISTENTRY = firstOf(entryvec.vector);
  const minfamily = [0];
  const maxfamily = [0];
  const minbits = [0];
  const commonbits = [0];
  let addr: Ptr = null;
  let tmp: GistInetKey = null;
  let result: GistInetKey = null;
  // Determine parameters of the union.
  calc_inet_union_params(ent, 0, entryvec.n - 1, minfamily, maxfamily, minbits, commonbits);
  // If more than one family, emit family number zero.
  if (minfamily[0] !== maxfamily[0]) {
    minfamily[0] = 0;
  }
  // Initialize address using the first key.
  tmp = GistInetKey.of(DatumGetPointer(ent.key));
  addr = tmp.ipaddr;
  // Construct the union value.
  result = build_inet_union_key(minfamily[0], minbits[0], commonbits[0], addr);
  return result ?? 0;
}

/**
 * The GiST compress function
 *
 * Convert an inet value to GistInetKey.
 */
export function inet_gist_compress(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  let retval: GISTENTRY = null;
  if (entry.leafkey) {
    retval = new GISTENTRY();
    if (DatumGetPointer(entry.key) !== null) {
      const in_: inet = DatumGetInetPP(entry.key);
      let r: GistInetKey = null;
      r = GistInetKey.palloc();
      r.family = inet_struct.of(VARDATA_ANY(in_)).family;
      r.minbits = inet_struct.of(VARDATA_ANY(in_)).bits;
      r.commonbits = (r.family === 3 ? 128 : 32) & 0xff;
      memcpy(r.ipaddr, inet_struct.of(VARDATA_ANY(in_)).ipaddr, r.family === 3 ? 16 : 4);
      SET_VARSIZE_SHORT(r, 4 /* ipaddr */ + (r.family === 3 ? 16 : 4));
      retval.key = r ?? 0;
      retval.rel = entry.rel;
      retval.page = entry.page;
      retval.offset = entry.offset;
      retval.leafkey = false;
    } else {
      retval.key = 0;
      retval.rel = entry.rel;
      retval.page = entry.page;
      retval.offset = entry.offset;
      retval.leafkey = false;
    }
  } else {
    retval = entry;
  }
  return retval ?? 0;
}

// We do not need a decompress function, because the other GiST inet
// support functions work with the GistInetKey representation.

/**
 * The GiST fetch function
 *
 * Reconstruct the original inet datum from a GistInetKey.
 */
export function inet_gist_fetch(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const key: GistInetKey = GistInetKey.of(DatumGetPointer(entry.key));
  let retval: GISTENTRY = null;
  let dst: inet = null;
  dst = inet.palloc();
  inet_struct.of(VARDATA_ANY(dst)).family = key.family;
  inet_struct.of(VARDATA_ANY(dst)).bits = key.minbits;
  memcpy(inet_struct.of(VARDATA_ANY(dst)).ipaddr, key.ipaddr, inet_struct.of(VARDATA_ANY(dst)).family === 2 ? 4 : 16);
  SET_VARSIZE(dst, 6 + (inet_struct.of(VARDATA_ANY(dst)).family === 2 ? 4 : 16));
  retval = new GISTENTRY();
  retval.key = InetPGetDatum(dst);
  retval.rel = entry.rel;
  retval.page = entry.page;
  retval.offset = entry.offset;
  retval.leafkey = false;
  return retval ?? 0;
}

/**
 * The GiST page split penalty function
 *
 * Charge a large penalty if address family doesn't match, or a somewhat
 * smaller one if the new value would degrade the union's minbits
 * (minimum netmask width).  Otherwise, penalty is inverse of the
 * new number of common address bits.
 */
export function inet_gist_penalty(fcinfo: FunctionCallInfoBaseData): Datum {
  const origent: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const newent: GISTENTRY = DatumGetPointer(fcinfo.args[1].value);
  const penalty: Arr<number> = asArr(DatumGetPointer(fcinfo.args[2].value), "f32");
  const orig: GistInetKey = GistInetKey.of(DatumGetPointer(origent.key));
  const new_: GistInetKey = GistInetKey.of(DatumGetPointer(newent.key));
  let commonbits: number = 0;
  if (orig.family === new_.family) {
    if (orig.minbits <= new_.minbits) {
      commonbits = bitncommon(orig.ipaddr, new_.ipaddr, orig.commonbits < new_.commonbits ? orig.commonbits : new_.commonbits);
      if (commonbits > 0) {
        penalty[0] = Math.fround(1 / Math.fround(commonbits));
      } else {
        penalty[0] = Math.fround(2);
      }
    } else {
      penalty[0] = Math.fround(3);
    }
  } else {
    penalty[0] = Math.fround(4);
  }
  return penalty ?? 0;
}

/**
 * The GiST PickSplit method
 *
 * There are two ways to split. First one is to split by address families,
 * if there are multiple families appearing in the input.
 *
 * The second and more common way is to split by addresses. To achieve this,
 * determine the number of leading bits shared by all the keys, then split on
 * the next bit.  (We don't currently consider the netmask widths while doing
 * this; should we?)  If we fail to get a nontrivial split that way, split
 * 50-50.
 */
export function inet_gist_picksplit(fcinfo: FunctionCallInfoBaseData): Datum {
  const entryvec: GistEntryVector = DatumGetPointer(fcinfo.args[0].value);
  const splitvec: GIST_SPLITVEC = DatumGetPointer(fcinfo.args[1].value);
  const ent: GISTENTRY = firstOf(entryvec.vector);
  const minfamily = [0];
  const maxfamily = [0];
  const minbits = [0];
  const commonbits = [0];
  let addr: Ptr = null;
  let tmp: GistInetKey = null;
  let left_union: GistInetKey = null;
  let right_union: GistInetKey = null;
  let maxoff: number = 0;
  let nbytes: number = 0;
  let i: OffsetNumber = 0;
  let left: Arr<OffsetNumber> = null;
  let right: Arr<OffsetNumber> = null;
  maxoff = entryvec.n - 1;
  nbytes = (maxoff + 1) * 2 | 0;
  left = allocArr("u16", nbytes);
  right = allocArr("u16", nbytes);
  splitvec.spl_left = left;
  splitvec.spl_right = right;
  splitvec.spl_nleft = 0;
  splitvec.spl_nright = 0;
  // Determine parameters of the union of all the inputs.
  calc_inet_union_params(ent, FirstOffsetNumber, maxoff, minfamily, maxfamily, minbits, commonbits);
  if (minfamily[0] !== maxfamily[0]) {
    // Multiple families, so split by family.
    for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
      // If there's more than 2 families, all but maxfamily go into the
      // left union.  This could only happen if the inputs include some
      // IPv4, some IPv6, and some already-multiple-family unions.
      tmp = GistInetKey.of(DatumGetPointer(GISTENTRY.at(ent, i).key));
      if (tmp.family !== maxfamily[0]) {
        left[splitvec.spl_nleft++] = i;
      } else {
        right[splitvec.spl_nright++] = i;
      }
    }
  } else {
    // Split on the next bit after the common bits.  If that yields a
    // trivial split, try the next bit position to the right.  Repeat till
    // success; or if we run out of bits, do an arbitrary 50-50 split.
    const maxbits: number = minfamily[0] === 3 ? 128 : 32;
    while (commonbits[0] < maxbits) {
      // Split using the commonbits'th bit position.
      const bitbyte: number = Math.trunc(commonbits[0] / 8);
      const bitmask: number = 0x80 >> commonbits[0] % 8;
      splitvec.spl_nleft = splitvec.spl_nright = 0;
      for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
        tmp = GistInetKey.of(DatumGetPointer(GISTENTRY.at(ent, i).key));
        addr = tmp.ipaddr;
        if ((addr.$m.u8[addr.$o + bitbyte] & bitmask) === 0) {
          left[splitvec.spl_nleft++] = i;
        } else {
          right[splitvec.spl_nright++] = i;
        }
      }
      if (splitvec.spl_nleft > 0 && splitvec.spl_nright > 0) {
        break;
      }
      // success
      commonbits[0]++;
    }
    if (commonbits[0] >= maxbits) {
      // Failed ... do a 50-50 split.
      splitvec.spl_nleft = splitvec.spl_nright = 0;
      for (i = FirstOffsetNumber; i <= Math.trunc(maxoff / 2); i = 1 + i & 0xffff) {
        left[splitvec.spl_nleft++] = i;
      }
      for (; i <= maxoff; i = 1 + i & 0xffff) {
        right[splitvec.spl_nright++] = i;
      }
    }
  }
  // Compute the union value for each side from scratch.  In most cases we
  // could approximate the union values with what we already know, but this
  // ensures that each side has minbits and commonbits set as high as
  // possible.
  calc_inet_union_params_indexed(ent, left, splitvec.spl_nleft, minfamily, maxfamily, minbits, commonbits);
  if (minfamily[0] !== maxfamily[0]) {
    minfamily[0] = 0;
  }
  tmp = GistInetKey.of(DatumGetPointer(GISTENTRY.at(ent, left[0]).key));
  addr = tmp.ipaddr;
  left_union = build_inet_union_key(minfamily[0], minbits[0], commonbits[0], addr);
  splitvec.spl_ldatum = left_union ?? 0;
  calc_inet_union_params_indexed(ent, right, splitvec.spl_nright, minfamily, maxfamily, minbits, commonbits);
  if (minfamily[0] !== maxfamily[0]) {
    minfamily[0] = 0;
  }
  tmp = GistInetKey.of(DatumGetPointer(GISTENTRY.at(ent, right[0]).key));
  addr = tmp.ipaddr;
  right_union = build_inet_union_key(minfamily[0], minbits[0], commonbits[0], addr);
  splitvec.spl_rdatum = right_union ?? 0;
  return splitvec ?? 0;
}

/** The GiST equality function */
export function inet_gist_same(fcinfo: FunctionCallInfoBaseData): Datum {
  const left: GistInetKey = GistInetKey.of(DatumGetPointer(fcinfo.args[0].value));
  const right: GistInetKey = GistInetKey.of(DatumGetPointer(fcinfo.args[1].value));
  const result: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[2].value), "bool");
  result[0] = left.family === right.family && left.minbits === right.minbits && left.commonbits === right.commonbits && memcmp(left.ipaddr, right.ipaddr, left.family === 3 ? 16 : 4) === 0;
  return result ?? 0;
}
