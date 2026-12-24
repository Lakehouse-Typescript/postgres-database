// reloptions.c
//   Core support for relation options (pg_class.reloptions)
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/common/reloptions.c
import { defGetBoolean, defGetString } from '../../commands/define.ts';
import { lappend, list_make1_impl } from '../../nodes/list.ts';
import { makeDefElem } from '../../nodes/makefuncs.ts';
import { makeString } from '../../nodes/value.ts';
import { accumArrayResult, deconstruct_array_builtin, makeArrayResult } from '../../utils/adt/arrayfuncs.ts';
import { parse_bool } from '../../utils/adt/bool.ts';
import { text_to_cstring } from '../../utils/adt/varlena.ts';
import { errcode, errdetail, errdetail_internal, errhint, errmsg } from '../../utils/error/elog.ts';
import { pg_detoast_datum } from '../../utils/fmgr/fmgr.ts';
import { parse_int, parse_real } from '../../utils/misc/guc.ts';
import { CurrentMemoryContext, MemoryContextStrdup, TopMemoryContext, pstrdup } from '../../utils/mmgr/mcxt.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { GIST_DEFAULT_FILLFACTOR, GIST_MIN_FILLFACTOR, GIST_OPTION_BUFFERING_AUTO, GIST_OPTION_BUFFERING_OFF, GIST_OPTION_BUFFERING_ON } from '../../../include/access/gist_private.ts';
import { HASH_DEFAULT_FILLFACTOR, HASH_MIN_FILLFACTOR } from '../../../include/access/hash.ts';
import { TOAST_TUPLE_TARGET, TOAST_TUPLE_TARGET_MAIN } from '../../../include/access/heaptoast.ts';
import { GETSTRUCT, fastgetattr } from '../../../include/access/htup_details.inline.ts';
import { BTREE_DEFAULT_FILLFACTOR, BTREE_MIN_FILLFACTOR } from '../../../include/access/nbtree.ts';
import { RELOPT_KIND_ATTRIBUTE, RELOPT_KIND_BRIN, RELOPT_KIND_BTREE, RELOPT_KIND_GIN, RELOPT_KIND_GIST, RELOPT_KIND_HASH, RELOPT_KIND_HEAP, RELOPT_KIND_LAST_DEFAULT, RELOPT_KIND_LOCAL, RELOPT_KIND_MAX, RELOPT_KIND_SPGIST, RELOPT_KIND_TABLESPACE, RELOPT_KIND_TOAST, RELOPT_KIND_VIEW, RELOPT_TYPE_BOOL, RELOPT_TYPE_ENUM, RELOPT_TYPE_INT, RELOPT_TYPE_REAL, RELOPT_TYPE_STRING, RELOPT_TYPE_TERNARY, local_relopt, relopt_bool, relopt_enum, relopt_enum_elt_def, relopt_gen, relopt_int, relopt_parse_elt, relopt_real, relopt_string, relopt_ternary, relopt_value } from '../../../include/access/reloptions.ts';
import { SPGIST_DEFAULT_FILLFACTOR, SPGIST_MIN_FILLFACTOR } from '../../../include/access/spgist_private.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { FormData_pg_class } from '../../../include/catalog/pg_class.ts';
import { Anum_pg_class_reloptions, RELKIND_FOREIGN_TABLE, RELKIND_INDEX, RELKIND_MATVIEW, RELKIND_PARTITIONED_INDEX, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_TOASTVALUE, RELKIND_VIEW } from '../../../include/catalog/pg_class_d.ts';
import { TEXTOID } from '../../../include/catalog/pg_type_d.ts';
import { TableSpaceOpts } from '../../../include/commands/tablespace.ts';
import { T_List } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell } from '../../../include/nodes/pg_list.inline.ts';
import { PG_TERNARY_FALSE, PG_TERNARY_TRUE, PG_TERNARY_UNSET } from '../../../include/postgres.ts';
import { MAX_IO_CONCURRENCY } from '../../../include/storage/bufmgr.ts';
import { AccessExclusiveLock, NoLock, ShareUpdateExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { DBL_MAX, INT_MAX, _ISdigit } from '../../../include/system.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { AttributeOpts } from '../../../include/utils/attoptcache.ts';
import { MAX_KILOBYTES } from '../../../include/utils/guc.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { HEAP_DEFAULT_FILLFACTOR, HEAP_MIN_FILLFACTOR, STDRD_OPTION_VACUUM_INDEX_CLEANUP_AUTO, STDRD_OPTION_VACUUM_INDEX_CLEANUP_OFF, STDRD_OPTION_VACUUM_INDEX_CLEANUP_ON, StdRdOptions, VIEW_OPTION_CHECK_OPTION_CASCADED, VIEW_OPTION_CHECK_OPTION_LOCAL, VIEW_OPTION_CHECK_OPTION_NOT_SET, ViewOptions } from '../../../include/utils/rel.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Mem, Ptr, allocObjs, allocSome, arrAt, firstOf, memOf, memcpy, newArray, offOf, ptrTo, reallocArr, samePtr, sizeof, structArray, toBytes } from '../../../runtime/c.ts';
import { DatumGetPointer, SET_VARSIZE, VARDATA, VARSIZE } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { __ctype_b_loc, errno, set_errno, strchr, strcmp, strcpy, strdup, strlen, strncmp, strtoul, strtoull } from '../../../runtime/libc.ts';
import { palloc, palloc0, pfree } from '../../../runtime/memory.ts';
import { pg_sprintf } from '../../../runtime/printf.ts';
import type { amoptions_function } from '../../../include/access/amapi.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { fill_string_relopt, local_relopts, relopt_kind, relopts_validator, validate_string_relopt } from '../../../include/access/reloptions.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { DefElem } from '../../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { String } from '../../../include/nodes/value.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { ArrayBuildState } from '../../../include/utils/array.ts';

/** For error reports. */
const $c = 'reloptions.c';

// Contents of pg_class.reloptions
//
// To add an option:
//
// (i) decide on a type (bool, ternary, integer, real, enum, string), name,
// default value, upper and lower bounds (if applicable); for strings,
// consider a validation routine.
// (ii) add a record below (or use add_<type>_reloption).
// (iii) add it to the appropriate options struct (perhaps StdRdOptions)
// (iv) add it to the appropriate handling routine (perhaps
// default_reloptions)
// (v) make sure the lock level is set correctly for that operation
// (vi) don't forget to document the option
//
// From the user's point of view, a 'ternary' is exactly like a Boolean,
// so we don't document it separately.  On the implementation side, the
// handling code can detect the case where the option has not been set.
//
// The default choice for any new option should be AccessExclusiveLock.
// In some cases the lock level can be reduced from there, but the lock
// level chosen should always conflict with itself to ensure that multiple
// changes aren't lost when we attempt concurrent changes.
// The choice of lock level depends completely upon how that parameter
// is used within the server, not upon how and when you'd like to change it.
// Safety first. Existing choices are documented here, and elsewhere in
// backend code where the parameters are used.
//
// In general, anything that affects the results obtained from a SELECT must be
// protected by AccessExclusiveLock.
//
// Autovacuum related parameters can be set at ShareUpdateExclusiveLock
// since they are only used by the AV procs and don't change anything
// currently executing.
//
// Fillfactor can be set at ShareUpdateExclusiveLock because it applies only to
// subsequent changes made to data blocks, as documented in hio.c
//
// n_distinct options can be set at ShareUpdateExclusiveLock because they
// are only used during ANALYZE, which uses a ShareUpdateExclusiveLock,
// so the ANALYZE will not be affected by in-flight changes. Changing those
// values has no effect until the next ANALYZE, so no need for stronger lock.
//
// Planner-related parameters can be set at ShareUpdateExclusiveLock because
// they only affect planning and not the correctness of the execution. Plans
// cannot be changed in mid-flight, so changes here could not easily result in
// new improved plans in any case. So we allow existing queries to continue
// and existing plans to survive, a small price to pay for allowing better
// plans to be introduced concurrently without interfering with users.
//
// Setting parallel_workers at ShareUpdateExclusiveLock is safe, since it acts
// the same as max_parallel_workers_per_gather which is a USERSET parameter
// that doesn't affect existing plans or queries.
//
// vacuum_truncate can be set at ShareUpdateExclusiveLock because it
// is only used during VACUUM, which uses a ShareUpdateExclusiveLock,
// so the VACUUM will not be affected by in-flight changes. Changing its
// value has no effect until the next VACUUM, so no need for stronger lock.
export const boolRelOpts: relopt_bool[] = structArray(relopt_bool, 8, [{ name: $("autosummarize"), desc: $("Enables automatic summarization on this BRIN index"), kinds: RELOPT_KIND_BRIN, lockmode: AccessExclusiveLock, default_val: false }, { name: $("autovacuum_enabled"), desc: $("Enables autovacuum in this relation"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, default_val: true }, { name: $("user_catalog_table"), desc: $("Declare a table as an additional catalog table, e.g. for the purpose of logical replication"), kinds: RELOPT_KIND_HEAP, lockmode: AccessExclusiveLock, default_val: false }, { name: $("fastupdate"), desc: $("Enables \"fast update\" feature for this GIN index"), kinds: RELOPT_KIND_GIN, lockmode: AccessExclusiveLock, default_val: true }, { name: $("security_barrier"), desc: $("View acts as a row security barrier"), kinds: RELOPT_KIND_VIEW, lockmode: AccessExclusiveLock, default_val: false }, { name: $("security_invoker"), desc: $("Privileges on underlying relations are checked as the invoking user, not the view owner"), kinds: RELOPT_KIND_VIEW, lockmode: AccessExclusiveLock, default_val: false }, { name: $("deduplicate_items"), desc: $("Enables \"deduplicate items\" feature for this btree index"), kinds: RELOPT_KIND_BTREE, lockmode: ShareUpdateExclusiveLock, default_val: true }, { name: null }]);

// since it applies only to later
// inserts
// list terminator
export const ternaryRelOpts: relopt_ternary[] = structArray(relopt_ternary, 2, [{ name: $("vacuum_truncate"), desc: $("Enables vacuum to truncate empty pages at the end of this table"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock }, { name: null }]);

// list terminator
export const intRelOpts: relopt_int[] = structArray(relopt_int, 26, [{ name: $("fillfactor"), desc: $("Packs table pages only to this percentage"), kinds: RELOPT_KIND_HEAP, lockmode: ShareUpdateExclusiveLock, default_val: HEAP_DEFAULT_FILLFACTOR, min: HEAP_MIN_FILLFACTOR, max: 100 }, { name: $("fillfactor"), desc: $("Packs btree index pages only to this percentage"), kinds: RELOPT_KIND_BTREE, lockmode: ShareUpdateExclusiveLock, default_val: BTREE_DEFAULT_FILLFACTOR, min: BTREE_MIN_FILLFACTOR, max: 100 }, { name: $("fillfactor"), desc: $("Packs hash index pages only to this percentage"), kinds: RELOPT_KIND_HASH, lockmode: ShareUpdateExclusiveLock, default_val: HASH_DEFAULT_FILLFACTOR, min: HASH_MIN_FILLFACTOR, max: 100 }, { name: $("fillfactor"), desc: $("Packs gist index pages only to this percentage"), kinds: RELOPT_KIND_GIST, lockmode: ShareUpdateExclusiveLock, default_val: GIST_DEFAULT_FILLFACTOR, min: GIST_MIN_FILLFACTOR, max: 100 }, { name: $("fillfactor"), desc: $("Packs spgist index pages only to this percentage"), kinds: RELOPT_KIND_SPGIST, lockmode: ShareUpdateExclusiveLock, default_val: SPGIST_DEFAULT_FILLFACTOR, min: SPGIST_MIN_FILLFACTOR, max: 100 }, { name: $("autovacuum_parallel_workers"), desc: $("Maximum number of parallel autovacuum workers that can be used for processing this table."), kinds: RELOPT_KIND_HEAP, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: -1, max: 1024 }, { name: $("autovacuum_vacuum_threshold"), desc: $("Minimum number of tuple updates or deletes prior to vacuum"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: INT_MAX }, { name: $("autovacuum_vacuum_max_threshold"), desc: $("Maximum number of tuple updates or deletes prior to vacuum"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, default_val: -2, min: -1, max: INT_MAX }, { name: $("autovacuum_vacuum_insert_threshold"), desc: $("Minimum number of tuple inserts prior to vacuum, or -1 to disable insert vacuums"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, default_val: -2, min: -1, max: INT_MAX }, { name: $("autovacuum_analyze_threshold"), desc: $("Minimum number of tuple inserts, updates or deletes prior to analyze"), kinds: RELOPT_KIND_HEAP, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: INT_MAX }, { name: $("autovacuum_vacuum_cost_limit"), desc: $("Vacuum cost amount available before napping, for autovacuum"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 1, max: 10000 }, { name: $("autovacuum_freeze_min_age"), desc: $("Minimum age at which VACUUM should freeze a table row, for autovacuum"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: 1000000000 }, { name: $("autovacuum_multixact_freeze_min_age"), desc: $("Minimum multixact age at which VACUUM should freeze a row multixact's, for autovacuum"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: 1000000000 }, { name: $("autovacuum_freeze_max_age"), desc: $("Age at which to autovacuum a table to prevent transaction ID wraparound"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 100000, max: 2000000000 }, { name: $("autovacuum_multixact_freeze_max_age"), desc: $("Multixact age at which to autovacuum a table to prevent multixact wraparound"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 10000, max: 2000000000 }, { name: $("autovacuum_freeze_table_age"), desc: $("Age at which VACUUM should perform a full table sweep to freeze row versions"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: 2000000000 }, { name: $("autovacuum_multixact_freeze_table_age"), desc: $("Age of multixact at which VACUUM should perform a full table sweep to freeze row versions"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: 2000000000 }, { name: $("log_autovacuum_min_duration"), desc: $("Sets the minimum execution time above which vacuum actions by autovacuum will be logged"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: -1, max: INT_MAX }, { name: $("log_autoanalyze_min_duration"), desc: $("Sets the minimum execution time above which analyze actions by autovacuum will be logged"), kinds: RELOPT_KIND_HEAP, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: -1, max: INT_MAX }, { name: $("toast_tuple_target"), desc: $("Sets the target tuple length at which external columns will be toasted"), kinds: RELOPT_KIND_HEAP, lockmode: ShareUpdateExclusiveLock, default_val: TOAST_TUPLE_TARGET, min: 128, max: TOAST_TUPLE_TARGET_MAIN }, { name: $("pages_per_range"), desc: $("Number of pages that each page range covers in a BRIN index"), kinds: RELOPT_KIND_BRIN, lockmode: AccessExclusiveLock, default_val: 128, min: 1, max: 131072 }, { name: $("gin_pending_list_limit"), desc: $("Maximum size of the pending list for this GIN index, in kilobytes."), kinds: RELOPT_KIND_GIN, lockmode: AccessExclusiveLock, default_val: -1, min: 64, max: MAX_KILOBYTES }, { name: $("effective_io_concurrency"), desc: $("Number of simultaneous requests that can be handled efficiently by the disk subsystem."), kinds: RELOPT_KIND_TABLESPACE, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: MAX_IO_CONCURRENCY }, { name: $("maintenance_io_concurrency"), desc: $("Number of simultaneous requests that can be handled efficiently by the disk subsystem for maintenance work."), kinds: RELOPT_KIND_TABLESPACE, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: MAX_IO_CONCURRENCY }, { name: $("parallel_workers"), desc: $("Number of parallel processes that can be used per executor node for this relation."), kinds: RELOPT_KIND_HEAP, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: 1024 }, { name: null }]);

// since it applies only to later
// inserts
// since it applies only to later
// inserts
// since it applies only to later
// inserts
// since it applies only to later
// inserts
// since it applies only to later
// inserts
// list terminator
export const realRelOpts: relopt_real[] = structArray(relopt_real, 11, [{ name: $("autovacuum_vacuum_cost_delay"), desc: $("Vacuum cost delay in milliseconds, for autovacuum"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: 100 }, { name: $("autovacuum_vacuum_scale_factor"), desc: $("Number of tuple updates or deletes prior to vacuum as a fraction of reltuples"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: 100 }, { name: $("autovacuum_vacuum_insert_scale_factor"), desc: $("Number of tuple inserts prior to vacuum as a fraction of reltuples"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: 100 }, { name: $("autovacuum_analyze_scale_factor"), desc: $("Number of tuple inserts, updates or deletes prior to analyze as a fraction of reltuples"), kinds: RELOPT_KIND_HEAP, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: 100 }, { name: $("vacuum_max_eager_freeze_failure_rate"), desc: $("Fraction of pages in a relation vacuum can scan and fail to freeze before disabling eager scanning."), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: 1 }, { name: $("seq_page_cost"), desc: $("Sets the planner's estimate of the cost of a sequentially fetched disk page."), kinds: RELOPT_KIND_TABLESPACE, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: DBL_MAX }, { name: $("random_page_cost"), desc: $("Sets the planner's estimate of the cost of a nonsequentially fetched disk page."), kinds: RELOPT_KIND_TABLESPACE, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: DBL_MAX }, { name: $("n_distinct"), desc: $("Sets the planner's estimate of the number of distinct values appearing in a column (excluding child relations)."), kinds: RELOPT_KIND_ATTRIBUTE, lockmode: ShareUpdateExclusiveLock, default_val: 0, min: -1, max: DBL_MAX }, { name: $("n_distinct_inherited"), desc: $("Sets the planner's estimate of the number of distinct values appearing in a column (including child relations)."), kinds: RELOPT_KIND_ATTRIBUTE, lockmode: ShareUpdateExclusiveLock, default_val: 0, min: -1, max: DBL_MAX }, { name: $("vacuum_cleanup_index_scale_factor"), desc: $("Deprecated B-Tree parameter."), kinds: RELOPT_KIND_BTREE, lockmode: ShareUpdateExclusiveLock, default_val: -1, min: 0, max: 10000000000 }, { name: null }]);

// list terminator
// values from StdRdOptIndexCleanup
export const StdRdOptIndexCleanupValues: relopt_enum_elt_def[] = structArray(relopt_enum_elt_def, 10, [{ string_val: $("auto"), symbol_val: STDRD_OPTION_VACUUM_INDEX_CLEANUP_AUTO }, { string_val: $("on"), symbol_val: STDRD_OPTION_VACUUM_INDEX_CLEANUP_ON }, { string_val: $("off"), symbol_val: STDRD_OPTION_VACUUM_INDEX_CLEANUP_OFF }, { string_val: $("true"), symbol_val: STDRD_OPTION_VACUUM_INDEX_CLEANUP_ON }, { string_val: $("false"), symbol_val: STDRD_OPTION_VACUUM_INDEX_CLEANUP_OFF }, { string_val: $("yes"), symbol_val: STDRD_OPTION_VACUUM_INDEX_CLEANUP_ON }, { string_val: $("no"), symbol_val: STDRD_OPTION_VACUUM_INDEX_CLEANUP_OFF }, { string_val: $("1"), symbol_val: STDRD_OPTION_VACUUM_INDEX_CLEANUP_ON }, { string_val: $("0"), symbol_val: STDRD_OPTION_VACUUM_INDEX_CLEANUP_OFF }, { string_val: null }]);

// list terminator
// values from GistOptBufferingMode
export const gistBufferingOptValues: relopt_enum_elt_def[] = structArray(relopt_enum_elt_def, 4, [{ string_val: $("auto"), symbol_val: GIST_OPTION_BUFFERING_AUTO }, { string_val: $("on"), symbol_val: GIST_OPTION_BUFFERING_ON }, { string_val: $("off"), symbol_val: GIST_OPTION_BUFFERING_OFF }, { string_val: null }]);

// list terminator
// values from ViewOptCheckOption
export const viewCheckOptValues: relopt_enum_elt_def[] = structArray(relopt_enum_elt_def, 3, [{ string_val: $("local"), symbol_val: VIEW_OPTION_CHECK_OPTION_LOCAL }, { string_val: $("cascaded"), symbol_val: VIEW_OPTION_CHECK_OPTION_CASCADED }, { string_val: null }]);

// no value for NOT_SET
// list terminator
export const enumRelOpts: relopt_enum[] = structArray(relopt_enum, 4, [{ name: $("vacuum_index_cleanup"), desc: $("Controls index vacuuming and index cleanup"), kinds: RELOPT_KIND_HEAP | RELOPT_KIND_TOAST, lockmode: ShareUpdateExclusiveLock, members: firstOf(StdRdOptIndexCleanupValues), default_val: STDRD_OPTION_VACUUM_INDEX_CLEANUP_AUTO, detailmsg: $("Valid values are \"on\", \"off\", and \"auto\".") }, { name: $("buffering"), desc: $("Enables buffering build for this GiST index"), kinds: RELOPT_KIND_GIST, lockmode: AccessExclusiveLock, members: firstOf(gistBufferingOptValues), default_val: GIST_OPTION_BUFFERING_AUTO, detailmsg: $("Valid values are \"on\", \"off\", and \"auto\".") }, { name: $("check_option"), desc: $("View has WITH CHECK OPTION defined (local or cascaded)."), kinds: RELOPT_KIND_VIEW, lockmode: AccessExclusiveLock, members: firstOf(viewCheckOptValues), default_val: VIEW_OPTION_CHECK_OPTION_NOT_SET, detailmsg: $("Valid values are \"local\" and \"cascaded\".") }, { name: null }]);

// list terminator
export const stringRelOpts: relopt_string[] = structArray(relopt_string, 1, [{ name: null }]);

// list terminator
export let relOpts: Arr<relopt_gen> = null;
export function set_relOpts(v: Arr<relopt_gen>): Arr<relopt_gen> { return (relOpts = v); }

export let last_assigned_kind: number = RELOPT_KIND_LAST_DEFAULT;
export function set_last_assigned_kind(v: number): number { return (last_assigned_kind = v); }

export let num_custom_options: number = 0;
export function set_num_custom_options(v: number): number { return (num_custom_options = v); }

export let custom_options: Arr<relopt_gen> = null;
export function set_custom_options(v: Arr<relopt_gen>): Arr<relopt_gen> { return (custom_options = v); }

export let need_initialization: boolean = true;
export function set_need_initialization(v: boolean): boolean { return (need_initialization = v); }

// Get the length of a string reloption (either default or the user-defined
// value).  This is used for allocation purposes when building a set of
// relation options.

/**
 * initialize_reloptions
 *   initialization routine, must be called before parsing
 *
 * Initialize the relOpts array and fill each variable's type and name length.
 */
export function initialize_reloptions(): void {
  let i: number = 0;
  let j: number = 0;
  j = 0;
  for (i = 0; boolRelOpts[i].name; i++) {
    j++;
  }
  for (i = 0; ternaryRelOpts[i].name; i++) {
    j++;
  }
  for (i = 0; intRelOpts[i].name; i++) {
    j++;
  }
  for (i = 0; realRelOpts[i].name; i++) {
    j++;
  }
  for (i = 0; enumRelOpts[i].name; i++) {
    j++;
  }
  for (i = 0; stringRelOpts[i].name; i++) {
    j++;
  }
  j += num_custom_options;
  if (relOpts) {
    pfree(relOpts);
  }
  relOpts = newArray(j + 1, null);
  j = 0;
  for (i = 0; boolRelOpts[i].name; i++) {
    relOpts[j] = boolRelOpts[i];
    relOpts[j].type = RELOPT_TYPE_BOOL;
    relOpts[j].namelen = strlen(relOpts[j].name) | 0;
    j++;
  }
  for (i = 0; ternaryRelOpts[i].name; i++) {
    relOpts[j] = ternaryRelOpts[i];
    relOpts[j].type = RELOPT_TYPE_TERNARY;
    relOpts[j].namelen = strlen(relOpts[j].name) | 0;
    j++;
  }
  for (i = 0; intRelOpts[i].name; i++) {
    relOpts[j] = intRelOpts[i];
    relOpts[j].type = RELOPT_TYPE_INT;
    relOpts[j].namelen = strlen(relOpts[j].name) | 0;
    j++;
  }
  for (i = 0; realRelOpts[i].name; i++) {
    relOpts[j] = realRelOpts[i];
    relOpts[j].type = RELOPT_TYPE_REAL;
    relOpts[j].namelen = strlen(relOpts[j].name) | 0;
    j++;
  }
  for (i = 0; enumRelOpts[i].name; i++) {
    relOpts[j] = enumRelOpts[i];
    relOpts[j].type = RELOPT_TYPE_ENUM;
    relOpts[j].namelen = strlen(relOpts[j].name) | 0;
    j++;
  }
  for (i = 0; stringRelOpts[i].name; i++) {
    relOpts[j] = stringRelOpts[i];
    relOpts[j].type = RELOPT_TYPE_STRING;
    relOpts[j].namelen = strlen(relOpts[j].name) | 0;
    j++;
  }
  for (i = 0; i < num_custom_options; i++) {
    relOpts[j] = custom_options[i];
    j++;
  }
  // add a list terminator
  relOpts[j] = null;
  // flag the work is complete
  need_initialization = false;
}

/**
 * add_reloption_kind
 *   Create a new relopt_kind value, to be used in custom reloptions by
 *   user-defined AMs.
 */
export function add_reloption_kind(): relopt_kind {
  // don't hand out the last bit so that the enum's behavior is portable
  if (last_assigned_kind >= RELOPT_KIND_MAX) {
    throw ereport(21, $c, 745, 'add_reloption_kind')(errcode(261), errmsg("user-defined relation parameter types limit exceeded"));
  }
  last_assigned_kind = (last_assigned_kind << 1) >>> 0;
  return last_assigned_kind;
}

/**
 * add_reloption
 *   Add an already-created custom reloption to the list, and recompute the
 *   main parser table.
 */
let add_reloption$max_custom_options: number = 0;

export function add_reloption(newoption: relopt_gen): void {
  if (num_custom_options >= add_reloption$max_custom_options) {
    let oldcxt: MemoryContextData = null;
    oldcxt = MemoryContextSwitchTo(TopMemoryContext);
    if (add_reloption$max_custom_options === 0) {
      add_reloption$max_custom_options = 8;
      custom_options = newArray(add_reloption$max_custom_options, null);
    } else {
      add_reloption$max_custom_options = add_reloption$max_custom_options * 2;
      custom_options = reallocArr(custom_options, "ptr", add_reloption$max_custom_options * 8);
    }
    MemoryContextSwitchTo(oldcxt);
  }
  custom_options[num_custom_options++] = newoption;
  need_initialization = true;
}

/**
 * init_local_reloptions
 *   Initialize local reloptions that will parsed into bytea structure of
 *     'relopt_struct_size'.
 */
export function init_local_reloptions(relopts: local_relopts, relopt_struct_size: number): void {
  relopts.options = null;
  relopts.validators = null;
  relopts.relopt_struct_size = relopt_struct_size;
}

/**
 * register_reloptions_validator
 *   Register custom validation callback that will be called at the end of
 *   build_local_reloptions().
 */
export function register_reloptions_validator(relopts: local_relopts, validator: relopts_validator): void {
  relopts.validators = lappend(relopts.validators, validator);
}

/**
 * add_local_reloption
 *   Add an already-created custom reloption to the local list.
 */
export function add_local_reloption(relopts: local_relopts, newoption: relopt_gen, offset: number): void {
  const opt: local_relopt = new local_relopt();
  opt.option = newoption;
  opt.offset = offset;
  relopts.options = lappend(relopts.options, opt);
}

/**
 * allocate_reloption
 *   Allocate a new reloption and initialize the type-agnostic fields
 *   (for types other than string)
 */
export function allocate_reloption(kinds: number, type: number, name: Ptr, desc: Ptr, lockmode: LOCKMODE): relopt_gen {
  let oldcxt: MemoryContextData = null;
  let size: number = 0;
  let newoption: relopt_gen = null;
  if (kinds !== RELOPT_KIND_LOCAL) {
    oldcxt = MemoryContextSwitchTo(TopMemoryContext);
  } else {
    oldcxt = null;
  }
  switch (type) {
    case RELOPT_TYPE_BOOL:
      size = sizeof(relopt_bool);
      break;
    case RELOPT_TYPE_TERNARY:
      size = sizeof(relopt_ternary);
      break;
    case RELOPT_TYPE_INT:
      size = sizeof(relopt_int);
      break;
    case RELOPT_TYPE_REAL:
      size = sizeof(relopt_real);
      break;
    case RELOPT_TYPE_ENUM:
      size = sizeof(relopt_enum);
      break;
    case RELOPT_TYPE_STRING:
      size = sizeof(relopt_string);
      break;
    default:
      throw elog(21, $c, 866, 'allocate_reloption')("unsupported reloption type %d", type);
      return null; // keep compiler quiet
  }
  newoption = allocSome(relopt_gen, size);
  newoption.name = pstrdup(name);
  if (desc) {
    newoption.desc = pstrdup(desc);
  } else {
    newoption.desc = null;
  }
  newoption.kinds = kinds;
  newoption.namelen = strlen(name) | 0;
  newoption.type = type >>> 0;
  newoption.lockmode = lockmode;
  if (oldcxt !== null) {
    MemoryContextSwitchTo(oldcxt);
  }
  return newoption;
}

/**
 * init_bool_reloption
 *   Allocate and initialize a new boolean reloption
 */
export function init_bool_reloption(kinds: number, name: Ptr, desc: Ptr, default_val: boolean, lockmode: LOCKMODE): relopt_bool {
  let newoption: relopt_bool = null;
  newoption = allocate_reloption(kinds, RELOPT_TYPE_BOOL, name, desc, lockmode) as any as relopt_bool;
  newoption.default_val = default_val;
  return newoption;
}

/**
 * add_bool_reloption
 *   Add a new boolean reloption
 */
export function add_bool_reloption(kinds: number, name: Ptr, desc: Ptr, default_val: boolean, lockmode: LOCKMODE): void {
  const newoption: relopt_bool = init_bool_reloption(kinds, name, desc, default_val, lockmode);
  add_reloption(newoption);
}

/**
 * add_local_bool_reloption
 *   Add a new boolean local reloption
 *
 * 'offset' is offset of bool-typed field.
 */
export function add_local_bool_reloption(relopts: local_relopts, name: Ptr, desc: Ptr, default_val: boolean, offset: number): void {
  const newoption: relopt_bool = init_bool_reloption(RELOPT_KIND_LOCAL, name, desc, default_val, 0);
  add_local_reloption(relopts, newoption, offset);
}

/**
 * init_ternary_reloption
 *   Allocate and initialize a new ternary reloption
 */
export function init_ternary_reloption(kinds: number, name: Ptr, desc: Ptr, lockmode: LOCKMODE): relopt_ternary {
  let newoption: relopt_ternary = null;
  newoption = allocate_reloption(kinds, RELOPT_TYPE_TERNARY, name, desc, lockmode) as any as relopt_ternary;
  return newoption;
}

/**
 * add_ternary_reloption
 *   Add a new ternary reloption
 */
export function add_ternary_reloption(kinds: number, name: Ptr, desc: Ptr, lockmode: LOCKMODE): void {
  let newoption: relopt_ternary = null;
  newoption = init_ternary_reloption(kinds, name, desc, lockmode);
  add_reloption(newoption);
}

/**
 * add_local_ternary_reloption
 *   Add a new ternary local reloption
 *
 * 'offset' is offset of ternary-typed field.
 */
export function add_local_ternary_reloption(relopts: local_relopts, name: Ptr, desc: Ptr, offset: number): void {
  let newoption: relopt_ternary = null;
  newoption = init_ternary_reloption(RELOPT_KIND_LOCAL, name, desc, 0);
  add_local_reloption(relopts, newoption, offset);
}

/**
 * init_real_reloption
 *   Allocate and initialize a new integer reloption
 */
export function init_int_reloption(kinds: number, name: Ptr, desc: Ptr, default_val: number, min_val: number, max_val: number, lockmode: LOCKMODE): relopt_int {
  let newoption: relopt_int = null;
  newoption = allocate_reloption(kinds, RELOPT_TYPE_INT, name, desc, lockmode) as any as relopt_int;
  newoption.default_val = default_val;
  newoption.min = min_val;
  newoption.max = max_val;
  return newoption;
}

/**
 * add_int_reloption
 *   Add a new integer reloption
 */
export function add_int_reloption(kinds: number, name: Ptr, desc: Ptr, default_val: number, min_val: number, max_val: number, lockmode: LOCKMODE): void {
  const newoption: relopt_int = init_int_reloption(kinds, name, desc, default_val, min_val, max_val, lockmode);
  add_reloption(newoption);
}

/**
 * add_local_int_reloption
 *   Add a new local integer reloption
 *
 * 'offset' is offset of int-typed field.
 */
export function add_local_int_reloption(relopts: local_relopts, name: Ptr, desc: Ptr, default_val: number, min_val: number, max_val: number, offset: number): void {
  const newoption: relopt_int = init_int_reloption(RELOPT_KIND_LOCAL, name, desc, default_val, min_val, max_val, 0);
  add_local_reloption(relopts, newoption, offset);
}

/**
 * init_real_reloption
 *   Allocate and initialize a new real reloption
 */
export function init_real_reloption(kinds: number, name: Ptr, desc: Ptr, default_val: number, min_val: number, max_val: number, lockmode: LOCKMODE): relopt_real {
  let newoption: relopt_real = null;
  newoption = allocate_reloption(kinds, RELOPT_TYPE_REAL, name, desc, lockmode) as any as relopt_real;
  newoption.default_val = default_val;
  newoption.min = min_val;
  newoption.max = max_val;
  return newoption;
}

/**
 * add_real_reloption
 *   Add a new float reloption
 */
export function add_real_reloption(kinds: number, name: Ptr, desc: Ptr, default_val: number, min_val: number, max_val: number, lockmode: LOCKMODE): void {
  const newoption: relopt_real = init_real_reloption(kinds, name, desc, default_val, min_val, max_val, lockmode);
  add_reloption(newoption);
}

/**
 * add_local_real_reloption
 *   Add a new local float reloption
 *
 * 'offset' is offset of double-typed field.
 */
export function add_local_real_reloption(relopts: local_relopts, name: Ptr, desc: Ptr, default_val: number, min_val: number, max_val: number, offset: number): void {
  const newoption: relopt_real = init_real_reloption(RELOPT_KIND_LOCAL, name, desc, default_val, min_val, max_val, 0);
  add_local_reloption(relopts, newoption, offset);
}

/**
 * init_enum_reloption
 *   Allocate and initialize a new enum reloption
 */
export function init_enum_reloption(kinds: number, name: Ptr, desc: Ptr, members: relopt_enum_elt_def, default_val: number, detailmsg: Ptr, lockmode: LOCKMODE): relopt_enum {
  let newoption: relopt_enum = null;
  newoption = allocate_reloption(kinds, RELOPT_TYPE_ENUM, name, desc, lockmode) as any as relopt_enum;
  newoption.members = members;
  newoption.default_val = default_val;
  newoption.detailmsg = detailmsg;
  return newoption;
}

/**
 * add_enum_reloption
 *   Add a new enum reloption
 *
 * The members array must have a terminating NULL entry.
 *
 * The detailmsg is shown when unsupported values are passed, and has this
 * form:   "Valid values are \"foo\", \"bar\", and \"bar\"."
 *
 * The members array and detailmsg are not copied -- caller must ensure that
 * they are valid throughout the life of the process.
 */
export function add_enum_reloption(kinds: number, name: Ptr, desc: Ptr, members: relopt_enum_elt_def, default_val: number, detailmsg: Ptr, lockmode: LOCKMODE): void {
  const newoption: relopt_enum = init_enum_reloption(kinds, name, desc, members, default_val, detailmsg, lockmode);
  add_reloption(newoption);
}

/**
 * add_local_enum_reloption
 *   Add a new local enum reloption
 *
 * 'offset' is offset of int-typed field.
 */
export function add_local_enum_reloption(relopts: local_relopts, name: Ptr, desc: Ptr, members: relopt_enum_elt_def, default_val: number, detailmsg: Ptr, offset: number): void {
  const newoption: relopt_enum = init_enum_reloption(RELOPT_KIND_LOCAL, name, desc, members, default_val, detailmsg, 0);
  add_local_reloption(relopts, newoption, offset);
}

/**
 * init_string_reloption
 *   Allocate and initialize a new string reloption
 */
export function init_string_reloption(kinds: number, name: Ptr, desc: Ptr, default_val: Ptr, validator: validate_string_relopt, filler: fill_string_relopt, lockmode: LOCKMODE): relopt_string {
  let newoption: relopt_string = null;
  // make sure the validator/default combination is sane
  if (validator) {
    validator(default_val);
  }
  newoption = allocate_reloption(kinds, RELOPT_TYPE_STRING, name, desc, lockmode) as any as relopt_string;
  newoption.validate_cb = validator;
  newoption.fill_cb = filler;
  if (default_val) {
    if (kinds === RELOPT_KIND_LOCAL) {
      newoption.default_val = strdup(default_val);
    } else {
      newoption.default_val = MemoryContextStrdup(TopMemoryContext, default_val);
    }
    newoption.default_len = strlen(default_val) | 0;
    newoption.default_isnull = false;
  } else {
    newoption.default_val = $("");
    newoption.default_len = 0;
    newoption.default_isnull = true;
  }
  return newoption;
}

/**
 * add_string_reloption
 *   Add a new string reloption
 *
 * "validator" is an optional function pointer that can be used to test the
 * validity of the values.  It must elog(ERROR) when the argument string is
 * not acceptable for the variable.  Note that the default value must pass
 * the validation.
 */
export function add_string_reloption(kinds: number, name: Ptr, desc: Ptr, default_val: Ptr, validator: validate_string_relopt, lockmode: LOCKMODE): void {
  const newoption: relopt_string = init_string_reloption(kinds, name, desc, default_val, validator, null, lockmode);
  add_reloption(newoption);
}

/**
 * add_local_string_reloption
 *   Add a new local string reloption
 *
 * 'offset' is offset of int-typed field that will store offset of string value
 * in the resulting bytea structure.
 */
export function add_local_string_reloption(relopts: local_relopts, name: Ptr, desc: Ptr, default_val: Ptr, validator: validate_string_relopt, filler: fill_string_relopt, offset: number): void {
  const newoption: relopt_string = init_string_reloption(RELOPT_KIND_LOCAL, name, desc, default_val, validator, filler, 0);
  add_local_reloption(relopts, newoption, offset);
}

/**
 * Transform a relation options list (list of DefElem) into the text array
 * format that is kept in pg_class.reloptions, including only those options
 * that are in the passed namespace.  The output values do not include the
 * namespace.
 *
 * This is used for three cases: CREATE TABLE/INDEX, ALTER TABLE SET, and
 * ALTER TABLE RESET.  In the ALTER cases, oldOptions is the existing
 * reloptions value (possibly NULL), and we replace or remove entries
 * as needed.
 *
 * If acceptOidsOff is true, then we allow oids = false, but throw error when
 * on. This is solely needed for backwards compatibility.
 *
 * Note that this is not responsible for determining whether the options
 * are valid, but it does check that namespaces for all the options given are
 * listed in validnsps.  The NULL namespace is always valid and need not be
 * explicitly listed.  Passing a NULL pointer means that only the NULL
 * namespace is valid.
 *
 * Both oldOptions and the result are text arrays (or NULL for "default"),
 * but we declare them as Datums to avoid including array.h in reloptions.h.
 */
export function transformRelOptions(oldOptions: Datum, defList: List, nameSpace: Ptr, validnsps: Arr<Ptr>, acceptOidsOff: boolean, isReset: boolean): Datum {
  let result: Datum = 0;
  let astate: ArrayBuildState = null;
  let cell: ListCell = null;
  // no change if empty list
  if (defList === null) {
    return oldOptions;
  }
  // We build new array using accumArrayResult
  astate = null;
  // Copy any oldOptions that aren't to be replaced
  if (DatumGetPointer(oldOptions) !== null) {
    const array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(oldOptions)));
    const oldoptions = [null] as Arr<Arr<Datum>>;
    const noldoptions = [0];
    let i: number = 0;
    deconstruct_array_builtin(array, TEXTOID, oldoptions, null, noldoptions);
    for (i = 0; i < noldoptions[0]; i++) {
      const text_str: Ptr = VARDATA(DatumGetPointer(oldoptions[0][i]));
      const text_len: number = VARSIZE(DatumGetPointer(oldoptions[0][i])) - VARHDRSZ | 0;
      // Search for a match in defList
      for (let cell__state = { l: defList, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
        const def: DefElem = cell.ptr_value;
        let kw_len: number = 0;
        // ignore if not in the same namespace
        if (nameSpace === null) {
          if (def.defnamespace !== null) {
            continue;
          }
        } else if (def.defnamespace === null) {
          continue;
        } else if (strcmp(def.defnamespace, nameSpace) !== 0) {
          continue;
        }
        kw_len = strlen(def.defname) | 0;
        if (text_len > kw_len && text_str.$m.i8[text_str.$o + kw_len] === 61 /* '=' */ && strncmp(text_str, def.defname, kw_len) === 0) {
          break;
        }
      }
      if (cell === null) {
        // No match, so keep old option
        astate = accumArrayResult(astate, oldoptions[0][i], false, TEXTOID, CurrentMemoryContext);
      }
    }
  }
  // If CREATE/SET, add new options to array; if RESET, just check that the
  // user didn't say RESET (option=val).  (Must do this because the grammar
  // doesn't enforce it.)
  for (let cell__state = { l: defList, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const def: DefElem = cell.ptr_value;
    if (isReset) {
      if (def.arg !== null) {
        throw ereport(21, $c, 1339, 'transformRelOptions')(errcode(16801924), errmsg("RESET must not include values for parameters"));
      }
    } else {
      let name: Ptr = null;
      let value: Ptr = null;
      let t: Ptr = null;
      let len: number = 0;
      // Error out if the namespace is not valid.  A NULL namespace is
      // always valid.
      if (def.defnamespace !== null) {
        let valid: boolean = false;
        let i: number = 0;
        if (validnsps) {
          for (i = 0; validnsps[i]; i++) {
            if (strcmp(def.defnamespace, validnsps[i]) === 0) {
              valid = true;
              break;
            }
          }
        }
        if (!valid) {
          throw ereport(21, $c, 1372, 'transformRelOptions')(errcode(50856066), errmsg("unrecognized parameter namespace \"%s\"", def.defnamespace));
        }
      }
      // ignore if not in the same namespace
      if (nameSpace === null) {
        if (def.defnamespace !== null) {
          continue;
        }
      } else if (def.defnamespace === null) {
        continue;
      } else if (strcmp(def.defnamespace, nameSpace) !== 0) {
        continue;
      }
      // Flatten the DefElem into a text string like "name=arg". If we
      // have just "name", assume "name=true" is meant.  Note: the
      // namespace is not output.
      name = def.defname;
      if (def.arg !== null) {
        value = defGetString(def);
      } else {
        value = $("true");
      }
      // Insist that name not contain "=", else "a=b=c" is ambiguous
      if (strchr(name, 61 /* '=' */) !== null) {
        throw ereport(21, $c, 1402, 'transformRelOptions')(errcode(50856066), errmsg("invalid option name \"%s\": must not contain \"=\"", name));
      }
      // This is not a great place for this test, but there's no other
      // convenient place to filter the option out. As WITH (oids =
      // false) will be removed someday, this seems like an acceptable
      // amount of ugly.
      if (acceptOidsOff && def.defnamespace === null && strcmp(name, $("oids")) === 0) {
        if (defGetBoolean(def)) {
          throw ereport(21, $c, 1417, 'transformRelOptions')(errcode(1088), errmsg("tables declared WITH OIDS are not supported"));
        }
        // skip over option, reloptions machinery doesn't know it
        continue;
      }
      len = VARHDRSZ + strlen(name) + 1 + strlen(value);
      // +1 leaves room for sprintf's trailing null
      t = palloc(len + 1);
      SET_VARSIZE(t, len);
      pg_sprintf(VARDATA(t), "%s=%s", name, value);
      astate = accumArrayResult(astate, t ?? 0, false, TEXTOID, CurrentMemoryContext);
    }
  }
  if (astate) {
    result = makeArrayResult(astate, CurrentMemoryContext);
  } else {
    result = 0;
  }
  return result;
}

/**
 * Convert the text-array format of reloptions into a List of DefElem.
 * This is the inverse of transformRelOptions().
 */
export function untransformRelOptions(options: Datum): List {
  let $tmp: Ptr;
  let result: List = null;
  let array: ArrayType = null;
  const optiondatums = [null] as Arr<Arr<Datum>>;
  const noptions = [0];
  let i: number = 0;
  // Nothing to do if no options
  if (DatumGetPointer(options) === null) {
    return result;
  }
  array = ArrayType.of(pg_detoast_datum(DatumGetPointer(options)));
  deconstruct_array_builtin(array, TEXTOID, optiondatums, null, noptions);
  for (i = 0; i < noptions[0]; i++) {
    let s: Ptr = null;
    let p$: Mem = null, p = 0;
    let val: Node = null;
    s = text_to_cstring(DatumGetPointer(optiondatums[0][i]));
    p$ = memOf($tmp = strchr(s, 61 /* '=' */)), p = offOf($tmp);
    if (p$ !== null) {
      p$.i8[p++] = 0 /* \x0 */;
      val = makeString(ptrTo(p$, p)) as any as Node;
    }
    result = lappend(result, makeDefElem(s, val, -1));
  }
  return result;
}

// Storage for per-attribute version in the backbranches.
//
// See the "Version storage in the catalog" section in
// src/backend/catalog/README.attver.md.

/**
 * Extract the attribute version from an attoptions datum.  Returns
 * InvalidXLogRecPtr if the datum is null or does not carry a version (e.g. a
 * pg_upgrade'd or older-minor-version row).
 */
export function attoptions_get_version(attoptions: Datum, isnull: boolean): XLogRecPtr {
  let $tmp: Ptr;
  let version: XLogRecPtr = InvalidXLogRecPtr;
  const optiondatums = [null] as Arr<Arr<Datum>>;
  const noptions = [0];
  if (isnull || DatumGetPointer(attoptions) === null) {
    return InvalidXLogRecPtr;
  }
  // Open code untransformRelOptions(), it seems unnecessary to do the full
  // transformation here, as that would introduce more memory allocations.
  // The code ends up being similarly long as not open-coding.
  deconstruct_array_builtin(ArrayType.of(pg_detoast_datum(DatumGetPointer(attoptions))), TEXTOID, optiondatums, null, noptions);
  for (let i: number = 0; i < noptions[0]; i++) {
    let optname: Ptr = null;
    let optval$: Mem = null, optval = 0;
    optname = text_to_cstring(DatumGetPointer(optiondatums[0][i]));
    optval$ = memOf($tmp = strchr(optname, 61 /* '=' */)), optval = offOf($tmp);
    if (optval$ !== null) {
      optval$.i8[optval++] = 0 /* \x0 */;
      if (strcmp(optname, $("pg_attver")) === 0) {
        const endptr = [null] as Arr<Ptr>;
        set_errno(0);
        version = Number(strtoull(ptrTo(optval$, optval), endptr, 10));
        // Don't accept -, any range errors, require whole string to
        // be consumed. This should never be reached, but we shouldn't
        // just ignore errors.
        if ((__ctype_b_loc()[0][optval$.i8[optval] & 0xff] & _ISdigit) === 0 || samePtr(endptr[0], ptrTo(optval$, optval)) || endptr[0].$i8(0) !== 0 || errno !== 0) {
          throw elog(21, $c, 1542, 'attoptions_get_version')("could not parse attribute version \"%s\"", ptrTo(optval$, optval));
        }
        pfree(optname);
        break;
      }
    }
    pfree(optname);
  }
  pfree(optiondatums[0]);
  return version;
}

/**
 * Return a new attoptions text[] datum with the attribute version set, or
 * removed if version is InvalidXLogRecPtr.  Other options already present in
 * attoptions (if not isnull) are kept; any previous version is replaced.
 */
export function attoptions_set_version(attoptions: Datum, isnull: boolean, version: XLogRecPtr): Datum {
  let def: DefElem = null;
  let defList: List = null;
  let str: String = null;
  const isReset: boolean = version === 0;
  // Using the full reloptions machinery here isn't the cheapest, but
  // compared to the cost of DDL it should not matter.
  if (isReset) {
    str = null;
  } else {
    str = makeString(psprintf("%llu", version));
  }
  def = makeDefElem($("pg_attver"), str as any as Node, -1);
  defList = list_make1_impl(T_List, list_make_ptr_cell(def));
  return transformRelOptions(isnull ? 0 : attoptions, defList, null, null, false, isReset);
}

/**
 * Extract and parse reloptions from a pg_class tuple.
 *
 * This is a low-level routine, expected to be used by relcache code and
 * callers that do not have a table's relcache entry (e.g. autovacuum).  For
 * other uses, consider grabbing the rd_options pointer from the relcache entry
 * instead.
 *
 * tupdesc is pg_class' tuple descriptor.  amoptions is a pointer to the index
 * AM's options parser function in the case of a tuple corresponding to an
 * index, or NULL otherwise.
 */
export function extractRelOptions(tuple: HeapTupleData, tupdesc: TupleDescData, amoptions: amoptions_function): Ptr {
  let options: Ptr = null;
  const isnull = [false];
  let datum: Datum = 0;
  let classForm: FormData_pg_class = null;
  datum = fastgetattr(tuple, Anum_pg_class_reloptions, tupdesc, isnull);
  if (isnull[0]) {
    return null;
  }
  classForm = FormData_pg_class.of(GETSTRUCT(tuple));
  // Parse into appropriate format; don't error out here
  switch (classForm.relkind) {
    case RELKIND_RELATION:
    case RELKIND_TOASTVALUE:
    case RELKIND_MATVIEW:
      options = heap_reloptions(classForm.relkind, datum, false);
      break;
    case RELKIND_PARTITIONED_TABLE:
      options = partitioned_table_reloptions(datum, false);
      break;
    case RELKIND_VIEW:
      options = view_reloptions(datum, false);
      break;
    case RELKIND_INDEX:
    case RELKIND_PARTITIONED_INDEX:
      options = index_reloptions(amoptions, datum, false);
      break;
    case RELKIND_FOREIGN_TABLE:
      options = null;
      break;
    default: // can't get here
      options = null; // keep compiler quiet
      break;
  }
  return options;
}

export function parseRelOptionsInternal(options: Datum, validate: boolean, reloptions: relopt_value, numoptions: number): void {
  const array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(options)));
  const optiondatums = [null] as Arr<Arr<Datum>>;
  const noptions = [0];
  let i: number = 0;
  deconstruct_array_builtin(array, TEXTOID, optiondatums, null, noptions);
  for (i = 0; i < noptions[0]; i++) {
    const text_str: Ptr = VARDATA(DatumGetPointer(optiondatums[0][i]));
    const text_len: number = VARSIZE(DatumGetPointer(optiondatums[0][i])) - VARHDRSZ | 0;
    let j: number = 0;
    // Search for a match in reloptions
    for (j = 0; j < numoptions; j++) {
      const kw_len: number = relopt_value.at(reloptions, j).gen.namelen;
      if (text_len > kw_len && text_str.$m.i8[text_str.$o + kw_len] === 61 /* '=' */ && strncmp(text_str, relopt_value.at(reloptions, j).gen.name, kw_len) === 0) {
        parse_one_reloption(relopt_value.at(reloptions, j), text_str, text_len, validate);
        break;
      }
    }
    if (j >= numoptions && validate) {
      let s: Ptr = null;
      let p: Ptr = null;
      s = text_to_cstring(DatumGetPointer(optiondatums[0][i]));
      p = strchr(s, 61 /* '=' */);
      if (p) {
        p.$m.i8[p.$o] = 0 /* \x0 */;
      }
      throw ereport(21, $c, 1685, 'parseRelOptionsInternal')(errcode(50856066), errmsg("unrecognized parameter \"%s\"", s));
    }
  }
  // It's worth avoiding memory leaks in this function
  pfree(optiondatums[0]);
  if (!samePtr(array, DatumGetPointer(options))) {
    pfree(array);
  }
}

/**
 * Interpret reloptions that are given in text-array format.
 *
 * options is a reloption text array as constructed by transformRelOptions.
 * kind specifies the family of options to be processed.
 *
 * The return value is a relopt_value * array on which the options actually
 * set in the options array are marked with isset=true.  The length of this
 * array is returned in *numrelopts.  Options not set are also present in the
 * array; this is so that the caller can easily locate the default values.
 *
 * If there are no options of the given kind, numrelopts is set to 0 and NULL
 * is returned (unless options are illegally supplied despite none being
 * defined, in which case an error occurs).
 *
 * Note: values of type int, bool and real are allocated as part of the
 * returned array.  Values of type string are allocated separately and must
 * be freed by the caller.
 */
export function parseRelOptions(options: Datum, validate: boolean, kind: relopt_kind, numrelopts: Arr<number>): relopt_value {
  let reloptions: relopt_value = null;
  let numoptions: number = 0;
  let i: number = 0;
  let j: number = 0;
  if (need_initialization) {
    initialize_reloptions();
  }
  // Build a list of expected options, based on kind
  for (i = 0; relOpts[i]; i++) {
    if ((relOpts[i].kinds & kind) >>> 0) {
      numoptions++;
    }
  }
  if (numoptions > 0) {
    reloptions = allocObjs(relopt_value, numoptions);
    for (i = 0, j = 0; relOpts[i]; i++) {
      if ((relOpts[i].kinds & kind) >>> 0) {
        relopt_value.at(reloptions, j).gen = relOpts[i];
        relopt_value.at(reloptions, j).isset = false;
        j++;
      }
    }
  }
  // Done if no options
  if (DatumGetPointer(options) !== null) {
    parseRelOptionsInternal(options, validate, reloptions, numoptions);
  }
  numrelopts[0] = numoptions;
  return reloptions;
}

/** Parse local unregistered options. */
export function parseLocalRelOptions(relopts: local_relopts, options: Datum, validate: boolean): relopt_value {
  const nopts: number = list_length(relopts.options);
  const values: relopt_value = allocObjs(relopt_value, nopts);
  let lc: ListCell = null;
  let i: number = 0;
  for (let lc__state = { l: relopts.options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const opt: local_relopt = lc.ptr_value;
    relopt_value.at(values, i).gen = opt.option;
    relopt_value.at(values, i).isset = false;
    i++;
  }
  if (options !== 0) {
    parseRelOptionsInternal(options, validate, values, nopts);
  }
  return values;
}

/**
 * Subroutine for parseRelOptions, to parse and validate a single option's
 * value
 */
export function parse_one_reloption(option: relopt_value, text_str: Ptr, text_len: number, validate: boolean): void {
  let value: Ptr = null;
  let value_len: number = 0;
  let parsed: boolean = false;
  let nofree: boolean = false;
  if (option.isset && validate) {
    throw ereport(21, $c, 1797, 'parse_one_reloption')(errcode(50856066), errmsg("parameter \"%s\" specified more than once", option.gen.name));
  }
  value_len = text_len - option.gen.namelen - 1;
  value = palloc(value_len + 1);
  memcpy(value, text_str.$add(option.gen.namelen + 1), value_len);
  value.$m.i8[value.$o + value_len] = 0 /* \x0 */;
  switch (option.gen.type) {
    case RELOPT_TYPE_BOOL:
      {
        parsed = parse_bool(value, option.bool_val$);
        if (validate && !parsed) {
          throw ereport(21, $c, 1813, 'parse_one_reloption')(errcode(50856066), errmsg("invalid value for boolean option \"%s\": %s", option.gen.name, value));
        }
      }
      break;
    case RELOPT_TYPE_TERNARY:
      {
        const b = [false];
        parsed = parse_bool(value, b);
        option.ternary_val = (b[0] ? PG_TERNARY_TRUE : PG_TERNARY_FALSE) >>> 0;
        if (validate && !parsed) {
          throw ereport(21, $c, 1827, 'parse_one_reloption')(errcode(50856066), errmsg("invalid value for boolean option \"%s\": %s", option.gen.name, value));
        }
      }
      break;
    case RELOPT_TYPE_INT:
      {
        const optint: relopt_int = option.gen as any as relopt_int;
        parsed = parse_int(value, option.int_val$, 0, null);
        if (validate && !parsed) {
          throw ereport(21, $c, 1839, 'parse_one_reloption')(errcode(50856066), errmsg("invalid value for integer option \"%s\": %s", option.gen.name, value));
        }
        if (validate && (option.int_val < optint.min || option.int_val > optint.max)) {
          throw ereport(21, $c, 1845, 'parse_one_reloption')(errcode(50856066), errmsg("value %s out of bounds for option \"%s\"", value, option.gen.name), errdetail("Valid values are between \"%d\" and \"%d\".", optint.min, optint.max));
        }
      }
      break;
    case RELOPT_TYPE_REAL:
      {
        const optreal: relopt_real = option.gen as any as relopt_real;
        parsed = parse_real(value, option.real_val$, 0, null);
        if (validate && !parsed) {
          throw ereport(21, $c, 1859, 'parse_one_reloption')(errcode(50856066), errmsg("invalid value for floating point option \"%s\": %s", option.gen.name, value));
        }
        if (validate && (option.real_val < optreal.min || option.real_val > optreal.max)) {
          throw ereport(21, $c, 1865, 'parse_one_reloption')(errcode(50856066), errmsg("value %s out of bounds for option \"%s\"", value, option.gen.name), errdetail("Valid values are between \"%f\" and \"%f\".", optreal.min, optreal.max));
        }
      }
      break;
    case RELOPT_TYPE_ENUM:
      {
        const optenum: relopt_enum = option.gen as any as relopt_enum;
        let elt: relopt_enum_elt_def = null;
        parsed = false;
        for (elt = optenum.members; elt.string_val; elt = relopt_enum_elt_def.at(elt, 1)) {
          if (pg_strcasecmp(value, elt.string_val) === 0) {
            option.enum_val = elt.symbol_val;
            parsed = true;
            break;
          }
        }
        if (validate && !parsed) {
          throw ereport(21, $c, 1889, 'parse_one_reloption')(errcode(50856066), errmsg("invalid value for enum option \"%s\": %s", option.gen.name, value), optenum.detailmsg ? errdetail_internal("%s", optenum.detailmsg) : 0);
        }
        // If value is not among the allowed string values, but we are
        // not asked to validate, just use the default numeric value.
        if (!parsed) {
          option.enum_val = optenum.default_val;
        }
      }
      break;
    case RELOPT_TYPE_STRING:
      {
        const optstring: relopt_string = option.gen as any as relopt_string;
        option.string_val = value;
        nofree = true;
        if (validate && optstring.validate_cb !== null) {
          optstring.validate_cb(value);
        }
        parsed = true;
      }
      break;
    default:
      throw elog(21, $c, 1916, 'parse_one_reloption')("unsupported reloption type %d", option.gen.type);
      parsed = true; // quiet compiler
      break;
  }
  if (parsed) {
    option.isset = true;
  }
  if (!nofree) {
    pfree(value);
  }
}

/**
 * Given the result from parseRelOptions, allocate a struct that's of the
 * specified base size plus any extra space that's needed for string variables.
 *
 * "base" should be sizeof(struct) of the reloptions struct (StdRdOptions or
 * equivalent).
 */
export function allocateReloptStruct(base: number, options: relopt_value, numoptions: number): any {
  let size: number = base;
  let i: number = 0;
  for (i = 0; i < numoptions; i++) {
    const optval: relopt_value = relopt_value.at(options, i);
    if (optval.gen.type === RELOPT_TYPE_STRING) {
      const optstr: relopt_string = optval.gen as any as relopt_string;
      if (optstr.fill_cb) {
        const val: Ptr = optval.isset ? optval.string_val : optstr.default_isnull ? null : optstr.default_val;
        size += optstr.fill_cb(val, null);
      } else {
        size += (optval.isset ? strlen(optval.string_val) : (optval.gen as any as relopt_string).default_len) + 1;
      }
    }
  }
  return palloc0(size);
}

/**
 * Given the result of parseRelOptions and a parsing table, fill in the
 * struct (previously allocated with allocateReloptStruct) with the parsed
 * values.
 *
 * rdopts is the pointer to the allocated struct to be filled.
 * basesize is the sizeof(struct) that was passed to allocateReloptStruct.
 * options, of length numoptions, is parseRelOptions' output.
 * elems, of length numelems, is the table describing the allowed options.
 * When validate is true, it is expected that all options appear in elems.
 */
export function fillRelOptions(rdopts: any, basesize: number, options: relopt_value, numoptions: number, validate: boolean, elems: relopt_parse_elt, numelems: number): void {
  let i: number = 0;
  let offset: number = basesize | 0;
  for (i = 0; i < numoptions; i++) {
    let j: number = 0;
    let found: boolean = false;
    for (j = 0; j < numelems; j++) {
      if (strcmp(relopt_value.at(options, i).gen.name, relopt_parse_elt.at(elems, j).optname) === 0) {
        let optstring: relopt_string = null;
        const itempos: Ptr = toBytes(rdopts).$add(relopt_parse_elt.at(elems, j).offset);
        let string_val: Ptr = null;
        switch (relopt_value.at(options, i).gen.type) {
          case RELOPT_TYPE_BOOL:
            arrAt(itempos, "bool")[0] = relopt_value.at(options, i).isset ? relopt_value.at(options, i).bool_val : (relopt_value.at(options, i).gen as any as relopt_bool).default_val;
            break;
          case RELOPT_TYPE_TERNARY:
            arrAt(itempos, "e32")[0] = (relopt_value.at(options, i).isset ? relopt_value.at(options, i).ternary_val | 0 : PG_TERNARY_UNSET) >>> 0;
            break;
          case RELOPT_TYPE_INT:
            arrAt(itempos, "i32")[0] = relopt_value.at(options, i).isset ? relopt_value.at(options, i).int_val : (relopt_value.at(options, i).gen as any as relopt_int).default_val;
            break;
          case RELOPT_TYPE_REAL:
            arrAt(itempos, "f64")[0] = relopt_value.at(options, i).isset ? relopt_value.at(options, i).real_val : (relopt_value.at(options, i).gen as any as relopt_real).default_val;
            break;
          case RELOPT_TYPE_ENUM:
            arrAt(itempos, "i32")[0] = relopt_value.at(options, i).isset ? relopt_value.at(options, i).enum_val : (relopt_value.at(options, i).gen as any as relopt_enum).default_val;
            break;
          case RELOPT_TYPE_STRING:
            optstring = relopt_value.at(options, i).gen as any as relopt_string;
            if (relopt_value.at(options, i).isset) {
              string_val = relopt_value.at(options, i).string_val;
            } else if (!optstring.default_isnull) {
              string_val = optstring.default_val;
            } else {
              string_val = null;
            }
            if (optstring.fill_cb) {
              const size: number = optstring.fill_cb(string_val, toBytes(rdopts).$add(offset));
              if (size) {
                arrAt(itempos, "i32")[0] = offset;
                offset = offset + size | 0;
              } else {
                arrAt(itempos, "i32")[0] = 0;
              }
            } else if (string_val === null) {
              arrAt(itempos, "i32")[0] = 0;
            } else {
              strcpy(toBytes(rdopts).$add(offset), string_val);
              arrAt(itempos, "i32")[0] = offset;
              offset = offset + (strlen(string_val) + 1) | 0;
            }
            break;
          default:
            throw elog(21, $c, 2055, 'fillRelOptions')("unsupported reloption type %d", relopt_value.at(options, i).gen.type);
            break;
        }
        found = true;
        break;
      }
    }
    if (validate && !found) {
      throw elog(21, $c, 2064, 'fillRelOptions')("reloption \"%s\" not found in parse table", relopt_value.at(options, i).gen.name);
    }
  }
  SET_VARSIZE(rdopts, offset);
}

/** Option parser for anything that uses StdRdOptions. */
let default_reloptions$tab: relopt_parse_elt[] = structArray(relopt_parse_elt, 26, [{ optname: $("fillfactor"), opttype: RELOPT_TYPE_INT, offset: 4 /* fillfactor */ }, { optname: $("autovacuum_enabled"), opttype: RELOPT_TYPE_BOOL, offset: 16 }, { optname: $("autovacuum_parallel_workers"), opttype: RELOPT_TYPE_INT, offset: 20 }, { optname: $("autovacuum_vacuum_threshold"), opttype: RELOPT_TYPE_INT, offset: 24 }, { optname: $("autovacuum_vacuum_max_threshold"), opttype: RELOPT_TYPE_INT, offset: 28 }, { optname: $("autovacuum_vacuum_insert_threshold"), opttype: RELOPT_TYPE_INT, offset: 32 }, { optname: $("autovacuum_analyze_threshold"), opttype: RELOPT_TYPE_INT, offset: 36 }, { optname: $("autovacuum_vacuum_cost_limit"), opttype: RELOPT_TYPE_INT, offset: 40 }, { optname: $("autovacuum_freeze_min_age"), opttype: RELOPT_TYPE_INT, offset: 44 }, { optname: $("autovacuum_freeze_max_age"), opttype: RELOPT_TYPE_INT, offset: 48 }, { optname: $("autovacuum_freeze_table_age"), opttype: RELOPT_TYPE_INT, offset: 52 }, { optname: $("autovacuum_multixact_freeze_min_age"), opttype: RELOPT_TYPE_INT, offset: 56 }, { optname: $("autovacuum_multixact_freeze_max_age"), opttype: RELOPT_TYPE_INT, offset: 60 }, { optname: $("autovacuum_multixact_freeze_table_age"), opttype: RELOPT_TYPE_INT, offset: 64 }, { optname: $("log_autovacuum_min_duration"), opttype: RELOPT_TYPE_INT, offset: 68 }, { optname: $("log_autoanalyze_min_duration"), opttype: RELOPT_TYPE_INT, offset: 72 }, { optname: $("toast_tuple_target"), opttype: RELOPT_TYPE_INT, offset: 8 /* toast_tuple_target */ }, { optname: $("autovacuum_vacuum_cost_delay"), opttype: RELOPT_TYPE_REAL, offset: 80 }, { optname: $("autovacuum_vacuum_scale_factor"), opttype: RELOPT_TYPE_REAL, offset: 88 }, { optname: $("autovacuum_vacuum_insert_scale_factor"), opttype: RELOPT_TYPE_REAL, offset: 96 }, { optname: $("autovacuum_analyze_scale_factor"), opttype: RELOPT_TYPE_REAL, offset: 104 }, { optname: $("user_catalog_table"), opttype: RELOPT_TYPE_BOOL, offset: 112 /* user_catalog_table */ }, { optname: $("parallel_workers"), opttype: RELOPT_TYPE_INT, offset: 116 /* parallel_workers */ }, { optname: $("vacuum_index_cleanup"), opttype: RELOPT_TYPE_ENUM, offset: 120 /* vacuum_index_cleanup */ }, { optname: $("vacuum_truncate"), opttype: RELOPT_TYPE_TERNARY, offset: 124 /* vacuum_truncate */ }, { optname: $("vacuum_max_eager_freeze_failure_rate"), opttype: RELOPT_TYPE_REAL, offset: 128 /* vacuum_max_eager_freeze_failure_rate */ }]);

export function default_reloptions(reloptions: Datum, validate: boolean, kind: relopt_kind): Ptr {
  return build_reloptions(reloptions, validate, kind, StdRdOptions.$size, firstOf(default_reloptions$tab), 26);
}

/**
 * build_reloptions
 *
 * Parses "reloptions" provided by the caller, returning them in a
 * structure containing the parsed options.  The parsing is done with
 * the help of a parsing table describing the allowed options, defined
 * by "relopt_elems" of length "num_relopt_elems".
 *
 * "validate" must be true if reloptions value is freshly built by
 * transformRelOptions(), as opposed to being read from the catalog, in which
 * case the values contained in it must already be valid.
 *
 * NULL is returned if the passed-in options did not match any of the options
 * in the parsing table, unless validate is true in which case an error would
 * be reported.
 */
export function build_reloptions(reloptions: Datum, validate: boolean, kind: relopt_kind, relopt_struct_size: number, relopt_elems: relopt_parse_elt, num_relopt_elems: number): any {
  const numoptions = [0];
  let options: relopt_value = null;
  let rdopts: any = null;
  // parse options specific to given relation option kind
  options = parseRelOptions(reloptions, validate, kind, numoptions);
  // if none set, we're done
  if (numoptions[0] === 0) {
    return null;
  }
  // allocate and fill the structure
  rdopts = allocateReloptStruct(relopt_struct_size, options, numoptions[0]);
  fillRelOptions(rdopts, relopt_struct_size, options, numoptions[0], validate, relopt_elems, num_relopt_elems);
  pfree(options);
  return rdopts;
}

/**
 * Parse local options, allocate a bytea struct that's of the specified
 * 'base_size' plus any extra space that's needed for string variables,
 * fill its option's fields located at the given offsets and return it.
 */
export function build_local_reloptions(relopts: local_relopts, options: Datum, validate: boolean): any {
  const noptions: number = list_length(relopts.options);
  const elems: relopt_parse_elt = allocObjs(relopt_parse_elt, noptions);
  let vals: relopt_value = null;
  let opts: any = null;
  let i: number = 0;
  let lc: ListCell = null;
  for (let lc__state = { l: relopts.options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const opt: local_relopt = lc.ptr_value;
    relopt_parse_elt.at(elems, i).optname = opt.option.name;
    relopt_parse_elt.at(elems, i).opttype = opt.option.type;
    relopt_parse_elt.at(elems, i).offset = opt.offset;
    i++;
  }
  vals = parseLocalRelOptions(relopts, options, validate);
  opts = allocateReloptStruct(relopts.relopt_struct_size, vals, noptions);
  fillRelOptions(opts, relopts.relopt_struct_size, vals, noptions, validate, elems, noptions);
  if (validate) {
    for (let lc__state = { l: relopts.validators, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      lc.ptr_value(opts, vals, noptions);
    }
  }
  if (elems) {
    pfree(elems);
  }
  return opts;
}

/** Option parser for partitioned tables */
export function partitioned_table_reloptions(reloptions: Datum, validate: boolean): Ptr {
  if (validate && !!reloptions) {
    throw ereport(21, $c, 2232, 'partitioned_table_reloptions')(errcode(151027844), errmsg("cannot specify storage parameters for a partitioned table"), errhint("Specify storage parameters for its leaf partitions instead."));
  }
  return null;
}

/** Option parser for views */
let view_reloptions$tab: relopt_parse_elt[] = structArray(relopt_parse_elt, 3, [{ optname: $("security_barrier"), opttype: RELOPT_TYPE_BOOL, offset: 4 /* security_barrier */ }, { optname: $("security_invoker"), opttype: RELOPT_TYPE_BOOL, offset: 5 /* security_invoker */ }, { optname: $("check_option"), opttype: RELOPT_TYPE_ENUM, offset: 8 /* check_option */ }]);

export function view_reloptions(reloptions: Datum, validate: boolean): Ptr {
  return build_reloptions(reloptions, validate, RELOPT_KIND_VIEW, ViewOptions.$size, firstOf(view_reloptions$tab), 3);
}

/** Parse options for heaps, views and toast tables. */
export function heap_reloptions(relkind: number, reloptions: Datum, validate: boolean): Ptr {
  let rdopts: StdRdOptions = null;
  switch (relkind) {
    case RELKIND_TOASTVALUE:
      rdopts = StdRdOptions.of(default_reloptions(reloptions, validate, RELOPT_KIND_TOAST));
      if (rdopts !== null) {
        // adjust default-only parameters for TOAST relations
        rdopts.fillfactor = 100;
        rdopts.$m.setI32(rdopts.$o + 36 /* autovacuum.analyze_threshold */, -1);
        rdopts.$m.setF64(rdopts.$o + 104 /* autovacuum.analyze_scale_factor */, -1);
      }
      return rdopts;
    case RELKIND_RELATION:
    case RELKIND_MATVIEW:
      return default_reloptions(reloptions, validate, RELOPT_KIND_HEAP);
    default:
      // other relkinds are not supported
      return null;
  }
}

/**
 * Parse options for indexes.
 *
 * amoptions  index AM's option parser function
 * reloptions  options as text[] datum
 * validate  error flag
 */
export function index_reloptions(amoptions: amoptions_function, reloptions: Datum, validate: boolean): Ptr {
  // Assume function is strict
  if (DatumGetPointer(reloptions) === null) {
    return null;
  }
  return amoptions(reloptions, validate);
}

/** Option parser for attribute reloptions */
let attribute_reloptions$tab: relopt_parse_elt[] = structArray(relopt_parse_elt, 2, [{ optname: $("n_distinct"), opttype: RELOPT_TYPE_REAL, offset: 8 /* n_distinct */ }, { optname: $("n_distinct_inherited"), opttype: RELOPT_TYPE_REAL, offset: 16 /* n_distinct_inherited */ }]);

export function attribute_reloptions(reloptions: Datum, validate: boolean): Ptr {
  // The reserved attribute version key is stored inside attoptions in the
  // back branches, but it is not a user-visible / settable option.  Strip
  // it before parsing so it is neither validated nor rejected as an
  // unrecognized option.
  if (DatumGetPointer(reloptions) !== null) {
    reloptions = attoptions_set_version(reloptions, false, InvalidXLogRecPtr);
  }
  return build_reloptions(reloptions, validate, RELOPT_KIND_ATTRIBUTE, AttributeOpts.$size, firstOf(attribute_reloptions$tab), 2);
}

/** Option parser for tablespace reloptions */
let tablespace_reloptions$tab: relopt_parse_elt[] = structArray(relopt_parse_elt, 4, [{ optname: $("random_page_cost"), opttype: RELOPT_TYPE_REAL, offset: 8 /* random_page_cost */ }, { optname: $("seq_page_cost"), opttype: RELOPT_TYPE_REAL, offset: 16 /* seq_page_cost */ }, { optname: $("effective_io_concurrency"), opttype: RELOPT_TYPE_INT, offset: 24 /* effective_io_concurrency */ }, { optname: $("maintenance_io_concurrency"), opttype: RELOPT_TYPE_INT, offset: 28 /* maintenance_io_concurrency */ }]);

export function tablespace_reloptions(reloptions: Datum, validate: boolean): Ptr {
  return build_reloptions(reloptions, validate, RELOPT_KIND_TABLESPACE, TableSpaceOpts.$size, firstOf(tablespace_reloptions$tab), 4);
}

/**
 * Determine the required LOCKMODE from an option list.
 *
 * Called from AlterTableGetLockLevel(), see that function
 * for a longer explanation of how this works.
 */
export function AlterTableGetRelOptionsLockLevel(defList: List): LOCKMODE {
  let lockmode: LOCKMODE = NoLock;
  let cell: ListCell = null;
  if (defList === null) {
    return AccessExclusiveLock;
  }
  if (need_initialization) {
    initialize_reloptions();
  }
  for (let cell__state = { l: defList, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const def: DefElem = cell.ptr_value;
    let i: number = 0;
    for (i = 0; relOpts[i]; i++) {
      if (strncmp(relOpts[i].name, def.defname, relOpts[i].namelen + 1) === 0) {
        if (lockmode < relOpts[i].lockmode) {
          lockmode = relOpts[i].lockmode;
        }
      }
    }
  }
  return lockmode;
}
