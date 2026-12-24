// pseudotypes.c
//   Functions for the system pseudo-types.
//
// A pseudo-type isn't really a type and never has any operations, but
// we do need to supply input and output functions to satisfy the links
// in the pseudo-type's entry in pg_type.  In most cases the functions
// just throw an error if invoked.  (XXX the error messages here cover
// the most common case, but might be confusing in some contexts.  Can
// we do better?)
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/pseudotypes.c
import { pq_begintypsend, pq_endtypsend, pq_getmsgtext, pq_sendtext } from '../../libpq/pqformat.ts';
import { array_out, array_send } from './arrayfuncs.ts';
import { enum_out } from './enum.ts';
import { multirange_out } from './multirangetypes.ts';
import { range_out } from './rangetypes.ts';
import { textout, textsend } from './varlena.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { $, Datum, Ptr } from '../../../runtime/c.ts';
import { CStringGetDatum, DatumGetCString, DatumGetPointer } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';

/** For error reports. */
const $c = 'pseudotypes.c';

// These macros generate input and output functions for a pseudo-type that
// will reject all input and output attempts.  (But for some types, only
// the input function need be dummy.)

// keep compiler quiet

// keep compiler quiet

// Likewise for binary send/receive functions.  We don't bother with these
// at all for many pseudotypes, but some have them.  (By convention, if
// a type has a send function it should have a receive function, even if
// that's only dummy.)

// keep compiler quiet

// keep compiler quiet

/**
 * cstring
 *
 * cstring is marked as a pseudo-type because we don't want people using it
 * in tables.  But it's really a perfectly functional type, so provide
 * a full set of working I/O functions for it.  Among other things, this
 * allows manual invocation of datatype I/O functions, along the lines of
 * "SELECT foo_in('blah')" or "SELECT foo_out(some-foo-value)".
 */
export function cstring_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  return CStringGetDatum(pstrdup(str));
}

export function cstring_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  return CStringGetDatum(pstrdup(str));
}

export function cstring_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let str: Ptr = null;
  const nbytes = [0];
  str = pq_getmsgtext(buf, buf.len - buf.cursor, nbytes);
  return CStringGetDatum(str);
}

export function cstring_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendtext(buf, str, strlen(str) | 0);
  return pq_endtypsend(buf) ?? 0;
}

/**
 * anyarray
 *
 * We need to allow output of anyarray so that, e.g., pg_statistic columns
 * can be printed.  Input has to be disallowed, however.
 *
 * XXX anyarray_recv could actually be made to work, since the incoming
 * array data would contain the element type OID.  It seems unlikely that
 * it'd be sufficiently type-safe, though.
 */
export function anyarray_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 154, 'anyarray_in')(errcode(1088), errmsg("cannot accept a value of type %s", "anyarray"));
  return 0;
}

export function anyarray_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 155, 'anyarray_recv')(errcode(1088), errmsg("cannot accept a value of type %s", "anyarray"));
  return 0;
}

export function anyarray_out(fcinfo: FunctionCallInfoBaseData): Datum {
  return array_out(fcinfo);
}

export function anyarray_send(fcinfo: FunctionCallInfoBaseData): Datum {
  return array_send(fcinfo);
}

/**
 * anycompatiblearray
 *
 * We may as well allow output, since we do for anyarray.
 */
export function anycompatiblearray_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 174, 'anycompatiblearray_in')(errcode(1088), errmsg("cannot accept a value of type %s", "anycompatiblearray"));
  return 0;
}

export function anycompatiblearray_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 175, 'anycompatiblearray_recv')(errcode(1088), errmsg("cannot accept a value of type %s", "anycompatiblearray"));
  return 0;
}

export function anycompatiblearray_out(fcinfo: FunctionCallInfoBaseData): Datum {
  return array_out(fcinfo);
}

export function anycompatiblearray_send(fcinfo: FunctionCallInfoBaseData): Datum {
  return array_send(fcinfo);
}

/**
 * anyenum
 *
 * We may as well allow output, since enum_out will in fact work.
 */
export function anyenum_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 194, 'anyenum_in')(errcode(1088), errmsg("cannot accept a value of type %s", "anyenum"));
  return 0;
}

export function anyenum_out(fcinfo: FunctionCallInfoBaseData): Datum {
  return enum_out(fcinfo);
}

/**
 * anyrange
 *
 * We may as well allow output, since range_out will in fact work.
 */
export function anyrange_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 207, 'anyrange_in')(errcode(1088), errmsg("cannot accept a value of type %s", "anyrange"));
  return 0;
}

export function anyrange_out(fcinfo: FunctionCallInfoBaseData): Datum {
  return range_out(fcinfo);
}

/**
 * anycompatiblerange
 *
 * We may as well allow output, since range_out will in fact work.
 */
export function anycompatiblerange_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 220, 'anycompatiblerange_in')(errcode(1088), errmsg("cannot accept a value of type %s", "anycompatiblerange"));
  return 0;
}

export function anycompatiblerange_out(fcinfo: FunctionCallInfoBaseData): Datum {
  return range_out(fcinfo);
}

/**
 * anymultirange
 *
 * We may as well allow output, since multirange_out will in fact work.
 */
export function anymultirange_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 233, 'anymultirange_in')(errcode(1088), errmsg("cannot accept a value of type %s", "anymultirange"));
  return 0;
}

export function anymultirange_out(fcinfo: FunctionCallInfoBaseData): Datum {
  return multirange_out(fcinfo);
}

/**
 * anycompatiblemultirange
 *
 * We may as well allow output, since multirange_out will in fact work.
 */
export function anycompatiblemultirange_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 246, 'anycompatiblemultirange_in')(errcode(1088), errmsg("cannot accept a value of type %s", "anycompatiblemultirange"));
  return 0;
}

export function anycompatiblemultirange_out(fcinfo: FunctionCallInfoBaseData): Datum {
  return multirange_out(fcinfo);
}

/**
 * void
 *
 * We support void_in so that PL functions can return VOID without any
 * special hack in the PL handler.  Whatever value the PL thinks it's
 * returning will just be ignored.  Conversely, void_out and void_send
 * are needed so that "SELECT function_returning_void(...)" works.
 */
export function void_in(fcinfo: FunctionCallInfoBaseData): Datum {
  return 0; // you were expecting something different?
}

export function void_out(fcinfo: FunctionCallInfoBaseData): Datum {
  return CStringGetDatum(pstrdup($("")));
}

export function void_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  // Note that since we consume no bytes, an attempt to send anything but an
  // empty string will result in an "invalid message format" error.
  return 0;
}

export function void_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf = new StringInfoData();
  // send an empty string
  pq_begintypsend(buf);
  return pq_endtypsend(buf) ?? 0;
}

/**
 * shell
 *
 * shell_in and shell_out are entered in pg_type for "shell" types
 * (those not yet filled in).  They should be unreachable, but we
 * set them up just in case some code path tries to do I/O without
 * having checked pg_type.typisdefined anywhere along the way.
 */
export function shell_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 305, 'shell_in')(errcode(1088), errmsg("cannot accept a value of a shell type"));
  return 0; // keep compiler quiet
}

export function shell_out(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 315, 'shell_out')(errcode(1088), errmsg("cannot display a value of a shell type"));
  return 0; // keep compiler quiet
}

/**
 * pg_node_tree
 *
 * pg_node_tree isn't really a pseudotype --- it's real enough to be a table
 * column --- but it presently has no operations of its own, and disallows
 * input too, so its I/O functions seem to fit here as much as anywhere.
 *
 * We must disallow input of pg_node_tree values because the SQL functions
 * that operate on the type are not secure against malformed input.
 * We do want to allow output, though.
 */
export function pg_node_tree_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 334, 'pg_node_tree_in')(errcode(1088), errmsg("cannot accept a value of type %s", "pg_node_tree"));
  return 0;
}

export function pg_node_tree_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 335, 'pg_node_tree_recv')(errcode(1088), errmsg("cannot accept a value of type %s", "pg_node_tree"));
  return 0;
}

export function pg_node_tree_out(fcinfo: FunctionCallInfoBaseData): Datum {
  return textout(fcinfo);
}

export function pg_node_tree_send(fcinfo: FunctionCallInfoBaseData): Datum {
  return textsend(fcinfo);
}

/**
 * pg_ddl_command
 *
 * Like pg_node_tree, pg_ddl_command isn't really a pseudotype; it's here
 * for the same reasons as that one.
 *
 * We don't have any good way to output this type directly, so punt
 * for output as well as input.
 */
export function pg_ddl_command_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 358, 'pg_ddl_command_in')(errcode(1088), errmsg("cannot accept a value of type %s", "pg_ddl_command"));
  return 0;
}

export function pg_ddl_command_out(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 358, 'pg_ddl_command_out')(errcode(1088), errmsg("cannot display a value of type %s", "pg_ddl_command"));
  return 0;
}

export function pg_ddl_command_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 359, 'pg_ddl_command_recv')(errcode(1088), errmsg("cannot accept a value of type %s", "pg_ddl_command"));
  return 0;
}

export function pg_ddl_command_send(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 359, 'pg_ddl_command_send')(errcode(1088), errmsg("cannot display a value of type %s", "pg_ddl_command"));
  return 0;
}

/** Dummy I/O functions for various other pseudotypes. */
export function any_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 365, 'any_in')(errcode(1088), errmsg("cannot accept a value of type %s", "any"));
  return 0;
}

export function any_out(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 365, 'any_out')(errcode(1088), errmsg("cannot display a value of type %s", "any"));
  return 0;
}

export function trigger_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 366, 'trigger_in')(errcode(1088), errmsg("cannot accept a value of type %s", "trigger"));
  return 0;
}

export function trigger_out(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 366, 'trigger_out')(errcode(1088), errmsg("cannot display a value of type %s", "trigger"));
  return 0;
}

export function event_trigger_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 367, 'event_trigger_in')(errcode(1088), errmsg("cannot accept a value of type %s", "event_trigger"));
  return 0;
}

export function event_trigger_out(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 367, 'event_trigger_out')(errcode(1088), errmsg("cannot display a value of type %s", "event_trigger"));
  return 0;
}

export function language_handler_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 368, 'language_handler_in')(errcode(1088), errmsg("cannot accept a value of type %s", "language_handler"));
  return 0;
}

export function language_handler_out(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 368, 'language_handler_out')(errcode(1088), errmsg("cannot display a value of type %s", "language_handler"));
  return 0;
}

export function fdw_handler_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 369, 'fdw_handler_in')(errcode(1088), errmsg("cannot accept a value of type %s", "fdw_handler"));
  return 0;
}

export function fdw_handler_out(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 369, 'fdw_handler_out')(errcode(1088), errmsg("cannot display a value of type %s", "fdw_handler"));
  return 0;
}

export function table_am_handler_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 370, 'table_am_handler_in')(errcode(1088), errmsg("cannot accept a value of type %s", "table_am_handler"));
  return 0;
}

export function table_am_handler_out(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 370, 'table_am_handler_out')(errcode(1088), errmsg("cannot display a value of type %s", "table_am_handler"));
  return 0;
}

export function index_am_handler_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 371, 'index_am_handler_in')(errcode(1088), errmsg("cannot accept a value of type %s", "index_am_handler"));
  return 0;
}

export function index_am_handler_out(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 371, 'index_am_handler_out')(errcode(1088), errmsg("cannot display a value of type %s", "index_am_handler"));
  return 0;
}

export function tsm_handler_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 372, 'tsm_handler_in')(errcode(1088), errmsg("cannot accept a value of type %s", "tsm_handler"));
  return 0;
}

export function tsm_handler_out(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 372, 'tsm_handler_out')(errcode(1088), errmsg("cannot display a value of type %s", "tsm_handler"));
  return 0;
}

export function internal_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 373, 'internal_in')(errcode(1088), errmsg("cannot accept a value of type %s", "internal"));
  return 0;
}

export function internal_out(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 373, 'internal_out')(errcode(1088), errmsg("cannot display a value of type %s", "internal"));
  return 0;
}

export function anyelement_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 374, 'anyelement_in')(errcode(1088), errmsg("cannot accept a value of type %s", "anyelement"));
  return 0;
}

export function anyelement_out(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 374, 'anyelement_out')(errcode(1088), errmsg("cannot display a value of type %s", "anyelement"));
  return 0;
}

export function anynonarray_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 375, 'anynonarray_in')(errcode(1088), errmsg("cannot accept a value of type %s", "anynonarray"));
  return 0;
}

export function anynonarray_out(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 375, 'anynonarray_out')(errcode(1088), errmsg("cannot display a value of type %s", "anynonarray"));
  return 0;
}

export function anycompatible_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 376, 'anycompatible_in')(errcode(1088), errmsg("cannot accept a value of type %s", "anycompatible"));
  return 0;
}

export function anycompatible_out(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 376, 'anycompatible_out')(errcode(1088), errmsg("cannot display a value of type %s", "anycompatible"));
  return 0;
}

export function anycompatiblenonarray_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 377, 'anycompatiblenonarray_in')(errcode(1088), errmsg("cannot accept a value of type %s", "anycompatiblenonarray"));
  return 0;
}

export function anycompatiblenonarray_out(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 377, 'anycompatiblenonarray_out')(errcode(1088), errmsg("cannot display a value of type %s", "anycompatiblenonarray"));
  return 0;
}
