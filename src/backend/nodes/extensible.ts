// extensible.c
//   Support for extensible node types
//
// Loadable modules can define what are in effect new types of nodes using
// the routines in this file.  All such nodes are flagged T_ExtensibleNode,
// with the extnodename field distinguishing the specific type.  Use
// RegisterExtensibleNodeMethods to register a new type of extensible node,
// and GetExtensibleNodeMethods to get information about a previously
// registered type of extensible node.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/nodes/extensible.c
import { errcode, errmsg } from '../utils/error/elog.ts';
import { EXTNODENAME_MAX_LEN } from '../../include/nodes/extensible.ts';
import { HASHCTL, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_STRINGS } from '../../include/utils/hsearch.ts';
import { $, Arr, Layout, Ptr, Struct, elemAt, globalRef, newBytes, setArr, zeroArr } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { hash_create, hash_search } from '../../runtime/hash.ts';
import { strlen } from '../../runtime/libc.ts';
import type { CustomScanMethods, ExtensibleNodeMethods } from '../../include/nodes/extensible.ts';
import type { HTAB } from '../../runtime/hash.ts';

export class ExtensibleNodeEntry extends Struct {
  extnodename: Ptr = newBytes(64);
  extnodemethods: any = null;
  $copy(s: any): void { setArr(this.extnodename, s.extnodename, 64); this.extnodemethods = s.extnodemethods; }
  $clear(): void { zeroArr(this.extnodename, "mem", 64, null); this.extnodemethods = null; }
  static at(p: ExtensibleNodeEntry, i: number): ExtensibleNodeEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["extnodename", 0, "mem[]", 64], ["extnodemethods", 64, "ptr", 0]];
}

/** For error reports. */
const $c = 'extensible.c';

export let extensible_node_methods: HTAB = null;
export function set_extensible_node_methods(v: HTAB): HTAB { return (extensible_node_methods = v); }

export let custom_scan_methods: HTAB = null;
export function set_custom_scan_methods(v: HTAB): HTAB { return (custom_scan_methods = v); }

/** An internal function to register a new callback structure */
export function RegisterExtensibleNodeEntry(p_htable: Arr<HTAB>, htable_label: Ptr, extnodename: Ptr, extnodemethods: any): void {
  let entry: ExtensibleNodeEntry = null;
  const found = [false];
  if (p_htable[0] === null) {
    const ctl = new HASHCTL();
    ctl.keysize = EXTNODENAME_MAX_LEN;
    ctl.entrysize = ExtensibleNodeEntry.$size, ctl.$entry = ExtensibleNodeEntry;
    p_htable[0] = hash_create(htable_label, 100n, ctl, HASH_ELEM | HASH_STRINGS);
  }
  if (strlen(extnodename) >= EXTNODENAME_MAX_LEN) {
    throw elog(21, $c, 58, 'RegisterExtensibleNodeEntry')("extensible node name is too long");
  }
  entry = hash_search(p_htable[0], extnodename, HASH_ENTER, found);
  if (found[0]) {
    throw ereport(21, $c, 64, 'RegisterExtensibleNodeEntry')(errcode(290948), errmsg("extensible node type \"%s\" already exists", extnodename));
  }
  entry.extnodemethods = extnodemethods;
}

/** Register a new type of extensible node. */
export function RegisterExtensibleNodeMethods(methods: ExtensibleNodeMethods): void {
  RegisterExtensibleNodeEntry(globalRef(() => extensible_node_methods, (v) => { extensible_node_methods = v; }, "ptr"), $("Extensible Node Methods"), methods.extnodename, methods);
}

/** Register a new type of custom scan node */
export function RegisterCustomScanMethods(methods: CustomScanMethods): void {
  RegisterExtensibleNodeEntry(globalRef(() => custom_scan_methods, (v) => { custom_scan_methods = v; }, "ptr"), $("Custom Scan Methods"), methods.CustomName, methods);
}

/** An internal routine to get an ExtensibleNodeEntry by the given identifier */
export function GetExtensibleNodeEntry(htable: HTAB, extnodename: Ptr, missing_ok: boolean): any {
  let entry: ExtensibleNodeEntry = null;
  if (htable !== null) {
    entry = hash_search(htable, extnodename, HASH_FIND, null);
  }
  if (entry === null) {
    if (missing_ok) {
      return null;
    }
    throw ereport(21, $c, 112, 'GetExtensibleNodeEntry')(errcode(67137668), errmsg("ExtensibleNodeMethods \"%s\" was not registered", extnodename));
  }
  return entry.extnodemethods;
}

/** Get the methods for a given type of extensible node. */
export function GetExtensibleNodeMethods(extnodename: Ptr, missing_ok: boolean): ExtensibleNodeMethods {
  return GetExtensibleNodeEntry(extensible_node_methods, extnodename, missing_ok);
}

/** Get the methods for a given name of CustomScanMethods */
export function GetCustomScanMethods(CustomName: Ptr, missing_ok: boolean): CustomScanMethods {
  return GetExtensibleNodeEntry(custom_scan_methods, CustomName, missing_ok);
}
