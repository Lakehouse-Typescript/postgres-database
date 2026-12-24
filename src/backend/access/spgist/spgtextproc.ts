// spgtextproc.c
//   implementation of radix tree (compressed trie) over text
//
// In a text_ops SPGiST index, inner tuples can have a prefix which is the
// common prefix of all strings indexed under that tuple.  The node labels
// represent the next byte of the string(s) after the prefix.  Assuming we
// always use the longest possible prefix, we will get more than one node
// label unless the prefix length is restricted by SPGIST_MAX_PREFIX_LENGTH.
//
// To reconstruct the indexed string for any index entry, concatenate the
// inner-tuple prefixes and node labels starting at the root and working
// down to the leaf entry, then append the datum in the leaf entry.
// (While descending the tree, "level" is the number of bytes reconstructed
// so far.)
//
// However, there are two special cases for node labels: -1 indicates that
// there are no more bytes after the prefix-so-far, and -2 indicates that we
// had to split an existing allTheSame tuple (in such a case we have to create
// a node label that doesn't correspond to any string byte).  In either case,
// the node label does not contribute anything to the reconstructed string.
//
// Previously, we used a node label of zero for both special cases, but
// this was problematic because one can't tell whether a string ending at
// the current level can be pushed down into such a child node.  For
// backwards compatibility, we still support such node labels for reading;
// but no new entries will ever be pushed down into a zero-labeled child.
// No new entries ever get pushed into a -2-labeled child, either.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/spgist/spgtextproc.c
import { datumCopy } from '../../utils/adt/datum.ts';
import { pg_newlocale_from_collation } from '../../utils/adt/pg_locale.ts';
import { text_starts_with, varstr_cmp } from '../../utils/adt/varlena.ts';
import { DirectFunctionCall2Coll, pg_detoast_datum_packed } from '../../utils/fmgr/fmgr.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { spgAddNode, spgMatchNode, spgSplitTuple } from '../../../include/access/spgist.ts';
import { BTEqualStrategyNumber, BTGreaterEqualStrategyNumber, BTGreaterStrategyNumber, BTLessEqualStrategyNumber, BTLessStrategyNumber, RTPrefixStrategyNumber } from '../../../include/access/stratnum.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { INT2OID, TEXTOID } from '../../../include/catalog/pg_type_d.ts';
import { pg_cmp_s16 } from '../../../include/common/int.inline.ts';
import { VARATT_SHORT_MAX, VARHDRSZ_SHORT } from '../../../include/varatt.ts';
import { Arr, Datum, Layout, Ptr, Struct, allocObjs, elemAt, memOf, memcmp, memcpy, newArray, numbers, offOf } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetInt16, DatumGetPointer, Int16GetDatum, SET_VARSIZE, SET_VARSIZE_SHORT, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { palloc } from '../../../runtime/memory.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import type { spgChooseIn, spgChooseOut, spgConfigOut, spgInnerConsistentIn, spgInnerConsistentOut, spgLeafConsistentIn, spgLeafConsistentOut, spgPickSplitIn, spgPickSplitOut } from '../../../include/access/spgist.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';

export const SPG_STRATEGY_ADDITION = 10;

/** Struct for sorting values in picksplit */
export class spgNodePtr extends Struct {
  d: Datum = 0;
  i: number = 0;
  c: number = 0;
  $copy(s: any): void { this.d = s.d; this.i = s.i; this.c = s.c; }
  $clear(): void { this.d = 0; this.i = 0; this.c = 0; }
  static at(p: spgNodePtr, i: number): spgNodePtr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["d", 0, "datum", 0], ["i", 8, "i32", 0], ["c", 12, "i16", 0]];
}

/** For error reports. */
const $c = 'spgtextproc.c';

// In the worst case, an inner tuple in a text radix tree could have as many
// as 258 nodes (one for each possible byte value, plus the two special
// cases).  Each node can take 16 bytes on MAXALIGN=8 machines.  The inner
// tuple must fit on an index page of size BLCKSZ.  Rather than assuming we
// know the exact amount of overhead imposed by page headers, tuple headers,
// etc, we leave 100 bytes for that (the actual overhead should be no more
// than 56 bytes at this writing, so there is slop in this number).
// So we can safely create prefixes up to BLCKSZ - 258 * 16 - 100 bytes long.
// Unfortunately, because 258 * 16 is over 4K, there is no safe prefix length
// when BLCKSZ is less than 8K; it is always possible to get "SPGiST inner
// tuple size exceeds maximum" if there are too many distinct next-byte values
// at a given place in the tree.  Since use of nonstandard block sizes appears
// to be negligible in the field, we just live with that fact for now,
// choosing a max prefix size of 32 bytes when BLCKSZ is configured smaller
// than default.

// Strategy for collation aware operator on text is equal to btree strategy
// plus value of 10.
//
// Current collation aware strategies and their corresponding btree strategies:
// 11 BTLessStrategyNumber
// 12 BTLessEqualStrategyNumber
// 14 BTGreaterEqualStrategyNumber
// 15 BTGreaterStrategyNumber

/** Struct for sorting values in picksplit */
export function spg_text_config(fcinfo: FunctionCallInfoBaseData): Datum {
  const cfg: spgConfigOut = DatumGetPointer(fcinfo.args[1].value);
  cfg.prefixType = TEXTOID;
  cfg.labelType = INT2OID;
  cfg.canReturnData = true;
  cfg.longValuesOK = true; // suffixing will shorten long values
  return 0;
}

/**
 * Form a text datum from the given not-necessarily-null-terminated string,
 * using short varlena header format if possible
 */
export function formTextDatum(data: Ptr, datalen: number): Datum {
  let p: Ptr = null;
  p = palloc(datalen + VARHDRSZ);
  if (datalen + VARHDRSZ_SHORT <= VARATT_SHORT_MAX) {
    SET_VARSIZE_SHORT(p, datalen + VARHDRSZ_SHORT);
    if (datalen) {
      memcpy(p.$add(VARHDRSZ_SHORT), data, datalen);
    }
  } else {
    SET_VARSIZE(p, datalen + VARHDRSZ);
    memcpy(p.$add(VARHDRSZ), data, datalen);
  }
  return p ?? 0;
}

/** Find the length of the common prefix of a and b */
export function commonPrefix(a_in: Ptr, b_in: Ptr, lena: number, lenb: number): number {
  let a$ = memOf(a_in), a = offOf(a_in);
  let b$ = memOf(b_in), b = offOf(b_in);
  let i: number = 0;
  while (i < lena && i < lenb && a$.i8[a] === b$.i8[b]) {
    a++;
    b++;
    i++;
  }
  return i;
}

/**
 * Binary search an array of int16 datums for a match to c
 *
 * On success, *i gets the match location; on failure, it gets where to insert
 */
export function searchChar(nodeLabels: Arr<Datum>, nNodes: number, c: number, i: Arr<number>): boolean {
  let StopLow: number = 0;
  let StopHigh: number = nNodes;
  while (StopLow < StopHigh) {
    const StopMiddle: number = StopLow + StopHigh >> 1;
    const middle: number = DatumGetInt16(nodeLabels[StopMiddle]);
    if (c < middle) {
      StopHigh = StopMiddle;
    } else if (c > middle) {
      StopLow = StopMiddle + 1;
    } else {
      i[0] = StopMiddle;
      return true;
    }
  }
  i[0] = StopHigh;
  return false;
}

export function spg_text_choose(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgChooseIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgChooseOut = DatumGetPointer(fcinfo.args[1].value);
  const inText: Ptr = pg_detoast_datum_packed(DatumGetPointer(in_.datum));
  const inStr: Ptr = VARDATA_ANY(inText);
  const inSize: number = VARSIZE_ANY_EXHDR(inText) | 0;
  let prefixStr: Ptr = null;
  let prefixSize: number = 0;
  let commonLen: number = 0;
  let nodeChar: number = 0;
  const i = [0];
  // Check for prefix match, set nodeChar to first byte after prefix
  if (in_.hasPrefix) {
    const prefixText: Ptr = pg_detoast_datum_packed(DatumGetPointer(in_.prefixDatum));
    prefixStr = VARDATA_ANY(prefixText);
    prefixSize = VARSIZE_ANY_EXHDR(prefixText) | 0;
    commonLen = commonPrefix(inStr.$add(in_.level), prefixStr, inSize - in_.level, prefixSize);
    if (commonLen === prefixSize) {
      if (inSize - in_.level > commonLen) {
        nodeChar = inStr.$add(in_.level + commonLen).$u8(0);
      } else {
        nodeChar = -1;
      }
    } else {
      // Must split tuple because incoming value doesn't match prefix
      out.resultType = spgSplitTuple;
      if (commonLen === 0) {
        out.result.splitTuple.prefixHasPrefix = false;
      } else {
        out.result.splitTuple.prefixHasPrefix = true;
        out.result.splitTuple.prefixPrefixDatum = formTextDatum(prefixStr, commonLen);
      }
      out.result.splitTuple.prefixNNodes = 1;
      out.result.splitTuple.prefixNodeLabels = newArray<Datum>(1, 0);
      out.result.splitTuple.prefixNodeLabels[0] = Int16GetDatum(prefixStr.$add(commonLen).$u8(0));
      out.result.splitTuple.childNodeN = 0;
      if (prefixSize - commonLen === 1) {
        out.result.splitTuple.postfixHasPrefix = false;
      } else {
        out.result.splitTuple.postfixHasPrefix = true;
        out.result.splitTuple.postfixPrefixDatum = formTextDatum(prefixStr.$add(commonLen + 1), prefixSize - commonLen - 1);
      }
      return 0;
    }
  } else if (inSize > in_.level) {
    nodeChar = inStr.$add(in_.level).$u8(0);
  } else {
    nodeChar = -1;
  }
  // Look up nodeChar in the node label array
  if (searchChar(in_.nodeLabels, in_.nNodes, nodeChar, i)) {
    // Descend to existing node.  (If in->allTheSame, the core code will
    // ignore our nodeN specification here, but that's OK.  We still have
    // to provide the correct levelAdd and restDatum values, and those are
    // the same regardless of which node gets chosen by core.)
    let levelAdd: number = 0;
    out.resultType = spgMatchNode;
    out.result.matchNode.nodeN = i[0];
    levelAdd = commonLen;
    if (nodeChar >= 0) {
      levelAdd++;
    }
    out.result.matchNode.levelAdd = levelAdd;
    if (inSize - in_.level - levelAdd > 0) {
      out.result.matchNode.restDatum = formTextDatum(inStr.$add(in_.level + levelAdd), inSize - in_.level - levelAdd);
    } else {
      out.result.matchNode.restDatum = formTextDatum(null, 0);
    }
  } else if (in_.allTheSame) {
    // Can't use AddNode action, so split the tuple.  The upper tuple has
    // the same prefix as before and uses a dummy node label -2 for the
    // lower tuple.  The lower tuple has no prefix and the same node
    // labels as the original tuple.
    //
    // Note: it might seem tempting to shorten the upper tuple's prefix,
    // if it has one, then use its last byte as label for the lower tuple.
    // But that doesn't win since we know the incoming value matches the
    // whole prefix: we'd just end up splitting the lower tuple again.
    out.resultType = spgSplitTuple;
    out.result.splitTuple.prefixHasPrefix = in_.hasPrefix;
    out.result.splitTuple.prefixPrefixDatum = in_.prefixDatum;
    out.result.splitTuple.prefixNNodes = 1;
    out.result.splitTuple.prefixNodeLabels = newArray<Datum>(1, 0);
    out.result.splitTuple.prefixNodeLabels[0] = Int16GetDatum(-2);
    out.result.splitTuple.childNodeN = 0;
    out.result.splitTuple.postfixHasPrefix = false;
  } else {
    // Add a node for the not-previously-seen nodeChar value
    out.resultType = spgAddNode;
    out.result.addNode.nodeLabel = Int16GetDatum(nodeChar);
    out.result.addNode.nodeN = i[0];
  }
  return 0;
}

/** qsort comparator to sort spgNodePtr structs by "c" */
export function cmpNodePtr(a: any, b: any): number {
  const aa: spgNodePtr = a;
  const bb: spgNodePtr = b;
  return pg_cmp_s16(aa.c, bb.c);
}

export function spg_text_picksplit(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgPickSplitIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgPickSplitOut = DatumGetPointer(fcinfo.args[1].value);
  const text0: Ptr = pg_detoast_datum_packed(DatumGetPointer(in_.datums[0]));
  let i: number = 0;
  let commonLen: number = 0;
  let nodes: spgNodePtr = null;
  // Identify longest common prefix, if any
  commonLen = VARSIZE_ANY_EXHDR(text0) | 0;
  for (i = 1; i < in_.nTuples && commonLen > 0; i++) {
    const texti: Ptr = pg_detoast_datum_packed(DatumGetPointer(in_.datums[i]));
    const tmp: number = commonPrefix(VARDATA_ANY(text0), VARDATA_ANY(texti), VARSIZE_ANY_EXHDR(text0) | 0, VARSIZE_ANY_EXHDR(texti) | 0);
    if (tmp < commonLen) {
      commonLen = tmp;
    }
  }
  // Limit the prefix length, if necessary, to ensure that the resulting
  // inner tuple will fit on a page.
  commonLen = commonLen < 3964 ? commonLen : 3964;
  // Set node prefix to be that string, if it's not empty
  if (commonLen === 0) {
    out.hasPrefix = false;
  } else {
    out.hasPrefix = true;
    out.prefixDatum = formTextDatum(VARDATA_ANY(text0), commonLen);
  }
  // Extract the node label (first non-common byte) from each value
  nodes = allocObjs(spgNodePtr, in_.nTuples);
  for (i = 0; i < in_.nTuples; i++) {
    const texti: Ptr = pg_detoast_datum_packed(DatumGetPointer(in_.datums[i]));
    if (commonLen < VARSIZE_ANY_EXHDR(texti)) {
      spgNodePtr.at(nodes, i).c = VARDATA_ANY(texti).$add(commonLen).$u8(0);
    } else {
      spgNodePtr.at(nodes, i).c = -1; // use -1 if string is all common
    }
    spgNodePtr.at(nodes, i).i = i;
    spgNodePtr.at(nodes, i).d = in_.datums[i];
  }
  // Sort by label values so that we can group the values into nodes.  This
  // also ensures that the nodes are ordered by label value, allowing the
  // use of binary search in searchChar.
  pg_qsort(nodes, in_.nTuples, spgNodePtr.$size, cmpNodePtr);
  // And emit results
  out.nNodes = 0;
  out.nodeLabels = newArray<Datum>(in_.nTuples, 0);
  out.mapTuplesToNodes = numbers(Int32Array, in_.nTuples);
  out.leafTupleDatums = newArray<Datum>(in_.nTuples, 0);
  for (i = 0; i < in_.nTuples; i++) {
    const texti: Ptr = pg_detoast_datum_packed(DatumGetPointer(spgNodePtr.at(nodes, i).d));
    let leafD: Datum = 0;
    if (i === 0 || spgNodePtr.at(nodes, i).c !== spgNodePtr.at(nodes, i - 1).c) {
      out.nodeLabels[out.nNodes] = Int16GetDatum(spgNodePtr.at(nodes, i).c);
      out.nNodes++;
    }
    if (commonLen < VARSIZE_ANY_EXHDR(texti)) {
      leafD = formTextDatum(VARDATA_ANY(texti).$add(commonLen + 1), VARSIZE_ANY_EXHDR(texti) - commonLen - 1 | 0);
    } else {
      leafD = formTextDatum(null, 0);
    }
    out.leafTupleDatums[spgNodePtr.at(nodes, i).i] = leafD;
    out.mapTuplesToNodes[spgNodePtr.at(nodes, i).i] = out.nNodes - 1;
  }
  return 0;
}

export function spg_text_inner_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgInnerConsistentIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgInnerConsistentOut = DatumGetPointer(fcinfo.args[1].value);
  const collate_is_c: boolean = pg_newlocale_from_collation(fcinfo.fncollation).collate_is_c;
  let reconstructedValue: Ptr = null;
  let reconstrText: Ptr = null;
  let maxReconstrLen: number = 0;
  let prefixText: Ptr = null;
  let prefixSize: number = 0;
  let i: number = 0;
  // Reconstruct values represented at this tuple, including parent data,
  // prefix of this tuple if any, and the node label if it's non-dummy.
  // in->level should be the length of the previously reconstructed value,
  // and the number of bytes added here is prefixSize or prefixSize + 1.
  //
  // Note: we assume that in->reconstructedValue isn't toasted and doesn't
  // have a short varlena header.  This is okay because it must have been
  // created by a previous invocation of this routine, and we always emit
  // long-format reconstructed values.
  reconstructedValue = DatumGetPointer(in_.reconstructedValue);
  maxReconstrLen = in_.level + 1;
  if (in_.hasPrefix) {
    prefixText = pg_detoast_datum_packed(DatumGetPointer(in_.prefixDatum));
    prefixSize = VARSIZE_ANY_EXHDR(prefixText) | 0;
    maxReconstrLen += prefixSize;
  }
  reconstrText = palloc(VARHDRSZ + maxReconstrLen);
  SET_VARSIZE(reconstrText, VARHDRSZ + maxReconstrLen);
  if (in_.level) {
    memcpy(VARDATA(reconstrText), VARDATA(reconstructedValue), in_.level);
  }
  if (prefixSize) {
    memcpy(VARDATA(reconstrText).$add(in_.level), VARDATA_ANY(prefixText), prefixSize);
  }
  // last byte of reconstrText will be filled in below
  // Scan the child nodes.  For each one, complete the reconstructed value
  // and see if it's consistent with the query.  If so, emit an entry into
  // the output arrays.
  out.nodeNumbers = numbers(Int32Array, in_.nNodes);
  out.levelAdds = numbers(Int32Array, in_.nNodes);
  out.reconstructedValues = newArray<Datum>(in_.nNodes, 0);
  out.nNodes = 0;
  for (i = 0; i < in_.nNodes; i++) {
    const nodeChar: number = DatumGetInt16(in_.nodeLabels[i]);
    let thisLen: number = 0;
    let res: boolean = true;
    let j: number = 0;
    // If nodeChar is a dummy value, don't include it in data
    if (nodeChar <= 0) {
      thisLen = maxReconstrLen - 1;
    } else {
      VARDATA(reconstrText).$put(maxReconstrLen - 1, nodeChar & 0xff);
      thisLen = maxReconstrLen;
    }
    for (j = 0; j < in_.nkeys; j++) {
      let strategy: StrategyNumber = ScanKeyData.at(in_.scankeys, j).sk_strategy;
      let inText: Ptr = null;
      let inSize: number = 0;
      let r: number = 0;
      // If it's a collation-aware operator, but the collation is C, we
      // can treat it as non-collation-aware.  With non-C collation we
      // need to traverse whole tree :-( so there's no point in making
      // any check here.  (Note also that our reconstructed value may
      // well end with a partial multibyte character, so that applying
      // any encoding-sensitive test to it would be risky anyhow.)
      if (strategy > 10 && strategy !== 28) {
        if (collate_is_c) {
          strategy = strategy - SPG_STRATEGY_ADDITION & 0xffff;
        } else {
          continue;
        }
      }
      inText = pg_detoast_datum_packed(DatumGetPointer(ScanKeyData.at(in_.scankeys, j).sk_argument));
      inSize = VARSIZE_ANY_EXHDR(inText) | 0;
      r = memcmp(VARDATA(reconstrText), VARDATA_ANY(inText), inSize < thisLen ? inSize : thisLen);
      switch (strategy) {
        case BTLessStrategyNumber:
        case BTLessEqualStrategyNumber:
          if (r > 0) {
            res = false;
          }
          break;
        case BTEqualStrategyNumber:
          if (r !== 0 || inSize < thisLen) {
            res = false;
          }
          break;
        case BTGreaterEqualStrategyNumber:
        case BTGreaterStrategyNumber:
          if (r < 0) {
            res = false;
          }
          break;
        case RTPrefixStrategyNumber:
          if (r !== 0) {
            res = false;
          }
          break;
        default:
          throw elog(21, $c, 551, 'spg_text_inner_consistent')("unrecognized strategy number: %d", ScanKeyData.at(in_.scankeys, j).sk_strategy);
          break;
      }
      if (!res) {
        break;
      }
      // no need to consider remaining conditions
    }
    if (res) {
      out.nodeNumbers[out.nNodes] = i;
      out.levelAdds[out.nNodes] = thisLen - in_.level;
      SET_VARSIZE(reconstrText, VARHDRSZ + thisLen);
      out.reconstructedValues[out.nNodes] = datumCopy(reconstrText ?? 0, false, -1);
      out.nNodes++;
    }
  }
  return 0;
}

export function spg_text_leaf_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgLeafConsistentIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgLeafConsistentOut = DatumGetPointer(fcinfo.args[1].value);
  const level: number = in_.level;
  let leafValue: Ptr = null;
  let reconstrValue: Ptr = null;
  let fullValue: Ptr = null;
  let fullLen: number = 0;
  let res: boolean = false;
  let j: number = 0;
  // all tests are exact
  out.recheck = false;
  leafValue = pg_detoast_datum_packed(DatumGetPointer(in_.leafDatum));
  // As above, in->reconstructedValue isn't toasted or short.
  if (DatumGetPointer(in_.reconstructedValue)) {
    reconstrValue = DatumGetPointer(in_.reconstructedValue);
  }
  // Reconstruct the full string represented by this leaf tuple
  fullLen = level + VARSIZE_ANY_EXHDR(leafValue) | 0;
  if (VARSIZE_ANY_EXHDR(leafValue) === 0 && level > 0) {
    fullValue = VARDATA(reconstrValue);
    out.leafValue = reconstrValue ?? 0;
  } else {
    const fullText: Ptr = palloc(VARHDRSZ + fullLen);
    SET_VARSIZE(fullText, VARHDRSZ + fullLen);
    fullValue = VARDATA(fullText);
    if (level) {
      memcpy(fullValue, VARDATA(reconstrValue), level);
    }
    if (VARSIZE_ANY_EXHDR(leafValue) > 0) {
      memcpy(fullValue.$add(level), VARDATA_ANY(leafValue), VARSIZE_ANY_EXHDR(leafValue));
    }
    out.leafValue = fullText ?? 0;
  }
  // Perform the required comparison(s)
  res = true;
  for (j = 0; j < in_.nkeys; j++) {
    let strategy: StrategyNumber = ScanKeyData.at(in_.scankeys, j).sk_strategy;
    const query: Ptr = pg_detoast_datum_packed(DatumGetPointer(ScanKeyData.at(in_.scankeys, j).sk_argument));
    const queryLen: number = VARSIZE_ANY_EXHDR(query) | 0;
    let r: number = 0;
    if (strategy === RTPrefixStrategyNumber) {
      // if level >= length of query then reconstrValue must begin with
      // query (prefix) string, so we don't need to check it again.
      res = level >= queryLen || DatumGetBool(DirectFunctionCall2Coll(text_starts_with, fcinfo.fncollation, out.leafValue, query ?? 0));
      if (!res) { // no need to consider remaining conditions
        break;
      }
      continue;
    }
    if (strategy > 10 && strategy !== 28) {
      // Collation-aware comparison
      strategy = strategy - SPG_STRATEGY_ADDITION & 0xffff;
      // If asserts enabled, verify encoding of reconstructed string
      r = varstr_cmp(fullValue, fullLen, VARDATA_ANY(query), queryLen, fcinfo.fncollation);
    } else {
      // Non-collation-aware comparison
      r = memcmp(fullValue, VARDATA_ANY(query), queryLen < fullLen ? queryLen : fullLen);
      if (r === 0) {
        if (queryLen > fullLen) {
          r = -1;
        } else if (queryLen < fullLen) {
          r = 1;
        }
      }
    }
    switch (strategy) {
      case BTLessStrategyNumber:
        res = r < 0;
        break;
      case BTLessEqualStrategyNumber:
        res = r <= 0;
        break;
      case BTEqualStrategyNumber:
        res = r === 0;
        break;
      case BTGreaterEqualStrategyNumber:
        res = r >= 0;
        break;
      case BTGreaterStrategyNumber:
        res = r > 0;
        break;
      default:
        throw elog(21, $c, 691, 'spg_text_leaf_consistent')("unrecognized strategy number: %d", ScanKeyData.at(in_.scankeys, j).sk_strategy);
        res = false;
        break;
    }
    if (!res) {
      break;
    }
    // no need to consider remaining conditions
  }
  return BoolGetDatum(res);
}
