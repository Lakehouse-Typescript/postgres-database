// jsonb_util.c
//   converting between Jsonb and JsonbValues, and iterating.
//
// Copyright (c) 2014-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/jsonb_util.c
import { hashcharextended } from '../../access/hash/hashfunc.ts';
import { datumCopy } from './datum.ts';
import { JsonEncodeDateTime } from './json.ts';
import { NumericData, hash_numeric, hash_numeric_extended, numeric_cmp, numeric_eq } from './numeric.ts';
import { varstr_cmp } from './varlena.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall2Coll } from '../fmgr/fmgr.ts';
import { CurrentMemoryContext } from '../mmgr/mcxt.ts';
import { enlargeStringInfo, initStringInfo } from '../../../common/stringinfo.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { DEFAULT_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { DATEOID, TIMEOID, TIMESTAMPOID, TIMESTAMPTZOID, TIMETZOID } from '../../../include/catalog/pg_type_d.ts';
import { hash_any, hash_any_extended } from '../../../include/common/hashfn.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pg_rotate_left32 } from '../../../include/port/pg_bitutils.inline.ts';
import { TIMETZ_TYPLEN } from '../../../include/utils/date.ts';
import { JBI_ARRAY_ELEM, JBI_ARRAY_START, JBI_OBJECT_KEY, JBI_OBJECT_START, JBI_OBJECT_VALUE, JB_FARRAY, JB_FOBJECT, JB_FSCALAR, JB_OFFSET_STRIDE, JENTRY_HAS_OFF, JENTRY_ISBOOL_FALSE, JENTRY_ISBOOL_TRUE, JENTRY_ISCONTAINER, JENTRY_ISNULL, JENTRY_ISNUMERIC, JENTRY_OFFLENMASK, JENTRY_TYPEMASK, Jsonb, JsonbContainer, JsonbInState, JsonbIterator, JsonbPair, JsonbParseState, JsonbValue, WJB_BEGIN_ARRAY, WJB_BEGIN_OBJECT, WJB_DONE, WJB_ELEM, WJB_END_ARRAY, WJB_END_OBJECT, WJB_KEY, WJB_VALUE, jbvArray, jbvBinary, jbvBool, jbvDatetime, jbvNull, jbvNumeric, jbvObject, jbvString } from '../../../include/utils/jsonb.ts';
import { DatumGetNumeric, NumericGetDatum } from '../../../include/utils/numeric.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Arr, Ptr, alignDown, allocObjs, asArr, assignAs, bytesOf, copyAs, copyText, memcmp, memcpy, newBytes, reallocOf, scalarBox, sizeof, subArr, toInt16, typed } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetInt32, DatumGetUInt32, DatumGetUInt64, SET_VARSIZE, UInt64GetDatum, VARDATA, VARSIZE, VARSIZE_ANY } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { MemoryContextAlloc, pfree } from '../../../runtime/memory.ts';
import { qsort_arg } from '../../../runtime/sort.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { JEntry, JsonbIteratorToken } from '../../../include/utils/jsonb.ts';

/** For error reports. */
const $c = 'jsonb_util.c';

/**
 * Maximum number of elements in an array (or key/value pairs in an object).
 * This is limited by two things: the size of the JEntry array must fit
 * in MaxAllocSize, and the number of elements (or pairs) must fit in the bits
 * reserved for that in the JsonbContainer.header field.
 *
 * (The total size of an array's or object's elements is also limited by
 * JENTRY_OFFLENMASK, but we're not concerned about that here.)
 */
export function JsonbToJsonbValue(jsonb: Jsonb, val: JsonbValue): void {
  val.type = jbvBinary;
  val.val.binary.data = jsonb.root;
  val.val.binary.len = VARSIZE(jsonb) - VARHDRSZ | 0;
}

/**
 * Turn an in-memory JsonbValue into a Jsonb for on-disk storage.
 *
 * Generally we find it more convenient to directly iterate through the Jsonb
 * representation and only really convert nested scalar values.
 * JsonbIteratorNext() does this, so that clients of the iteration code don't
 * have to directly deal with the binary representation (JsonbDeepContains() is
 * a notable exception, although all exceptions are internal to this module).
 * In general, functions that accept a JsonbValue argument are concerned with
 * the manipulation of scalar values, or simple containers of scalar values,
 * where it would be inconvenient to deal with a great amount of other state.
 */
export function JsonbValueToJsonb(val: JsonbValue): Jsonb {
  let out: Jsonb = null;
  if (val.type >= jbvNull && val.type <= jbvBool || val.type === jbvDatetime) {
    // Scalar value, so wrap it in an array
    const scalarArray = new JsonbValue();
    scalarArray.type = jbvArray;
    scalarArray.val.array.rawScalar = true;
    scalarArray.val.array.nElems = 1;
    const pstate = new JsonbInState();
    pushJsonbValue(pstate, WJB_BEGIN_ARRAY, scalarArray);
    pushJsonbValue(pstate, WJB_ELEM, val);
    pushJsonbValue(pstate, WJB_END_ARRAY, null);
    out = convertToJsonb(pstate.result);
  } else if (val.type === jbvObject || val.type === jbvArray) {
    out = convertToJsonb(val);
  } else {
    out = Jsonb.palloc(VARHDRSZ + val.val.binary.len);
    SET_VARSIZE(out, VARHDRSZ + val.val.binary.len);
    memcpy(VARDATA(out), val.val.binary.data, val.val.binary.len);
  }
  return out;
}

/**
 * Get the offset of the variable-length portion of a Jsonb node within
 * the variable-length-data part of its container.  The node is identified
 * by index within the container's JEntry array.
 */
export function getJsonbOffset(jc: JsonbContainer, index: number): number {
  let offset: number = 0;
  let i: number = 0;
  // Start offset of this entry is equal to the end offset of the previous
  // entry.  Walk backwards to the most recent entry stored as an end
  // offset, returning that offset plus any lengths in between.
  for (i = index - 1; i >= 0; i--) {
    offset = (offset + (jc.children$at(i) & 0xfffffff)) >>> 0;
    if ((jc.children$at(i) & 0x80000000) >>> 0 !== 0) {
      break;
    }
  }
  return offset;
}

/**
 * Get the length of the variable-length portion of a Jsonb node.
 * The node is identified by index within the container's JEntry array.
 */
export function getJsonbLength(jc: JsonbContainer, index: number): number {
  let off: number = 0;
  let len: number = 0;
  // If the length is stored directly in the JEntry, just return it.
  // Otherwise, get the begin offset of the entry, and subtract that from
  // the stored end+1 offset.
  if ((jc.children$at(index) & 0x80000000) >>> 0 !== 0) {
    off = getJsonbOffset(jc, index);
    len = ((jc.children$at(index) & 0xfffffff) - off) >>> 0;
  } else {
    len = jc.children$at(index) & 0xfffffff;
  }
  return len;
}

/**
 * BT comparator worker function.  Returns an integer less than, equal to, or
 * greater than zero, indicating whether a is less than, equal to, or greater
 * than b.  Consistent with the requirements for a B-Tree operator class
 *
 * Strings are compared lexically, in contrast with other places where we use a
 * much simpler comparator logic for searching through Strings.  Since this is
 * called from B-Tree support function 1, we're careful about not leaking
 * memory here.
 */
export function compareJsonbContainers(a: JsonbContainer, b: JsonbContainer): number {
  const ita = [null] as Arr<JsonbIterator>;
  const itb = [null] as Arr<JsonbIterator>;
  let res: number = 0;
  ita[0] = JsonbIteratorInit(a);
  itb[0] = JsonbIteratorInit(b);
  do {
    let ra: JsonbIteratorToken = 0;
    let rb: JsonbIteratorToken = 0;
    const va = new JsonbValue();
    ra = JsonbIteratorNext(ita, va, false);
    const vb = new JsonbValue();
    rb = JsonbIteratorNext(itb, vb, false);
    if (ra === rb) {
      if (ra === WJB_DONE) {
        // Decisively equal
        break;
      }
      if (ra === WJB_END_ARRAY || ra === WJB_END_OBJECT) {
        // There is no array or object to compare at this stage of
        // processing.  jbvArray/jbvObject values are compared
        // initially, at the WJB_BEGIN_ARRAY and WJB_BEGIN_OBJECT
        // tokens.
        continue;
      }
      if (va.type === vb.type) {
        switch (va.type) {
          case jbvString:
          case jbvNull:
          case jbvNumeric:
          case jbvBool:
            res = compareJsonbScalarValue(va, vb);
            break;
          case jbvArray:
            // This could be a "raw scalar" pseudo array.  That's
            // a special case here though, since we still want the
            // general type-based comparisons to apply, and as far
            // as we're concerned a pseudo array is just a scalar.
            if (va.val.array.rawScalar !== vb.val.array.rawScalar) {
              res = va.val.array.rawScalar ? -1 : 1;
            }
            // There should be an "else" here, to prevent us from
            // overriding the above, but we can't change the sort
            // order now, so there is a mild anomaly that an empty
            // top level array sorts less than null.
            if (va.val.array.nElems !== vb.val.array.nElems) {
              res = va.val.array.nElems > vb.val.array.nElems ? 1 : -1;
            }
            break;
          case jbvObject:
            if (va.val.object.nPairs !== vb.val.object.nPairs) {
              res = va.val.object.nPairs > vb.val.object.nPairs ? 1 : -1;
            }
            break;
          case jbvBinary:
            throw elog(21, $c, 267, 'compareJsonbContainers')("unexpected jbvBinary value");
            break;
          case jbvDatetime:
            throw elog(21, $c, 270, 'compareJsonbContainers')("unexpected jbvDatetime value");
            break;
        }
      } else {
        // Type-defined order
        res = va.type > vb.type ? 1 : -1;
      }
    } else {
      // It's not possible for one iterator to report end of array or
      // object while the other one reports something else, because we
      // would have detected a length mismatch when we processed the
      // container-start tokens above.  Likewise we can't see WJB_DONE
      // from one but not the other.  So we have two different-type
      // containers, or a container and some scalar type, or two
      // different scalar types.  Sort on the basis of the type code.
      // Type-defined order
      res = va.type > vb.type ? 1 : -1;
    }
  } while (res === 0);
  while (ita[0] !== null) {
    const i: JsonbIterator = ita[0].parent;
    pfree(ita[0]);
    ita[0] = i;
  }
  while (itb[0] !== null) {
    const i: JsonbIterator = itb[0].parent;
    pfree(itb[0]);
    itb[0] = i;
  }
  return res;
}

/**
 * Find value in object (i.e. the "value" part of some key/value pair in an
 * object), or find a matching element if we're looking through an array.  Do
 * so on the basis of equality of the object keys only, or alternatively
 * element values only, with a caller-supplied value "key".  The "flags"
 * argument allows the caller to specify which container types are of interest.
 *
 * This exported utility function exists to facilitate various cases concerned
 * with "containment".  If asked to look through an object, the caller had
 * better pass a Jsonb String, because their keys can only be strings.
 * Otherwise, for an array, any type of JsonbValue will do.
 *
 * In order to proceed with the search, it is necessary for callers to have
 * both specified an interest in exactly one particular container type with an
 * appropriate flag, as well as having the pointed-to Jsonb container be of
 * one of those same container types at the top level. (Actually, we just do
 * whichever makes sense to save callers the trouble of figuring it out - at
 * most one can make sense, because the container either points to an array
 * (possibly a "raw scalar" pseudo array) or an object.)
 *
 * Note that we can return a jbvBinary JsonbValue if this is called on an
 * object, but we never do so on an array.  If the caller asks to look through
 * a container type that is not of the type pointed to by the container,
 * immediately fall through and return NULL.  If we cannot find the value,
 * return NULL.  Otherwise, return palloc()'d copy of value.
 */
export function findJsonbValueFromContainer(container: JsonbContainer, flags: number, key: JsonbValue): JsonbValue {
  const count: number = container.header & 0xfffffff | 0;
  // Quick out without a palloc cycle if object/array is empty
  if (count <= 0) {
    return null;
  }
  if ((flags & JB_FARRAY) !== 0 && (container.header & 0x40000000) !== 0) {
    const result: JsonbValue = new JsonbValue();
    const base_addr: Ptr = new Ptr(container.$m, container.$o + 4 + count * 4);
    let offset: number = 0;
    let i: number = 0;
    for (i = 0; i < count; i++) {
      fillJsonbValue(container, i, base_addr, offset, result);
      if (key.type === result.type) {
        if (equalsJsonbScalarValue(key, result)) {
          return result;
        }
      }
      {
        const je_: JEntry = container.children$at(i);
        if ((je_ & 0x80000000) >>> 0 !== 0) {
          offset = je_ & 0xfffffff;
        } else {
          offset = (offset + (je_ & 0xfffffff)) >>> 0;
        }
      }
    }
    pfree(result);
  } else if ((flags & JB_FOBJECT) !== 0 && (container.header & 0x20000000) !== 0) {
    // Object key passed by caller must be a string
    return getKeyJsonValueFromContainer(container, key.val.string.val, key.val.string.len, null);
  }
  // Not found
  return null;
}

/**
 * Find value by key in Jsonb object and fetch it into 'res', which is also
 * returned.
 *
 * 'res' can be passed in as NULL, in which case it's newly palloc'ed here.
 */
export function getKeyJsonValueFromContainer(container: JsonbContainer, keyVal: Ptr, keyLen: number, res: JsonbValue): JsonbValue {
  const count: number = container.header & 0xfffffff | 0;
  let baseAddr: Ptr = null;
  let stopLow: number = 0;
  let stopHigh: number = 0;
  // Quick out without a palloc cycle if object is empty
  if (count <= 0) {
    return null;
  }
  // Binary search the container. Since we know this is an object, account
  // for *Pairs* of Jentrys
  baseAddr = new Ptr(container.$m, container.$o + 4 + count * 8);
  stopLow = 0;
  stopHigh = count >>> 0;
  while (stopLow < stopHigh) {
    let stopMiddle: number = 0;
    let difference: number = 0;
    let candidateVal: Ptr = null;
    let candidateLen: number = 0;
    stopMiddle = (stopLow + ((((stopHigh - stopLow) >>> 0) / 2) >>> 0)) >>> 0;
    candidateVal = baseAddr.$add(getJsonbOffset(container, stopMiddle | 0));
    candidateLen = getJsonbLength(container, stopMiddle | 0) | 0;
    difference = lengthCompareJsonbString(candidateVal, candidateLen, keyVal, keyLen);
    if (difference === 0) {
      // Found our key, return corresponding value
      const index: number = (stopMiddle + (count >>> 0)) >>> 0 | 0;
      if (res === null) {
        res = new JsonbValue();
      }
      fillJsonbValue(container, index, baseAddr, getJsonbOffset(container, index), res);
      return res;
    } else {
      if (difference < 0) {
        stopLow = (stopMiddle + 1) >>> 0;
      } else {
        stopHigh = stopMiddle;
      }
    }
  }
  // Not found
  return null;
}

/**
 * Get i-th value of a Jsonb array.
 *
 * Returns palloc()'d copy of the value, or NULL if it does not exist.
 */
export function getIthJsonbValueFromContainer(container: JsonbContainer, i: number): JsonbValue {
  let result: JsonbValue = null;
  let base_addr: Ptr = null;
  let nelements: number = 0;
  if (!((container.header & 0x40000000) !== 0)) {
    throw elog(21, $c, 479, 'getIthJsonbValueFromContainer')("not a jsonb array");
  }
  nelements = container.header & 0xfffffff;
  base_addr = bytesOf(subArr(container.children, nelements), "u32");
  if (i >= nelements) {
    return null;
  }
  result = new JsonbValue();
  fillJsonbValue(container, i | 0, base_addr, getJsonbOffset(container, i | 0), result);
  return result;
}

/**
 * A helper function to fill in a JsonbValue to represent an element of an
 * array, or a key or value of an object.
 *
 * The node's JEntry is at container->children[index], and its variable-length
 * data is at base_addr + offset.  We make the caller determine the offset
 * since in many cases the caller can amortize that work across multiple
 * children.  When it can't, it can just call getJsonbOffset().
 *
 * A nested array or object will be returned as jbvBinary, ie. it won't be
 * expanded.
 */
export function fillJsonbValue(container: JsonbContainer, index: number, base_addr: Ptr, offset: number, result: JsonbValue): void {
  const entry: JEntry = container.children$at(index);
  if ((entry & 0x70000000) === 0x40000000) {
    result.type = jbvNull;
  } else if ((entry & 0x70000000) === 0x0) {
    result.type = jbvString;
    result.val.string.val = base_addr.$add(offset);
    result.val.string.len = getJsonbLength(container, index) | 0;
  } else if ((entry & 0x70000000) === 0x10000000) {
    result.type = jbvNumeric;
    result.val.numeric = NumericData.from(base_addr, alignDown(offset + 3, 4));
  } else if ((entry & 0x70000000) === 0x30000000) {
    result.type = jbvBool;
    result.val.boolean = true;
  } else if ((entry & 0x70000000) === 0x20000000) {
    result.type = jbvBool;
    result.val.boolean = false;
  } else {
    result.type = jbvBinary;
    // Remove alignment padding from data pointer and length
    result.val.binary.data = JsonbContainer.from(base_addr, alignDown(offset + 3, 4));
    result.val.binary.len = getJsonbLength(container, index) - (alignDown(offset + 3, 4) - offset) | 0;
  }
}

/**
 * Push JsonbValue into JsonbInState.
 *
 * Used, for example, when parsing JSON input.
 *
 * *pstate is typically initialized to all-zeroes, except that the caller
 * may provide outcontext and/or escontext.  (escontext is ignored by this
 * function and its subroutines, however.)
 *
 * "seq" tells what is being pushed (start/end of array or object, key,
 * value, etc).  WJB_DONE is not used here, but the other values of
 * JsonbIteratorToken are.  We assume the caller passes a valid sequence
 * of values.
 *
 * The passed "jbval" is typically transient storage, such as a local variable.
 * We will copy it into the outcontext (CurrentMemoryContext by default).
 * If outcontext isn't NULL, we will also make copies of any pass-by-reference
 * scalar values.
 *
 * Only sequential tokens pertaining to non-container types should pass a
 * JsonbValue.  There is one exception -- WJB_BEGIN_ARRAY callers may pass a
 * "raw scalar" pseudo array to append it - the actual scalar should be passed
 * next and it will be added as the only member of the array.
 *
 * Values of type jbvBinary, which are rolled up arrays and objects,
 * are unpacked before being added to the result.
 *
 * At the end of construction of a JsonbValue, pstate->result will reference
 * the top-level JsonbValue object.
 */
export function pushJsonbValue(pstate: JsonbInState, seq: JsonbIteratorToken, jbval: JsonbValue): void {
  const it = [null] as Arr<JsonbIterator>;
  let tok: JsonbIteratorToken = 0;
  let i: number = 0;
  // pushJsonbValueScalar handles all cases not involving pushing a
  // container object as an ELEM or VALUE.
  if (jbval === null || (jbval.type >= jbvNull && jbval.type <= jbvBool || jbval.type === jbvDatetime) || seq !== WJB_ELEM && seq !== WJB_VALUE) {
    pushJsonbValueScalar(pstate, seq, jbval);
    return;
  }
  // If an object or array is pushed, recursively push its contents
  if (jbval.type === jbvObject) {
    pushJsonbValue(pstate, WJB_BEGIN_OBJECT, null);
    for (i = 0; i < jbval.val.object.nPairs; i++) {
      pushJsonbValue(pstate, WJB_KEY, JsonbPair.at(jbval.val.object.pairs, i));
      pushJsonbValue(pstate, WJB_VALUE, JsonbPair.at(jbval.val.object.pairs, i).value);
    }
    pushJsonbValue(pstate, WJB_END_OBJECT, null);
    return;
  }
  if (jbval.type === jbvArray) {
    pushJsonbValue(pstate, WJB_BEGIN_ARRAY, null);
    for (i = 0; i < jbval.val.array.nElems; i++) {
      pushJsonbValue(pstate, WJB_ELEM, JsonbValue.at(jbval.val.array.elems, i));
    }
    pushJsonbValue(pstate, WJB_END_ARRAY, null);
    return;
  }
  // Else it must be a jbvBinary value; push its contents
  it[0] = JsonbIteratorInit(jbval.val.binary.data);
  const v = new JsonbValue();
  // ... with a special case for pushing a raw scalar
  if ((jbval.val.binary.data.header & JB_FSCALAR) !== 0 && pstate.parseState !== null) {
    tok = JsonbIteratorNext(it, v, true);
    tok = JsonbIteratorNext(it, v, true);
    pushJsonbValueScalar(pstate, seq, v);
    tok = JsonbIteratorNext(it, v, true);
    return;
  }
  while ((tok = JsonbIteratorNext(it, v, false)) !== WJB_DONE) {
    pushJsonbValueScalar(pstate, tok, tok < WJB_BEGIN_ARRAY || tok === WJB_BEGIN_ARRAY && v.val.array.rawScalar ? v : null);
  }
}

/**
 * Do the actual pushing, with only scalar or pseudo-scalar-array values
 * accepted.
 */
export function pushJsonbValueScalar(pstate: JsonbInState, seq: JsonbIteratorToken, scalarVal: JsonbValue): void {
  let ppstate: JsonbParseState = null;
  let val: JsonbValue = null;
  let outcontext: MemoryContextData = null;
  switch (seq) {
    case WJB_BEGIN_ARRAY:
      ppstate = pushState(pstate);
      val = ppstate;
      val.type = jbvArray;
      val.val.array.nElems = 0;
      val.val.array.rawScalar = scalarVal !== null && scalarVal.val.array.rawScalar;
      if (scalarVal !== null && scalarVal.val.array.nElems > 0) {
        // Assume that this array is still really a scalar
        ppstate.size = scalarVal.val.array.nElems;
      } else {
        ppstate.size = 4; // initial guess at array size
      }
      outcontext = pstate.outcontext ? pstate.outcontext : CurrentMemoryContext;
      val.val.array.elems = allocObjs(JsonbValue, ppstate.size);
      break;
    case WJB_BEGIN_OBJECT:
      ppstate = pushState(pstate);
      val = ppstate;
      val.type = jbvObject;
      val.val.object.nPairs = 0;
      ppstate.size = 4; // initial guess at object size
      outcontext = pstate.outcontext ? pstate.outcontext : CurrentMemoryContext;
      val.val.object.pairs = allocObjs(JsonbPair, ppstate.size);
      break;
    case WJB_KEY:
      appendKey(pstate, scalarVal, true);
      break;
    case WJB_VALUE:
      appendValue(pstate, scalarVal, true);
      break;
    case WJB_ELEM:
      appendElement(pstate, scalarVal, true);
      break;
    case WJB_END_OBJECT:
      ppstate = pstate.parseState;
      uniqueifyJsonbObject(ppstate, ppstate.unique_keys, ppstate.skip_nulls);
    case WJB_END_ARRAY:
      // Steps here common to WJB_END_OBJECT case
      ppstate = pstate.parseState;
      val = ppstate;
      // Pop stack and push current array/object as value in parent
      // array/object, or return it as the final result.  We don't need
      // to re-copy any scalars that are in the data structure.
      pstate.parseState = ppstate = ppstate.next;
      if (ppstate) {
        switch (ppstate.type) {
          case jbvArray:
            appendElement(pstate, val, false);
            break;
          case jbvObject:
            appendValue(pstate, val, false);
            break;
          default:
            throw elog(21, $c, 748, 'pushJsonbValueScalar')("invalid jsonb container type");
        }
      } else {
        pstate.result = val;
      }
      break;
    default:
      throw elog(21, $c, 755, 'pushJsonbValueScalar')("unrecognized jsonb sequential processing token");
  }
}

/**
 * Push a new JsonbParseState onto the JsonbInState's stack
 *
 * As a notational convenience, the new state's address is returned.
 * The caller must initialize the new state's contVal and size fields.
 */
export function pushState(pstate: JsonbInState): JsonbParseState {
  const outcontext: MemoryContextData = pstate.outcontext ? pstate.outcontext : CurrentMemoryContext;
  const ns: JsonbParseState = new JsonbParseState();
  ns.next = pstate.parseState;
  // This module never changes these fields, but callers can:
  ns.unique_keys = false;
  ns.skip_nulls = false;
  pstate.parseState = ns;
  return ns;
}

/** pushJsonbValue() worker:  Append a pair key to pstate */
export function appendKey(pstate: JsonbInState, string: JsonbValue, needCopy: boolean): void {
  const ppstate: JsonbParseState = pstate.parseState;
  const object: JsonbValue = ppstate;
  let pair: JsonbPair = null;
  if (object.val.object.nPairs >= ppstate.size) {
    if (object.val.object.nPairs >= 14913080) {
      throw ereport(21, $c, 797, 'appendKey')(errcode(261), errmsg("number of jsonb object pairs exceeds the maximum allowed (%zu)", 14913080));
    }
    ppstate.size = ppstate.size * 2 < 14913080 ? ppstate.size * 2 : 14913080;
    object.val.object.pairs = reallocOf(object.val.object.pairs, JsonbPair, sizeof(JsonbPair) * ppstate.size);
  }
  pair = JsonbPair.at(object.val.object.pairs, object.val.object.nPairs);
  JsonbValue.prototype.$copy.call(pair, string);
  pair.order = object.val.object.nPairs >>> 0;
  if (needCopy) {
    copyScalarSubstructure(pair, pstate.outcontext);
  }
}

/** pushJsonbValue() worker:  Append a pair value to pstate */
export function appendValue(pstate: JsonbInState, scalarVal: JsonbValue, needCopy: boolean): void {
  const object: JsonbValue = pstate.parseState;
  let pair: JsonbPair = null;
  pair = JsonbPair.at(object.val.object.pairs, object.val.object.nPairs);
  JsonbValue.prototype.$copy.call(pair.value, scalarVal);
  object.val.object.nPairs++;
  if (needCopy) {
    copyScalarSubstructure(pair.value, pstate.outcontext);
  }
}

/** pushJsonbValue() worker:  Append an array element to pstate */
export function appendElement(pstate: JsonbInState, scalarVal: JsonbValue, needCopy: boolean): void {
  const ppstate: JsonbParseState = pstate.parseState;
  const array: JsonbValue = ppstate;
  let elem: JsonbValue = null;
  if (array.val.array.nElems >= ppstate.size) {
    if (array.val.array.nElems >= 33554431) {
      throw ereport(21, $c, 848, 'appendElement')(errcode(261), errmsg("number of jsonb array elements exceeds the maximum allowed (%zu)", 33554431));
    }
    ppstate.size = ppstate.size * 2 < 33554431 ? ppstate.size * 2 : 33554431;
    array.val.array.elems = reallocOf(array.val.array.elems, JsonbValue, JsonbValue.$size * ppstate.size);
  }
  elem = JsonbValue.at(array.val.array.elems, array.val.array.nElems);
  JsonbValue.prototype.$copy.call(elem, scalarVal);
  array.val.array.nElems++;
  if (needCopy) {
    copyScalarSubstructure(elem, pstate.outcontext);
  }
}

/**
 * Copy any infrastructure of a scalar JsonbValue into the outcontext,
 * adjusting the pointer(s) in *v.
 *
 * We need not deal with containers here, as the routines above ensure
 * that they are built fresh.
 */
export function copyScalarSubstructure(v: JsonbValue, outcontext: MemoryContextData): void {
  let oldcontext: MemoryContextData = null;
  // Nothing to do if caller did not specify an outcontext
  if (outcontext === null) {
    return;
  }
  switch (v.type) {
    case jbvNull:
    case jbvBool:
      // pass-by-value, nothing to do
      break;
    case jbvString:
      {
        const buf: Ptr = MemoryContextAlloc(outcontext, v.val.string.len);
        copyText(buf, v.val.string.val, v.val.string.len);
        v.val.string.val = buf;
      }
      break;
    case jbvNumeric:
      oldcontext = MemoryContextSwitchTo(outcontext);
      v.val.numeric = DatumGetNumeric(datumCopy(NumericGetDatum(v.val.numeric), false, -1));
      MemoryContextSwitchTo(oldcontext);
      break;
    case jbvDatetime:
      switch (v.val.datetime.typid) {
        case DATEOID:
        case TIMEOID:
        case TIMESTAMPOID:
        case TIMESTAMPTZOID:
          // pass-by-value, nothing to do
          break;
        case TIMETZOID:
          // pass-by-reference
          oldcontext = MemoryContextSwitchTo(outcontext);
          v.val.datetime.value = datumCopy(v.val.datetime.value, false, TIMETZ_TYPLEN);
          MemoryContextSwitchTo(oldcontext);
          break;
        default:
          throw elog(21, $c, 919, 'copyScalarSubstructure')("unexpected jsonb datetime type oid %u", v.val.datetime.typid);
      }
      break;
    default:
      throw elog(21, $c, 924, 'copyScalarSubstructure')("invalid jsonb scalar type");
  }
}

/**
 * Given a JsonbContainer, expand to JsonbIterator to iterate over items
 * fully expanded to in-memory representation for manipulation.
 *
 * See JsonbIteratorNext() for notes on memory management.
 */
export function JsonbIteratorInit(container: JsonbContainer): JsonbIterator {
  return iteratorFromContainer(container, null);
}

/**
 * Get next JsonbValue while iterating
 *
 * Caller should initially pass their own, original iterator.  They may get
 * back a child iterator palloc()'d here instead.  The function can be relied
 * on to free those child iterators, lest the memory allocated for highly
 * nested objects become unreasonable, but only if callers don't end iteration
 * early (by breaking upon having found something in a search, for example).
 *
 * Callers in such a scenario, that are particularly sensitive to leaking
 * memory in a long-lived context may walk the ancestral tree from the final
 * iterator we left them with to its oldest ancestor, pfree()ing as they go.
 * They do not have to free any other memory previously allocated for iterators
 * but not accessible as direct ancestors of the iterator they're last passed
 * back.
 *
 * Returns "Jsonb sequential processing" token value.  Iterator "state"
 * reflects the current stage of the process in a less granular fashion, and is
 * mostly used here to track things internally with respect to particular
 * iterators.
 *
 * Clients of this function should not have to handle any jbvBinary values
 * (since recursive calls will deal with this), provided skipNested is false.
 * It is our job to expand the jbvBinary representation without bothering them
 * with it.  However, clients should not take it upon themselves to touch array
 * or Object element/pair buffers, since their element/pair pointers are
 * garbage.
 *
 * *val is not meaningful when the result is WJB_DONE, WJB_END_ARRAY or
 * WJB_END_OBJECT.  However, we set val->type = jbvNull in those cases,
 * so that callers may assume that val->type is always well-defined.
 */
export function JsonbIteratorNext(it: Arr<JsonbIterator>, val: JsonbValue, skipNested: boolean): JsonbIteratorToken {
  if (it[0] === null) {
    val.type = jbvNull;
    return WJB_DONE;
  }
  recurse$again: for (;;) {
    // When stepping into a nested container, we jump back here to start
    // processing the child. We will not recurse further in one call, because
    // processing the child will always begin in JBI_ARRAY_START or
    // JBI_OBJECT_START state.
    switch (it[0].state) {
      case JBI_ARRAY_START:
        // Set v to array on first array call
        val.type = jbvArray;
        val.val.array.nElems = it[0].nElems | 0;
        // v->val.array.elems is not actually set, because we aren't doing
        // a full conversion
        val.val.array.rawScalar = it[0].isScalar;
        it[0].curIndex = 0;
        it[0].curDataOffset = 0;
        it[0].curValueOffset = 0; // not actually used
        // Set state for next call
        it[0].state = JBI_ARRAY_ELEM;
        return WJB_BEGIN_ARRAY;
      case JBI_ARRAY_ELEM:
        if (it[0].curIndex >>> 0 >= it[0].nElems) {
          // All elements within array already processed.  Report this
          // to caller, and give it back original parent iterator (which
          // independently tracks iteration progress at its level of
          // nesting).
          it[0] = freeAndGetParent(it[0]);
          val.type = jbvNull;
          return WJB_END_ARRAY;
        }
        fillJsonbValue(it[0].container, it[0].curIndex, it[0].dataProper, it[0].curDataOffset, val);
        {
          const je_: JEntry = it[0].container.children$at(it[0].curIndex);
          if ((je_ & 0x80000000) >>> 0 !== 0) {
            it[0].curDataOffset = je_ & 0xfffffff;
          } else {
            it[0].curDataOffset = (it[0].curDataOffset + (je_ & 0xfffffff)) >>> 0;
          }
        }
        it[0].curIndex++;
        if (!(val.type >= jbvNull && val.type <= jbvBool || val.type === jbvDatetime) && !skipNested) {
          // Recurse into container.
          it[0] = iteratorFromContainer(val.val.binary.data, it[0]);
          continue recurse$again;
        } else {
          // Scalar item in array, or a container and caller didn't want
          // us to recurse into it.
          return WJB_ELEM;
        }
      case JBI_OBJECT_START:
        // Set v to object on first object call
        val.type = jbvObject;
        val.val.object.nPairs = it[0].nElems | 0;
        // v->val.object.pairs is not actually set, because we aren't
        // doing a full conversion
        it[0].curIndex = 0;
        it[0].curDataOffset = 0;
        it[0].curValueOffset = getJsonbOffset(it[0].container, it[0].nElems | 0);
        // Set state for next call
        it[0].state = JBI_OBJECT_KEY;
        return WJB_BEGIN_OBJECT;
      case JBI_OBJECT_KEY:
        if (it[0].curIndex >>> 0 >= it[0].nElems) {
          // All pairs within object already processed.  Report this to
          // caller, and give it back original containing iterator
          // (which independently tracks iteration progress at its level
          // of nesting).
          it[0] = freeAndGetParent(it[0]);
          val.type = jbvNull;
          return WJB_END_OBJECT;
        } else {
          // Return key of a key/value pair.
          fillJsonbValue(it[0].container, it[0].curIndex, it[0].dataProper, it[0].curDataOffset, val);
          if (val.type !== jbvString) {
            throw elog(21, $c, 1081, 'JsonbIteratorNext')("unexpected jsonb type as object key");
          }
          // Set state for next call
          it[0].state = JBI_OBJECT_VALUE;
          return WJB_KEY;
        }
      case JBI_OBJECT_VALUE:
        // Set state for next call
        it[0].state = JBI_OBJECT_KEY;
        fillJsonbValue(it[0].container, ((it[0].curIndex >>> 0) + it[0].nElems) >>> 0 | 0, it[0].dataProper, it[0].curValueOffset, val);
        {
          const je_: JEntry = it[0].container.children$at(it[0].curIndex);
          if ((je_ & 0x80000000) >>> 0 !== 0) {
            it[0].curDataOffset = je_ & 0xfffffff;
          } else {
            it[0].curDataOffset = (it[0].curDataOffset + (je_ & 0xfffffff)) >>> 0;
          }
        }
        {
          const je_: JEntry = it[0].container.children$at(((it[0].curIndex >>> 0) + it[0].nElems) >>> 0);
          if ((je_ & 0x80000000) >>> 0 !== 0) {
            it[0].curValueOffset = je_ & 0xfffffff;
          } else {
            it[0].curValueOffset = (it[0].curValueOffset + (je_ & 0xfffffff)) >>> 0;
          }
        }
        it[0].curIndex++;
        // Value may be a container, in which case we recurse with new,
        // child iterator (unless the caller asked not to, by passing
        // skipNested).
        if (!(val.type >= jbvNull && val.type <= jbvBool || val.type === jbvDatetime) && !skipNested) {
          it[0] = iteratorFromContainer(val.val.binary.data, it[0]);
          continue recurse$again;
        } else {
          return WJB_VALUE;
        }
    }
    throw elog(21, $c, 1116, 'JsonbIteratorNext')("invalid jsonb iterator state");
    // satisfy compilers that don't know that elog(ERROR) doesn't return
    val.type = jbvNull;
    return WJB_DONE;
  }
}

/** Initialize an iterator for iterating all elements in a container. */
export function iteratorFromContainer(container: JsonbContainer, parent: JsonbIterator): JsonbIterator {
  let it: JsonbIterator = null;
  it = new JsonbIterator();
  it.container = container;
  it.parent = parent;
  it.nElems = container.header & 0xfffffff;
  // Array starts just after header
  it.children = container.children;
  switch (container.header & (JB_FARRAY | JB_FOBJECT)) {
    case JB_FARRAY:
      it.dataProper = bytesOf(it.children, "u32").$add(it.nElems * 4);
      it.isScalar = (container.header & 0x10000000) !== 0;
      // This is either a "raw scalar", or an array
      it.state = JBI_ARRAY_START;
      break;
    case JB_FOBJECT:
      it.dataProper = bytesOf(it.children, "u32").$add(it.nElems * 4 * 2);
      it.state = JBI_OBJECT_START;
      break;
    default:
      throw elog(21, $c, 1157, 'iteratorFromContainer')("unknown type of jsonb container");
  }
  return it;
}

/**
 * JsonbIteratorNext() worker:  Return parent, while freeing memory for current
 * iterator
 */
export function freeAndGetParent(it: JsonbIterator): JsonbIterator {
  const v: JsonbIterator = it.parent;
  pfree(it);
  return v;
}

/**
 * Worker for "contains" operator's function
 *
 * Formally speaking, containment is top-down, unordered subtree isomorphism.
 *
 * Takes iterators that belong to some container type.  These iterators
 * "belong" to those values in the sense that they've just been initialized in
 * respect of them by the caller (perhaps in a nested fashion).
 *
 * "val" is lhs Jsonb, and mContained is rhs Jsonb when called from top level.
 * We determine if mContained is contained within val.
 */
export function JsonbDeepContains(val: Arr<JsonbIterator>, mContained: Arr<JsonbIterator>): boolean {
  let rval: JsonbIteratorToken = 0;
  let rcont: JsonbIteratorToken = 0;
  // Guard against stack overflow due to overly complex Jsonb.
  //
  // Functions called here independently take this precaution, but that
  // might not be sufficient since this is also a recursive function.
  check_stack_depth();
  const vval = new JsonbValue();
  rval = JsonbIteratorNext(val, vval, false);
  const vcontained = new JsonbValue();
  rcont = JsonbIteratorNext(mContained, vcontained, false);
  if (rval !== rcont) {
    // The differing return values can immediately be taken as indicating
    // two differing container types at this nesting level, which is
    // sufficient reason to give up entirely (but it should be the case
    // that they're both some container type).
    return false;
  } else if (rcont === WJB_BEGIN_OBJECT) {
    // If the lhs has fewer pairs than the rhs, it can't possibly contain
    // the rhs.  (This conclusion is safe only because we de-duplicate
    // keys in all Jsonb objects; thus there can be no corresponding
    // optimization in the array case.)  The case probably won't arise
    // often, but since it's such a cheap check we may as well make it.
    if (vval.val.object.nPairs < vcontained.val.object.nPairs) {
      return false;
    }
    // Work through rhs "is it contained within?" object
    for (;;) {
      let lhsVal: JsonbValue = null; // lhsVal is from pair in lhs object
      rcont = JsonbIteratorNext(mContained, vcontained, false);
      // When we get through caller's rhs "is it contained within?"
      // object without failing to find one of its values, it's
      // contained.
      if (rcont === WJB_END_OBJECT) {
        return true;
      }
      const lhsValBuf = new JsonbValue();
      // First, find value by key...
      lhsVal = getKeyJsonValueFromContainer(val[0].container, vcontained.val.string.val, vcontained.val.string.len, lhsValBuf);
      if (lhsVal === null) {
        return false;
      }
      // ...at this stage it is apparent that there is at least a key
      // match for this rhs pair.
      rcont = JsonbIteratorNext(mContained, vcontained, true);
      // Compare rhs pair's value with lhs pair's value just found using
      // key
      if (lhsVal.type !== vcontained.type) {
        return false;
      } else if (lhsVal.type >= jbvNull && lhsVal.type <= jbvBool || lhsVal.type === jbvDatetime) {
        if (!equalsJsonbScalarValue(lhsVal, vcontained)) {
          return false;
        }
      } else {
        // Nested container value (object or array)
        const nestval = [null] as Arr<JsonbIterator>;
        const nestContained = [null] as Arr<JsonbIterator>;
        nestval[0] = JsonbIteratorInit(lhsVal.val.binary.data);
        nestContained[0] = JsonbIteratorInit(vcontained.val.binary.data);
        // Match "value" side of rhs datum object's pair recursively.
        // It's a nested structure.
        //
        // Note that nesting still has to "match up" at the right
        // nesting sub-levels.  However, there need only be zero or
        // more matching pairs (or elements) at each nesting level
        // (provided the *rhs* pairs/elements *all* match on each
        // level), which enables searching nested structures for a
        // single String or other primitive type sub-datum quite
        // effectively (provided the user constructed the rhs nested
        // structure such that we "know where to look").
        //
        // In other words, the mapping of container nodes in the rhs
        // "vcontained" Jsonb to internal nodes on the lhs is
        // injective, and parent-child edges on the rhs must be mapped
        // to parent-child edges on the lhs to satisfy the condition
        // of containment (plus of course the mapped nodes must be
        // equal).
        if (!JsonbDeepContains(nestval, nestContained)) {
          return false;
        }
      }
    }
  } else if (rcont === WJB_BEGIN_ARRAY) {
    let lhsConts: JsonbValue = null;
    let nLhsElems: number = vval.val.array.nElems >>> 0;
    // Handle distinction between "raw scalar" pseudo arrays, and real
    // arrays.
    //
    // A raw scalar may contain another raw scalar, and an array may
    // contain a raw scalar, but a raw scalar may not contain an array. We
    // don't do something like this for the object case, since objects can
    // only contain pairs, never raw scalars (a pair is represented by an
    // rhs object argument with a single contained pair).
    if (vval.val.array.rawScalar && !vcontained.val.array.rawScalar) {
      return false;
    }
    // Work through rhs "is it contained within?" array
    for (;;) {
      rcont = JsonbIteratorNext(mContained, vcontained, true);
      // When we get through caller's rhs "is it contained within?"
      // array without failing to find one of its values, it's
      // contained.
      if (rcont === WJB_END_ARRAY) {
        return true;
      }
      if (vcontained.type >= jbvNull && vcontained.type <= jbvBool || vcontained.type === jbvDatetime) {
        if (findJsonbValueFromContainer(val[0].container, JB_FARRAY, vcontained) === null) {
          return false;
        }
      } else {
        let i: number = 0;
        // If this is first container found in rhs array (at this
        // depth), initialize temp lhs array of containers
        if (lhsConts === null) {
          let j: number = 0;
          // Make room for all possible values
          lhsConts = allocObjs(JsonbValue, nLhsElems);
          for (i = 0; i < nLhsElems; i++) {
            // Store all lhs elements in temp array
            rcont = JsonbIteratorNext(val, vval, true);
            if (vval.type === jbvBinary) {
              assignAs(JsonbValue, JsonbValue.at(lhsConts, j++), vval);
            }
          }
          // No container elements in temp array, so give up now
          if (j === 0) {
            return false;
          }
          // We may have only partially filled array
          nLhsElems = j;
        }
        // XXX: Nested array containment is O(N^2)
        for (i = 0; i < nLhsElems; i++) {
          // Nested container value (object or array)
          const nestval = [null] as Arr<JsonbIterator>;
          const nestContained = [null] as Arr<JsonbIterator>;
          let contains: boolean = false;
          nestval[0] = JsonbIteratorInit(JsonbValue.at(lhsConts, i).val.binary.data);
          nestContained[0] = JsonbIteratorInit(vcontained.val.binary.data);
          contains = JsonbDeepContains(nestval, nestContained);
          if (nestval[0]) {
            pfree(nestval[0]);
          }
          if (nestContained[0]) {
            pfree(nestContained[0]);
          }
          if (contains) {
            break;
          }
        }
        // Report rhs container value is not contained if couldn't
        // match rhs container to *some* lhs cont
        if (i === nLhsElems) {
          return false;
        }
      }
    }
  } else {
    throw elog(21, $c, 1428, 'JsonbDeepContains')("invalid jsonb container type");
  }
  throw elog(21, $c, 1431, 'JsonbDeepContains')("unexpectedly fell off end of jsonb container");
  return false;
}

/**
 * Hash a JsonbValue scalar value, mixing the hash value into an existing
 * hash provided by the caller.
 *
 * Some callers may wish to independently XOR in JB_FOBJECT and JB_FARRAY
 * flags.
 */
export function JsonbHashScalarValue(scalarVal: JsonbValue, hash: Arr<number>): void {
  let tmp: number = 0;
  // Compute hash value for scalarVal
  switch (scalarVal.type) {
    case jbvNull:
      tmp = 0x1;
      break;
    case jbvString:
      tmp = DatumGetUInt32(hash_any(scalarVal.val.string.val, scalarVal.val.string.len));
      break;
    case jbvNumeric:
      // Must hash equal numerics to equal hash codes
      tmp = DatumGetUInt32(DirectFunctionCall1Coll(hash_numeric, 0, NumericGetDatum(scalarVal.val.numeric)));
      break;
    case jbvBool:
      tmp = (scalarVal.val.boolean ? 0x2 : 0x4) >>> 0;
      break;
    default:
      throw elog(21, $c, 1467, 'JsonbHashScalarValue')("invalid jsonb scalar type");
      tmp = 0; // keep compiler quiet
      break;
  }
  // Combine hash values of successive keys, values and elements by rotating
  // the previous value left 1 bit, then XOR'ing in the new
  // key/value/element's hash value.
  hash[0] = pg_rotate_left32(hash[0], 1);
  hash[0] = (hash[0] ^ tmp) >>> 0;
}

/**
 * Hash a value to a 64-bit value, with a seed. Otherwise, similar to
 * JsonbHashScalarValue.
 */
export function JsonbHashScalarValueExtended(scalarVal: JsonbValue, hash: Arr<bigint>, seed: bigint): void {
  let tmp: bigint = 0n;
  switch (scalarVal.type) {
    case jbvNull:
      tmp = BigInt.asUintN(64, seed + 1n);
      break;
    case jbvString:
      tmp = DatumGetUInt64(hash_any_extended(scalarVal.val.string.val, scalarVal.val.string.len, seed));
      break;
    case jbvNumeric:
      tmp = DatumGetUInt64(DirectFunctionCall2Coll(hash_numeric_extended, 0, NumericGetDatum(scalarVal.val.numeric), UInt64GetDatum(seed)));
      break;
    case jbvBool:
      if (seed) {
        tmp = DatumGetUInt64(DirectFunctionCall2Coll(hashcharextended, 0, BoolGetDatum(scalarVal.val.boolean), UInt64GetDatum(seed)));
      } else {
        tmp = BigInt.asUintN(64, BigInt(scalarVal.val.boolean ? 0x2 : 0x4));
      }
      break;
    default:
      throw elog(21, $c, 1516, 'JsonbHashScalarValueExtended')("invalid jsonb scalar type");
      break;
  }
  hash[0] = BigInt.asUintN(64, hash[0] << 1n) & 0xfffffffefffffffen | hash[0] >> 31n & 4294967297n;
  hash[0] = hash[0] ^ tmp;
}

/** Are two scalar JsonbValues of the same type a and b equal? */
export function equalsJsonbScalarValue(a: JsonbValue, b: JsonbValue): boolean {
  if (a.type === b.type) {
    switch (a.type) {
      case jbvNull:
        return true;
      case jbvString:
        return lengthCompareJsonbStringValue(a, b) === 0;
      case jbvNumeric:
        return DatumGetBool(DirectFunctionCall2Coll(numeric_eq, 0, a.val.numeric ?? 0, b.val.numeric ?? 0));
      case jbvBool:
        return a.val.boolean === b.val.boolean;
      default:
        throw elog(21, $c, 1546, 'equalsJsonbScalarValue')("invalid jsonb scalar type");
    }
  }
  throw elog(21, $c, 1549, 'equalsJsonbScalarValue')("jsonb scalar type mismatch");
  return false;
}

/**
 * Compare two scalar JsonbValues, returning -1, 0, or 1.
 *
 * Strings are compared using the default collation.  Used by B-tree
 * operators, where a lexical sort order is generally expected.
 */
export function compareJsonbScalarValue(a: JsonbValue, b: JsonbValue): number {
  if (a.type === b.type) {
    switch (a.type) {
      case jbvNull:
        return 0;
      case jbvString:
        return varstr_cmp(a.val.string.val, a.val.string.len, b.val.string.val, b.val.string.len, DEFAULT_COLLATION_OID);
      case jbvNumeric:
        return DatumGetInt32(DirectFunctionCall2Coll(numeric_cmp, 0, a.val.numeric ?? 0, b.val.numeric ?? 0));
      case jbvBool:
        if (a.val.boolean === b.val.boolean) {
          return 0;
        } else if (a.val.boolean > b.val.boolean) {
          return 1;
        } else {
          return -1;
        }
      default:
        throw elog(21, $c, 1586, 'compareJsonbScalarValue')("invalid jsonb scalar type");
    }
  }
  throw elog(21, $c, 1589, 'compareJsonbScalarValue')("jsonb scalar type mismatch");
  return -1;
}

// Functions for manipulating the resizable buffer used by convertJsonb and
// its subroutines.

/**
 * Reserve 'len' bytes, at the end of the buffer, enlarging it if necessary.
 * Returns the offset to the reserved area. The caller is expected to fill
 * the reserved area later with copyToBuffer().
 */
export function reserveFromBuffer(buffer: StringInfoData, len: number): number {
  let offset: number = 0;
  // Make more room if needed
  enlargeStringInfo(buffer, len);
  // remember current offset
  offset = buffer.len;
  // reserve the space
  buffer.len += len;
  // Keep a trailing null in place, even though it's not useful for us; it
  // seems best to preserve the invariants of StringInfos.
  buffer.data.$put(buffer.len, 0 /* \x0 */);
  return offset;
}

/** Copy 'len' bytes to a previously reserved area in buffer. */
export function copyToBuffer(buffer: StringInfoData, offset: number, data: any, len: number): void {
  copyText(buffer.data.$add(offset), data, len);
}

/** A shorthand for reserveFromBuffer + copyToBuffer. */
export function appendToBuffer(buffer: StringInfoData, data: any, len: number): void {
  let offset: number = 0;
  offset = reserveFromBuffer(buffer, len);
  copyToBuffer(buffer, offset, data, len);
}

/**
 * Append padding, so that the length of the StringInfo is int-aligned.
 * Returns the number of padding bytes appended.
 */
export function padBufferToInt(buffer: StringInfoData): number {
  let padlen: number = 0;
  let p: number = 0;
  let offset: number = 0;
  padlen = alignDown(buffer.len + 3, 4) - buffer.len | 0;
  offset = reserveFromBuffer(buffer, padlen);
  // padlen must be small, so this is probably faster than a memset
  for (p = 0; p < padlen; p++) {
    buffer.data.$put(offset + p, 0 /* \x0 */);
  }
  return toInt16(padlen);
}

/** Given a JsonbValue, convert to Jsonb. The result is palloc'd. */
export function convertToJsonb(val: JsonbValue): Jsonb {
  const jentry = [0];
  let res: Jsonb = null;
  // Should not already have binary representation
  const buffer = new StringInfoData();
  // Allocate an output buffer. It will be enlarged as needed
  initStringInfo(buffer);
  // Make room for the varlena header
  reserveFromBuffer(buffer, VARHDRSZ);
  convertJsonbValue(buffer, jentry, val, 0);
  // Note: the JEntry of the root is discarded. Therefore the root
  // JsonbContainer struct must contain enough information to tell what kind
  // of value it is.
  res = Jsonb.of(buffer.data);
  SET_VARSIZE(res, buffer.len);
  return res;
}

/**
 * Subroutine of convertJsonb: serialize a single JsonbValue into buffer.
 *
 * The JEntry header for this node is returned in *header.  It is filled in
 * with the length of this value and appropriate type bits.  If we wish to
 * store an end offset rather than a length, it is the caller's responsibility
 * to adjust for that.
 *
 * If the value is an array or an object, this recurses. 'level' is only used
 * for debugging purposes.
 */
export function convertJsonbValue(buffer: StringInfoData, header: Arr<JEntry>, val: JsonbValue, level: number): void {
  check_stack_depth();
  if (val === null) {
    return;
  }
  // A JsonbValue passed as val should never have a type of jbvBinary, and
  // neither should any of its sub-components. Those values will be produced
  // by convertJsonbArray and convertJsonbObject, the results of which will
  // not be passed back to this function as an argument.
  if (val.type >= jbvNull && val.type <= jbvBool || val.type === jbvDatetime) {
    convertJsonbScalar(buffer, header, val);
  } else if (val.type === jbvArray) {
    convertJsonbArray(buffer, header, val, level);
  } else if (val.type === jbvObject) {
    convertJsonbObject(buffer, header, val, level);
  } else {
    throw elog(21, $c, 1738, 'convertJsonbValue')("unknown type of jsonb container to convert");
  }
}

export function convertJsonbArray(buffer: StringInfoData, header: Arr<JEntry>, val: JsonbValue, level: number): void {
  let base_offset: number = 0;
  let jentry_offset: number = 0;
  let i: number = 0;
  let totallen: number = 0;
  const containerhead = [0];
  const nElems: number = val.val.array.nElems;
  // Remember where in the buffer this array starts.
  base_offset = buffer.len;
  // Align to 4-byte boundary (any padding counts as part of my data)
  padBufferToInt(buffer);
  // Construct the header Jentry and store it in the beginning of the
  // variable-length payload.
  containerhead[0] = (nElems | JB_FARRAY) >>> 0;
  if (val.val.array.rawScalar) {
    containerhead[0] = (containerhead[0] | JB_FSCALAR) >>> 0;
  }
  jentry_offset = reserveFromBuffer(buffer, 4);
  buffer.data.$m.dv.setUint32(buffer.data.$o + jentry_offset, containerhead[0], true);
  // Reserve space for the JEntries of the elements.
  jentry_offset = reserveFromBuffer(buffer, 4 * nElems | 0);
  totallen = 0;
  for (i = 0; i < nElems; i++) {
    const elem: JsonbValue = JsonbValue.at(val.val.array.elems, i);
    let len: number = 0;
    const meta = [0];
    // Convert element, producing a JEntry and appending its
    // variable-length data to buffer
    convertJsonbValue(buffer, meta, elem, level + 1);
    len = meta[0] & 0xfffffff | 0;
    totallen += len;
    // Bail out if total variable-length data exceeds what will fit in a
    // JEntry length field.  We check this in each iteration, not just
    // once at the end, to forestall possible integer overflow.
    if (totallen > JENTRY_OFFLENMASK) {
      throw ereport(21, $c, 1796, 'convertJsonbArray')(errcode(261), errmsg("total size of jsonb array elements exceeds the maximum of %d bytes", 0xfffffff));
    }
    // Convert each JB_OFFSET_STRIDE'th length to an offset.
    if (i % JB_OFFSET_STRIDE === 0) {
      meta[0] = ((meta[0] & JENTRY_TYPEMASK | totallen >>> 0) >>> 0 | JENTRY_HAS_OFF) >>> 0;
    }
    buffer.data.$m.dv.setUint32(buffer.data.$o + jentry_offset, meta[0], true);
    jentry_offset = jentry_offset + 4 | 0;
  }
  // Total data size is everything we've appended to buffer
  totallen = buffer.len - base_offset;
  // Check length again, since we didn't include the metadata above
  if (totallen > JENTRY_OFFLENMASK) {
    throw ereport(21, $c, 1816, 'convertJsonbArray')(errcode(261), errmsg("total size of jsonb array elements exceeds the maximum of %d bytes", 0xfffffff));
  }
  // Initialize the header of this node in the container's JEntry array
  header[0] = (JENTRY_ISCONTAINER | totallen) >>> 0;
}

export function convertJsonbObject(buffer: StringInfoData, header: Arr<JEntry>, val: JsonbValue, level: number): void {
  let base_offset: number = 0;
  let jentry_offset: number = 0;
  let i: number = 0;
  let totallen: number = 0;
  const containerheader = [0];
  const nPairs: number = val.val.object.nPairs;
  // Remember where in the buffer this object starts.
  base_offset = buffer.len;
  // Align to 4-byte boundary (any padding counts as part of my data)
  padBufferToInt(buffer);
  // Construct the header Jentry and store it in the beginning of the
  // variable-length payload.
  containerheader[0] = (nPairs | JB_FOBJECT) >>> 0;
  jentry_offset = reserveFromBuffer(buffer, 4);
  buffer.data.$m.dv.setUint32(buffer.data.$o + jentry_offset, containerheader[0], true);
  // Reserve space for the JEntries of the keys and values.
  jentry_offset = reserveFromBuffer(buffer, 4 * nPairs * 2 | 0);
  // Iterate over the keys, then over the values, since that is the ordering
  // we want in the on-disk representation.
  totallen = 0;
  for (i = 0; i < nPairs; i++) {
    const pair: JsonbPair = JsonbPair.at(val.val.object.pairs, i);
    let len: number = 0;
    const meta = [0];
    // Convert key, producing a JEntry and appending its variable-length
    // data to buffer
    convertJsonbScalar(buffer, meta, pair);
    len = meta[0] & 0xfffffff | 0;
    totallen += len;
    // Bail out if total variable-length data exceeds what will fit in a
    // JEntry length field.  We check this in each iteration, not just
    // once at the end, to forestall possible integer overflow.
    if (totallen > JENTRY_OFFLENMASK) {
      throw ereport(21, $c, 1877, 'convertJsonbObject')(errcode(261), errmsg("total size of jsonb object elements exceeds the maximum of %d bytes", 0xfffffff));
    }
    // Convert each JB_OFFSET_STRIDE'th length to an offset.
    if (i % JB_OFFSET_STRIDE === 0) {
      meta[0] = ((meta[0] & JENTRY_TYPEMASK | totallen >>> 0) >>> 0 | JENTRY_HAS_OFF) >>> 0;
    }
    buffer.data.$m.dv.setUint32(buffer.data.$o + jentry_offset, meta[0], true);
    jentry_offset = jentry_offset + 4 | 0;
  }
  for (i = 0; i < nPairs; i++) {
    const pair: JsonbPair = JsonbPair.at(val.val.object.pairs, i);
    let len: number = 0;
    const meta = [0];
    // Convert value, producing a JEntry and appending its variable-length
    // data to buffer
    convertJsonbValue(buffer, meta, pair.value, level + 1);
    len = meta[0] & 0xfffffff | 0;
    totallen += len;
    // Bail out if total variable-length data exceeds what will fit in a
    // JEntry length field.  We check this in each iteration, not just
    // once at the end, to forestall possible integer overflow.
    if (totallen > JENTRY_OFFLENMASK) {
      throw ereport(21, $c, 1912, 'convertJsonbObject')(errcode(261), errmsg("total size of jsonb object elements exceeds the maximum of %d bytes", 0xfffffff));
    }
    // Convert each JB_OFFSET_STRIDE'th length to an offset.
    if ((i + nPairs) % JB_OFFSET_STRIDE === 0) {
      meta[0] = ((meta[0] & JENTRY_TYPEMASK | totallen >>> 0) >>> 0 | JENTRY_HAS_OFF) >>> 0;
    }
    buffer.data.$m.dv.setUint32(buffer.data.$o + jentry_offset, meta[0], true);
    jentry_offset = jentry_offset + 4 | 0;
  }
  // Total data size is everything we've appended to buffer
  totallen = buffer.len - base_offset;
  // Check length again, since we didn't include the metadata above
  if (totallen > JENTRY_OFFLENMASK) {
    throw ereport(21, $c, 1932, 'convertJsonbObject')(errcode(261), errmsg("total size of jsonb object elements exceeds the maximum of %d bytes", 0xfffffff));
  }
  // Initialize the header of this node in the container's JEntry array
  header[0] = (JENTRY_ISCONTAINER | totallen) >>> 0;
}

export function convertJsonbScalar(buffer: StringInfoData, header: Arr<JEntry>, scalarVal: JsonbValue): void {
  let numlen: number = 0;
  let padlen: number = 0;
  switch (scalarVal.type) {
    case jbvNull:
      header[0] = JENTRY_ISNULL;
      break;
    case jbvString:
      appendToBuffer(buffer, scalarVal.val.string.val, scalarVal.val.string.len);
      header[0] = scalarVal.val.string.len >>> 0;
      break;
    case jbvNumeric:
      numlen = VARSIZE_ANY(scalarVal.val.numeric) | 0;
      padlen = padBufferToInt(buffer);
      appendToBuffer(buffer, scalarVal.val.numeric, numlen);
      header[0] = (JENTRY_ISNUMERIC | padlen + numlen) >>> 0;
      break;
    case jbvBool:
      header[0] = (scalarVal.val.boolean ? JENTRY_ISBOOL_TRUE : JENTRY_ISBOOL_FALSE) >>> 0;
      break;
    case jbvDatetime:
      {
        let len: number = 0;
        const buf = newBytes(129);
        JsonEncodeDateTime(buf, scalarVal.val.datetime.value, scalarVal.val.datetime.typid, scalarVal.val.datetime.tz$);
        len = strlen(buf);
        appendToBuffer(buffer, buf, len | 0);
        header[0] = len >>> 0;
      }
      break;
    default:
      throw elog(21, $c, 1990, 'convertJsonbScalar')("invalid jsonb scalar type");
  }
}

/**
 * Compare two jbvString JsonbValue values, a and b.
 *
 * This is a special qsort() comparator used to sort strings in certain
 * internal contexts where it is sufficient to have a well-defined sort order.
 * In particular, object pair keys are sorted according to this criteria to
 * facilitate cheap binary searches where we don't care about lexical sort
 * order.
 *
 * a and b are first sorted based on their length.  If a tie-breaker is
 * required, only then do we consider string binary equality.
 */
export function lengthCompareJsonbStringValue(a: any, b: any): number {
  const va: JsonbValue = a;
  const vb: JsonbValue = b;
  return lengthCompareJsonbString(va.val.string.val, va.val.string.len, vb.val.string.val, vb.val.string.len);
}

/**
 * Subroutine for lengthCompareJsonbStringValue
 *
 * This is also useful separately to implement binary search on
 * JsonbContainers.
 */
export function lengthCompareJsonbString(val1: Ptr, len1: number, val2: Ptr, len2: number): number {
  if (len1 === len2) {
    return memcmp(val1, val2, len1);
  } else {
    return len1 > len2 ? 1 : -1;
  }
}

/**
 * qsort_arg() comparator to compare JsonbPair keys.
 *
 * Third argument 'binequal' may point to a bool. If it's not NULL, and
 * the two pairs have equal keys, *binequal is set to true.  This allows
 * uniqueifyJsonbObject to cheaply detect whether there were duplicate keys.
 *
 * N.B: String comparisons here are "length-wise"
 *
 * Pairs with equal keys are sorted by descending order fields.  Since
 * uniqueifyJsonbObject will keep the first pair of any group with equal
 * keys, this ensures "last one wins" behavior as desired.
 */
export function lengthCompareJsonbPair(a: any, b: any, binequal: any): number {
  const pa: JsonbPair = a;
  const pb: JsonbPair = b;
  let res: number = 0;
  res = lengthCompareJsonbStringValue(pa, pb);
  if (res === 0 && binequal !== null) {
    asArr(binequal, "bool")[0] = true;
  }
  // If equal key strings, sort by descending "order"
  if (res === 0) {
    res = pa.order > pb.order ? -1 : 1;
  }
  return res;
}

/** Sort and unique-ify pairs in JsonbValue object */
export function uniqueifyJsonbObject(object: JsonbValue, unique_keys: boolean, skip_nulls: boolean): void {
  const pairs: JsonbPair = object.val.object.pairs;
  const nPairs: number = object.val.object.nPairs;
  const hasNonUniq = [false];
  if (nPairs > 1) {
    qsort_arg(pairs, nPairs, sizeof(JsonbPair), lengthCompareJsonbPair, typed(hasNonUniq, "bool"));
  }
  if (hasNonUniq[0] && unique_keys) {
    throw ereport(21, $c, 2082, 'uniqueifyJsonbObject')(errcode(786562), errmsg("duplicate JSON object key value"));
  }
  if (hasNonUniq[0] || skip_nulls) {
    let nNewPairs: number = 0;
    for (let i: number = 0; i < nPairs; i++) {
      const ptr: JsonbPair = JsonbPair.at(pairs, i);
      // Skip duplicate keys
      if (nNewPairs > 0 && lengthCompareJsonbStringValue(JsonbPair.at(pairs, nNewPairs - 1), ptr) === 0) {
        continue;
      }
      // Skip null values, if told to
      if (skip_nulls && ptr.value.type === jbvNull) {
        continue;
      }
      // Emit this pair, but avoid no-op copy
      if (i > nNewPairs) {
        JsonbPair.at(pairs, nNewPairs).$set(ptr);
      }
      // Renumber so that order fields again match pairs' array indexes.
      // This ensures that if any more pairs are added later, they will
      // correctly be seen as later than these.
      JsonbPair.at(pairs, nNewPairs).order = nNewPairs >>> 0;
      nNewPairs++;
    }
    object.val.object.nPairs = nNewPairs;
  }
}
