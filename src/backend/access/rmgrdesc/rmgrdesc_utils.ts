// rmgrdesc_utils.c
//   Support functions for rmgrdesc routines
//
// Copyright (c) 2023-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/rmgrdesc_utils.c
import { appendStringInfo, appendStringInfoChar, appendStringInfoString } from '../../../common/stringinfo.ts';
import { $, Arr, asArr, toBytes } from '../../../runtime/c.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';

/**
 * Helper function to print an array, in the format described in the
 * README.
 */
export function array_desc(buf: StringInfoData, array: any, elem_size: number, count: number, elem_desc: (a0: StringInfoData, a1: any, a2: any) => void, data: any): void {
  if (count === 0) {
    appendStringInfoString(buf, $(" []"));
    return;
  }
  appendStringInfoString(buf, $(" ["));
  for (let i: number = 0; i < count; i++) {
    elem_desc(buf, toBytes(array).$add(elem_size * i), data);
    if (i < count - 1) {
      appendStringInfoString(buf, $(", "));
    }
  }
  appendStringInfoChar(buf, 93 /* ']' */);
}

export function offset_elem_desc(buf: StringInfoData, offset: any, data: any): void {
  appendStringInfo(buf, "%u", asArr(offset, "u16")[0]);
}

export function redirect_elem_desc(buf: StringInfoData, offset: any, data: any): void {
  const new_offset: Arr<OffsetNumber> = asArr(offset, "u16");
  appendStringInfo(buf, "%u->%u", new_offset[0], new_offset[1]);
}

export function oid_elem_desc(buf: StringInfoData, relid: any, data: any): void {
  appendStringInfo(buf, "%u", asArr(relid, "u32")[0]);
}
