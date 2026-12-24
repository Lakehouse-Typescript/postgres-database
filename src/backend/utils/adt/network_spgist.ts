// network_spgist.c
//   SP-GiST support for network types.
//
// We split inet index entries first by address family (IPv4 or IPv6).
// If the entries below a given inner tuple are all of the same family,
// we identify their common prefix and split by the next bit of the address,
// and by whether their masklens exceed the length of the common prefix.
//
// An inner tuple that has both IPv4 and IPv6 children has a null prefix
// and exactly two nodes, the first being for IPv4 and the second for IPv6.
//
// Otherwise, the prefix is a CIDR value representing the common prefix,
// and there are exactly four nodes.  Node numbers 0 and 1 are for addresses
// with the same masklen as the prefix, while node numbers 2 and 3 are for
// addresses with larger masklen.  (We do not allow a tuple to contain
// entries with masklen smaller than its prefix's.)  Node numbers 0 and 1
// are distinguished by the next bit of the address after the common prefix,
// and likewise for node numbers 2 and 3.  If there are no more bits in
// the address family, everything goes into node 0 (which will probably
// lead to creating an allTheSame tuple).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/utils/adt/network_spgist.c
import { bitncmp, bitncommon, cidr_set_masklen_internal } from './network.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { spgMatchNode, spgSplitTuple } from '../../../include/access/spgist.ts';
import { RTEqualStrategyNumber, RTGreaterEqualStrategyNumber, RTGreaterStrategyNumber, RTLessEqualStrategyNumber, RTLessStrategyNumber, RTNotEqualStrategyNumber, RTSubEqualStrategyNumber, RTSubStrategyNumber, RTSuperEqualStrategyNumber, RTSuperStrategyNumber } from '../../../include/access/stratnum.ts';
import { CIDROID, VOIDOID } from '../../../include/catalog/pg_type_d.ts';
import { PGSQL_AF_INET, PGSQL_AF_INET6, inet_struct } from '../../../include/utils/inet.ts';
import { DatumGetInetPP, InetPGetDatum } from '../../../include/utils/inet.inline.ts';
import { Datum, newArray, numbers } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetPointer, VARDATA_ANY } from '../../../runtime/datum.ts';
import type { spgChooseIn, spgChooseOut, spgConfigOut, spgInnerConsistentIn, spgInnerConsistentOut, spgLeafConsistentIn, spgLeafConsistentOut, spgPickSplitIn, spgPickSplitOut } from '../../../include/access/spgist.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { inet } from '../../../include/utils/inet.ts';

/** The SP-GiST configuration function */
export function inet_spg_config(fcinfo: FunctionCallInfoBaseData): Datum {
  const cfg: spgConfigOut = DatumGetPointer(fcinfo.args[1].value);
  cfg.prefixType = CIDROID;
  cfg.labelType = VOIDOID;
  cfg.canReturnData = true;
  cfg.longValuesOK = false;
  return 0;
}

/** The SP-GiST choose function */
export function inet_spg_choose(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgChooseIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgChooseOut = DatumGetPointer(fcinfo.args[1].value);
  const val: inet = DatumGetInetPP(in_.datum);
  let prefix: inet = null;
  let commonbits: number = 0;
  // If we're looking at a tuple that splits by address family, choose the
  // appropriate subnode.
  if (!in_.hasPrefix) {
    // allTheSame isn't possible for such a tuple
    out.resultType = spgMatchNode;
    out.result.matchNode.nodeN = inet_struct.of(VARDATA_ANY(val)).family === PGSQL_AF_INET ? 0 : 1;
    out.result.matchNode.restDatum = InetPGetDatum(val);
    return 0;
  }
  // Else it must split by prefix
  prefix = DatumGetInetPP(in_.prefixDatum);
  commonbits = inet_struct.of(VARDATA_ANY(prefix)).bits;
  // We cannot put addresses from different families under the same inner
  // node, so we have to split if the new value's family is different.
  if (inet_struct.of(VARDATA_ANY(val)).family !== inet_struct.of(VARDATA_ANY(prefix)).family) {
    // Set up 2-node tuple
    out.resultType = spgSplitTuple;
    out.result.splitTuple.prefixHasPrefix = false;
    out.result.splitTuple.prefixNNodes = 2;
    out.result.splitTuple.prefixNodeLabels = null;
    // Identify which node the existing data goes into
    out.result.splitTuple.childNodeN = inet_struct.of(VARDATA_ANY(prefix)).family === PGSQL_AF_INET ? 0 : 1;
    out.result.splitTuple.postfixHasPrefix = true;
    out.result.splitTuple.postfixPrefixDatum = InetPGetDatum(prefix);
    return 0;
  }
  // If the new value does not match the existing prefix, we have to split.
  if (inet_struct.of(VARDATA_ANY(val)).bits < commonbits || bitncmp(inet_struct.of(VARDATA_ANY(prefix)).ipaddr, inet_struct.of(VARDATA_ANY(val)).ipaddr, commonbits) !== 0) {
    // Determine new prefix length for the split tuple
    commonbits = bitncommon(inet_struct.of(VARDATA_ANY(prefix)).ipaddr, inet_struct.of(VARDATA_ANY(val)).ipaddr, inet_struct.of(VARDATA_ANY(val)).bits < commonbits ? inet_struct.of(VARDATA_ANY(val)).bits : commonbits);
    // Set up 4-node tuple
    out.resultType = spgSplitTuple;
    out.result.splitTuple.prefixHasPrefix = true;
    out.result.splitTuple.prefixPrefixDatum = InetPGetDatum(cidr_set_masklen_internal(val, commonbits));
    out.result.splitTuple.prefixNNodes = 4;
    out.result.splitTuple.prefixNodeLabels = null;
    // Identify which node the existing data goes into
    out.result.splitTuple.childNodeN = inet_spg_node_number(prefix, commonbits);
    out.result.splitTuple.postfixHasPrefix = true;
    out.result.splitTuple.postfixPrefixDatum = InetPGetDatum(prefix);
    return 0;
  }
  // All OK, choose the node to descend into.  (If this tuple is marked
  // allTheSame, the core code will ignore our choice of nodeN; but we need
  // not account for that case explicitly here.)
  out.resultType = spgMatchNode;
  out.result.matchNode.nodeN = inet_spg_node_number(val, commonbits);
  out.result.matchNode.restDatum = InetPGetDatum(val);
  return 0;
}

/** The GiST PickSplit method */
export function inet_spg_picksplit(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgPickSplitIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgPickSplitOut = DatumGetPointer(fcinfo.args[1].value);
  let prefix: inet = null;
  let tmp: inet = null;
  let i: number = 0;
  let commonbits: number = 0;
  let differentFamilies: boolean = false;
  // Initialize the prefix with the first item
  prefix = DatumGetInetPP(in_.datums[0]);
  commonbits = inet_struct.of(VARDATA_ANY(prefix)).bits;
  // Examine remaining items to discover minimum common prefix length
  for (i = 1; i < in_.nTuples; i++) {
    tmp = DatumGetInetPP(in_.datums[i]);
    if (inet_struct.of(VARDATA_ANY(tmp)).family !== inet_struct.of(VARDATA_ANY(prefix)).family) {
      differentFamilies = true;
      break;
    }
    if (inet_struct.of(VARDATA_ANY(tmp)).bits < commonbits) {
      commonbits = inet_struct.of(VARDATA_ANY(tmp)).bits;
    }
    commonbits = bitncommon(inet_struct.of(VARDATA_ANY(prefix)).ipaddr, inet_struct.of(VARDATA_ANY(tmp)).ipaddr, commonbits);
    if (commonbits === 0) {
      break;
    }
  }
  // Don't need labels; allocate output arrays
  out.nodeLabels = null;
  out.mapTuplesToNodes = numbers(Int32Array, in_.nTuples);
  out.leafTupleDatums = newArray<Datum>(in_.nTuples, 0);
  if (differentFamilies) {
    // Set up 2-node tuple
    out.hasPrefix = false;
    out.nNodes = 2;
    for (i = 0; i < in_.nTuples; i++) {
      tmp = DatumGetInetPP(in_.datums[i]);
      out.mapTuplesToNodes[i] = inet_struct.of(VARDATA_ANY(tmp)).family === PGSQL_AF_INET ? 0 : 1;
      out.leafTupleDatums[i] = InetPGetDatum(tmp);
    }
  } else {
    // Set up 4-node tuple
    out.hasPrefix = true;
    out.prefixDatum = InetPGetDatum(cidr_set_masklen_internal(prefix, commonbits));
    out.nNodes = 4;
    for (i = 0; i < in_.nTuples; i++) {
      tmp = DatumGetInetPP(in_.datums[i]);
      out.mapTuplesToNodes[i] = inet_spg_node_number(tmp, commonbits);
      out.leafTupleDatums[i] = InetPGetDatum(tmp);
    }
  }
  return 0;
}

/** The SP-GiST query consistency check for inner tuples */
export function inet_spg_inner_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgInnerConsistentIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgInnerConsistentOut = DatumGetPointer(fcinfo.args[1].value);
  let i: number = 0;
  let which: number = 0;
  if (!in_.hasPrefix) {
    // Identify which child nodes need to be visited
    which = 3;
    for (i = 0; i < in_.nkeys; i++) {
      const strategy: StrategyNumber = ScanKeyData.at(in_.scankeys, i).sk_strategy;
      const argument: inet = DatumGetInetPP(ScanKeyData.at(in_.scankeys, i).sk_argument);
      switch (strategy) {
        case RTLessStrategyNumber:
        case RTLessEqualStrategyNumber:
          if (inet_struct.of(VARDATA_ANY(argument)).family === PGSQL_AF_INET) {
            which &= 1;
          }
          break;
        case RTGreaterEqualStrategyNumber:
        case RTGreaterStrategyNumber:
          if (inet_struct.of(VARDATA_ANY(argument)).family === PGSQL_AF_INET6) {
            which &= 2;
          }
          break;
        case RTNotEqualStrategyNumber:
          break;
        default:
          // all other ops can only match addrs of same family
          if (inet_struct.of(VARDATA_ANY(argument)).family === PGSQL_AF_INET) {
            which &= 1;
          } else {
            which &= 2;
          }
          break;
      }
    }
  } else if (!in_.allTheSame) {
    // Identify which child nodes need to be visited
    which = inet_spg_consistent_bitmap(DatumGetInetPP(in_.prefixDatum), in_.nkeys, in_.scankeys, false);
  } else {
    // Must visit all nodes; we assume there are less than 32 of 'em
    which = -1;
  }
  out.nNodes = 0;
  if (which) {
    out.nodeNumbers = numbers(Int32Array, in_.nNodes);
    for (i = 0; i < in_.nNodes; i++) {
      if (which & 1 << i) {
        out.nodeNumbers[out.nNodes] = i;
        out.nNodes++;
      }
    }
  }
  return 0;
}

/** The SP-GiST query consistency check for leaf tuples */
export function inet_spg_leaf_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgLeafConsistentIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgLeafConsistentOut = DatumGetPointer(fcinfo.args[1].value);
  const leaf: inet = DatumGetInetPP(in_.leafDatum);
  // All tests are exact.
  out.recheck = false;
  // Leaf is what it is...
  out.leafValue = InetPGetDatum(leaf);
  // Use common code to apply the tests.
  return BoolGetDatum(inet_spg_consistent_bitmap(leaf, in_.nkeys, in_.scankeys, true) !== 0);
}

/**
 * Calculate node number (within a 4-node, single-family inner index tuple)
 *
 * The value must have the same family as the node's prefix, and
 * commonbits is the mask length of the prefix.  We use even or odd
 * nodes according to the next address bit after the commonbits,
 * and low or high nodes according to whether the value's mask length
 * is larger than commonbits.
 */
export function inet_spg_node_number(val: inet, commonbits: number): number {
  let nodeN: number = 0;
  if (commonbits < (inet_struct.of(VARDATA_ANY(val)).family === 2 ? 32 : 128) && (inet_struct.of(VARDATA_ANY(val)).ipaddr$at(Math.trunc(commonbits / 8)) & 1 << 7 - commonbits % 8) !== 0) {
    nodeN |= 1;
  }
  if (commonbits < inet_struct.of(VARDATA_ANY(val)).bits) {
    nodeN |= 2;
  }
  return nodeN;
}

/**
 * Calculate bitmap of node numbers that are consistent with the query
 *
 * This can be used either at a 4-way inner tuple, or at a leaf tuple.
 * In the latter case, we should return a boolean result (0 or 1)
 * not a bitmap.
 *
 * This definition is pretty odd, but the inner and leaf consistency checks
 * are mostly common and it seems best to keep them in one function.
 */
export function inet_spg_consistent_bitmap(prefix: inet, nkeys: number, scankeys: ScanKeyData, leaf: boolean): number {
  let bitmap: number = 0;
  let commonbits: number = 0;
  let i: number = 0;
  // Initialize result to allow visiting all children
  if (leaf) {
    bitmap = 1;
  } else {
    bitmap = 15;
  }
  commonbits = inet_struct.of(VARDATA_ANY(prefix)).bits;
  for (i = 0; i < nkeys; i++) {
    const argument: inet = DatumGetInetPP(ScanKeyData.at(scankeys, i).sk_argument);
    const strategy: StrategyNumber = ScanKeyData.at(scankeys, i).sk_strategy;
    let order: number = 0;
    // Check 0: different families
    //
    // Matching families do not help any of the strategies.
    if (inet_struct.of(VARDATA_ANY(argument)).family !== inet_struct.of(VARDATA_ANY(prefix)).family) {
      switch (strategy) {
        case RTLessStrategyNumber:
        case RTLessEqualStrategyNumber:
          if (inet_struct.of(VARDATA_ANY(argument)).family < inet_struct.of(VARDATA_ANY(prefix)).family) {
            bitmap = 0;
          }
          break;
        case RTGreaterEqualStrategyNumber:
        case RTGreaterStrategyNumber:
          if (inet_struct.of(VARDATA_ANY(argument)).family > inet_struct.of(VARDATA_ANY(prefix)).family) {
            bitmap = 0;
          }
          break;
        case RTNotEqualStrategyNumber:
          break;
        default:
          // For all other cases, we can be sure there is no match
          bitmap = 0;
          break;
      }
      if (bitmap === 0) {
        break;
      }
      // Other checks make no sense with different families.
      continue;
    }
    // Check 1: network bit count
    //
    // Network bit count (ip_bits) helps to check leaves for sub network
    // and sup network operators.  At non-leaf nodes, we know every child
    // value has greater ip_bits, so we can avoid descending in some cases
    // too.
    //
    // This check is less expensive than checking the address bits, so we
    // are doing this before, but it has to be done after for the basic
    // comparison strategies, because ip_bits only affect their results
    // when the common network bits are the same.
    switch (strategy) {
      case RTSubStrategyNumber:
        if (commonbits <= inet_struct.of(VARDATA_ANY(argument)).bits) {
          bitmap &= 12;
        }
        break;
      case RTSubEqualStrategyNumber:
        if (commonbits < inet_struct.of(VARDATA_ANY(argument)).bits) {
          bitmap &= 12;
        }
        break;
      case RTSuperStrategyNumber:
        if (commonbits === inet_struct.of(VARDATA_ANY(argument)).bits - 1) {
          bitmap &= 3;
        } else if (commonbits >= inet_struct.of(VARDATA_ANY(argument)).bits) {
          bitmap = 0;
        }
        break;
      case RTSuperEqualStrategyNumber:
        if (commonbits === inet_struct.of(VARDATA_ANY(argument)).bits) {
          bitmap &= 3;
        } else if (commonbits > inet_struct.of(VARDATA_ANY(argument)).bits) {
          bitmap = 0;
        }
        break;
      case RTEqualStrategyNumber:
        if (commonbits < inet_struct.of(VARDATA_ANY(argument)).bits) {
          bitmap &= 12;
        } else if (commonbits === inet_struct.of(VARDATA_ANY(argument)).bits) {
          bitmap &= 3;
        } else {
          bitmap = 0;
        }
        break;
    }
    if (bitmap === 0) {
      break;
    }
    // Check 2: common network bits
    //
    // Compare available common prefix bits to the query, but not beyond
    // either the query's netmask or the minimum netmask among the
    // represented values.  If these bits don't match the query, we can
    // eliminate some cases.
    order = bitncmp(inet_struct.of(VARDATA_ANY(prefix)).ipaddr, inet_struct.of(VARDATA_ANY(argument)).ipaddr, commonbits < inet_struct.of(VARDATA_ANY(argument)).bits ? commonbits : inet_struct.of(VARDATA_ANY(argument)).bits);
    if (order !== 0) {
      switch (strategy) {
        case RTLessStrategyNumber:
        case RTLessEqualStrategyNumber:
          if (order > 0) {
            bitmap = 0;
          }
          break;
        case RTGreaterEqualStrategyNumber:
        case RTGreaterStrategyNumber:
          if (order < 0) {
            bitmap = 0;
          }
          break;
        case RTNotEqualStrategyNumber:
          break;
        default:
          // For all other cases, we can be sure there is no match
          bitmap = 0;
          break;
      }
      if (bitmap === 0) {
        break;
      }
      // Remaining checks make no sense when common bits don't match.
      continue;
    }
    // Check 3: next network bit
    //
    // We can filter out branch 2 or 3 using the next network bit of the
    // argument, if it is available.
    //
    // This check matters for the performance of the search. The results
    // would be correct without it.
    if ((bitmap & 12) !== 0 && commonbits < inet_struct.of(VARDATA_ANY(argument)).bits) {
      let nextbit: number = 0;
      nextbit = inet_struct.of(VARDATA_ANY(argument)).ipaddr$at(Math.trunc(commonbits / 8)) & 1 << 7 - commonbits % 8;
      switch (strategy) {
        case RTLessStrategyNumber:
        case RTLessEqualStrategyNumber:
          if (nextbit === 0) {
            bitmap &= 7;
          }
          break;
        case RTGreaterEqualStrategyNumber:
        case RTGreaterStrategyNumber:
          if (nextbit) {
            bitmap &= 11;
          }
          break;
        case RTNotEqualStrategyNumber:
          break;
        default:
          if (nextbit === 0) {
            bitmap &= 7;
          } else {
            bitmap &= 11;
          }
          break;
      }
      if (bitmap === 0) {
        break;
      }
    }
    // Remaining checks are only for the basic comparison strategies. This
    // test relies on the strategy number ordering defined in stratnum.h.
    if (strategy < RTEqualStrategyNumber || strategy > RTGreaterEqualStrategyNumber) {
      continue;
    }
    // Check 4: network bit count
    //
    // At this point, we know that the common network bits of the prefix
    // and the argument are the same, so we can go forward and check the
    // ip_bits.
    switch (strategy) {
      case RTLessStrategyNumber:
      case RTLessEqualStrategyNumber:
        if (commonbits === inet_struct.of(VARDATA_ANY(argument)).bits) {
          bitmap &= 3;
        } else if (commonbits > inet_struct.of(VARDATA_ANY(argument)).bits) {
          bitmap = 0;
        }
        break;
      case RTGreaterEqualStrategyNumber:
      case RTGreaterStrategyNumber:
        if (commonbits < inet_struct.of(VARDATA_ANY(argument)).bits) {
          bitmap &= 12;
        }
        break;
    }
    if (bitmap === 0) {
      break;
    }
    // Remaining checks don't make sense with different ip_bits.
    if (commonbits !== inet_struct.of(VARDATA_ANY(argument)).bits) {
      continue;
    }
    // Check 5: next host bit
    //
    // We can filter out branch 0 or 1 using the next host bit of the
    // argument, if it is available.
    //
    // This check matters for the performance of the search. The results
    // would be correct without it.  There is no point in running it for
    // leafs as we have to check the whole address on the next step.
    if (!leaf && (bitmap & 3) !== 0 && commonbits < (inet_struct.of(VARDATA_ANY(argument)).family === 2 ? 32 : 128)) {
      let nextbit: number = 0;
      nextbit = inet_struct.of(VARDATA_ANY(argument)).ipaddr$at(Math.trunc(commonbits / 8)) & 1 << 7 - commonbits % 8;
      switch (strategy) {
        case RTLessStrategyNumber:
        case RTLessEqualStrategyNumber:
          if (nextbit === 0) {
            bitmap &= 13;
          }
          break;
        case RTGreaterEqualStrategyNumber:
        case RTGreaterStrategyNumber:
          if (nextbit) {
            bitmap &= 14;
          }
          break;
        case RTNotEqualStrategyNumber:
          break;
        default:
          if (nextbit === 0) {
            bitmap &= 13;
          } else {
            bitmap &= 14;
          }
          break;
      }
      if (bitmap === 0) {
        break;
      }
    }
    // Check 6: whole address
    //
    // This is the last check for correctness of the basic comparison
    // strategies.  It's only appropriate at leaf entries.
    if (leaf) {
      // Redo ordering comparison using all address bits
      order = bitncmp(inet_struct.of(VARDATA_ANY(prefix)).ipaddr, inet_struct.of(VARDATA_ANY(argument)).ipaddr, inet_struct.of(VARDATA_ANY(prefix)).family === 2 ? 32 : 128);
      switch (strategy) {
        case RTLessStrategyNumber:
          if (order >= 0) {
            bitmap = 0;
          }
          break;
        case RTLessEqualStrategyNumber:
          if (order > 0) {
            bitmap = 0;
          }
          break;
        case RTEqualStrategyNumber:
          if (order !== 0) {
            bitmap = 0;
          }
          break;
        case RTGreaterEqualStrategyNumber:
          if (order < 0) {
            bitmap = 0;
          }
          break;
        case RTGreaterStrategyNumber:
          if (order <= 0) {
            bitmap = 0;
          }
          break;
        case RTNotEqualStrategyNumber:
          if (order === 0) {
            bitmap = 0;
          }
          break;
      }
      if (bitmap === 0) {
        break;
      }
    }
  }
  return bitmap;
}
