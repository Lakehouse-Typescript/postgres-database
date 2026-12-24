// bootstrap.c
//   routines to support running postgres in 'bootstrap' mode
// bootstrap mode is used to create the initial template database
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/bootstrap/bootstrap.c
import { heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { CreateTupleDesc } from '../access/common/tupdesc.ts';
import { heap_getnext, simple_heap_insert } from '../access/heap/heapam.ts';
import { index_close, index_open } from '../access/index/indexam.ts';
import { table_close, table_open, table_openrv } from '../access/table/table.ts';
import { table_beginscan_catalog } from '../access/table/tableam.ts';
import { CommitTransactionCommand, StartTransactionCommand } from '../access/transam/xact.ts';
import { BootStrapXLOG } from '../access/transam/xlog.ts';
import { boot_yyparse } from './bootparse.ts';
import { boot_yylex_init } from './bootscanner.ts';
import { index_build } from '../catalog/index.ts';
import { parse_dispatch_option } from '../main/main.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, list_free_deep } from '../nodes/list.ts';
import { makeConst, makeRangeVar } from '../nodes/makefuncs.ts';
import { nodeToString } from '../nodes/outfuncs.ts';
import { InitPostmasterChildSlots } from '../postmaster/pmchild.ts';
import { set_max_safe_fds } from '../storage/file/fd.ts';
import { proc_exit } from '../storage/ipc/ipc.ts';
import { CreateSharedMemoryAndSemaphores, RegisterBuiltinShmemCallbacks } from '../storage/ipc/ipci.ts';
import { ShmemCallRequestCallbacks } from '../storage/ipc/shmem.ts';
import { InitProcess } from '../storage/lmgr/proc.ts';
import { deconstruct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { RelationMapFinishBootstrap } from '../utils/cache/relmapper.ts';
import { errcode, errmsg, errmsg_internal, write_stderr } from '../utils/error/elog.ts';
import { OidFunctionCall3Coll, OidInputFunctionCall, OidOutputFunctionCall, pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { OutputFileName } from '../utils/init/globals.ts';
import { ChangeToDataDir, CreateDataDirLockFile, InitStandaloneProcess, checkDataDir, set_IgnoreSystemIndexes, set_Mode } from '../utils/init/miscinit.ts';
import { BaseInit, InitPostgres, InitializeFastPathLocks, InitializeMaxBackends } from '../utils/init/postinit.ts';
import { InitializeGUCOptions, ParseLongOption, SelectConfigFiles, SetConfigOption } from '../utils/misc/guc.ts';
import { TopMemoryContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { psprintf } from '../../common/psprintf.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { table_endscan } from '../../include/access/tableam.inline.ts';
import { InvalidCompressionMethod } from '../../include/access/toast_compression.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { BOOTCOL_NULL_FORCE_NOT_NULL, BOOTCOL_NULL_FORCE_NULL, MAXATTR } from '../../include/bootstrap/bootstrap.ts';
import { oidvector } from '../../include/c.ts';
import { ATTRIBUTE_FIXED_PART_SIZE, FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import { BOOTSTRAP_SUPERUSERID, ROLE_PG_CHECKPOINT, ROLE_PG_CREATE_SUBSCRIPTION, ROLE_PG_DATABASE_OWNER, ROLE_PG_EXECUTE_SERVER_PROGRAM, ROLE_PG_MAINTAIN, ROLE_PG_MONITOR, ROLE_PG_READ_ALL_DATA, ROLE_PG_READ_ALL_SETTINGS, ROLE_PG_READ_ALL_STATS, ROLE_PG_READ_SERVER_FILES, ROLE_PG_SIGNAL_AUTOVACUUM_WORKER, ROLE_PG_SIGNAL_BACKEND, ROLE_PG_STAT_SCAN_TABLES, ROLE_PG_USE_RESERVED_CONNECTIONS, ROLE_PG_WRITE_ALL_DATA, ROLE_PG_WRITE_SERVER_FILES } from '../../include/catalog/pg_authid_d.ts';
import { C_COLLATION_OID, DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { Anum_pg_proc_proargdefaults, Anum_pg_proc_proargtypes, Anum_pg_proc_pronargdefaults, Anum_pg_proc_pronargs, ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { ACLITEMARRAYOID, ACLITEMOID, BOOLOID, BYTEAOID, CHARARRAYOID, CHAROID, CSTRINGOID, FLOAT4OID, FLOAT8OID, INT2OID, INT2VECTOROID, INT4ARRAYOID, INT4OID, INT8OID, JSONBOID, NAMEOID, OIDARRAYOID, OIDOID, OIDVECTOROID, PG_NODE_TREEOID, REGPROCOID, TEXTARRAYOID, TEXTOID, TYPALIGN_CHAR, TYPALIGN_DOUBLE, TYPALIGN_INT, TYPALIGN_SHORT, TYPSTORAGE_EXTENDED, TYPSTORAGE_PLAIN, TypeRelationId } from '../../include/catalog/pg_type_d.ts';
import { BootstrapProcessing, NormalProcessing } from '../../include/miscadmin.ts';
import { IndexInfo } from '../../include/nodes/execnodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { MAXPGPATH, NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { pg_getopt_ctx } from '../../include/port/pg_getopt_ctx.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { DISPATCH_POSTMASTER } from '../../include/postmaster/postmaster.ts';
import { PG_DATA_CHECKSUM_OFF, PG_DATA_CHECKSUM_VERSION } from '../../include/storage/checksum.ts';
import { NoLock } from '../../include/storage/lockdefs.ts';
import { SIGHUP, SIGINT, SIGQUIT, SIGTERM } from '../../include/system.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { F_ACLITEMIN, F_ACLITEMOUT, F_ARRAY_IN, F_ARRAY_OUT, F_BOOLIN, F_BOOLOUT, F_BYTEAIN, F_BYTEAOUT, F_CHARIN, F_CHAROUT, F_CSTRING_IN, F_CSTRING_OUT, F_FLOAT4IN, F_FLOAT4OUT, F_FLOAT8IN, F_FLOAT8OUT, F_INT2IN, F_INT2OUT, F_INT2VECTORIN, F_INT2VECTOROUT, F_INT4IN, F_INT4OUT, F_INT8IN, F_INT8OUT, F_JSONB_IN, F_JSONB_OUT, F_NAMEIN, F_NAMEOUT, F_OIDIN, F_OIDOUT, F_OIDVECTORIN, F_OIDVECTOROUT, F_PG_NODE_TREE_IN, F_PG_NODE_TREE_OUT, F_REGPROCIN, F_REGPROCOUT, F_TEXTIN, F_TEXTOUT } from '../../include/utils/fmgroids.ts';
import { PGC_INTERNAL, PGC_POSTMASTER, PGC_S_ARGV, PGC_S_DYNAMIC_DEFAULT } from '../../include/utils/guc.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { pg_getopt_next, pg_getopt_start } from '../../port/pg_getopt_ctx.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, byteBox, charArray, elemAt, memcpy, memmove, memset, newArray, newBytes, setArr, structArray, subArr, toInt16, zeroArr } from '../../runtime/c.ts';
import { CStringGetDatum, DatumGetCString, DatumGetInt16, DatumGetPointer, Int16GetDatum, Int32GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp, strlcpy, strlen, strncmp } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { abort, pqsignal_be } from '../../runtime/process.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TableScanDescData } from '../../include/access/relscan.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Const } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/**
 * Basic information associated with each type.  This is used before
 * pg_type is filled, so it has to cover the datatypes used as column types
 * in the core "bootstrapped" catalogs.
 *
 *   XXX several of these input/output functions do catalog scans
 *     (e.g., F_REGPROCIN scans pg_proc).  this obviously creates some
 *     order dependencies in the catalog creation process.
 */
export class typinfo extends Struct {
  name: Ptr = newBytes(64);
  oid: Oid = 0;
  elem: Oid = 0;
  len: number = 0;
  byval: boolean = false;
  align: number = 0;
  storage: number = 0;
  collation: Oid = 0;
  inproc: Oid = 0;
  outproc: Oid = 0;
  $copy(s: any): void { setArr(this.name, s.name, 64); this.oid = s.oid; this.elem = s.elem; this.len = s.len; this.byval = s.byval; this.align = s.align; this.storage = s.storage; this.collation = s.collation; this.inproc = s.inproc; this.outproc = s.outproc; }
  $clear(): void { zeroArr(this.name, "mem", 64, null); this.oid = 0; this.elem = 0; this.len = 0; this.byval = false; this.align = 0; this.storage = 0; this.collation = 0; this.inproc = 0; this.outproc = 0; }
  static at(p: typinfo, i: number): typinfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 92;
  static $layout: Layout = [["name", 0, "mem[]", 64], ["oid", 64, "u32", 0], ["elem", 68, "u32", 0], ["len", 72, "i16", 0], ["byval", 74, "bool", 0], ["align", 75, "i8", 0], ["storage", 76, "i8", 0], ["collation", 80, "u32", 0], ["inproc", 84, "u32", 0], ["outproc", 88, "u32", 0]];
}

export class typmap extends Struct {
  am_oid: Oid = 0;
  am_typ: FormData_pg_type = FormData_pg_type.alloc();
  $copy(s: any): void { this.am_oid = s.am_oid; this.am_typ.$set(s.am_typ); }
  $clear(): void { this.am_oid = 0; memset(this.am_typ, 0, FormData_pg_type.$size); }
  static at(p: typmap, i: number): typmap { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 152;
  static $layout: Layout = [["am_oid", 0, "u32", 0], ["am_typ", 4, "mem", 0, () => FormData_pg_type]];
}

/**
 * Basic information about built-in roles.
 *
 * Presently, this need only list roles that are mentioned in aclitem arrays
 * in the catalog .dat files.  We might as well list everything that is in
 * pg_authid.dat, since there aren't that many.  Like pg_authid.dat, we
 * represent the bootstrap superuser's name as "POSTGRES", even though it
 * (probably) won't be that in the finished installation; this means aclitem
 * entries in .dat files must spell it like that.
 */
export class rolinfo extends Struct {
  rolname: Ptr = null;
  oid: Oid = 0;
  $copy(s: any): void { this.rolname = s.rolname; this.oid = s.oid; }
  $clear(): void { this.rolname = null; this.oid = 0; }
  static at(p: rolinfo, i: number): rolinfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["rolname", 0, "ptr", 0], ["oid", 8, "u32", 0]];
}

export class IndexList extends Struct {
  il_heap: Oid = 0;
  il_ind: Oid = 0;
  il_info: IndexInfo = null;
  il_next: IndexList = null;
  $copy(s: any): void { this.il_heap = s.il_heap; this.il_ind = s.il_ind; this.il_info = s.il_info; this.il_next = s.il_next; }
  $clear(): void { this.il_heap = 0; this.il_ind = 0; this.il_info = null; this.il_next = null; }
  static at(p: IndexList, i: number): IndexList { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["il_heap", 0, "u32", 0], ["il_ind", 4, "u32", 0], ["il_info", 8, "ptr", 0], ["il_next", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'bootstrap.c';

// global variables
export let boot_reldesc: RelationData = null; // current relation descriptor
export function set_boot_reldesc(v: RelationData): RelationData { return (boot_reldesc = v); }

export const attrtypes: Arr<FormData_pg_attribute> = newArray(40, null); // points to attribute info

export let numattr: number = 0; // number of attributes for cur. rel
export function set_numattr(v: number): number { return (numattr = v); }

// Basic information associated with each type.  This is used before
// pg_type is filled, so it has to cover the datatypes used as column types
// in the core "bootstrapped" catalogs.
//
//   XXX several of these input/output functions do catalog scans
//     (e.g., F_REGPROCIN scans pg_proc).  this obviously creates some
//     order dependencies in the catalog creation process.
export const TypInfo: typinfo[] = structArray(typinfo, 23, [{ name: charArray("bool", 64), oid: BOOLOID, elem: 0, len: 1, byval: true, align: TYPALIGN_CHAR, storage: TYPSTORAGE_PLAIN, collation: InvalidOid, inproc: F_BOOLIN, outproc: F_BOOLOUT }, { name: charArray("bytea", 64), oid: BYTEAOID, elem: 0, len: -1, byval: false, align: TYPALIGN_INT, storage: TYPSTORAGE_EXTENDED, collation: InvalidOid, inproc: F_BYTEAIN, outproc: F_BYTEAOUT }, { name: charArray("char", 64), oid: CHAROID, elem: 0, len: 1, byval: true, align: TYPALIGN_CHAR, storage: TYPSTORAGE_PLAIN, collation: InvalidOid, inproc: F_CHARIN, outproc: F_CHAROUT }, { name: charArray("cstring", 64), oid: CSTRINGOID, elem: 0, len: -2, byval: false, align: TYPALIGN_CHAR, storage: TYPSTORAGE_PLAIN, collation: InvalidOid, inproc: F_CSTRING_IN, outproc: F_CSTRING_OUT }, { name: charArray("int2", 64), oid: INT2OID, elem: 0, len: 2, byval: true, align: TYPALIGN_SHORT, storage: TYPSTORAGE_PLAIN, collation: InvalidOid, inproc: F_INT2IN, outproc: F_INT2OUT }, { name: charArray("int4", 64), oid: INT4OID, elem: 0, len: 4, byval: true, align: TYPALIGN_INT, storage: TYPSTORAGE_PLAIN, collation: InvalidOid, inproc: F_INT4IN, outproc: F_INT4OUT }, { name: charArray("int8", 64), oid: INT8OID, elem: 0, len: 8, byval: true, align: TYPALIGN_DOUBLE, storage: TYPSTORAGE_PLAIN, collation: InvalidOid, inproc: F_INT8IN, outproc: F_INT8OUT }, { name: charArray("float4", 64), oid: FLOAT4OID, elem: 0, len: 4, byval: true, align: TYPALIGN_INT, storage: TYPSTORAGE_PLAIN, collation: InvalidOid, inproc: F_FLOAT4IN, outproc: F_FLOAT4OUT }, { name: charArray("float8", 64), oid: FLOAT8OID, elem: 0, len: 8, byval: true, align: TYPALIGN_DOUBLE, storage: TYPSTORAGE_PLAIN, collation: InvalidOid, inproc: F_FLOAT8IN, outproc: F_FLOAT8OUT }, { name: charArray("name", 64), oid: NAMEOID, elem: CHAROID, len: NAMEDATALEN, byval: false, align: TYPALIGN_CHAR, storage: TYPSTORAGE_PLAIN, collation: C_COLLATION_OID, inproc: F_NAMEIN, outproc: F_NAMEOUT }, { name: charArray("regproc", 64), oid: REGPROCOID, elem: 0, len: 4, byval: true, align: TYPALIGN_INT, storage: TYPSTORAGE_PLAIN, collation: InvalidOid, inproc: F_REGPROCIN, outproc: F_REGPROCOUT }, { name: charArray("text", 64), oid: TEXTOID, elem: 0, len: -1, byval: false, align: TYPALIGN_INT, storage: TYPSTORAGE_EXTENDED, collation: DEFAULT_COLLATION_OID, inproc: F_TEXTIN, outproc: F_TEXTOUT }, { name: charArray("jsonb", 64), oid: JSONBOID, elem: 0, len: -1, byval: false, align: TYPALIGN_INT, storage: TYPSTORAGE_EXTENDED, collation: InvalidOid, inproc: F_JSONB_IN, outproc: F_JSONB_OUT }, { name: charArray("oid", 64), oid: OIDOID, elem: 0, len: 4, byval: true, align: TYPALIGN_INT, storage: TYPSTORAGE_PLAIN, collation: InvalidOid, inproc: F_OIDIN, outproc: F_OIDOUT }, { name: charArray("aclitem", 64), oid: ACLITEMOID, elem: 0, len: 16, byval: false, align: TYPALIGN_DOUBLE, storage: TYPSTORAGE_PLAIN, collation: InvalidOid, inproc: F_ACLITEMIN, outproc: F_ACLITEMOUT }, { name: charArray("pg_node_tree", 64), oid: PG_NODE_TREEOID, elem: 0, len: -1, byval: false, align: TYPALIGN_INT, storage: TYPSTORAGE_EXTENDED, collation: DEFAULT_COLLATION_OID, inproc: F_PG_NODE_TREE_IN, outproc: F_PG_NODE_TREE_OUT }, { name: charArray("int2vector", 64), oid: INT2VECTOROID, elem: INT2OID, len: -1, byval: false, align: TYPALIGN_INT, storage: TYPSTORAGE_PLAIN, collation: InvalidOid, inproc: F_INT2VECTORIN, outproc: F_INT2VECTOROUT }, { name: charArray("oidvector", 64), oid: OIDVECTOROID, elem: OIDOID, len: -1, byval: false, align: TYPALIGN_INT, storage: TYPSTORAGE_PLAIN, collation: InvalidOid, inproc: F_OIDVECTORIN, outproc: F_OIDVECTOROUT }, { name: charArray("_int4", 64), oid: INT4ARRAYOID, elem: INT4OID, len: -1, byval: false, align: TYPALIGN_INT, storage: TYPSTORAGE_EXTENDED, collation: InvalidOid, inproc: F_ARRAY_IN, outproc: F_ARRAY_OUT }, { name: charArray("_text", 64), oid: TEXTARRAYOID, elem: TEXTOID, len: -1, byval: false, align: TYPALIGN_INT, storage: TYPSTORAGE_EXTENDED, collation: DEFAULT_COLLATION_OID, inproc: F_ARRAY_IN, outproc: F_ARRAY_OUT }, { name: charArray("_oid", 64), oid: OIDARRAYOID, elem: OIDOID, len: -1, byval: false, align: TYPALIGN_INT, storage: TYPSTORAGE_EXTENDED, collation: InvalidOid, inproc: F_ARRAY_IN, outproc: F_ARRAY_OUT }, { name: charArray("_char", 64), oid: CHARARRAYOID, elem: CHAROID, len: -1, byval: false, align: TYPALIGN_INT, storage: TYPSTORAGE_EXTENDED, collation: InvalidOid, inproc: F_ARRAY_IN, outproc: F_ARRAY_OUT }, { name: charArray("_aclitem", 64), oid: ACLITEMARRAYOID, elem: ACLITEMOID, len: -1, byval: false, align: TYPALIGN_DOUBLE, storage: TYPSTORAGE_EXTENDED, collation: InvalidOid, inproc: F_ARRAY_IN, outproc: F_ARRAY_OUT }]);

export let n_types: number = 23;
export function set_n_types(v: number): number { return (n_types = v); }

// a hack
export let Typ: List = null; // List of struct typmap*
export function set_Typ(v: List): List { return (Typ = v); }

export let Ap: typmap = null;
export function set_Ap(v: typmap): typmap { return (Ap = v); }

// Basic information about built-in roles.
//
// Presently, this need only list roles that are mentioned in aclitem arrays
// in the catalog .dat files.  We might as well list everything that is in
// pg_authid.dat, since there aren't that many.  Like pg_authid.dat, we
// represent the bootstrap superuser's name as "POSTGRES", even though it
// (probably) won't be that in the finished installation; this means aclitem
// entries in .dat files must spell it like that.
export const RolInfo: rolinfo[] = structArray(rolinfo, 17, [{ rolname: $("POSTGRES"), oid: BOOTSTRAP_SUPERUSERID }, { rolname: $("pg_database_owner"), oid: ROLE_PG_DATABASE_OWNER }, { rolname: $("pg_read_all_data"), oid: ROLE_PG_READ_ALL_DATA }, { rolname: $("pg_write_all_data"), oid: ROLE_PG_WRITE_ALL_DATA }, { rolname: $("pg_monitor"), oid: ROLE_PG_MONITOR }, { rolname: $("pg_read_all_settings"), oid: ROLE_PG_READ_ALL_SETTINGS }, { rolname: $("pg_read_all_stats"), oid: ROLE_PG_READ_ALL_STATS }, { rolname: $("pg_stat_scan_tables"), oid: ROLE_PG_STAT_SCAN_TABLES }, { rolname: $("pg_read_server_files"), oid: ROLE_PG_READ_SERVER_FILES }, { rolname: $("pg_write_server_files"), oid: ROLE_PG_WRITE_SERVER_FILES }, { rolname: $("pg_execute_server_program"), oid: ROLE_PG_EXECUTE_SERVER_PROGRAM }, { rolname: $("pg_signal_backend"), oid: ROLE_PG_SIGNAL_BACKEND }, { rolname: $("pg_checkpoint"), oid: ROLE_PG_CHECKPOINT }, { rolname: $("pg_maintain"), oid: ROLE_PG_MAINTAIN }, { rolname: $("pg_use_reserved_connections"), oid: ROLE_PG_USE_RESERVED_CONNECTIONS }, { rolname: $("pg_create_subscription"), oid: ROLE_PG_CREATE_SUBSCRIPTION }, { rolname: $("pg_signal_autovacuum_worker"), oid: ROLE_PG_SIGNAL_AUTOVACUUM_WORKER }]);
export const values: Arr<Datum> = newArray<Datum>(40, 0); // current row's attribute values

export const Nulls: Arr<boolean> = newArray(40, false);

export let nogc: MemoryContextData = null; // special no-gc mem context
export function set_nogc(v: MemoryContextData): MemoryContextData { return (nogc = v); }

// At bootstrap time, we first declare all the indices to be built, and
// then build them.  The IndexList structure stores enough information
// to allow us to build the indices after they've been declared.
export let ILHead: IndexList = null;
export function set_ILHead(v: IndexList): IndexList { return (ILHead = v); }

/**
 * In shared memory checker mode, all we really want to do is create shared
 * memory and semaphores (just to prove we can do it with the current GUC
 * settings).  Since, in fact, that was already done by
 * CreateSharedMemoryAndSemaphores(), we have nothing more to do here.
 */
export function CheckerModeMain(): void {
  proc_exit(0);
}

/**
 *  The main entry point for running the backend in bootstrap mode
 *
 *  The bootstrap mode is used to initialize the template database.
 *  The bootstrap backend doesn't speak SQL, but instead expects
 *  commands in a special bootstrap language.
 *
 *  When check_only is true, startup is done only far enough to verify that
 *  the current configuration, particularly the passed in options pertaining
 *  to shared memory sizing, options work (or at least do not cause an error
 *  up to shared memory creation).
 */
export function BootstrapModeMain(argc: number, argv_in: Arr<Ptr>, check_only: boolean): never {
  let argv$ = argv_in, argv = 0;
  let i: number = 0;
  const progname: Ptr = argv$[argv];
  let flag: number = 0;
  let userDoption: Ptr = null;
  let bootstrap_data_checksum_version: number = PG_DATA_CHECKSUM_OFF;
  const scanner = [null] as Arr<any>;
  InitStandaloneProcess(argv$[argv]);
  // Set defaults, to be overridden by explicit options below
  InitializeGUCOptions();
  // an initial --boot or --check should be present
  argv++;
  argc--;
  const optctx = new pg_getopt_ctx();
  pg_getopt_start(optctx, argc, subArr(argv$, argv), $("B:c:d:D:Fkr:X:-:"));
  while ((flag = pg_getopt_next(optctx)) !== -1) {
    switch (flag) {
      case 66 /* 'B' */:
        SetConfigOption($("shared_buffers"), optctx.optarg, PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 45 /* '-' */:
        // Error if the user misplaced a special must-be-first option
        // for dispatching to a subprogram.  parse_dispatch_option()
        // returns DISPATCH_POSTMASTER if it doesn't find a match, so
        // error for anything else.
        if (parse_dispatch_option(optctx.optarg) !== DISPATCH_POSTMASTER) {
          throw ereport(21, $c, 278, 'BootstrapModeMain')(errcode(16801924), errmsg("--%s must be first argument", optctx.optarg));
        }
      case 99 /* 'c' */:
        {
          const name = [null] as Arr<Ptr>;
          const value = [null] as Arr<Ptr>;
          ParseLongOption(optctx.optarg, name, value);
          if (value[0] === null) {
            if (flag === 45 /* '-' */) {
              throw ereport(21, $c, 292, 'BootstrapModeMain')(errcode(16801924), errmsg("--%s requires a value", optctx.optarg));
            } else {
              throw ereport(21, $c, 297, 'BootstrapModeMain')(errcode(16801924), errmsg("-c %s requires a value", optctx.optarg));
            }
          }
          SetConfigOption(name[0], value[0], PGC_POSTMASTER, PGC_S_ARGV);
          pfree(name[0]);
          pfree(value[0]);
          break;
        }
      case 68 /* 'D' */:
        userDoption = pstrdup(optctx.optarg);
        break;
      case 100 /* 'd' */:
        {
          // Turn on debugging for the bootstrap process.
          let debugstr: Ptr = null;
          debugstr = psprintf("debug%s", optctx.optarg);
          SetConfigOption($("log_min_messages"), debugstr, PGC_POSTMASTER, PGC_S_ARGV);
          SetConfigOption($("client_min_messages"), debugstr, PGC_POSTMASTER, PGC_S_ARGV);
          pfree(debugstr);
        }
        break;
      case 70 /* 'F' */:
        SetConfigOption($("fsync"), $("false"), PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 107 /* 'k' */:
        bootstrap_data_checksum_version = PG_DATA_CHECKSUM_VERSION;
        break;
      case 114 /* 'r' */:
        strlcpy(OutputFileName, optctx.optarg, MAXPGPATH);
        break;
      case 88 /* 'X' */:
        SetConfigOption($("wal_segment_size"), optctx.optarg, PGC_INTERNAL, PGC_S_DYNAMIC_DEFAULT);
        break;
      default:
        write_stderr("Try \"%s --help\" for more information.\n", progname);
        proc_exit(1);
        break;
    }
  }
  if (argc !== optctx.optind) {
    write_stderr("%s: invalid command-line arguments\n", progname);
    proc_exit(1);
  }
  // Acquire configuration parameters
  if (!SelectConfigFiles(userDoption, progname)) {
    proc_exit(1);
  }
  // Validate we have been given a reasonable-looking DataDir and change
  // into it
  checkDataDir();
  ChangeToDataDir();
  CreateDataDirLockFile(false);
  set_Mode(BootstrapProcessing);
  set_IgnoreSystemIndexes(true);
  RegisterBuiltinShmemCallbacks();
  InitializeMaxBackends();
  // Even though bootstrapping runs in single-process mode, initialize
  // postmaster child slots array so that --check can detect running out of
  // shared memory or other resources if max_connections is set too high.
  InitPostmasterChildSlots();
  InitializeFastPathLocks();
  ShmemCallRequestCallbacks();
  CreateSharedMemoryAndSemaphores();
  // Estimate number of openable files.  This is essential too in --check
  // mode, because on some platforms semaphores count as open files.
  set_max_safe_fds();
  // XXX: It might make sense to move this into its own function at some
  // point. Right now it seems like it'd cause more code duplication than
  // it's worth.
  if (check_only) {
    set_Mode(NormalProcessing);
    CheckerModeMain();
    abort();
  }
  // Do backend-like initialization for bootstrap mode
  InitProcess();
  BaseInit();
  bootstrap_signals();
  BootStrapXLOG(bootstrap_data_checksum_version);
  // To ensure that src/common/link-canary.c is linked into the backend, we
  // must call it from somewhere.  Here is as good as anywhere.
  InitPostgres(null, InvalidOid, null, InvalidOid, 0, null);
  // Initialize stuff for bootstrap-file processing
  for (i = 0; i < MAXATTR; i++) {
    attrtypes[i] = null;
    Nulls[i] = false;
  }
  if (boot_yylex_init(scanner) !== 0) {
    throw elog(21, $c, 427, 'BootstrapModeMain')("yylex_init() failed: %m");
  }
  // Process bootstrap input.
  StartTransactionCommand();
  boot_yyparse(scanner[0]);
  CommitTransactionCommand();
  // We should now know about all mapped relations, so it's okay to write
  // out the initial relation mapping files.
  RelationMapFinishBootstrap();
  // Clean up and exit
  cleanup();
  proc_exit(0);
  throw new Error('unreachable');
}

// misc functions

/** Set up signal handling for a bootstrap process */
export function bootstrap_signals(): void {
  // We don't actually need any non-default signal handling in bootstrap
  // mode; "curl up and die" is a sufficient response for all these cases.
  // Let's set that handling explicitly, as documentation if nothing else.
  pqsignal_be(SIGHUP, null);
  pqsignal_be(SIGINT, null);
  pqsignal_be(SIGTERM, null);
  pqsignal_be(SIGQUIT, null);
}

// MANUAL BACKEND INTERACTIVE INTERFACE COMMANDS

/**
 *   boot_openrel
 *
 * Execute BKI OPEN command.
 */
export function boot_openrel(relname: Ptr): void {
  let i: number = 0;
  if (strlen(relname) >= NAMEDATALEN) {
    relname.$m.i8[relname.$o + (NAMEDATALEN - 1)] = 0 /* \x0 */;
  }
  // pg_type must be filled before any OPEN command is executed, hence we
  // can now populate Typ if we haven't yet.
  if (Typ === null) {
    populate_typ_list();
  }
  if (boot_reldesc !== null) {
    closerel(null);
  }
  elog(11, $c, 501, 'boot_openrel')?.("open relation %s, attrsize %d", relname, 100);
  boot_reldesc = table_openrv(makeRangeVar(null, relname, -1), NoLock);
  numattr = boot_reldesc.rd_rel.relnatts;
  for (i = 0; i < numattr; i++) {
    if (attrtypes[i] === null) {
      attrtypes[i] = AllocateAttribute();
    }
    memmove(attrtypes[i], TupleDescAttr(boot_reldesc.rd_att, i), ATTRIBUTE_FIXED_PART_SIZE);
    {
      const at: FormData_pg_attribute = attrtypes[i];
      elog(11, $c, 517, 'boot_openrel')?.("create attribute %d name %s len %d num %d type %u", i, at.attname.data, at.attlen, at.attnum, at.atttypid);
    }
  }
}

/** closerel */
export function closerel(relname: Ptr): void {
  if (relname) {
    if (boot_reldesc) {
      if (strcmp(boot_reldesc.rd_rel.relname.data, relname) !== 0) {
        throw elog(21, $c, 536, 'closerel')("close of %s when %s was expected", relname, boot_reldesc.rd_rel.relname.data);
      }
    } else {
      throw elog(21, $c, 540, 'closerel')("close of %s before any relation was opened", relname);
    }
  }
  if (boot_reldesc === null) {
    throw elog(21, $c, 545, 'closerel')("no open relation to close");
  } else {
    elog(11, $c, 548, 'closerel')?.("close relation %s", boot_reldesc.rd_rel.relname.data);
    table_close(boot_reldesc, NoLock);
    boot_reldesc = null;
  }
}

/**
 * DEFINEATTR()
 *
 * define a <field,type> pair
 * if there are n fields in a relation to be created, this routine
 * will be called n times
 */
export function DefineAttr(name: Ptr, type: Ptr, attnum: number, nullness: number): void {
  let typeoid: Oid = 0;
  if (boot_reldesc !== null) {
    elog(19, $c, 572, 'DefineAttr')?.("no open relations allowed with CREATE command");
    closerel(null);
  }
  if (attrtypes[attnum] === null) {
    attrtypes[attnum] = AllocateAttribute();
  }
  memset(attrtypes[attnum], 0, 100);
  namestrcpy(attrtypes[attnum].attname, name);
  elog(11, $c, 581, 'DefineAttr')?.("column %s %s", attrtypes[attnum].attname.data, type);
  attrtypes[attnum].attnum = toInt16(attnum + 1);
  typeoid = gettype(type);
  if (Typ !== null) {
    attrtypes[attnum].atttypid = Ap.am_oid;
    attrtypes[attnum].attlen = Ap.am_typ.typlen;
    attrtypes[attnum].attbyval = Ap.am_typ.typbyval;
    attrtypes[attnum].attalign = Ap.am_typ.typalign;
    attrtypes[attnum].attstorage = Ap.am_typ.typstorage;
    attrtypes[attnum].attcompression = InvalidCompressionMethod;
    attrtypes[attnum].attcollation = Ap.am_typ.typcollation;
    // if an array type, assume 1-dimensional attribute
    if (Ap.am_typ.typelem !== InvalidOid && Ap.am_typ.typlen < 0) {
      attrtypes[attnum].attndims = 1;
    } else {
      attrtypes[attnum].attndims = 0;
    }
  } else {
    attrtypes[attnum].atttypid = TypInfo[typeoid].oid;
    attrtypes[attnum].attlen = TypInfo[typeoid].len;
    attrtypes[attnum].attbyval = TypInfo[typeoid].byval;
    attrtypes[attnum].attalign = TypInfo[typeoid].align;
    attrtypes[attnum].attstorage = TypInfo[typeoid].storage;
    attrtypes[attnum].attcompression = InvalidCompressionMethod;
    attrtypes[attnum].attcollation = TypInfo[typeoid].collation;
    // if an array type, assume 1-dimensional attribute
    if (TypInfo[typeoid].elem !== InvalidOid && attrtypes[attnum].attlen < 0) {
      attrtypes[attnum].attndims = 1;
    } else {
      attrtypes[attnum].attndims = 0;
    }
  }
  // If a system catalog column is collation-aware, force it to use C
  // collation, so that its behavior is independent of the database's
  // collation.  This is essential to allow template0 to be cloned with a
  // different database collation.
  if (attrtypes[attnum].attcollation !== 0) {
    attrtypes[attnum].attcollation = C_COLLATION_OID;
  }
  attrtypes[attnum].atttypmod = -1;
  attrtypes[attnum].attislocal = true;
  if (nullness === BOOTCOL_NULL_FORCE_NOT_NULL) {
    attrtypes[attnum].attnotnull = true;
  } else if (nullness === BOOTCOL_NULL_FORCE_NULL) {
    attrtypes[attnum].attnotnull = false;
  } else {
    // Mark as "not null" if type is fixed-width and prior columns are
    // likewise fixed-width and not-null.  This corresponds to case where
    // column can be accessed directly via C struct declaration.
    if (attrtypes[attnum].attlen > 0) {
      let i: number = 0;
      // check earlier attributes
      for (i = 0; i < attnum; i++) {
        if (attrtypes[i].attlen <= 0 || !attrtypes[i].attnotnull) {
          break;
        }
      }
      if (i === attnum) {
        attrtypes[attnum].attnotnull = true;
      }
    }
  }
}

/**
 *   InsertOneTuple
 *
 * If objectid is not zero, it is a specific OID to assign to the tuple.
 * Otherwise, an OID will be assigned (if necessary) by heap_insert.
 */
export function InsertOneTuple(): void {
  let tuple: HeapTupleData = null;
  let tupDesc: TupleDescData = null;
  let i: number = 0;
  elog(11, $c, 679, 'InsertOneTuple')?.("inserting row with %d columns", numattr);
  tupDesc = CreateTupleDesc(numattr, attrtypes);
  tuple = heap_form_tuple(tupDesc, values, Nulls);
  pfree(tupDesc); // just free's tupDesc, not the attrtypes
  simple_heap_insert(boot_reldesc, tuple);
  heap_freetuple(tuple);
  elog(11, $c, 687, 'InsertOneTuple')?.("row inserted");
  // Reset null markers for next tuple
  for (i = 0; i < numattr; i++) {
    Nulls[i] = false;
  }
}

/** InsertOneValue */
export function InsertOneValue(value: Ptr, i: number): void {
  let attr: FormData_pg_attribute = null;
  let typoid: Oid = 0;
  const typlen = [0];
  const typbyval = [false];
  const typalign = byteBox(0);
  const typdelim = byteBox(0);
  const typioparam = [0];
  const typinput = [0];
  const typoutput = [0];
  const typcollation = [0];
  elog(11, $c, 716, 'InsertOneValue')?.("inserting column %d value \"%s\"", i, value);
  attr = TupleDescAttr(boot_reldesc.rd_att, i);
  typoid = attr.atttypid;
  boot_get_type_io_data(typoid, typlen, typbyval, typalign, typdelim, typioparam, typinput, typoutput, typcollation);
  // pg_node_tree values can't be inserted normally (pg_node_tree_in would
  // just error out), so provide special cases for such columns that we
  // would like to fill during bootstrap.
  if (typoid === PG_NODE_TREEOID) {
    // pg_proc.proargdefaults
    if (boot_reldesc.rd_id === ProcedureRelationId && i === Anum_pg_proc_proargdefaults - 1) {
      InsertOneProargdefaultsValue(value);
    } else {
      // maybe other cases later
      throw elog(21, $c, 739, 'InsertOneValue')("can't handle pg_node_tree input for %s.%s", boot_reldesc.rd_rel.relname.data, attr.attname.data);
    }
  } else {
    // Normal case
    values[i] = OidInputFunctionCall(typinput[0], value, typioparam[0], -1);
  }
  // We use ereport not elog here so that parameters aren't evaluated unless
  // the message is going to be printed, which generally it isn't
  ereport(11, $c, 753, 'InsertOneValue')?.(errmsg_internal("inserted -> %s", OidOutputFunctionCall(typoutput[0], values[i])));
}

/**
 *   InsertOneProargdefaultsValue
 *
 * In general, proargdefaults can be a list of any expressions, but
 * for bootstrap we only support a list of Const nodes.  The input
 * has the form of a text array, and we feed non-null elements to the
 * typinput functions for the appropriate parameters.
 */
export function InsertOneProargdefaultsValue(value: Ptr): void {
  let pronargs: number = 0;
  let proargtypes: oidvector = null;
  let arrayval: Datum = 0;
  const array_datums = [null] as Arr<Arr<Datum>>;
  const array_nulls = [null] as Arr<Arr<boolean>>;
  const array_count = [0];
  let proargdefaults: List = null;
  let nodestring: Ptr = null;
  // The pg_proc columns we need to use must have been filled already
  if (Nulls[Anum_pg_proc_pronargs - 1]) {
    throw elog(21, $c, 787, 'InsertOneProargdefaultsValue')("pronargs must not be null");
  }
  if (Nulls[Anum_pg_proc_proargtypes - 1]) {
    throw elog(21, $c, 789, 'InsertOneProargdefaultsValue')("proargtypes must not be null");
  }
  pronargs = DatumGetInt16(values[Anum_pg_proc_pronargs - 1]);
  proargtypes = oidvector.of(DatumGetPointer(values[Anum_pg_proc_proargtypes - 1]));
  // Parse the input string as an array value, then deconstruct to Datums
  arrayval = OidFunctionCall3Coll(750, 0, CStringGetDatum(value), ObjectIdGetDatum(2275), Int32GetDatum(-1));
  deconstruct_array_builtin(ArrayType.of(pg_detoast_datum(DatumGetPointer(arrayval))), CSTRINGOID, array_datums, array_nulls, array_count);
  // The values should correspond to the last N argtypes
  if (array_count[0] > pronargs) {
    throw elog(21, $c, 804, 'InsertOneProargdefaultsValue')("too many proargdefaults entries");
  }
  // Build the List of Const nodes
  proargdefaults = null;
  for (let i: number = 0; i < array_count[0]; i++) {
    const argtype: Oid = proargtypes.values$at(pronargs - array_count[0] + i);
    const typlen = [0];
    const typbyval = [false];
    const typalign = byteBox(0);
    const typdelim = byteBox(0);
    const typioparam = [0];
    const typinput = [0];
    const typoutput = [0];
    const typcollation = [0];
    let defval: Datum = 0;
    let defnull: boolean = false;
    let defConst: Const = null;
    boot_get_type_io_data(argtype, typlen, typbyval, typalign, typdelim, typioparam, typinput, typoutput, typcollation);
    defnull = array_nulls[0][i];
    if (defnull) {
      defval = 0;
    } else {
      defval = OidInputFunctionCall(typinput[0], DatumGetCString(array_datums[0][i]), typioparam[0], -1);
    }
    defConst = makeConst(argtype, -1, typcollation[0], typlen[0], defval, defnull, typbyval[0]);
    // never any typmod
    proargdefaults = lappend(proargdefaults, defConst);
  }
  // Flatten the List to a node-tree string, then convert to a text datum,
  // which is the storage representation of pg_node_tree.
  nodestring = nodeToString(proargdefaults);
  values[Anum_pg_proc_proargdefaults - 1] = cstring_to_text(nodestring) ?? 0;
  Nulls[Anum_pg_proc_proargdefaults - 1] = false;
  // Hack: fill in pronargdefaults with the right value.  This is surely
  // ugly, but it beats making the programmer do it.
  values[Anum_pg_proc_pronargdefaults - 1] = Int16GetDatum(toInt16(array_count[0]));
  Nulls[Anum_pg_proc_pronargdefaults - 1] = false;
}

/** InsertOneNull */
export function InsertOneNull(i: number): void {
  elog(11, $c, 870, 'InsertOneNull')?.("inserting column %d NULL", i);
  if (TupleDescAttr(boot_reldesc.rd_att, i).attnotnull) {
    throw elog(21, $c, 873, 'InsertOneNull')("NULL value specified for not-null column \"%s\" of relation \"%s\"", TupleDescAttr(boot_reldesc.rd_att, i).attname.data, boot_reldesc.rd_rel.relname.data);
  }
  values[i] = 0;
  Nulls[i] = true;
}

/** cleanup */
export function cleanup(): void {
  if (boot_reldesc !== null) {
    closerel(null);
  }
}

/**
 *   populate_typ_list
 *
 * Load the Typ list by reading pg_type.
 */
export function populate_typ_list(): void {
  let rel: RelationData = null;
  let scan: TableScanDescData = null;
  let tup: HeapTupleData = null;
  let old: MemoryContextData = null;
  rel = table_open(TypeRelationId, NoLock);
  scan = table_beginscan_catalog(rel, 0, null);
  old = MemoryContextSwitchTo(TopMemoryContext);
  while ((tup = heap_getnext(scan, ForwardScanDirection)) !== null) {
    const typForm: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(tup));
    let newtyp: typmap = null;
    newtyp = new typmap();
    Typ = lappend(Typ, newtyp);
    newtyp.am_oid = typForm.oid;
    memcpy(newtyp.am_typ, typForm, FormData_pg_type.$size);
  }
  MemoryContextSwitchTo(old);
  table_endscan(scan);
  table_close(rel, NoLock);
}

/**
 *   gettype
 *
 * NB: this is really ugly; it will return an integer index into TypInfo[],
 * and not an OID at all, until the first reference to a type not known in
 * TypInfo[].  At that point it will read and cache pg_type in Typ,
 * and subsequently return a real OID (and set the global pointer Ap to
 * point at the found row in Typ).  So caller must check whether Typ is
 * still NIL to determine what the return value is!
 */
export function gettype(type: Ptr): Oid {
  if (Typ !== null) {
    let lc: ListCell = null;
    for (let lc__state = { l: Typ, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const app: typmap = lc.ptr_value;
      if (strncmp(app.am_typ.typname.data, type, NAMEDATALEN) === 0) {
        Ap = app;
        return app.am_oid;
      }
    }
    // The type wasn't known; reload the pg_type contents and check again
    // to handle composite types, added since last populating the list.
    list_free_deep(Typ);
    Typ = null;
    populate_typ_list();
    // Calling gettype would result in infinite recursion for types
    // missing in pg_type, so just repeat the lookup.
    for (let lc__state = { l: Typ, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const app: typmap = lc.ptr_value;
      if (strncmp(app.am_typ.typname.data, type, NAMEDATALEN) === 0) {
        Ap = app;
        return app.am_oid;
      }
    }
  } else {
    let i: number = 0;
    for (i = 0; i < n_types; i++) {
      if (strncmp(type, TypInfo[i].name, NAMEDATALEN) === 0) {
        return i >>> 0;
      }
    }
    // Not in TypInfo, so we'd better be able to read pg_type now
    elog(11, $c, 990, 'gettype')?.("external type: %s", type);
    populate_typ_list();
    return gettype(type);
  }
  throw elog(21, $c, 994, 'gettype')("unrecognized type \"%s\"", type);
  // not reached, here to make compiler happy
  return 0;
}

/**
 *   boot_get_type_io_data
 *
 * Obtain type I/O information at bootstrap time.  This intentionally has
 * an API very close to that of lsyscache.c's get_type_io_data, except that
 * we only support obtaining the typinput and typoutput routines, not
 * the binary I/O routines, and we also return the type's collation.
 * This is exported so that array_in and array_out can be made to work
 * during early bootstrap.
 */
export function boot_get_type_io_data(typid: Oid, typlen: Arr<number>, typbyval: Arr<boolean>, typalign: Ptr, typdelim: Ptr, typioparam: Arr<Oid>, typinput: Arr<Oid>, typoutput: Arr<Oid>, typcollation: Arr<Oid>): void {
  if (Typ !== null) {
    // We have the boot-time contents of pg_type, so use it
    let ap: typmap = null;
    let lc: ListCell = null;
    for (let lc__state = { l: Typ, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      ap = lc.ptr_value;
      if (ap.am_oid === typid) {
        break;
      }
    }
    if (ap === null || ap.am_oid !== typid) {
      throw elog(21, $c, 1035, 'boot_get_type_io_data')("type OID %u not found in Typ list", typid);
    }
    typlen[0] = ap.am_typ.typlen;
    typbyval[0] = ap.am_typ.typbyval;
    typalign.$m.i8[typalign.$o] = ap.am_typ.typalign;
    typdelim.$m.i8[typdelim.$o] = ap.am_typ.typdelim;
    // XXX this logic must match getTypeIOParam()
    if (ap.am_typ.typelem !== 0) {
      typioparam[0] = ap.am_typ.typelem;
    } else {
      typioparam[0] = typid;
    }
    typinput[0] = ap.am_typ.typinput;
    typoutput[0] = ap.am_typ.typoutput;
    typcollation[0] = ap.am_typ.typcollation;
  } else {
    // We don't have pg_type yet, so use the hard-wired TypInfo array
    let typeindex: number = 0;
    for (typeindex = 0; typeindex < n_types; typeindex++) {
      if (TypInfo[typeindex].oid === typid) {
        break;
      }
    }
    if (typeindex >= n_types) {
      throw elog(21, $c, 1064, 'boot_get_type_io_data')("type OID %u not found in TypInfo", typid);
    }
    typlen[0] = TypInfo[typeindex].len;
    typbyval[0] = TypInfo[typeindex].byval;
    typalign.$m.i8[typalign.$o] = TypInfo[typeindex].align;
    // We assume typdelim is ',' for all boot-time types
    typdelim.$m.i8[typdelim.$o] = 44 /* ',' */;
    // XXX this logic must match getTypeIOParam()
    if (TypInfo[typeindex].elem !== 0) {
      typioparam[0] = TypInfo[typeindex].elem;
    } else {
      typioparam[0] = typid;
    }
    typinput[0] = TypInfo[typeindex].inproc;
    typoutput[0] = TypInfo[typeindex].outproc;
    typcollation[0] = TypInfo[typeindex].collation;
  }
}

/**
 *   boot_get_role_oid
 *
 * Look up a role name at bootstrap time.  This is equivalent to
 * get_role_oid(rolname, true): return the role OID or InvalidOid if
 * not found.  We only need to cope with built-in role names.
 */
export function boot_get_role_oid(rolname: Ptr): Oid {
  for (let i: number = 0; i < 17; i++) {
    if (strcmp(RolInfo[i].rolname, rolname) === 0) {
      return RolInfo[i].oid;
    }
  }
  return InvalidOid;
}

/**
 *   AllocateAttribute
 *
 * Note: bootstrap never sets any per-column ACLs, so we only need
 * ATTRIBUTE_FIXED_PART_SIZE space per attribute.
 */
export function AllocateAttribute(): FormData_pg_attribute {
  return FormData_pg_attribute.allocIn(TopMemoryContext, ATTRIBUTE_FIXED_PART_SIZE);
}

/**
 * index_register() -- record an index that has been set up for building
 *           later.
 *
 *   At bootstrap time, we define a bunch of indexes on system catalogs.
 *   We postpone actually building the indexes until just before we're
 *   finished with initialization, however.  This is because the indexes
 *   themselves have catalog entries, and those have to be included in the
 *   indexes on those catalogs.  Doing it in two phases is the simplest
 *   way of making sure the indexes have the right contents at the end.
 */
export function index_register(heap: Oid, ind: Oid, indexInfo: IndexInfo): void {
  let newind: IndexList = null;
  let oldcxt: MemoryContextData = null;
  // XXX mao 10/31/92 -- don't gc index reldescs, associated info at
  // bootstrap time.  we'll declare the indexes now, but want to create them
  // later.
  if (nogc === null) {
    nogc = AllocSetContextCreateInternal(null, $("BootstrapNoGC"), 0, 8192, 8388608);
  }
  oldcxt = MemoryContextSwitchTo(nogc);
  newind = new IndexList();
  newind.il_heap = heap;
  newind.il_ind = ind;
  newind.il_info = new IndexInfo();
  newind.il_info.$set(indexInfo);
  // expressions will likely be null, but may as well copy it
  newind.il_info.ii_Expressions = copyObjectImpl(indexInfo.ii_Expressions);
  newind.il_info.ii_ExpressionsState = null;
  // predicate will likely be null, but may as well copy it
  newind.il_info.ii_Predicate = copyObjectImpl(indexInfo.ii_Predicate);
  newind.il_info.ii_PredicateState = null;
  // no exclusion constraints at bootstrap time, so no need to copy
  newind.il_next = ILHead;
  ILHead = newind;
  MemoryContextSwitchTo(oldcxt);
}

/** build_indices -- fill in all the indexes registered earlier */
export function build_indices(): void {
  for (; ILHead !== null; ILHead = ILHead.il_next) {
    let heap: RelationData = null;
    let ind: RelationData = null;
    // need not bother with locks during bootstrap
    heap = table_open(ILHead.il_heap, NoLock);
    ind = index_open(ILHead.il_ind, NoLock);
    index_build(heap, ind, ILHead.il_info, false, false, false);
    index_close(ind, NoLock);
    table_close(heap, NoLock);
  }
}
