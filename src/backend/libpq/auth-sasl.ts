// auth-sasl.c
//   Routines to handle authentication via SASL
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/libpq/auth-sasl.c
import { sendAuthRequest } from './auth.ts';
import { pq_getbyte, pq_getmessage, pq_startmsgread } from './pqcomm.ts';
import { pq_getmsgbytes, pq_getmsgend, pq_getmsgint, pq_getmsgrawstring } from './pqformat.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { appendStringInfoChar, initStringInfo } from '../../common/stringinfo.ts';
import { STATUS_EOF, STATUS_ERROR, STATUS_OK } from '../../include/c.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { AUTH_REQ_SASL, AUTH_REQ_SASL_CONT, AUTH_REQ_SASL_FIN, PqMsg_SASLResponse } from '../../include/libpq/protocol.ts';
import { PG_SASL_EXCHANGE_ABANDONED, PG_SASL_EXCHANGE_CONTINUE, PG_SASL_EXCHANGE_FAILURE, PG_SASL_EXCHANGE_SUCCESS } from '../../include/libpq/sasl.ts';
import { Arr, Ptr } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import type { Port } from '../../include/libpq/libpq-be.ts';
import type { pg_be_sasl_mech } from '../../include/libpq/sasl.ts';

/** For error reports. */
const $c = 'auth-sasl.c';

/**
 * Perform a SASL exchange with a libpq client, using a specific mechanism
 * implementation.
 *
 * shadow_pass is an optional pointer to the stored secret of the role
 * authenticated, from pg_authid.rolpassword.  For mechanisms that use
 * shadowed passwords, a NULL pointer here means that an entry could not
 * be found for the role (or the user does not exist), and the mechanism
 * should fail the authentication exchange.
 *
 * Some SASL mechanisms (e.g. OAUTHBEARER) define special exchanges for
 * parameter discovery. These exchanges will always result in STATUS_ERROR,
 * since we can't let the connection continue, but we shouldn't consider them to
 * be failed authentication attempts. *abandoned will be set to true in this
 * case.
 *
 * Mechanisms must take care not to reveal to the client that a user entry
 * does not exist; ideally, the external failure mode is identical to that
 * of an incorrect password.  Mechanisms may instead use the logdetail
 * output parameter to internally differentiate between failure cases and
 * assist debugging by the server admin.
 *
 * A mechanism is not required to utilize a shadow entry, or even a password
 * system at all; for these cases, shadow_pass may be ignored and the caller
 * should just pass NULL.
 */
export function CheckSASLAuth(mech: pg_be_sasl_mech, port: Port, shadow_pass: Ptr, logdetail: Arr<Ptr>, abandoned: Arr<boolean>): number {
  let mtype: number = 0;
  let opaq: any = null;
  const output = [null] as Arr<Ptr>;
  const outputlen = [0];
  let input: Ptr = null;
  let inputlen: number = 0;
  let result: number = 0;
  let initial: boolean = false;
  const sasl_mechs = new StringInfoData();
  // Send the SASL authentication request to user.  It includes the list of
  // authentication mechanisms that are supported.
  initStringInfo(sasl_mechs);
  mech.get_mechanisms(port, sasl_mechs);
  // Put another '\0' to mark that list is finished.
  appendStringInfoChar(sasl_mechs, 0 /* \x0 */);
  sendAuthRequest(port, AUTH_REQ_SASL, sasl_mechs.data, sasl_mechs.len);
  pfree(sasl_mechs.data);
  // Loop through SASL message exchange.  This exchange can consist of
  // multiple messages sent in both directions.  First message is always
  // from the client.  All messages from client to server are password
  // packets (type 'p').
  initial = true;
  const buf = new StringInfoData();
  do {
    pq_startmsgread();
    mtype = pq_getbyte();
    if (mtype !== PqMsg_SASLResponse) {
      // Only log error if client didn't disconnect.
      if (mtype !== -1) {
        throw ereport(21, $c, 93, 'CheckSASLAuth')(errcode(16908800), errmsg("expected SASL response, got message type %d", mtype));
      } else {
        return STATUS_EOF;
      }
    }
    // Get the actual SASL message
    initStringInfo(buf);
    if (pq_getmessage(buf, mech.max_message_length)) {
      // EOF - pq_getmessage already logged error
      pfree(buf.data);
      return STATUS_ERROR;
    }
    elog(11, $c, 111, 'CheckSASLAuth')?.("processing received SASL response of length %d", buf.len);
    // The first SASLInitialResponse message is different from the others.
    // It indicates which SASL mechanism the client selected, and contains
    // an optional Initial Client Response payload.  The subsequent
    // SASLResponse messages contain just the SASL payload.
    if (initial) {
      let selected_mech: Ptr = null;
      selected_mech = pq_getmsgrawstring(buf);
      // Initialize the status tracker for message exchanges.
      //
      // If the user doesn't exist, or doesn't have a valid password, or
      // it's expired, we still go through the motions of SASL
      // authentication, but tell the authentication method that the
      // authentication is "doomed". That is, it's going to fail, no
      // matter what.
      //
      // This is because we don't want to reveal to an attacker what
      // usernames are valid, nor which users have a valid password.
      opaq = mech.init(port, selected_mech, shadow_pass);
      inputlen = pq_getmsgint(buf, 4) | 0;
      if (inputlen === -1) {
        input = null;
      } else {
        input = pq_getmsgbytes(buf, inputlen);
      }
      initial = false;
    } else {
      inputlen = buf.len;
      input = pq_getmsgbytes(buf, buf.len);
    }
    pq_getmsgend(buf);
    // The StringInfo guarantees that there's a \0 byte after the
    // response.
    // Hand the incoming message to the mechanism implementation.
    result = mech.exchange(opaq, input, inputlen, output, outputlen, logdetail);
    // input buffer no longer used
    pfree(buf.data);
    if (output[0]) {
      // PG_SASL_EXCHANGE_FAILURE with some output is forbidden by SASL.
      // Make sure here that the mechanism used got that right.
      if (result === PG_SASL_EXCHANGE_FAILURE || result === PG_SASL_EXCHANGE_ABANDONED) {
        throw elog(21, $c, 177, 'CheckSASLAuth')("output message found after SASL exchange failure");
      }
      // Negotiation generated data to be sent to the client.
      elog(11, $c, 182, 'CheckSASLAuth')?.("sending SASL challenge of length %d", outputlen[0]);
      if (result === PG_SASL_EXCHANGE_SUCCESS) {
        sendAuthRequest(port, AUTH_REQ_SASL_FIN, output[0], outputlen[0]);
      } else {
        sendAuthRequest(port, AUTH_REQ_SASL_CONT, output[0], outputlen[0]);
      }
      pfree(output[0]);
    }
  } while (result === PG_SASL_EXCHANGE_CONTINUE);
  if (result === PG_SASL_EXCHANGE_ABANDONED) {
    if (abandoned === null) {
      // Programmer error: caller needs to track the abandoned state for
      // this mechanism.
      throw elog(21, $c, 201, 'CheckSASLAuth')("SASL exchange was abandoned, but CheckSASLAuth isn't tracking it");
    }
    abandoned[0] = true;
  }
  // Oops, Something bad happened
  if (result !== PG_SASL_EXCHANGE_SUCCESS) {
    return STATUS_ERROR;
  }
  return STATUS_OK;
}
