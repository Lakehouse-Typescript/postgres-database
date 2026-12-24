// basebackup_target.c
//   Base backups can be "targeted", which means that they can be sent
//   somewhere other than to the client which requested the backup.
//   Furthermore, new targets can be defined by extensions. This file
//   contains code to support that functionality.
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/backup/basebackup_target.c
import { bbsink_server_new } from './basebackup_server.ts';
import { lappend } from '../nodes/list.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { TopMemoryContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Layout, Ptr, Struct, elemAt, firstOf, structArray, toBytes } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import type { bbsink } from '../../include/backup/basebackup_sink.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';

export class BaseBackupTargetType extends Struct {
  name: Ptr = null;
  check_detail: (a0: Ptr, a1: Ptr) => any = null;
  get_sink: (a0: bbsink, a1: any) => bbsink = null;
  $copy(s: any): void { this.name = s.name; this.check_detail = s.check_detail; this.get_sink = s.get_sink; }
  $clear(): void { this.name = null; this.check_detail = null; this.get_sink = null; }
  static at(p: BaseBackupTargetType, i: number): BaseBackupTargetType { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["name", 0, "ptr", 0], ["check_detail", 8, "ptr", 0], ["get_sink", 16, "ptr", 0]];
}

export class BaseBackupTargetHandle extends Struct {
  type: BaseBackupTargetType = null;
  detail_arg: any = null;
  $copy(s: any): void { this.type = s.type; this.detail_arg = s.detail_arg; }
  $clear(): void { this.type = null; this.detail_arg = null; }
  static at(p: BaseBackupTargetHandle, i: number): BaseBackupTargetHandle { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "ptr", 0], ["detail_arg", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'basebackup_target.c';
export const builtin_backup_targets: BaseBackupTargetType[] = structArray(BaseBackupTargetType, 3, [{ name: $("blackhole"), check_detail: reject_target_detail, get_sink: blackhole_get_sink }, { name: $("server"), check_detail: server_check_detail, get_sink: server_get_sink }, { name: null }]);

export let BaseBackupTargetTypeList: List = null;
export function set_BaseBackupTargetTypeList(v: List): List { return (BaseBackupTargetTypeList = v); }

/**
 * Add a new base backup target type.
 *
 * This is intended for use by server extensions.
 */
export function BaseBackupAddTarget(name: Ptr, check_detail: (a0: Ptr, a1: Ptr) => any, get_sink: (a0: bbsink, a1: any) => bbsink): void {
  let newtype: BaseBackupTargetType = null;
  let oldcontext: MemoryContextData = null;
  let lc: ListCell = null;
  // If the target list is not yet initialized, do that first.
  if (BaseBackupTargetTypeList === null) {
    initialize_target_list();
  }
  // Search the target type list for an existing entry with this name.
  for (let lc__state = { l: BaseBackupTargetTypeList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ttype: BaseBackupTargetType = lc.ptr_value;
    if (strcmp(ttype.name, name) === 0) {
      // We found one, so update it.
      //
      // It is probably not a great idea to call BaseBackupAddTarget for
      // the same name multiple times, but if it happens, this seems
      // like the sanest behavior.
      ttype.check_detail = check_detail;
      ttype.get_sink = get_sink;
      return;
    }
  }
  // We use TopMemoryContext for allocations here to make sure that the data
  // we need doesn't vanish under us; that's also why we copy the target
  // name into a newly-allocated chunk of memory.
  oldcontext = MemoryContextSwitchTo(TopMemoryContext);
  newtype = new BaseBackupTargetType();
  newtype.name = pstrdup(name);
  newtype.check_detail = check_detail;
  newtype.get_sink = get_sink;
  BaseBackupTargetTypeList = lappend(BaseBackupTargetTypeList, newtype);
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Look up a base backup target and validate the target_detail.
 *
 * Extensions that define new backup targets will probably define a new
 * type of bbsink to match. Validation of the target_detail can be performed
 * either in the check_detail routine called here, or in the bbsink
 * constructor, which will be called from BaseBackupGetSink. It's mostly
 * a matter of taste, but the check_detail function runs somewhat earlier.
 */
export function BaseBackupGetTargetHandle(target: Ptr, target_detail: Ptr): BaseBackupTargetHandle {
  let lc: ListCell = null;
  // If the target list is not yet initialized, do that first.
  if (BaseBackupTargetTypeList === null) {
    initialize_target_list();
  }
  // Search the target type list for a match.
  for (let lc__state = { l: BaseBackupTargetTypeList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ttype: BaseBackupTargetType = lc.ptr_value;
    if (strcmp(ttype.name, target) === 0) {
      let handle: BaseBackupTargetHandle = null;
      // Found the target.
      handle = new BaseBackupTargetHandle();
      handle.type = ttype;
      handle.detail_arg = ttype.check_detail(target, target_detail);
      return handle;
    }
  }
  // Did not find the target.
  throw ereport(21, $c, 144, 'BaseBackupGetTargetHandle')(errcode(1088), errmsg("unrecognized target: \"%s\"", target));
  // keep compiler quiet
  return null;
}

/**
 * Construct a bbsink that will implement the backup target.
 *
 * The get_sink function does all the real work, so all we have to do here
 * is call it with the correct arguments. Whatever the check_detail function
 * returned is here passed through to the get_sink function. This lets those
 * two functions communicate with each other, if they wish. If not, the
 * check_detail function can simply return the target_detail and let the
 * get_sink function take it from there.
 */
export function BaseBackupGetSink(handle: BaseBackupTargetHandle, next_sink: bbsink): bbsink {
  return handle.type.get_sink(next_sink, handle.detail_arg);
}

/** Load predefined target types into BaseBackupTargetTypeList. */
export function initialize_target_list(): void {
  let ttype: BaseBackupTargetType = firstOf(builtin_backup_targets);
  let oldcontext: MemoryContextData = null;
  oldcontext = MemoryContextSwitchTo(TopMemoryContext);
  while (ttype.name !== null) {
    BaseBackupTargetTypeList = lappend(BaseBackupTargetTypeList, ttype);
    ttype = BaseBackupTargetType.at(ttype, 1);
  }
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Normally, a get_sink function should construct and return a new bbsink that
 * implements the backup target, but the 'blackhole' target just throws the
 * data away. We could implement that by adding a bbsink that does nothing
 * but forward, but it's even cheaper to implement that by not adding a bbsink
 * at all.
 */
export function blackhole_get_sink(next_sink: bbsink, detail_arg: any): bbsink {
  return next_sink;
}

/** Create a bbsink implementing a server-side backup. */
export function server_get_sink(next_sink: bbsink, detail_arg: any): bbsink {
  return bbsink_server_new(next_sink, toBytes(detail_arg));
}

/**
 * Implement target-detail checking for a target that does not accept a
 * detail.
 */
export function reject_target_detail(target: Ptr, target_detail: Ptr): any {
  if (target_detail !== null) {
    throw ereport(21, $c, 216, 'reject_target_detail')(errcode(16801924), errmsg("target \"%s\" does not accept a target detail", target));
  }
  return null;
}

/**
 * Implement target-detail checking for a server-side backup.
 *
 * target_detail should be the name of the directory to which the backup
 * should be written, but we don't check that here. Rather, that check,
 * as well as the necessary permissions checking, happens in bbsink_server_new.
 */
export function server_check_detail(target: Ptr, target_detail: Ptr): any {
  if (target_detail === null) {
    throw ereport(21, $c, 235, 'server_check_detail')(errcode(16801924), errmsg("target \"%s\" requires a target detail", target));
  }
  return target_detail;
}
