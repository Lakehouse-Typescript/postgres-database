// dest.c
//   support for communication destinations
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/tcop/dest.c
import { printsimple, printsimple_startup } from '../access/common/printsimple.ts';
import { debugStartup, debugtup, printtup_create_DR } from '../access/common/printtup.ts';
import { TransactionBlockStatusCode } from '../access/transam/xact.ts';
import { CreateCopyDestReceiver } from '../commands/copyto.ts';
import { CreateIntoRelDestReceiver } from '../commands/createas.ts';
import { CreateExplainSerializeDestReceiver } from '../commands/explain_dr.ts';
import { CreateTransientRelDestReceiver } from '../commands/matview.ts';
import { CreateSQLFunctionDestReceiver } from '../executor/functions.ts';
import { spi_dest_startup, spi_printtup } from '../executor/spi.ts';
import { CreateTupleQueueDestReceiver } from '../executor/tqueue.ts';
import { CreateTuplestoreDestReceiver } from '../executor/tstoreReceiver.ts';
import { PqCommMethods } from '../libpq/pqcomm.ts';
import { pq_beginmessage, pq_endmessage, pq_putemptymessage } from '../libpq/pqformat.ts';
import { BuildQueryCompletionString } from './cmdtag.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { pq_sendbyte } from '../../include/libpq/pqformat.inline.ts';
import { PqMsg_EmptyQueryResponse, PqMsg_ReadyForQuery } from '../../include/libpq/protocol.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { DestCopyOut, DestDebug, DestExplainSerialize, DestIntoRel, DestNone, DestReceiver, DestRemote, DestRemoteExecute, DestRemoteSimple, DestSPI, DestSQLFunction, DestTransientRel, DestTupleQueue, DestTuplestore } from '../../include/tcop/dest.ts';
import { Layout, Ptr, Struct, elemAt, newBytes, struct } from '../../runtime/c.ts';
import { strlen } from '../../runtime/libc.ts';
import { abort } from '../../runtime/process.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { CommandTag, QueryCompletion } from '../../include/tcop/cmdtag.ts';
import type { CommandDest } from '../../include/tcop/dest.ts';

//  INTERFACE ROUTINES
//   BeginCommand - initialize the destination at start of command
//   CreateDestReceiver - create tuple receiver object for destination
//   EndCommand - clean up the destination at end of command
//   NullCommand - tell dest that an empty query string was recognized
//   ReadyForQuery - tell dest that we are ready for a new query
//
//  NOTES
//   These routines do the appropriate work before and after
//   tuples are returned by a query to keep the backend and the
//   "destination" portals synchronized.

/** dummy DestReceiver functions */
export function donothingReceive(slot: TupleTableSlot, self: DestReceiver): boolean {
  return true;
}

export function donothingStartup(self: DestReceiver, operation: number, typeinfo: TupleDescData): void {

}

export function donothingCleanup(self: DestReceiver): void {
  // this is used for both shutdown and destroy methods
}

// static DestReceiver structs for dest types needing no local state
export const donothingDR: DestReceiver = struct(DestReceiver, { receiveSlot: donothingReceive, rStartup: donothingStartup, rShutdown: donothingCleanup, rDestroy: donothingCleanup, mydest: DestNone });
export const debugtupDR: DestReceiver = struct(DestReceiver, { receiveSlot: debugtup, rStartup: debugStartup, rShutdown: donothingCleanup, rDestroy: donothingCleanup, mydest: DestDebug });
export const printsimpleDR: DestReceiver = struct(DestReceiver, { receiveSlot: printsimple, rStartup: printsimple_startup, rShutdown: donothingCleanup, rDestroy: donothingCleanup, mydest: DestRemoteSimple });
export const spi_printtupDR: DestReceiver = struct(DestReceiver, { receiveSlot: spi_printtup, rStartup: spi_dest_startup, rShutdown: donothingCleanup, rDestroy: donothingCleanup, mydest: DestSPI });

// Globally available receiver for DestNone.
//
// It's ok to cast the constness away as any modification of the none receiver
// would be a bug (which gets easier to catch this way).
export let None_Receiver: DestReceiver = donothingDR;
export function set_None_Receiver(v: DestReceiver): DestReceiver { return (None_Receiver = v); }

/** BeginCommand - initialize the destination at start of command */
export function BeginCommand(commandTag: CommandTag, dest: CommandDest): void {
  // Nothing to do at present
}

/** CreateDestReceiver - return appropriate receiver function set for dest */
export function CreateDestReceiver(dest: CommandDest): DestReceiver {
  // It's ok to cast the constness away as any modification of the none
  // receiver would be a bug (which gets easier to catch this way).
  switch (dest) {
    case DestRemote:
    case DestRemoteExecute:
      return printtup_create_DR(dest);
    case DestRemoteSimple:
      return printsimpleDR;
    case DestNone:
      return donothingDR;
    case DestDebug:
      return debugtupDR;
    case DestSPI:
      return spi_printtupDR;
    case DestTuplestore:
      return CreateTuplestoreDestReceiver();
    case DestIntoRel:
      return CreateIntoRelDestReceiver(null);
    case DestCopyOut:
      return CreateCopyDestReceiver();
    case DestSQLFunction:
      return CreateSQLFunctionDestReceiver();
    case DestTransientRel:
      return CreateTransientRelDestReceiver(InvalidOid);
    case DestTupleQueue:
      return CreateTupleQueueDestReceiver(null);
    case DestExplainSerialize:
      return CreateExplainSerializeDestReceiver(null);
  }
  // should never get here
  abort();
}

/** EndCommand - clean up the destination at end of command */
export function EndCommandExtended(qc: QueryCompletion, dest: CommandDest, force_undecorated_output: boolean, noblock: boolean): void {
  let len: number = 0;
  const completionTag = newBytes(64);
  switch (dest) {
    case DestRemote:
    case DestRemoteExecute:
    case DestRemoteSimple:
      len = BuildQueryCompletionString(completionTag, qc, force_undecorated_output);
      if (noblock) {
        PqCommMethods.putmessage_noblock(67 /* 'C' */, completionTag, len + 1);
      } else {
        PqCommMethods.putmessage(67 /* 'C' */, completionTag, len + 1);
      }
      break;
    case DestNone:
    case DestDebug:
    case DestSPI:
    case DestTuplestore:
    case DestIntoRel:
    case DestCopyOut:
    case DestSQLFunction:
    case DestTransientRel:
    case DestTupleQueue:
    case DestExplainSerialize:
      break;
  }
}

export function EndCommand(qc: QueryCompletion, dest: CommandDest, force_undecorated_output: boolean): void {
  EndCommandExtended(qc, dest, force_undecorated_output, false);
}

/**
 *   EndReplicationCommand - stripped down version of EndCommand
 *
 *   For use by replication commands.
 */
export function EndReplicationCommand(commandTag: Ptr): void {
  PqCommMethods.putmessage(67 /* 'C' */, commandTag, strlen(commandTag) + 1);
}

/**
 *   NullCommand - tell dest that an empty query string was recognized
 *
 *   This ensures that there will be a recognizable end to the response
 *   to an Execute message in the extended query protocol.
 */
export function NullCommand(dest: CommandDest): void {
  switch (dest) {
    case DestRemote:
    case DestRemoteExecute:
    case DestRemoteSimple:
      // Tell the FE that we saw an empty query string
      pq_putemptymessage(PqMsg_EmptyQueryResponse);
      break;
    case DestNone:
    case DestDebug:
    case DestSPI:
    case DestTuplestore:
    case DestIntoRel:
    case DestCopyOut:
    case DestSQLFunction:
    case DestTransientRel:
    case DestTupleQueue:
    case DestExplainSerialize:
      break;
  }
}

/**
 *   ReadyForQuery - tell dest that we are ready for a new query
 *
 *   The ReadyForQuery message is sent so that the FE can tell when
 *   we are done processing a query string.
 *   In versions 3.0 and up, it also carries a transaction state indicator.
 *
 *   Note that by flushing the stdio buffer here, we can avoid doing it
 *   most other places and thus reduce the number of separate packets sent.
 */
export function ReadyForQuery(dest: CommandDest): void {
  switch (dest) {
    case DestRemote:
    case DestRemoteExecute:
    case DestRemoteSimple:
      {
        const buf = new StringInfoData();
        pq_beginmessage(buf, PqMsg_ReadyForQuery);
        pq_sendbyte(buf, TransactionBlockStatusCode() & 0xff);
        pq_endmessage(buf);
      }
      // Flush output at end of cycle in any case.
      PqCommMethods.flush();
      break;
    case DestNone:
    case DestDebug:
    case DestSPI:
    case DestTuplestore:
    case DestIntoRel:
    case DestCopyOut:
    case DestSQLFunction:
    case DestTransientRel:
    case DestTupleQueue:
    case DestExplainSerialize:
      break;
  }
}
