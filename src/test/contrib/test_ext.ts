// test_ext.c
//
// Dummy C extension for testing extension_control_path with pg_upgrade
//
// Portions Copyright (c) 2026, PostgreSQL Global Development Group
import { errmsg } from '../../backend/utils/error/elog.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { Datum, charArray, struct } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';

/** For error reports. */
const $c = 'test_ext.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_test_ext$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_ext(): Pg_finfo_record {
  return pg_finfo_test_ext$my_finfo;
}

export function test_ext(fcinfo: FunctionCallInfoBaseData): Datum {
  ereport(18, $c, 19, 'test_ext')?.(errmsg("running successful"));
  return 0;
}
