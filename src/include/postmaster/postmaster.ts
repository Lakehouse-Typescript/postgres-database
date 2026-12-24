import { dlist_node } from '../lib/ilist.ts';
import { Layout, Struct, elemAt, owned } from '../../runtime/c.ts';
import type { BackendType } from '../miscadmin.ts';
import type { RegisteredBgWorker } from './bgworker_internals.ts';

export const POSTMASTER_FD_OWN = 1;
export const POSTMASTER_FD_WATCH = 0;

/**
 * These values correspond to the special must-be-first options for dispatching
 * to various subprograms.  parse_dispatch_option() can be used to convert an
 * option name to one of these values.
 */

export const DISPATCH_CHECK: number = 0;
export const DISPATCH_BOOT: number = 1;
export const DISPATCH_FORKCHILD: number = 2;
export const DISPATCH_DESCRIBE_CONFIG: number = 3;
export const DISPATCH_SINGLE: number = 4;
export const DISPATCH_POSTMASTER: number = 5;
export type DispatchOption = number;

/**
 * A struct representing an active postmaster child process.  This is used
 * mainly to keep track of how many children we have and send them appropriate
 * signals when necessary.  All postmaster child processes are assigned a
 * PMChild entry.  That includes "normal" client sessions, but also autovacuum
 * workers, walsenders, background workers, and aux processes.  (Note that at
 * the time of launch, walsenders are labeled B_BACKEND; we relabel them to
 * B_WAL_SENDER upon noticing they've changed their PMChildFlags entry.  Hence
 * that check must be done before any operation that needs to distinguish
 * walsenders from normal backends.)
 *
 * "dead-end" children are also allocated a PMChild entry: these are children
 * launched just for the purpose of sending a friendly rejection message to a
 * would-be client.  We must track them because they are attached to shared
 * memory, but we know they will never become live backends.
 *
 * child_slot is an identifier that is unique across all running child
 * processes.  It is used as an index into the PMChildFlags array.  dead-end
 * children are not assigned a child_slot and have child_slot == 0 (valid
 * child_slot ids start from 1).
 */
export class PMChild extends Struct {
  /** process id of backend */
  pid: number = 0;
  /** PMChildSlot for this backend, if any */
  child_slot: number = 0;
  /** child process flavor, see above */
  bkend_type: BackendType = 0;
  /** bgworker info, if this is a bgworker */
  rw: RegisteredBgWorker = null;
  /** gets bgworker start/stop notifications */
  bgworker_notify: boolean = false;
  /** list link in ActiveChildList */
  elem: dlist_node = owned(new dlist_node(), this);
  $copy(s: any): void { this.pid = s.pid; this.child_slot = s.child_slot; this.bkend_type = s.bkend_type; this.rw = s.rw; this.bgworker_notify = s.bgworker_notify; this.elem.$set(s.elem); }
  $clear(): void { this.pid = 0; this.child_slot = 0; this.bkend_type = 0; this.rw = null; this.bgworker_notify = false; this.elem.$zero(); }
  static at(p: PMChild, i: number): PMChild { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["pid", 0, "i32", 0], ["child_slot", 4, "i32", 0], ["bkend_type", 8, "e32", 0], ["rw", 16, "ptr", 0], ["bgworker_notify", 24, "bool", 0], ["elem", 32, "obj", 0, () => dlist_node]];
}
