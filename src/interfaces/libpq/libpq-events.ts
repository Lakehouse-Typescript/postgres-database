// libpq-events.c
//   functions for supporting the libpq "events" API
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/interfaces/libpq/libpq-events.c
import { PGEVT_REGISTER, PGEVT_RESULTCREATE, PGEventRegister, PGEventResultCreate } from '../../include/interfaces/libpq/libpq-events.ts';
import { PGEvent } from './libpq-int.ts';
import { Ptr, allocObjs, reallocOf } from '../../runtime/c.ts';
import { free, strdup } from '../../runtime/libc.ts';
import type { PGEventProc } from '../../include/interfaces/libpq/libpq-events.ts';
import type { PGconn, PGresult } from './libpq-int.ts';

/**
 * Registers an event proc with the given PGconn.
 *
 * The same proc can't be registered more than once in a PGconn.  This
 * restriction is required because we use the proc address to identify
 * the event for purposes such as PQinstanceData().
 *
 * The name argument is used within error messages to aid in debugging.
 * A name must be supplied, but it needn't be unique.  The string is
 * copied, so the passed value needn't be long-lived.
 *
 * The passThrough argument is an application specific pointer and can be set
 * to NULL if not required.  It is passed through to the event proc whenever
 * the event proc is called, and is not otherwise touched by libpq.
 *
 * The function returns a non-zero if successful.  If the function fails,
 * zero is returned.
 */
export function PQregisterEventProc(conn: PGconn, proc: PGEventProc, name: Ptr, passThrough: any): number {
  let i: number = 0;
  if (proc === null || conn === null || name === null || name.$m.i8[name.$o] === 0) {
    return 0; // bad arguments
  }
  for (i = 0; i < conn.nEvents; i++) {
    if (PGEvent.at(conn.events, i).proc === proc) {
      return 0; // already registered
    }
  }
  if (conn.nEvents >= conn.eventArraySize) {
    let e: PGEvent = null;
    let newSize: number = 0;
    newSize = conn.eventArraySize ? conn.eventArraySize * 2 : 8;
    if (conn.events) {
      e = reallocOf(conn.events, PGEvent, newSize * PGEvent.$size);
    } else {
      e = allocObjs(PGEvent, newSize);
    }
    if (e === null) {
      return 0;
    }
    conn.eventArraySize = newSize;
    conn.events = e;
  }
  PGEvent.at(conn.events, conn.nEvents).proc = proc;
  PGEvent.at(conn.events, conn.nEvents).name = strdup(name);
  if (PGEvent.at(conn.events, conn.nEvents).name === null) {
    return 0;
  }
  PGEvent.at(conn.events, conn.nEvents).passThrough = passThrough;
  PGEvent.at(conn.events, conn.nEvents).data = null;
  PGEvent.at(conn.events, conn.nEvents).resultInitialized = false;
  conn.nEvents++;
  const regevt = new PGEventRegister();
  regevt.conn = conn;
  if (proc(PGEVT_REGISTER, regevt, passThrough) === 0) {
    conn.nEvents--;
    free(PGEvent.at(conn.events, conn.nEvents).name);
    return 0;
  }
  return 1;
}

/**
 * Set some "instance data" for an event within a PGconn.
 * Returns nonzero on success, zero on failure.
 */
export function PQsetInstanceData(conn: PGconn, proc: PGEventProc, data: any): number {
  let i: number = 0;
  if (conn === null || proc === null) {
    return 0;
  }
  for (i = 0; i < conn.nEvents; i++) {
    if (PGEvent.at(conn.events, i).proc === proc) {
      PGEvent.at(conn.events, i).data = data;
      return 1;
    }
  }
  return 0;
}

/** Obtain the "instance data", if any, for the event. */
export function PQinstanceData(conn: PGconn, proc: PGEventProc): any {
  let i: number = 0;
  if (conn === null || proc === null) {
    return null;
  }
  for (i = 0; i < conn.nEvents; i++) {
    if (PGEvent.at(conn.events, i).proc === proc) {
      return PGEvent.at(conn.events, i).data;
    }
  }
  return null;
}

/**
 * Set some "instance data" for an event within a PGresult.
 * Returns nonzero on success, zero on failure.
 */
export function PQresultSetInstanceData(result: PGresult, proc: PGEventProc, data: any): number {
  let i: number = 0;
  if (result === null || proc === null) {
    return 0;
  }
  for (i = 0; i < result.nEvents; i++) {
    if (PGEvent.at(result.events, i).proc === proc) {
      PGEvent.at(result.events, i).data = data;
      return 1;
    }
  }
  return 0;
}

/** Obtain the "instance data", if any, for the event. */
export function PQresultInstanceData(result: PGresult, proc: PGEventProc): any {
  let i: number = 0;
  if (result === null || proc === null) {
    return null;
  }
  for (i = 0; i < result.nEvents; i++) {
    if (PGEvent.at(result.events, i).proc === proc) {
      return PGEvent.at(result.events, i).data;
    }
  }
  return null;
}

/**
 * Fire RESULTCREATE events for an application-created PGresult.
 *
 * The conn argument can be NULL if event procedures won't use it.
 */
export function PQfireResultCreateEvents(conn: PGconn, res: PGresult): number {
  let result: number = 1;
  let i: number = 0;
  if (res === null) {
    return 0;
  }
  for (i = 0; i < res.nEvents; i++) {
    // It's possible event was already fired, if so don't repeat it
    if (!PGEvent.at(res.events, i).resultInitialized) {
      const evt = new PGEventResultCreate();
      evt.conn = conn;
      evt.result = res;
      if (PGEvent.at(res.events, i).proc(PGEVT_RESULTCREATE, evt, PGEvent.at(res.events, i).passThrough)) {
        PGEvent.at(res.events, i).resultInitialized = true;
      } else {
        result = 0;
      }
    }
  }
  return result;
}
