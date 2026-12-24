// version.c
//  Returns the PostgreSQL version string
//
// Copyright (c) 1998-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//
// src/backend/utils/adt/version.c
import { cstring_to_text } from './varlena.ts';
import { $, Datum } from '../../../runtime/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';

export function pgsql_version(fcinfo: FunctionCallInfoBaseData): Datum {
  return cstring_to_text($("PostgreSQL 19.0 on JavaScript, compiled by postgres-database, 64-bit")) ?? 0;
}
