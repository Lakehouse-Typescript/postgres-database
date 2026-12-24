// printsimple.c
//   Routines to print out tuples containing only a limited range of
//   builtin types without catalog access.  This is intended for
//   backends that don't have catalog access because they are not bound
//   to a specific database, such as some walsender processes.  It
//   doesn't handle standalone backends or protocol versions other than
//   3.0, because we don't need such handling for current applications.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/common/printsimple.c
import { pq_beginmessage, pq_endmessage, pq_sendcountedtext, pq_sendstring } from '../../libpq/pqformat.ts';
import { pg_detoast_datum_packed } from '../../utils/fmgr/fmgr.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { INT4OID, INT8OID, OIDOID, TEXTOID } from '../../../include/catalog/pg_type_d.ts';
import { slot_getallattrs } from '../../../include/executor/tuptable.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint16, pq_sendint32 } from '../../../include/libpq/pqformat.inline.ts';
import { PqMsg_DataRow, PqMsg_RowDescription } from '../../../include/libpq/protocol.ts';
import { Datum, Ptr, newBytes } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetInt64, DatumGetObjectId, DatumGetPointer, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { pg_lltoa, pg_ltoa, pg_ultoa_n } from '../../../runtime/text.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { DestReceiver } from '../../../include/tcop/dest.ts';

/** For error reports. */
const $c = 'printsimple.c';

/** At startup time, send a RowDescription message. */
export function printsimple_startup(self: DestReceiver, operation: number, tupdesc: TupleDescData): void {
  let i: number = 0;
  const buf = new StringInfoData();
  pq_beginmessage(buf, PqMsg_RowDescription);
  pq_sendint16(buf, tupdesc.natts & 0xffff);
  for (i = 0; i < tupdesc.natts; ++i) {
    const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    pq_sendstring(buf, attr.attname.data);
    pq_sendint32(buf, 0); // table oid
    pq_sendint16(buf, 0); // attnum
    pq_sendint32(buf, (attr.atttypid | 0) >>> 0);
    pq_sendint16(buf, attr.attlen & 0xffff);
    pq_sendint32(buf, attr.atttypmod >>> 0);
    pq_sendint16(buf, 0); // format code
  }
  pq_endmessage(buf);
}

/** For each tuple, send a DataRow message. */
export function printsimple(slot: TupleTableSlot, self: DestReceiver): boolean {
  const tupdesc: TupleDescData = slot.tts_tupleDescriptor;
  let i: number = 0;
  // Make sure the tuple is fully deconstructed
  slot_getallattrs(slot);
  const buf = new StringInfoData();
  // Prepare and send message
  pq_beginmessage(buf, PqMsg_DataRow);
  pq_sendint16(buf, tupdesc.natts & 0xffff);
  for (i = 0; i < tupdesc.natts; ++i) {
    const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    let value: Datum = 0;
    if (slot.tts_isnull[i]) {
      pq_sendint32(buf, 4294967295);
      continue;
    }
    value = slot.tts_values[i];
    // We can't call the regular type output functions here because we
    // might not have catalog access.  Instead, we must hard-wire
    // knowledge of the required types.
    switch (attr.atttypid) {
      case TEXTOID:
        {
          const t: Ptr = pg_detoast_datum_packed(DatumGetPointer(value));
          pq_sendcountedtext(buf, VARDATA_ANY(t), VARSIZE_ANY_EXHDR(t) | 0);
        }
        break;
      case INT4OID:
        {
          const num: number = DatumGetInt32(value);
          // sign, 10 digits and '\0'
          let len: number = 0;
          const str = newBytes(12);
          len = pg_ltoa(num, str);
          pq_sendcountedtext(buf, str, len);
        }
        break;
      case INT8OID:
        {
          const num: bigint = DatumGetInt64(value);
          let len: number = 0;
          const str = newBytes(21);
          len = pg_lltoa(num, str);
          pq_sendcountedtext(buf, str, len);
        }
        break;
      case OIDOID:
        {
          const num: Oid = DatumGetObjectId(value);
          // 10 digits
          let len: number = 0;
          const str = newBytes(10);
          len = pg_ultoa_n(num, str);
          pq_sendcountedtext(buf, str, len);
        }
        break;
      default:
        throw elog(21, $c, 137, 'printsimple')("unsupported type OID: %u", attr.atttypid);
    }
  }
  pq_endmessage(buf);
  return true;
}
