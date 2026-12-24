// message.c
//   Generic logical messages.
//
// Copyright (c) 2013-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/logical/message.c
//
// NOTES
//
// Generic logical messages allow XLOG logging of arbitrary binary blobs that
// get passed to the logical decoding plugin. In normal XLOG processing they
// are same as NOOP.
//
// These messages can be either transactional or non-transactional.
// Transactional messages are part of current transaction and will be sent to
// decoding plugin using in a same way as DML operations.
// Non-transactional messages are sent to the plugin at the time when the
// logical decoding reads them from XLOG. This also means that transactional
// messages won't be delivered if the transaction was rolled back but the
// non-transactional one will always be delivered.
//
// Every message carries prefix to avoid conflicts between different decoding
// plugins. The plugin authors must take extra care to use unique prefix,
// good options seems to be for example to use the name of the extension.
import { GetCurrentTransactionId } from '../../access/transam/xact.ts';
import { XLogFlush } from '../../access/transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterData, XLogSetRecordFlags } from '../../access/transam/xloginsert.ts';
import { MyDatabaseId } from '../../utils/init/globals.ts';
import { RM_LOGICALMSG_ID } from '../../../include/access/rmgr.ts';
import { XLOG_INCLUDE_ORIGIN } from '../../../include/access/xlog.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { SizeOfLogicalMessage, XLOG_LOGICAL_MESSAGE, xl_logical_message } from '../../../include/replication/message.ts';
import { Ptr } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';

/** For error reports. */
const $c = 'message.c';

/** Write logical decoding message into XLog. */
export function LogLogicalMessage(prefix: Ptr, message: Ptr, size: number, transactional: boolean, flush: boolean): XLogRecPtr {
  let lsn: XLogRecPtr = 0;
  // Force xid to be allocated if we're emitting a transactional message.
  if (transactional) {
    GetCurrentTransactionId();
  }
  const xlrec = xl_logical_message.alloc();
  xlrec.dbId = MyDatabaseId;
  xlrec.transactional = transactional;
  // trailing zero is critical; see logicalmsg_desc
  xlrec.prefix_size = strlen(prefix) + 1;
  xlrec.message_size = size;
  XLogBeginInsert();
  XLogRegisterData(xlrec, SizeOfLogicalMessage);
  XLogRegisterData(prefix, xlrec.prefix_size >>> 0);
  XLogRegisterData(message, size >>> 0);
  // allow origin filtering
  XLogSetRecordFlags(XLOG_INCLUDE_ORIGIN);
  lsn = XLogInsert(RM_LOGICALMSG_ID, XLOG_LOGICAL_MESSAGE);
  // Make sure that the message hits disk before leaving if emitting a
  // non-transactional message when flush is requested.
  if (!transactional && flush) {
    XLogFlush(lsn);
  }
  return lsn;
}

/** Redo is basically just noop for logical decoding messages. */
export function logicalmsg_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  if (info !== XLOG_LOGICAL_MESSAGE) {
    throw elog(24, $c, 92, 'logicalmsg_redo')("logicalmsg_redo: unknown op code %u", info);
  }
  // This is only interesting for logical decoding, see decode.c.
}
