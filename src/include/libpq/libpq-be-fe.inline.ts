import { errcode, errmsg } from '../../backend/utils/error/elog.ts';
import { CurrentMemoryContext, MemoryContextRegisterResetCallback, MemoryContextUnregisterResetCallback } from '../../backend/utils/mmgr/mcxt.ts';
import { libpqsrv_PGresult } from './libpq-be-fe.ts';
import { PQclear, PQfname, PQgetResult, PQgetisnull, PQgetlength, PQgetvalue, PQnfields, PQntuples, PQresultErrorField, PQresultStatus } from '../../interfaces/libpq/fe-exec.ts';
import { PGRES_FATAL_ERROR } from '../../interfaces/libpq/libpq-fe.ts';
import { Ptr } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { ExecStatusType } from '../../interfaces/libpq/libpq-fe.ts';
import type { PGconn, PGresult } from '../../interfaces/libpq/libpq-int.ts';

/**
 * Wrap the given PGresult in a libpqsrv_PGresult object, so that it will
 * go away automatically if the current memory context is reset or deleted.
 *
 * To avoid potential memory leaks, backend code must always apply this
 * immediately to the output of any PGresult-yielding libpq function.
 */
export function libpqsrv_PQwrap(res: PGresult): libpqsrv_PGresult {
  let bres: libpqsrv_PGresult = null;
  const ctx: MemoryContextData = CurrentMemoryContext;
  if (res === null) {
    return null;
  }
  bres = new libpqsrv_PGresult();
  if (bres === null) {
    PQclear(res);
    throw ereport(21, 'libpq-be-fe.h', 77, 'libpqsrv_PQwrap')(errcode(8389), errmsg("out of memory"));
  }
  bres.res = res;
  bres.ctx = ctx;
  bres.cb.func = PQclear as any;
  bres.cb.arg = res;
  MemoryContextRegisterResetCallback(ctx, bres.cb);
  return bres;
}

/**
 * Free a wrapped PGresult, after detaching it from the memory context.
 * Like PQclear(), allow the argument to be NULL.
 */
export function libpqsrv_PQclear(bres: libpqsrv_PGresult): void {
  if (bres) {
    MemoryContextUnregisterResetCallback(bres.ctx, bres.cb);
    PQclear(bres.res);
    pfree(bres);
  }
}

/**
 * Convenience wrapper for PQgetResult.
 *
 * We could supply wrappers for other PGresult-returning functions too,
 * but at present there's no need.
 */
export function libpqsrv_PQgetResult(conn: PGconn): libpqsrv_PGresult {
  return libpqsrv_PQwrap(PQgetResult(conn));
}

export function libpqsrv_PQresultStatus(res: libpqsrv_PGresult): ExecStatusType {
  if (res === null) {
    return PGRES_FATAL_ERROR;
  }
  return PQresultStatus(res.res);
}

export function libpqsrv_PQresultErrorField(res: libpqsrv_PGresult, fieldcode: number): Ptr {
  if (res === null) {
    return null;
  }
  return PQresultErrorField(res.res, fieldcode);
}

export function libpqsrv_PQntuples(res: libpqsrv_PGresult): number {
  if (res === null) {
    return 0;
  }
  return PQntuples(res.res);
}

export function libpqsrv_PQnfields(res: libpqsrv_PGresult): number {
  if (res === null) {
    return 0;
  }
  return PQnfields(res.res);
}

export function libpqsrv_PQgetvalue(res: libpqsrv_PGresult, tup_num: number, field_num: number): Ptr {
  if (res === null) {
    return null;
  }
  return PQgetvalue(res.res, tup_num, field_num);
}

export function libpqsrv_PQgetlength(res: libpqsrv_PGresult, tup_num: number, field_num: number): number {
  if (res === null) {
    return 0;
  }
  return PQgetlength(res.res, tup_num, field_num);
}

export function libpqsrv_PQgetisnull(res: libpqsrv_PGresult, tup_num: number, field_num: number): number {
  if (res === null) {
    return 1;
  }
  return PQgetisnull(res.res, tup_num, field_num);
}

export function libpqsrv_PQfname(res: libpqsrv_PGresult, field_num: number): Ptr {
  if (res === null) {
    return null;
  }
  return PQfname(res.res, field_num);
}
