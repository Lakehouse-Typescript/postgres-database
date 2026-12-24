// test_resowner_basic.c
//   Test basic ResourceOwner functionality
//
// Copyright (c) 2022-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_resowner/test_resowner_basic.c
import { CurrentResourceOwner, ResourceOwnerCreate, ResourceOwnerDelete, ResourceOwnerEnlarge, ResourceOwnerForget, ResourceOwnerRelease, ResourceOwnerRemember } from '../../backend/utils/resowner/resowner.ts';
import { psprintf } from '../../common/psprintf.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { RELEASE_PRIO_FIRST, RESOURCE_RELEASE_AFTER_LOCKS, RESOURCE_RELEASE_BEFORE_LOCKS, RESOURCE_RELEASE_LOCKS, ResourceOwnerDesc } from '../../include/utils/resowner.ts';
import { $, Datum, Ptr, allocObjs, charArray, struct } from '../../runtime/c.ts';
import { CStringGetDatum, DatumGetCString, DatumGetInt32 } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { ResourceOwnerData } from '../../include/utils/resowner.ts';

/** For error reports. */
const $c = 'test_resowner_basic.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// A resource that tracks strings and prints the string when it's released.
// This makes the order that the resources are released visible.
export const string_desc: ResourceOwnerDesc = struct(ResourceOwnerDesc, { name: $("test resource"), release_phase: RESOURCE_RELEASE_AFTER_LOCKS, release_priority: RELEASE_PRIO_FIRST, ReleaseResource: ReleaseString, DebugPrint: PrintString });

export function ReleaseString(res: Datum): void {
  elog(18, $c, 38, 'ReleaseString')?.("releasing string: %s", DatumGetCString(res));
}

export function PrintString(res: Datum): Ptr {
  return psprintf("test string \"%s\"", DatumGetCString(res));
}

/** demonstrates phases and priorities between a parent and child context */
let pg_finfo_test_resowner_priorities$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_resowner_priorities(): Pg_finfo_record {
  return pg_finfo_test_resowner_priorities$my_finfo;
}

export function test_resowner_priorities(fcinfo: FunctionCallInfoBaseData): Datum {
  const nkinds: number = DatumGetInt32(fcinfo.args[0].value);
  const nresources: number = DatumGetInt32(fcinfo.args[1].value);
  let parent: ResourceOwnerData = null;
  let child: ResourceOwnerData = null;
  let before_desc: ResourceOwnerDesc = null;
  let after_desc: ResourceOwnerDesc = null;
  if (nkinds <= 0) {
    throw elog(21, $c, 60, 'test_resowner_priorities')("nkinds must be greater than zero");
  }
  if (nresources <= 0) {
    throw elog(21, $c, 62, 'test_resowner_priorities')("nresources must be greater than zero");
  }
  parent = ResourceOwnerCreate(CurrentResourceOwner, $("test parent"));
  child = ResourceOwnerCreate(parent, $("test child"));
  before_desc = allocObjs(ResourceOwnerDesc, nkinds);
  for (let i: number = 0; i < nkinds; i++) {
    ResourceOwnerDesc.at(before_desc, i).name = psprintf("test resource before locks %d", i);
    ResourceOwnerDesc.at(before_desc, i).release_phase = RESOURCE_RELEASE_BEFORE_LOCKS;
    ResourceOwnerDesc.at(before_desc, i).release_priority = RELEASE_PRIO_FIRST + i >>> 0;
    ResourceOwnerDesc.at(before_desc, i).ReleaseResource = ReleaseString;
    ResourceOwnerDesc.at(before_desc, i).DebugPrint = PrintString;
  }
  after_desc = allocObjs(ResourceOwnerDesc, nkinds);
  for (let i: number = 0; i < nkinds; i++) {
    ResourceOwnerDesc.at(after_desc, i).name = psprintf("test resource after locks %d", i);
    ResourceOwnerDesc.at(after_desc, i).release_phase = RESOURCE_RELEASE_AFTER_LOCKS;
    ResourceOwnerDesc.at(after_desc, i).release_priority = RELEASE_PRIO_FIRST + i >>> 0;
    ResourceOwnerDesc.at(after_desc, i).ReleaseResource = ReleaseString;
    ResourceOwnerDesc.at(after_desc, i).DebugPrint = PrintString;
  }
  // Add a bunch of resources to child, with different priorities
  for (let i: number = 0; i < nresources; i++) {
    const kind: ResourceOwnerDesc = ResourceOwnerDesc.at(before_desc, i % nkinds);
    ResourceOwnerEnlarge(child);
    ResourceOwnerRemember(child, CStringGetDatum(psprintf("child before locks priority %d", kind.release_priority)), kind);
  }
  for (let i: number = 0; i < nresources; i++) {
    const kind: ResourceOwnerDesc = ResourceOwnerDesc.at(after_desc, i % nkinds);
    ResourceOwnerEnlarge(child);
    ResourceOwnerRemember(child, CStringGetDatum(psprintf("child after locks priority %d", kind.release_priority)), kind);
  }
  // And also to the parent
  for (let i: number = 0; i < nresources; i++) {
    const kind: ResourceOwnerDesc = ResourceOwnerDesc.at(after_desc, i % nkinds);
    ResourceOwnerEnlarge(parent);
    ResourceOwnerRemember(parent, CStringGetDatum(psprintf("parent after locks priority %d", kind.release_priority)), kind);
  }
  for (let i: number = 0; i < nresources; i++) {
    const kind: ResourceOwnerDesc = ResourceOwnerDesc.at(before_desc, i % nkinds);
    ResourceOwnerEnlarge(parent);
    ResourceOwnerRemember(parent, CStringGetDatum(psprintf("parent before locks priority %d", kind.release_priority)), kind);
  }
  elog(18, $c, 126, 'test_resowner_priorities')?.("releasing resources before locks");
  ResourceOwnerRelease(parent, RESOURCE_RELEASE_BEFORE_LOCKS, false, false);
  elog(18, $c, 128, 'test_resowner_priorities')?.("releasing locks");
  ResourceOwnerRelease(parent, RESOURCE_RELEASE_LOCKS, false, false);
  elog(18, $c, 130, 'test_resowner_priorities')?.("releasing resources after locks");
  ResourceOwnerRelease(parent, RESOURCE_RELEASE_AFTER_LOCKS, false, false);
  ResourceOwnerDelete(parent);
  return 0;
}

let pg_finfo_test_resowner_leak$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_resowner_leak(): Pg_finfo_record {
  return pg_finfo_test_resowner_leak$my_finfo;
}

export function test_resowner_leak(fcinfo: FunctionCallInfoBaseData): Datum {
  let resowner: ResourceOwnerData = null;
  resowner = ResourceOwnerCreate(CurrentResourceOwner, $("TestOwner"));
  ResourceOwnerEnlarge(resowner);
  ResourceOwnerRemember(resowner, CStringGetDatum($("my string")), string_desc);
  // don't call ResourceOwnerForget, so that it is leaked
  ResourceOwnerRelease(resowner, RESOURCE_RELEASE_BEFORE_LOCKS, true, false);
  ResourceOwnerRelease(resowner, RESOURCE_RELEASE_LOCKS, true, false);
  ResourceOwnerRelease(resowner, RESOURCE_RELEASE_AFTER_LOCKS, true, false);
  ResourceOwnerDelete(resowner);
  return 0;
}

let pg_finfo_test_resowner_remember_between_phases$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_resowner_remember_between_phases(): Pg_finfo_record {
  return pg_finfo_test_resowner_remember_between_phases$my_finfo;
}

export function test_resowner_remember_between_phases(fcinfo: FunctionCallInfoBaseData): Datum {
  let resowner: ResourceOwnerData = null;
  resowner = ResourceOwnerCreate(CurrentResourceOwner, $("TestOwner"));
  ResourceOwnerRelease(resowner, RESOURCE_RELEASE_BEFORE_LOCKS, true, false);
  // Try to remember a new resource.  Fails because we already called
  // ResourceOwnerRelease.
  ResourceOwnerEnlarge(resowner);
  ResourceOwnerRemember(resowner, CStringGetDatum($("my string")), string_desc);
  // unreachable
  throw elog(21, $c, 179, 'test_resowner_remember_between_phases')("ResourceOwnerEnlarge should have errored out");
  return 0;
}

let pg_finfo_test_resowner_forget_between_phases$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_resowner_forget_between_phases(): Pg_finfo_record {
  return pg_finfo_test_resowner_forget_between_phases$my_finfo;
}

export function test_resowner_forget_between_phases(fcinfo: FunctionCallInfoBaseData): Datum {
  let resowner: ResourceOwnerData = null;
  let str_resource: Datum = 0;
  resowner = ResourceOwnerCreate(CurrentResourceOwner, $("TestOwner"));
  ResourceOwnerEnlarge(resowner);
  str_resource = CStringGetDatum($("my string"));
  ResourceOwnerRemember(resowner, str_resource, string_desc);
  ResourceOwnerRelease(resowner, RESOURCE_RELEASE_BEFORE_LOCKS, true, false);
  // Try to forget the resource that was remembered earlier.  Fails because
  // we already called ResourceOwnerRelease.
  ResourceOwnerForget(resowner, str_resource, string_desc);
  // unreachable
  throw elog(21, $c, 206, 'test_resowner_forget_between_phases')("ResourceOwnerForget should have errored out");
  return 0;
}
