// spgist_name_ops.c
//   Test opclass for SP-GiST
//
// This indexes input values of type "name", but the index storage is "text",
// with the same choices as made in the core SP-GiST text_ops opclass.
// Much of the code is identical to src/backend/access/spgist/spgtextproc.c,
// which see for a more detailed header comment.
//
// Unlike spgtextproc.c, we don't bother with collation-aware logic.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/test/modules/spgist_name_ops/spgist_name_ops.c
import { datumCopy } from '../../backend/utils/adt/datum.ts';
import { pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { spgAddNode, spgMatchNode, spgSplitTuple } from '../../include/access/spgist.ts';
import { BTEqualStrategyNumber, BTGreaterEqualStrategyNumber, BTGreaterStrategyNumber, BTLessEqualStrategyNumber, BTLessStrategyNumber } from '../../include/access/stratnum.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { INT2OID, TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { VARATT_SHORT_MAX, VARHDRSZ_SHORT } from '../../include/varatt.ts';
import { Arr, Datum, Ptr, charArray, memOf, memcmp, memcpy, newArray, numbers, offOf, struct } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt16, DatumGetName, DatumGetPointer, Int16GetDatum, SET_VARSIZE, SET_VARSIZE_SHORT, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { palloc, palloc0 } from '../../runtime/memory.ts';
import type { spgChooseIn, spgChooseOut, spgConfigOut, spgInnerConsistentIn, spgInnerConsistentOut, spgLeafConsistentIn, spgLeafConsistentOut } from '../../include/access/spgist.ts';
import type { StrategyNumber } from '../../include/access/stratnum.ts';
import type { NameData } from '../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';

/** For error reports. */
const $c = 'spgist_name_ops.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_spgist_name_config$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_spgist_name_config(): Pg_finfo_record {
  return pg_finfo_spgist_name_config$my_finfo;
}

export function spgist_name_config(fcinfo: FunctionCallInfoBaseData): Datum {
  const cfg: spgConfigOut = DatumGetPointer(fcinfo.args[1].value);
  cfg.prefixType = TEXTOID;
  cfg.labelType = INT2OID;
  cfg.leafType = TEXTOID;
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

let pg_finfo_spgist_name_choose$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_spgist_name_choose(): Pg_finfo_record {
  return pg_finfo_spgist_name_choose$my_finfo;
}

export function spgist_name_choose(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgChooseIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgChooseOut = DatumGetPointer(fcinfo.args[1].value);
  const inName: NameData = DatumGetName(in_.datum);
  const inStr: Ptr = inName.data;
  const inSize: number = strlen(inStr) | 0;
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

/** The picksplit function is identical to the core opclass, so just use that */
let pg_finfo_spgist_name_inner_consistent$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_spgist_name_inner_consistent(): Pg_finfo_record {
  return pg_finfo_spgist_name_inner_consistent$my_finfo;
}

export function spgist_name_inner_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgInnerConsistentIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgInnerConsistentOut = DatumGetPointer(fcinfo.args[1].value);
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
  // Recall that reconstructedValues are assumed to be the same type as leaf
  // datums, so we must use "text" not "name" for them.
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
      const strategy: StrategyNumber = ScanKeyData.at(in_.scankeys, j).sk_strategy;
      let inName: NameData = null;
      let inStr: Ptr = null;
      let inSize: number = 0;
      let r: number = 0;
      inName = DatumGetName(ScanKeyData.at(in_.scankeys, j).sk_argument);
      inStr = inName.data;
      inSize = strlen(inStr) | 0;
      r = memcmp(VARDATA(reconstrText), inStr, inSize < thisLen ? inSize : thisLen);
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
        default:
          throw elog(21, $c, 376, 'spgist_name_inner_consistent')("unrecognized strategy number: %d", ScanKeyData.at(in_.scankeys, j).sk_strategy);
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

let pg_finfo_spgist_name_leaf_consistent$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_spgist_name_leaf_consistent(): Pg_finfo_record {
  return pg_finfo_spgist_name_leaf_consistent$my_finfo;
}

export function spgist_name_leaf_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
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
  // Reconstruct the Name represented by this leaf tuple
  fullValue = palloc0(NAMEDATALEN);
  fullLen = level + VARSIZE_ANY_EXHDR(leafValue) | 0;
  if (VARSIZE_ANY_EXHDR(leafValue) === 0 && level > 0) {
    memcpy(fullValue, VARDATA(reconstrValue), VARSIZE_ANY_EXHDR(reconstrValue));
  } else {
    if (level) {
      memcpy(fullValue, VARDATA(reconstrValue), level);
    }
    if (VARSIZE_ANY_EXHDR(leafValue) > 0) {
      memcpy(fullValue.$add(level), VARDATA_ANY(leafValue), VARSIZE_ANY_EXHDR(leafValue));
    }
  }
  out.leafValue = fullValue ?? 0;
  // Perform the required comparison(s)
  res = true;
  for (j = 0; j < in_.nkeys; j++) {
    const strategy: StrategyNumber = ScanKeyData.at(in_.scankeys, j).sk_strategy;
    const queryName: NameData = DatumGetName(ScanKeyData.at(in_.scankeys, j).sk_argument);
    const queryStr: Ptr = queryName.data;
    const queryLen: number = strlen(queryStr) | 0;
    let r: number = 0;
    // Non-collation-aware comparison
    r = memcmp(fullValue, queryStr, queryLen < fullLen ? queryLen : fullLen);
    if (r === 0) {
      if (queryLen > fullLen) {
        r = -1;
      } else if (queryLen < fullLen) {
        r = 1;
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
        throw elog(21, $c, 483, 'spgist_name_leaf_consistent')("unrecognized strategy number: %d", ScanKeyData.at(in_.scankeys, j).sk_strategy);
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

let pg_finfo_spgist_name_compress$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_spgist_name_compress(): Pg_finfo_record {
  return pg_finfo_spgist_name_compress$my_finfo;
}

export function spgist_name_compress(fcinfo: FunctionCallInfoBaseData): Datum {
  const inName: NameData = DatumGetName(fcinfo.args[0].value);
  const inStr: Ptr = inName.data;
  return formTextDatum(inStr, strlen(inStr) | 0);
}
