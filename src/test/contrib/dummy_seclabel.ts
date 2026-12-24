// dummy_seclabel.c
//
// Dummy security label provider.
//
// This module does not provide anything worthwhile from a security
// perspective, but allows regression testing independent of platform-specific
// features like SELinux.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
import { register_label_provider } from '../../backend/commands/seclabel.ts';
import { errcode, errmsg } from '../../backend/utils/error/elog.ts';
import { superuser } from '../../backend/utils/misc/superuser.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { $, Datum, Ptr, charArray, struct } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import type { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';

/** For error reports. */
const $c = 'dummy_seclabel.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_dummy_seclabel_dummy$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_dummy_seclabel_dummy(): Pg_finfo_record {
  return pg_finfo_dummy_seclabel_dummy$my_finfo;
}

export function dummy_object_relabel(object: ObjectAddress, seclabel: Ptr): void {
  if (seclabel === null || strcmp(seclabel, $("unclassified")) === 0 || strcmp(seclabel, $("classified")) === 0) {
    return;
  }
  if (strcmp(seclabel, $("secret")) === 0 || strcmp(seclabel, $("top secret")) === 0) {
    if (!superuser()) {
      throw ereport(21, $c, 36, 'dummy_object_relabel')(errcode(16797828), errmsg("only superuser can set '%s' label", seclabel));
    }
    return;
  }
  throw ereport(21, $c, 41, 'dummy_object_relabel')(errcode(33579140), errmsg("'%s' is not a valid security label", seclabel));
}

export function _PG_init(): void {
  register_label_provider($("dummy"), dummy_object_relabel);
}

/**
 * This function is here just so that the extension is not completely empty
 * and the dynamic library is loaded when CREATE EXTENSION runs.
 */
export function dummy_seclabel_dummy(fcinfo: FunctionCallInfoBaseData): Datum {
  return 0;
}
