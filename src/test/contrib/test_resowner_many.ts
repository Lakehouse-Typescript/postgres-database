// test_resowner_many.c
//   Test ResourceOwner functionality with lots of resources
//
// Copyright (c) 2022-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_resowner/test_resowner_many.c
import { CurrentResourceOwner, ResourceOwnerCreate, ResourceOwnerDelete, ResourceOwnerEnlarge, ResourceOwnerForget, ResourceOwnerRelease, ResourceOwnerRemember } from '../../backend/utils/resowner/resowner.ts';
import { psprintf } from '../../common/psprintf.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { dlist_head, dlist_node } from '../../include/lib/ilist.ts';
import { dlist_delete, dlist_head_node, dlist_init, dlist_is_empty, dlist_node_init, dlist_push_tail } from '../../include/lib/ilist.inline.ts';
import { RELEASE_PRIO_FIRST, RESOURCE_RELEASE_AFTER_LOCKS, RESOURCE_RELEASE_BEFORE_LOCKS, RESOURCE_RELEASE_LOCKS, ResourceOwnerDesc } from '../../include/utils/resowner.ts';
import { $, Datum, Layout, Ptr, Struct, allocObjs, bare, containerOf, elemAt, owned, sizeof, struct } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { ResourceOwnerData, ResourceReleasePhase } from '../../include/utils/resowner.ts';

/**
 * Define a custom resource type to use in the test.  The resource being
 * tracked is a palloc'd ManyTestResource struct.
 *
 * To cross-check that the ResourceOwner calls the callback functions
 * correctly, we keep track of the remembered resources ourselves in a linked
 * list, and also keep counters of how many times the callback functions have
 * been called.
 */
export class ManyTestResourceKind extends bare(ResourceOwnerDesc) {
  nremembered: number = 0;
  nforgotten: number = 0;
  nreleased: number = 0;
  nleaked: number = 0;
  current_resources: dlist_head = new dlist_head();
  constructor() { super(); this.name = null; this.release_phase = 0; this.release_priority = 0; this.ReleaseResource = null; this.DebugPrint = null; }
  $copy(s: any): void { super.$copy(s); this.nremembered = s.nremembered; this.nforgotten = s.nforgotten; this.nreleased = s.nreleased; this.nleaked = s.nleaked; this.current_resources.$set(s.current_resources); }
  $clear(): void { super.$clear(); this.nremembered = 0; this.nforgotten = 0; this.nreleased = 0; this.nleaked = 0; this.current_resources.$zero(); }
  static at(p: ManyTestResourceKind, i: number): ManyTestResourceKind { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["nremembered", 32, "i32", 0], ["nforgotten", 36, "i32", 0], ["nreleased", 40, "i32", 0], ["nleaked", 44, "i32", 0], ["current_resources", 48, "obj", 0, () => dlist_head]];
}

export class ManyTestResource extends Struct {
  kind: ManyTestResourceKind = null;
  node: dlist_node = owned(new dlist_node(), this);
  $copy(s: any): void { this.kind = s.kind; this.node.$set(s.node); }
  $clear(): void { this.kind = null; this.node.$zero(); }
  static at(p: ManyTestResource, i: number): ManyTestResource { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["kind", 0, "ptr", 0], ["node", 8, "obj", 0, () => dlist_node]];
}

/** For error reports. */
const $c = 'test_resowner_many.c';

// Define a custom resource type to use in the test.  The resource being
// tracked is a palloc'd ManyTestResource struct.
//
// To cross-check that the ResourceOwner calls the callback functions
// correctly, we keep track of the remembered resources ourselves in a linked
// list, and also keep counters of how many times the callback functions have
// been called.
// Priority of last call to the release callback.
// This is used to check that the resources are released in correct order.
export let last_release_priority: number = 0;
export function set_last_release_priority(v: number): number { return (last_release_priority = v); }

// prototypes for local functions

/** ResourceOwner callback */
export function ReleaseManyTestResource(res: Datum): void {
  const mres: ManyTestResource = DatumGetPointer(res);
  elog(14, $c, 70, 'ReleaseManyTestResource')?.("releasing resource %p from %s", mres, mres.kind.name);
  dlist_delete(mres.node);
  mres.kind.nreleased++;
  last_release_priority = mres.kind.release_priority;
  pfree(mres);
}

/** ResourceOwner callback */
export function PrintManyTest(res: Datum): Ptr {
  const mres: ManyTestResource = DatumGetPointer(res);
  // XXX: we assume that the DebugPrint function is called once for each
  // leaked resource, and that there are no other callers.
  mres.kind.nleaked++;
  return psprintf("many-test resource from %s", mres.kind.name);
}

export function InitManyTestResourceKind(kind: ManyTestResourceKind, name: Ptr, phase: ResourceReleasePhase, priority: number): void {
  kind.name = name;
  kind.release_phase = phase;
  kind.release_priority = priority;
  kind.ReleaseResource = ReleaseManyTestResource;
  kind.DebugPrint = PrintManyTest;
  kind.nremembered = 0;
  kind.nforgotten = 0;
  kind.nreleased = 0;
  kind.nleaked = 0;
  dlist_init(kind.current_resources);
}

/**
 * Remember 'nresources' resources.  The resources are remembered in round
 * robin fashion with the kinds from 'kinds' array.
 */
export function RememberManyTestResources(owner: ResourceOwnerData, kinds: ManyTestResourceKind, nkinds: number, nresources: number): void {
  let kind_idx: number = 0;
  for (let i: number = 0; i < nresources; i++) {
    const mres: ManyTestResource = new ManyTestResource();
    mres.kind = ManyTestResourceKind.at(kinds, kind_idx);
    dlist_node_init(mres.node);
    ResourceOwnerEnlarge(owner);
    ResourceOwnerRemember(owner, mres ?? 0, ManyTestResourceKind.at(kinds, kind_idx));
    ManyTestResourceKind.at(kinds, kind_idx).nremembered++;
    dlist_push_tail(ManyTestResourceKind.at(kinds, kind_idx).current_resources, mres.node);
    elog(14, $c, 133, 'RememberManyTestResources')?.("remembered resource %p from %s", mres, mres.kind.name);
    kind_idx = (kind_idx + 1) % nkinds;
  }
}

/** Forget 'nresources' resources, in round robin fashion from 'kinds'. */
export function ForgetManyTestResources(owner: ResourceOwnerData, kinds: ManyTestResourceKind, nkinds: number, nresources: number): void {
  let kind_idx: number = 0;
  let ntotal: number = 0;
  ntotal = GetTotalResourceCount(kinds, nkinds);
  if (ntotal < nresources) {
    throw elog(24, $c, 152, 'ForgetManyTestResources')("cannot free %d resources, only %d remembered", nresources, ntotal);
  }
  for (let i: number = 0; i < nresources; i++) {
    let found: boolean = false;
    for (let j: number = 0; j < nkinds; j++) {
      kind_idx = (kind_idx + 1) % nkinds;
      if (!dlist_is_empty(ManyTestResourceKind.at(kinds, kind_idx).current_resources)) {
        const mres: ManyTestResource = containerOf(dlist_head_node(ManyTestResourceKind.at(kinds, kind_idx).current_resources), ManyTestResource, 8);
        ResourceOwnerForget(owner, mres ?? 0, ManyTestResourceKind.at(kinds, kind_idx));
        ManyTestResourceKind.at(kinds, kind_idx).nforgotten++;
        dlist_delete(mres.node);
        pfree(mres);
        found = true;
        break;
      }
    }
    if (!found) {
      throw elog(21, $c, 175, 'ForgetManyTestResources')("could not find a test resource to forget");
    }
  }
}

/** Get total number of currently active resources among 'kinds'. */
export function GetTotalResourceCount(kinds: ManyTestResourceKind, nkinds: number): number {
  let ntotal: number = 0;
  for (let i: number = 0; i < nkinds; i++) {
    ntotal += ManyTestResourceKind.at(kinds, i).nremembered - ManyTestResourceKind.at(kinds, i).nforgotten - ManyTestResourceKind.at(kinds, i).nreleased;
  }
  return ntotal;
}

/**
 * Remember lots of resources, belonging to 'nkinds' different resource types
 * with different priorities.  Then forget some of them, and finally, release
 * the resource owner.  We use a custom resource type that performs various
 * sanity checks to verify that all the resources are released, and in the
 * correct order.
 */
let pg_finfo_test_resowner_many$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_resowner_many(): Pg_finfo_record {
  return pg_finfo_test_resowner_many$my_finfo;
}

export function test_resowner_many(fcinfo: FunctionCallInfoBaseData): Datum {
  const nkinds: number = DatumGetInt32(fcinfo.args[0].value);
  const nremember_bl: number = DatumGetInt32(fcinfo.args[1].value);
  const nforget_bl: number = DatumGetInt32(fcinfo.args[2].value);
  const nremember_al: number = DatumGetInt32(fcinfo.args[3].value);
  const nforget_al: number = DatumGetInt32(fcinfo.args[4].value);
  let resowner: ResourceOwnerData = null;
  let before_kinds: ManyTestResourceKind = null;
  let after_kinds: ManyTestResourceKind = null;
  // Sanity check the arguments
  if (nkinds < 0) {
    throw elog(21, $c, 217, 'test_resowner_many')("nkinds must be >= 0");
  }
  if (nremember_bl < 0) {
    throw elog(21, $c, 219, 'test_resowner_many')("nremember_bl must be >= 0");
  }
  if (nforget_bl < 0 || nforget_bl > nremember_bl) {
    throw elog(21, $c, 221, 'test_resowner_many')("nforget_bl must between 0 and 'nremember_bl'");
  }
  if (nremember_al < 0) {
    throw elog(21, $c, 223, 'test_resowner_many')("nremember_al must be greater than zero");
  }
  if (nforget_al < 0 || nforget_al > nremember_al) {
    throw elog(21, $c, 225, 'test_resowner_many')("nforget_al must between 0 and 'nremember_al'");
  }
  // Initialize all the different resource kinds to use
  before_kinds = allocObjs(ManyTestResourceKind, nkinds);
  for (let i: number = 0; i < nkinds; i++) {
    InitManyTestResourceKind(ManyTestResourceKind.at(before_kinds, i), psprintf("resource before locks %d", i), RESOURCE_RELEASE_BEFORE_LOCKS, RELEASE_PRIO_FIRST + i >>> 0);
  }
  after_kinds = allocObjs(ManyTestResourceKind, nkinds);
  for (let i: number = 0; i < nkinds; i++) {
    InitManyTestResourceKind(ManyTestResourceKind.at(after_kinds, i), psprintf("resource after locks %d", i), RESOURCE_RELEASE_AFTER_LOCKS, RELEASE_PRIO_FIRST + i >>> 0);
  }
  resowner = ResourceOwnerCreate(CurrentResourceOwner, $("TestOwner"));
  // Remember a bunch of resources
  if (nremember_bl > 0) {
    elog(18, $c, 250, 'test_resowner_many')?.("remembering %d before-locks resources", nremember_bl);
    RememberManyTestResources(resowner, before_kinds, nkinds, nremember_bl);
  }
  if (nremember_al > 0) {
    elog(18, $c, 255, 'test_resowner_many')?.("remembering %d after-locks resources", nremember_al);
    RememberManyTestResources(resowner, after_kinds, nkinds, nremember_al);
  }
  // Forget what was remembered
  if (nforget_bl > 0) {
    elog(18, $c, 262, 'test_resowner_many')?.("forgetting %d before-locks resources", nforget_bl);
    ForgetManyTestResources(resowner, before_kinds, nkinds, nforget_bl);
  }
  if (nforget_al > 0) {
    elog(18, $c, 268, 'test_resowner_many')?.("forgetting %d after-locks resources", nforget_al);
    ForgetManyTestResources(resowner, after_kinds, nkinds, nforget_al);
  }
  // Start releasing
  elog(18, $c, 273, 'test_resowner_many')?.("releasing resources before locks");
  last_release_priority = 0;
  ResourceOwnerRelease(resowner, RESOURCE_RELEASE_BEFORE_LOCKS, false, false);
  elog(18, $c, 278, 'test_resowner_many')?.("releasing locks");
  last_release_priority = 0;
  ResourceOwnerRelease(resowner, RESOURCE_RELEASE_LOCKS, false, false);
  elog(18, $c, 282, 'test_resowner_many')?.("releasing resources after locks");
  last_release_priority = 0;
  ResourceOwnerRelease(resowner, RESOURCE_RELEASE_AFTER_LOCKS, false, false);
  ResourceOwnerDelete(resowner);
  return 0;
}
