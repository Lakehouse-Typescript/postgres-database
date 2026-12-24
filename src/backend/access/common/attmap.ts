// attmap.c
//   Attribute mapping support.
//
// This file provides utility routines to build and manage attribute
// mappings by comparing input and output TupleDescs.  Such mappings
// are typically used by DDL operating on inheritance and partition trees
// to do a conversion between rowtypes logically equivalent but with
// columns in a different order, taking into account dropped columns.
// They are also used by the tuple conversion routines in tupconvert.c.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/common/attmap.c
import { format_type_be, format_type_with_typemod } from '../../utils/adt/format_type.ts';
import { errcode, errdetail, errmsg, errmsg_internal } from '../../utils/error/elog.ts';
import { AttrMap } from '../../../include/access/attmap.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { Ptr, numbers, toInt16, typed } from '../../../runtime/c.ts';
import { ereport } from '../../../runtime/error.ts';
import { strcmp } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { CompactAttribute, TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'attmap.c';

/**
 * make_attrmap
 *
 * Utility routine to allocate an attribute map in the current memory
 * context.
 */
export function make_attrmap(maplen: number): AttrMap {
  let res: AttrMap = null;
  res = new AttrMap();
  res.maplen = maplen;
  res.attnums = numbers(Int16Array, maplen);
  return res;
}

/**
 * free_attrmap
 *
 * Utility routine to release an attribute map.
 */
export function free_attrmap(map: AttrMap): void {
  pfree(typed(map.attnums, "i16"));
  pfree(map);
}

/**
 * build_attrmap_by_position
 *
 * Return a palloc'd bare attribute map for tuple conversion, matching input
 * and output columns by position.  Dropped columns are ignored in both input
 * and output, marked as 0.  This is normally a subroutine for
 * convert_tuples_by_position in tupconvert.c, but it can be used standalone.
 *
 * Note: the errdetail messages speak of indesc as the "returned" rowtype,
 * outdesc as the "expected" rowtype.  This is okay for current uses but
 * might need generalization in future.
 */
export function build_attrmap_by_position(indesc: TupleDescData, outdesc: TupleDescData, msg: Ptr): AttrMap {
  let attrMap: AttrMap = null;
  let nincols: number = 0;
  let noutcols: number = 0;
  let n: number = 0;
  let i: number = 0;
  let j: number = 0;
  let same: boolean = false;
  // The length is computed as the number of attributes of the expected
  // rowtype as it includes dropped attributes in its count.
  n = outdesc.natts;
  attrMap = make_attrmap(n);
  j = 0; // j is next physical input attribute
  nincols = noutcols = 0; // these count non-dropped attributes
  same = true;
  for (i = 0; i < n; i++) {
    const outatt: FormData_pg_attribute = TupleDescAttr(outdesc, i);
    if (outatt.attisdropped) {
      continue;
    }
    // attrMap->attnums[i] is already 0
    noutcols++;
    for (; j < indesc.natts; j++) {
      const inatt: FormData_pg_attribute = TupleDescAttr(indesc, j);
      if (inatt.attisdropped) {
        continue;
      }
      nincols++;
      // Found matching column, now check type
      if (outatt.atttypid !== inatt.atttypid || outatt.atttypmod !== inatt.atttypmod && outatt.atttypmod >= 0) {
        throw ereport(21, $c, 115, 'build_attrmap_by_position')(errcode(67141764), errmsg_internal("%s", msg), errdetail("Returned type %s does not match expected type %s in column \"%s\" (position %d).", format_type_with_typemod(inatt.atttypid, inatt.atttypmod), format_type_with_typemod(outatt.atttypid, outatt.atttypmod), outatt.attname.data, noutcols));
      }
      attrMap.attnums[i] = toInt16(j + 1);
      j++;
      break;
    }
    if (attrMap.attnums[i] === 0) {
      same = false; // we'll complain below
    }
  }
  // Check for unused input columns
  for (; j < indesc.natts; j++) {
    if (TupleDescCompactAttr(indesc, j).attisdropped) {
      continue;
    }
    nincols++;
    same = false; // we'll complain below
  }
  // Report column count mismatch using the non-dropped-column counts
  if (!same) {
    throw ereport(21, $c, 144, 'build_attrmap_by_position')(errcode(67141764), errmsg_internal("%s", msg), errdetail("Number of returned columns (%d) does not match expected column count (%d).", nincols, noutcols));
  }
  // Check if the map has a one-to-one match
  if (check_attrmap_match(indesc, outdesc, attrMap)) {
    // Runtime conversion is not needed
    free_attrmap(attrMap);
    return null;
  }
  return attrMap;
}

/**
 * build_attrmap_by_name
 *
 * Return a palloc'd bare attribute map for tuple conversion, matching input
 * and output columns by name.  (Dropped columns are ignored in both input and
 * output.)  This is normally a subroutine for convert_tuples_by_name in
 * tupconvert.c, but can be used standalone.
 *
 * If 'missing_ok' is true, a column from 'outdesc' not being present in
 * 'indesc' is not flagged as an error; AttrMap.attnums[] entry for such an
 * outdesc column will be 0 in that case.
 */
export function build_attrmap_by_name(indesc: TupleDescData, outdesc: TupleDescData, missing_ok: boolean): AttrMap {
  let attrMap: AttrMap = null;
  let outnatts: number = 0;
  let innatts: number = 0;
  let i: number = 0;
  let nextindesc: number = -1;
  outnatts = outdesc.natts;
  innatts = indesc.natts;
  attrMap = make_attrmap(outnatts);
  for (i = 0; i < outnatts; i++) {
    const outatt: FormData_pg_attribute = TupleDescAttr(outdesc, i);
    let attname: Ptr = null;
    let atttypid: Oid = 0;
    let atttypmod: number = 0;
    let j: number = 0;
    if (outatt.attisdropped) {
      continue;
    }
    // attrMap->attnums[i] is already 0
    attname = outatt.attname.data;
    atttypid = outatt.atttypid;
    atttypmod = outatt.atttypmod;
    // Now search for an attribute with the same name in the indesc. It
    // seems likely that a partitioned table will have the attributes in
    // the same order as the partition, so the search below is optimized
    // for that case.  It is possible that columns are dropped in one of
    // the relations, but not the other, so we use the 'nextindesc'
    // counter to track the starting point of the search.  If the inner
    // loop encounters dropped columns then it will have to skip over
    // them, but it should leave 'nextindesc' at the correct position for
    // the next outer loop.
    for (j = 0; j < innatts; j++) {
      let inatt: FormData_pg_attribute = null;
      nextindesc++;
      if (nextindesc >= innatts) {
        nextindesc = 0;
      }
      inatt = TupleDescAttr(indesc, nextindesc);
      if (inatt.attisdropped) {
        continue;
      }
      if (strcmp(attname, inatt.attname.data) === 0) {
        // Found it, check type
        if (atttypid !== inatt.atttypid || atttypmod !== inatt.atttypmod) {
          throw ereport(21, $c, 229, 'build_attrmap_by_name')(errcode(67141764), errmsg("could not convert row type"), errdetail("Attribute \"%s\" of type %s does not match corresponding attribute of type %s.", attname, format_type_be(outdesc.tdtypeid), format_type_be(indesc.tdtypeid)));
        }
        attrMap.attnums[i] = inatt.attnum;
        break;
      }
    }
    if (attrMap.attnums[i] === 0 && !missing_ok) {
      throw ereport(21, $c, 241, 'build_attrmap_by_name')(errcode(67141764), errmsg("could not convert row type"), errdetail("Attribute \"%s\" of type %s does not exist in type %s.", attname, format_type_be(outdesc.tdtypeid), format_type_be(indesc.tdtypeid)));
    }
  }
  return attrMap;
}

/**
 * build_attrmap_by_name_if_req
 *
 * Returns mapping created by build_attrmap_by_name, or NULL if no
 * conversion is required.  This is a convenience routine for
 * convert_tuples_by_name() in tupconvert.c and other functions, but it
 * can be used standalone.
 */
export function build_attrmap_by_name_if_req(indesc: TupleDescData, outdesc: TupleDescData, missing_ok: boolean): AttrMap {
  let attrMap: AttrMap = null;
  // Verify compatibility and prepare attribute-number map
  attrMap = build_attrmap_by_name(indesc, outdesc, missing_ok);
  // Check if the map has a one-to-one match
  if (check_attrmap_match(indesc, outdesc, attrMap)) {
    // Runtime conversion is not needed
    free_attrmap(attrMap);
    return null;
  }
  return attrMap;
}

/**
 * check_attrmap_match
 *
 * Check to see if the map is a one-to-one match, in which case we need
 * not to do a tuple conversion, and the attribute map is not necessary.
 */
export function check_attrmap_match(indesc: TupleDescData, outdesc: TupleDescData, attrMap: AttrMap): boolean {
  let i: number = 0;
  // no match if attribute numbers are not the same
  if (indesc.natts !== outdesc.natts) {
    return false;
  }
  for (i = 0; i < attrMap.maplen; i++) {
    const inatt: CompactAttribute = TupleDescCompactAttr(indesc, i);
    let outatt: CompactAttribute = null;
    // If the input column has a missing attribute, we need a conversion.
    if (inatt.atthasmissing) {
      return false;
    }
    if (attrMap.attnums[i] === i + 1) {
      continue;
    }
    outatt = TupleDescCompactAttr(outdesc, i);
    // If it's a dropped column and the corresponding input column is also
    // dropped, we don't need a conversion.  However, attlen and
    // attalignby must agree.
    if (attrMap.attnums[i] === 0 && inatt.attisdropped && inatt.attlen === outatt.attlen && inatt.attalignby === outatt.attalignby) {
      continue;
    }
    return false;
  }
  return true;
}
