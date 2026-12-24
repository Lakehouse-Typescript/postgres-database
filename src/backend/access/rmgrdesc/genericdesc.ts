// genericdesc.c
//   rmgr descriptor routines for access/transam/generic_xlog.c
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/access/rmgrdesc/genericdesc.c
import { appendStringInfo } from '../../../common/stringinfo.ts';
import { $, Mem, Ptr, memOf, offOf, peek, ptrTo, scalarBox } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';

/**
 * Description of generic xlog record: write page regions that this record
 * overrides.
 */
export function generic_desc(buf: StringInfoData, record: XLogReaderState): void {
  let $tmp: Ptr;
  let ptr$: Mem = memOf($tmp = record.record.main_data), ptr = offOf($tmp);
  const end: Ptr = ptrTo(ptr$, ptr + record.record.main_data_len);
  while (ptr < end.$o) {
    const offset = scalarBox("u16", 0);
    const length = scalarBox("u16", 0);
    offset[0] = peek(ptrTo(ptr$, ptr), "u16");
    ptr += 2;
    length[0] = peek(ptrTo(ptr$, ptr), "u16");
    ptr += 2;
    ptr += length[0];
    if (ptr < end.$o) {
      appendStringInfo(buf, "offset %u, length %u; ", offset[0], length[0]);
    } else {
      appendStringInfo(buf, "offset %u, length %u", offset[0], length[0]);
    }
  }
}

/**
 * Identification of generic xlog record: we don't distinguish any subtypes
 * inside generic xlog records.
 */
export function generic_identify(info: number): Ptr {
  return $("Generic");
}
