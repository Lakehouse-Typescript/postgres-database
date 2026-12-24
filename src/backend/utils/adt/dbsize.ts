// dbsize.c
//   Database object size functions, and related inquiries
//
// Copyright (c) 2002-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/adt/dbsize.c
import { relation_close, relation_open, try_relation_open } from '../../access/common/relation.ts';
import { aclcheck_error, object_aclcheck } from '../../catalog/aclchk.ts';
import { GetTempNamespaceProcNumber, isTempOrTempToastNamespace } from '../../catalog/namespace.ts';
import { get_database_oid } from '../../commands/dbcommands.ts';
import { get_tablespace_name, get_tablespace_oid } from '../../commands/tablespace.ts';
import { list_free } from '../../nodes/list.ts';
import { AllocateDir, FreeDir, ReadDir } from '../../storage/file/fd.ts';
import { has_privs_of_role } from './acl.ts';
import { int64_to_numeric, numeric_abs, numeric_add, numeric_div_trunc, numeric_ge, numeric_in, numeric_int8, numeric_lt, numeric_mul, numeric_out, numeric_sub } from './numeric.ts';
import { cstring_to_text, text_to_cstring } from './varlena.ts';
import { get_database_name } from '../cache/lsyscache.ts';
import { RelationGetIndexList } from '../cache/relcache.ts';
import { RelidByRelfilenumber } from '../cache/relfilenumbermap.ts';
import { RelationMapOidToFilenumber } from '../cache/relmapper.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheExists } from '../cache/syscache.ts';
import { errcode, errcode_for_file_access, errdetail, errhint, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall2Coll, DirectFunctionCall3Coll, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { MyDatabaseId, MyDatabaseTableSpace, MyProcNumber, ParallelLeaderProcNumber } from '../init/globals.ts';
import { GetUserId } from '../init/miscinit.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { GetRelationPath, forkname_to_number } from '../../../common/relpath.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { ROLE_PG_READ_ALL_STATS } from '../../../include/catalog/pg_authid_d.ts';
import { FormData_pg_class } from '../../../include/catalog/pg_class.ts';
import { RELPERSISTENCE_PERMANENT, RELPERSISTENCE_TEMP, RELPERSISTENCE_UNLOGGED } from '../../../include/catalog/pg_class_d.ts';
import { DatabaseRelationId } from '../../../include/catalog/pg_database_d.ts';
import { DEFAULTTABLESPACE_OID, GLOBALTABLESPACE_OID, TableSpaceRelationId } from '../../../include/catalog/pg_tablespace_d.ts';
import { DATABASEOID, RELOID, TABLESPACEOID } from '../../../include/catalog/syscache_ids.ts';
import { InvalidRelFileNumber, MAIN_FORKNUM, MAX_FORKNUM, RelPathStr } from '../../../include/common/relpath.ts';
import { ACL_CONNECT, ACL_CREATE, OBJECT_DATABASE, OBJECT_TABLESPACE } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { MAXPGPATH } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { ENOENT, _ISdigit, _ISspace, stat_ } from '../../../include/system.ts';
import { ACLCHECK_OK } from '../../../include/utils/acl.ts';
import { DatumGetNumeric, NumericGetDatum } from '../../../include/utils/numeric.inline.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, elemAt, firstOf, memOf, newBytes, offOf, ptrTo, setPlain, structArray } from '../../../runtime/c.ts';
import { CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetInt64, DatumGetName, DatumGetObjectId, DatumGetPointer, Int32GetDatum, Int64GetDatum, ObjectIdGetDatum, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { stat } from '../../../runtime/io.ts';
import { __ctype_b_loc, errno, strcmp, strtol } from '../../../runtime/libc.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { NumericData } from './numeric.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { NameData } from '../../../include/c.ts';
import type { ForkNumber, RelFileNumber } from '../../../include/common/relpath.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';
import type { DIR, dirent } from '../../../include/system.ts';
import type { AclResult } from '../../../include/utils/acl.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** Units used in pg_size_pretty functions.  All units must be powers of 2 */
export class size_pretty_unit extends Struct {
  /** bytes, kB, MB, GB etc */
  name: Ptr = null;
  limit: number = 0;
  /** do half rounding for this unit */
  round: boolean = false;
  unitbits: number = 0;
  $copy(s: any): void { this.name = s.name; this.limit = s.limit; this.round = s.round; this.unitbits = s.unitbits; }
  $clear(): void { this.name = null; this.limit = 0; this.round = false; this.unitbits = 0; }
  static at(p: size_pretty_unit, i: number): size_pretty_unit { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["name", 0, "ptr", 0], ["limit", 8, "u32", 0], ["round", 12, "bool", 0], ["unitbits", 13, "u8", 0]];
}

/** Additional unit aliases accepted by pg_size_bytes */
export class size_bytes_unit_alias extends Struct {
  alias: Ptr = null;
  /** corresponding size_pretty_units element */
  unit_index: number = 0;
  $copy(s: any): void { this.alias = s.alias; this.unit_index = s.unit_index; }
  $clear(): void { this.alias = null; this.unit_index = 0; }
  static at(p: size_bytes_unit_alias, i: number): size_bytes_unit_alias { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["alias", 0, "ptr", 0], ["unit_index", 8, "i32", 0]];
}

/** For error reports. */
const $c = 'dbsize.c';

// Divide by two and round away from zero
// Units used in pg_size_pretty functions.  All units must be powers of 2
// bytes, kB, MB, GB etc
// upper limit, prior to half rounding after
// converting to this unit.
// do half rounding for this unit
// (1 << unitbits) bytes to make 1 of this
// unit
// When adding units here also update the docs and the error message in pg_size_bytes
export const size_pretty_units: size_pretty_unit[] = structArray(size_pretty_unit, 7, [{ name: $("bytes"), limit: 10240, round: false, unitbits: 0 }, { name: $("kB"), limit: 20479, round: true, unitbits: 10 }, { name: $("MB"), limit: 20479, round: true, unitbits: 20 }, { name: $("GB"), limit: 20479, round: true, unitbits: 30 }, { name: $("TB"), limit: 20479, round: true, unitbits: 40 }, { name: $("PB"), limit: 20479, round: true, unitbits: 50 }, { name: null, limit: 0, round: false, unitbits: 0 }]);

// Additional unit aliases accepted by pg_size_bytes
// corresponding size_pretty_units element
// When adding units here also update the docs and the error message in pg_size_bytes
export const size_bytes_aliases: size_bytes_unit_alias[] = structArray(size_bytes_unit_alias, 2, [{ alias: $("B"), unit_index: 0 }, { alias: null }]);

/** Return physical size of directory contents, or 0 if dir doesn't exist */
export function db_dir_size(path: Ptr): bigint {
  let dirsize: bigint = 0n;
  let direntry: dirent = null;
  let dirdesc: DIR = null;
  dirdesc = AllocateDir(path);
  if (dirdesc === null) {
    return 0n;
  }
  const filename = newBytes(2048);
  while ((direntry = ReadDir(dirdesc, path)) !== null) {
    CHECK_FOR_INTERRUPTS();
    if (strcmp(direntry.d_name, $(".")) === 0 || strcmp(direntry.d_name, $("..")) === 0) {
      continue;
    }
    pg_snprintf(filename, 2048, "%s/%s", path, direntry.d_name);
    const fst = new stat_();
    if (stat(filename, fst) < 0) {
      if (errno === ENOENT) {
        continue;
      } else {
        throw ereport(21, $c, 103, 'db_dir_size')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", filename));
      }
    }
    dirsize = BigInt.asIntN(64, dirsize + BigInt(fst.st_size));
  }
  FreeDir(dirdesc);
  return dirsize;
}

/** calculate size of database in all tablespaces */
export function calculate_database_size(dbOid: Oid): bigint {
  let totalsize: bigint = 0n;
  let dirdesc: DIR = null;
  let direntry: dirent = null;
  let aclresult: AclResult = 0;
  // User must have connect privilege for target database or have privileges
  // of pg_read_all_stats
  aclresult = object_aclcheck(DatabaseRelationId, dbOid, GetUserId(), 2048n);
  if (aclresult !== ACLCHECK_OK && !has_privs_of_role(GetUserId(), ROLE_PG_READ_ALL_STATS)) {
    aclcheck_error(aclresult, OBJECT_DATABASE, get_database_name(dbOid));
  }
  const pathname = newBytes(1061);
  // Shared storage in pg_global is not counted
  // Include pg_default storage
  pg_snprintf(pathname, 1061, "base/%u", dbOid);
  totalsize = db_dir_size(pathname);
  const dirpath = newBytes(1024);
  // Scan the non-default tablespaces
  pg_snprintf(dirpath, MAXPGPATH, "pg_tblspc");
  dirdesc = AllocateDir(dirpath);
  while ((direntry = ReadDir(dirdesc, dirpath)) !== null) {
    CHECK_FOR_INTERRUPTS();
    if (strcmp(direntry.d_name, $(".")) === 0 || strcmp(direntry.d_name, $("..")) === 0) {
      continue;
    }
    pg_snprintf(pathname, 1061, "%s/%s/%s/%u", "pg_tblspc", direntry.d_name, "PG_19_202610061", dbOid);
    totalsize = BigInt.asIntN(64, totalsize + db_dir_size(pathname));
  }
  FreeDir(dirdesc);
  return totalsize;
}

export function pg_database_size_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbOid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let size: bigint = 0n;
  // Not needed for correctness, but avoid non-user-facing error message
  // later if the database doesn't exist.
  if (!SearchSysCacheExists(DATABASEOID, ObjectIdGetDatum(dbOid), 0, 0, 0)) {
    throw ereport(21, $c, 178, 'pg_database_size_oid')(errcode(67137668), errmsg("database with OID %u does not exist", dbOid));
  }
  size = calculate_database_size(dbOid);
  if (size === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int64GetDatum(size);
}

export function pg_database_size_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbName: NameData = DatumGetName(fcinfo.args[0].value);
  const dbOid: Oid = get_database_oid(dbName.data, false);
  let size: bigint = 0n;
  size = calculate_database_size(dbOid);
  if (size === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int64GetDatum(size);
}

/**
 * Calculate total size of tablespace. Returns -1 if the tablespace directory
 * cannot be found.
 */
export function calculate_tablespace_size(tblspcOid: Oid): bigint {
  let totalsize: bigint = 0n;
  let dirdesc: DIR = null;
  let direntry: dirent = null;
  let aclresult: AclResult = 0;
  // User must have privileges of pg_read_all_stats or have CREATE privilege
  // for target tablespace, either explicitly granted or implicitly because
  // it is default for current database.
  if (tblspcOid !== MyDatabaseTableSpace && !has_privs_of_role(GetUserId(), ROLE_PG_READ_ALL_STATS)) {
    aclresult = object_aclcheck(TableSpaceRelationId, tblspcOid, GetUserId(), 512n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_TABLESPACE, get_tablespace_name(tblspcOid));
    }
  }
  const tblspcPath = newBytes(1024);
  if (tblspcOid === DEFAULTTABLESPACE_OID) {
    pg_snprintf(tblspcPath, MAXPGPATH, "base");
  } else if (tblspcOid === GLOBALTABLESPACE_OID) {
    pg_snprintf(tblspcPath, MAXPGPATH, "global");
  } else {
    pg_snprintf(tblspcPath, MAXPGPATH, "%s/%u/%s", "pg_tblspc", tblspcOid, "PG_19_202610061");
  }
  dirdesc = AllocateDir(tblspcPath);
  if (dirdesc === null) {
    return -1n;
  }
  const pathname = newBytes(2048);
  while ((direntry = ReadDir(dirdesc, tblspcPath)) !== null) {
    CHECK_FOR_INTERRUPTS();
    if (strcmp(direntry.d_name, $(".")) === 0 || strcmp(direntry.d_name, $("..")) === 0) {
      continue;
    }
    pg_snprintf(pathname, 2048, "%s/%s", tblspcPath, direntry.d_name);
    const fst = new stat_();
    if (stat(pathname, fst) < 0) {
      if (errno === ENOENT) {
        continue;
      } else {
        throw ereport(21, $c, 264, 'calculate_tablespace_size')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", pathname));
      }
    }
    if ((fst.st_mode & 61440) === 16384) {
      totalsize = BigInt.asIntN(64, totalsize + db_dir_size(pathname));
    }
    totalsize = BigInt.asIntN(64, totalsize + BigInt(fst.st_size));
  }
  FreeDir(dirdesc);
  return totalsize;
}

export function pg_tablespace_size_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const tblspcOid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let size: bigint = 0n;
  // Not needed for correctness, but avoid non-user-facing error message
  // later if the tablespace doesn't exist.
  if (!SearchSysCacheExists(TABLESPACEOID, ObjectIdGetDatum(tblspcOid), 0, 0, 0)) {
    throw ereport(21, $c, 291, 'pg_tablespace_size_oid')(errcode(67137668), errmsg("tablespace with OID %u does not exist", tblspcOid));
  }
  size = calculate_tablespace_size(tblspcOid);
  if (size < 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int64GetDatum(size);
}

export function pg_tablespace_size_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const tblspcName: NameData = DatumGetName(fcinfo.args[0].value);
  const tblspcOid: Oid = get_tablespace_oid(tblspcName.data, false);
  let size: bigint = 0n;
  size = calculate_tablespace_size(tblspcOid);
  if (size < 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int64GetDatum(size);
}

/**
 * calculate size of (one fork of) a relation
 *
 * Note: we can safely apply this to temp tables of other sessions, so there
 * is no check here or at the call sites for that.
 */
export function calculate_relation_size(rfn: RelFileLocator, backend: ProcNumber, forknum: ForkNumber): bigint {
  let totalsize: bigint = 0n;
  let segcount: number = 0;
  let relationpath = RelPathStr.alloc();
  setPlain(relationpath, GetRelationPath(rfn.dbOid, rfn.spcOid, rfn.relNumber, backend, forknum), 72);
  const pathname = newBytes(1024);
  for (segcount = 0; ; segcount++) {
    CHECK_FOR_INTERRUPTS();
    if (segcount === 0) {
      pg_snprintf(pathname, MAXPGPATH, "%s", relationpath.str);
    } else {
      pg_snprintf(pathname, MAXPGPATH, "%s.%u", relationpath.str, segcount);
    }
    const fst = new stat_();
    if (stat(pathname, fst) < 0) {
      if (errno === ENOENT) {
        break;
      } else {
        throw ereport(21, $c, 353, 'calculate_relation_size')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", pathname));
      }
    }
    totalsize = BigInt.asIntN(64, totalsize + BigInt(fst.st_size));
  }
  return totalsize;
}

export function pg_relation_size(fcinfo: FunctionCallInfoBaseData): Datum {
  const relOid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const forkName: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let rel: RelationData = null;
  let size: bigint = 0n;
  rel = try_relation_open(relOid, AccessShareLock);
  // Before 9.2, we used to throw an error if the relation didn't exist, but
  // that makes queries like "SELECT pg_relation_size(oid) FROM pg_class"
  // less robust, because while we scan pg_class with an MVCC snapshot,
  // someone else might drop the table. It's better to return NULL for
  // already-dropped tables than throw an error and abort the whole query.
  if (rel === null) {
    fcinfo.isnull = true;
    return 0;
  }
  size = calculate_relation_size(rel.rd_locator, rel.rd_backend, forkname_to_number(text_to_cstring(forkName)));
  relation_close(rel, AccessShareLock);
  return Int64GetDatum(size);
}

/**
 * Calculate total on-disk size of a TOAST relation, including its indexes.
 * Must not be applied to non-TOAST relations.
 */
export function calculate_toast_table_size(toastrelid: Oid): bigint {
  let size: bigint = 0n;
  let toastRel: RelationData = null;
  let forkNum: ForkNumber = 0;
  let lc: ListCell = null;
  let indexlist: List = null;
  toastRel = relation_open(toastrelid, AccessShareLock);
  // toast heap size, including FSM and VM size
  for (forkNum = 0; (forkNum | 0) <= MAX_FORKNUM; forkNum++) {
    size = BigInt.asIntN(64, size + calculate_relation_size(toastRel.rd_locator, toastRel.rd_backend, forkNum));
  }
  // toast index size, including FSM and VM size
  indexlist = RelationGetIndexList(toastRel);
  // Size is calculated using all the indexes available
  for (let lc__state = { l: indexlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let toastIdxRel: RelationData = null;
    toastIdxRel = relation_open(lc.oid_value, AccessShareLock);
    for (forkNum = 0; (forkNum | 0) <= MAX_FORKNUM; forkNum++) {
      size = BigInt.asIntN(64, size + calculate_relation_size(toastIdxRel.rd_locator, toastIdxRel.rd_backend, forkNum));
    }
    relation_close(toastIdxRel, AccessShareLock);
  }
  list_free(indexlist);
  relation_close(toastRel, AccessShareLock);
  return size;
}

/**
 * Calculate total on-disk size of a given table,
 * including FSM and VM, plus TOAST table if any.
 * Indexes other than the TOAST table's index are not included.
 *
 * Note that this also behaves sanely if applied to an index or toast table;
 * those won't have attached toast tables, but they can have multiple forks.
 */
export function calculate_table_size(rel: RelationData): bigint {
  let size: bigint = 0n;
  let forkNum: ForkNumber = 0;
  // heap size, including FSM and VM
  for (forkNum = 0; (forkNum | 0) <= MAX_FORKNUM; forkNum++) {
    size = BigInt.asIntN(64, size + calculate_relation_size(rel.rd_locator, rel.rd_backend, forkNum));
  }
  // Size of toast relation
  if (rel.rd_rel.reltoastrelid !== 0) {
    size = BigInt.asIntN(64, size + calculate_toast_table_size(rel.rd_rel.reltoastrelid));
  }
  return size;
}

/**
 * Calculate total on-disk size of all indexes attached to the given table.
 *
 * Can be applied safely to an index, but you'll just get zero.
 */
export function calculate_indexes_size(rel: RelationData): bigint {
  let size: bigint = 0n;
  // Aggregate all indexes on the given relation
  if (rel.rd_rel.relhasindex) {
    const index_oids: List = RelationGetIndexList(rel);
    let cell: ListCell = null;
    for (let cell__state = { l: index_oids, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const idxOid: Oid = cell.oid_value;
      let idxRel: RelationData = null;
      let forkNum: ForkNumber = 0;
      idxRel = relation_open(idxOid, AccessShareLock);
      for (forkNum = 0; (forkNum | 0) <= MAX_FORKNUM; forkNum++) {
        size = BigInt.asIntN(64, size + calculate_relation_size(idxRel.rd_locator, idxRel.rd_backend, forkNum));
      }
      relation_close(idxRel, AccessShareLock);
    }
    list_free(index_oids);
  }
  return size;
}

export function pg_table_size(fcinfo: FunctionCallInfoBaseData): Datum {
  const relOid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let rel: RelationData = null;
  let size: bigint = 0n;
  rel = try_relation_open(relOid, AccessShareLock);
  if (rel === null) {
    fcinfo.isnull = true;
    return 0;
  }
  size = calculate_table_size(rel);
  relation_close(rel, AccessShareLock);
  return Int64GetDatum(size);
}

export function pg_indexes_size(fcinfo: FunctionCallInfoBaseData): Datum {
  const relOid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let rel: RelationData = null;
  let size: bigint = 0n;
  rel = try_relation_open(relOid, AccessShareLock);
  if (rel === null) {
    fcinfo.isnull = true;
    return 0;
  }
  size = calculate_indexes_size(rel);
  relation_close(rel, AccessShareLock);
  return Int64GetDatum(size);
}

/**
 * Compute the on-disk size of all files for the relation,
 * including heap data, index data, toast data, FSM, VM.
 */
export function calculate_total_relation_size(rel: RelationData): bigint {
  let size: bigint = 0n;
  // Aggregate the table size, this includes size of the heap, toast and
  // toast index with free space and visibility map
  size = calculate_table_size(rel);
  // Add size of all attached indexes as well
  size = BigInt.asIntN(64, size + calculate_indexes_size(rel));
  return size;
}

export function pg_total_relation_size(fcinfo: FunctionCallInfoBaseData): Datum {
  const relOid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let rel: RelationData = null;
  let size: bigint = 0n;
  rel = try_relation_open(relOid, AccessShareLock);
  if (rel === null) {
    fcinfo.isnull = true;
    return 0;
  }
  size = calculate_total_relation_size(rel);
  relation_close(rel, AccessShareLock);
  return Int64GetDatum(size);
}

/** formatting with size units */
export function pg_size_pretty(fcinfo: FunctionCallInfoBaseData): Datum {
  let size: bigint = DatumGetInt64(fcinfo.args[0].value);
  let unit: size_pretty_unit = null;
  const buf = newBytes(64);
  for (unit = firstOf(size_pretty_units); unit.name !== null; unit = size_pretty_unit.at(unit, 1)) {
    let bits: number = 0;
    const abs_size: bigint = size < 0n ? BigInt.asUintN(64, 0n - BigInt.asUintN(64, size)) : BigInt.asUintN(64, size);
    // Use this unit if there are no more units or the absolute size is
    // below the limit for the current unit.
    if (size_pretty_unit.at(unit, 1).name === null || abs_size < BigInt(unit.limit)) {
      if (unit.round) {
        size = BigInt.asIntN(64, size + BigInt(size < 0n ? -1 : 1)) / 2n;
      }
      pg_snprintf(buf, 64, "%ld %s", size, unit.name);
      break;
    }
    // Determine the number of bits to use to build the divisor.  We may
    // need to use 1 bit less than the difference between this and the
    // next unit if the next unit uses half rounding.  Or we may need to
    // shift an extra bit if this unit uses half rounding and the next one
    // does not.  We use division rather than shifting right by this
    // number of bits to ensure positive and negative values are rounded
    // in the same way.
    bits = size_pretty_unit.at(unit, 1).unitbits - unit.unitbits - +(size_pretty_unit.at(unit, 1).round === true) + +(unit.round === true) & 0xff;
    size = size / BigInt.asIntN(64, 1n << BigInt(bits & 63));
  }
  return cstring_to_text(buf) ?? 0;
}

export function numeric_to_cstring(n: NumericData): Ptr {
  const d: Datum = NumericGetDatum(n);
  return DatumGetCString(DirectFunctionCall1Coll(numeric_out, 0, d));
}

export function numeric_is_less(a: NumericData, b: NumericData): boolean {
  const da: Datum = NumericGetDatum(a);
  const db: Datum = NumericGetDatum(b);
  return DatumGetBool(DirectFunctionCall2Coll(numeric_lt, 0, da, db));
}

export function numeric_absolute(n: NumericData): NumericData {
  const d: Datum = NumericGetDatum(n);
  let result: Datum = 0;
  result = DirectFunctionCall1Coll(numeric_abs, 0, d);
  return DatumGetNumeric(result);
}

export function numeric_half_rounded(n: NumericData): NumericData {
  let d: Datum = NumericGetDatum(n);
  let zero: Datum = 0;
  let one: Datum = 0;
  let two: Datum = 0;
  let result: Datum = 0;
  zero = NumericGetDatum(int64_to_numeric(0n));
  one = NumericGetDatum(int64_to_numeric(1n));
  two = NumericGetDatum(int64_to_numeric(2n));
  if (DatumGetBool(DirectFunctionCall2Coll(numeric_ge, 0, d, zero))) {
    d = DirectFunctionCall2Coll(numeric_add, 0, d, one);
  } else {
    d = DirectFunctionCall2Coll(numeric_sub, 0, d, one);
  }
  result = DirectFunctionCall2Coll(numeric_div_trunc, 0, d, two);
  return DatumGetNumeric(result);
}

export function numeric_truncated_divide(n: NumericData, divisor: bigint): NumericData {
  const d: Datum = NumericGetDatum(n);
  let divisor_numeric: Datum = 0;
  let result: Datum = 0;
  divisor_numeric = NumericGetDatum(int64_to_numeric(divisor));
  result = DirectFunctionCall2Coll(numeric_div_trunc, 0, d, divisor_numeric);
  return DatumGetNumeric(result);
}

export function pg_size_pretty_numeric(fcinfo: FunctionCallInfoBaseData): Datum {
  let size: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let result: Ptr = null;
  let unit: size_pretty_unit = null;
  for (unit = firstOf(size_pretty_units); unit.name !== null; unit = size_pretty_unit.at(unit, 1)) {
    let shiftby: number = 0;
    // use this unit if there are no more units or we're below the limit
    if (size_pretty_unit.at(unit, 1).name === null || numeric_is_less(numeric_absolute(size), int64_to_numeric(BigInt(unit.limit)))) {
      if (unit.round) {
        size = numeric_half_rounded(size);
      }
      result = psprintf("%s %s", numeric_to_cstring(size), unit.name);
      break;
    }
    // Determine the number of bits to use to build the divisor.  We may
    // need to use 1 bit less than the difference between this and the
    // next unit if the next unit uses half rounding.  Or we may need to
    // shift an extra bit if this unit uses half rounding and the next one
    // does not.
    shiftby = size_pretty_unit.at(unit, 1).unitbits - unit.unitbits - +(size_pretty_unit.at(unit, 1).round === true) + +(unit.round === true) >>> 0;
    size = numeric_truncated_divide(size, BigInt.asIntN(64, 1n << BigInt(shiftby & 63)));
  }
  return cstring_to_text(result) ?? 0;
}

/** Convert a human-readable size to a size in bytes */
export function pg_size_bytes(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const arg: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let str: Ptr = null;
  let strptr$: Mem = null, strptr = 0;
  let endptr$: Mem = null, endptr = 0;
  let saved_char: number = 0;
  let num: NumericData = null;
  let result: bigint = 0n;
  let have_digits: boolean = false;
  str = text_to_cstring(arg);
  // Skip leading whitespace
  strptr$ = memOf(str), strptr = offOf(str);
  while (__ctype_b_loc()[0][strptr$.i8[strptr] & 0xff] & _ISspace) {
    strptr++;
  }
  // Check that we have a valid number and determine where it ends
  endptr$ = strptr$, endptr = strptr;
  // Part (1): sign
  if (endptr$.i8[endptr] === 45 /* '-' */ || endptr$.i8[endptr] === 43 /* '+' */) {
    endptr++;
  }
  // Part (2): main digit string
  if (__ctype_b_loc()[0][endptr$.i8[endptr] & 0xff] & _ISdigit) {
    have_digits = true;
    do {
      endptr++;
    } while (__ctype_b_loc()[0][endptr$.i8[endptr] & 0xff] & _ISdigit);
  }
  // Part (3): optional decimal point and fractional digits
  if (endptr$.i8[endptr] === 46 /* '.' */) {
    endptr++;
    if (__ctype_b_loc()[0][endptr$.i8[endptr] & 0xff] & _ISdigit) {
      have_digits = true;
      do {
        endptr++;
      } while (__ctype_b_loc()[0][endptr$.i8[endptr] & 0xff] & _ISdigit);
    }
  }
  // Complain if we don't have a valid number at this point
  if (!have_digits) {
    throw ereport(21, $c, 780, 'pg_size_bytes')(errcode(50856066), errmsg("invalid size: \"%s\"", str));
  }
  // Part (4): optional exponent
  if (endptr$.i8[endptr] === 101 /* 'e' */ || endptr$.i8[endptr] === 69 /* 'E' */) {
    let exponent: number = 0;
    const cp = [null] as Arr<Ptr>;
    // Note we might one day support EB units, so if what follows 'E'
    // isn't a number, just treat it all as a unit to be parsed.
    exponent = strtol(ptrTo(endptr$, endptr + 1), cp, 10); // Silence -Wunused-result warnings
    if (cp[0].$o > endptr + 1) {
      endptr$ = memOf($tmp = cp[0]), endptr = offOf($tmp);
    }
  }
  // Parse the number, saving the next character, which may be the first
  // character of the unit string.
  saved_char = endptr$.i8[endptr];
  endptr$.i8[endptr] = 0 /* \x0 */;
  num = DatumGetNumeric(DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum(ptrTo(strptr$, strptr)), ObjectIdGetDatum(0), Int32GetDatum(-1)));
  endptr$.i8[endptr] = saved_char;
  // Skip whitespace between number and unit
  strptr$ = endptr$, strptr = endptr;
  while (__ctype_b_loc()[0][strptr$.i8[strptr] & 0xff] & _ISspace) {
    strptr++;
  }
  // Handle possible unit
  if (strptr$.i8[strptr] !== 0 /* \x0 */) {
    let unit: size_pretty_unit = null;
    let multiplier: bigint = 0n;
    // Trim any trailing whitespace
    endptr$ = memOf($tmp = str.$add(VARSIZE_ANY_EXHDR(arg) + -1)), endptr = offOf($tmp);
    while (__ctype_b_loc()[0][endptr$.i8[endptr] & 0xff] & _ISspace) {
      endptr--;
    }
    endptr++;
    endptr$.i8[endptr] = 0 /* \x0 */;
    for (unit = firstOf(size_pretty_units); unit.name !== null; unit = size_pretty_unit.at(unit, 1)) {
      // Parse the unit case-insensitively
      if (pg_strcasecmp(ptrTo(strptr$, strptr), unit.name) === 0) {
        break;
      }
    }
    // If not found, look in table of aliases
    if (unit.name === null) {
      for (let a: size_bytes_unit_alias = firstOf(size_bytes_aliases); a.alias !== null; a = size_bytes_unit_alias.at(a, 1)) {
        if (pg_strcasecmp(ptrTo(strptr$, strptr), a.alias) === 0) {
          unit = size_pretty_units[a.unit_index];
          break;
        }
      }
    }
    // Verify we found a valid unit in the loop above
    if (unit.name === null) {
      throw ereport(21, $c, 856, 'pg_size_bytes')(errcode(50856066), errmsg("invalid size: \"%s\"", text_to_cstring(arg)), errdetail("Invalid size unit: \"%s\".", ptrTo(strptr$, strptr)), errhint("Valid units are \"bytes\", \"B\", \"kB\", \"MB\", \"GB\", \"TB\", and \"PB\"."));
    }
    multiplier = BigInt.asIntN(64, 1n << BigInt(unit.unitbits & 63));
    if (multiplier > 1n) {
      let mul_num: NumericData = null;
      mul_num = int64_to_numeric(multiplier);
      num = DatumGetNumeric(DirectFunctionCall2Coll(numeric_mul, 0, NumericGetDatum(mul_num), NumericGetDatum(num)));
    }
  }
  result = DatumGetInt64(DirectFunctionCall1Coll(numeric_int8, 0, NumericGetDatum(num)));
  return Int64GetDatum(result);
}

/**
 * Get the filenode of a relation
 *
 * This is expected to be used in queries like
 *   SELECT pg_relation_filenode(oid) FROM pg_class;
 * That leads to a couple of choices.  We work from the pg_class row alone
 * rather than actually opening each relation, for efficiency.  We don't
 * fail if we can't find the relation --- some rows might be visible in
 * the query's MVCC snapshot even though the relations have been dropped.
 * (Note: we could avoid using the catcache, but there's little point
 * because the relation mapper also works "in the now".)  We also don't
 * fail if the relation doesn't have storage.  In all these cases it
 * seems better to quietly return NULL.
 */
export function pg_relation_filenode(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: RelFileNumber = 0;
  let tuple: HeapTupleData = null;
  let relform: FormData_pg_class = null;
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tuple === null) {
    fcinfo.isnull = true;
    return 0;
  }
  relform = FormData_pg_class.of(GETSTRUCT(tuple));
  if (relform.relkind === 114 /* 'r' */ || relform.relkind === 105 /* 'i' */ || relform.relkind === 83 /* 'S' */ || relform.relkind === 116 /* 't' */ || relform.relkind === 109 /* 'm' */) {
    if (relform.relfilenode) {
      result = relform.relfilenode;
    } else {
      // Consult the relation mapper
      result = RelationMapOidToFilenumber(relid, relform.relisshared);
    }
  } else {
    // no storage, return NULL
    result = InvalidRelFileNumber;
  }
  ReleaseSysCache(tuple);
  if (result === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return ObjectIdGetDatum(result);
}

/**
 * Get the relation via (reltablespace, relfilenumber)
 *
 * This is expected to be used when somebody wants to match an individual file
 * on the filesystem back to its table. That's not trivially possible via
 * pg_class, because that doesn't contain the relfilenumbers of shared and nailed
 * tables.
 *
 * We don't fail but return NULL if we cannot find a mapping.
 *
 * Temporary relations are not detected, returning NULL (see
 * RelidByRelfilenumber() for the reasons).
 *
 * InvalidOid can be passed instead of the current database's default
 * tablespace.
 */
export function pg_filenode_relation(fcinfo: FunctionCallInfoBaseData): Datum {
  const reltablespace: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const relfilenumber: RelFileNumber = DatumGetObjectId(fcinfo.args[1].value);
  let heaprel: Oid = 0;
  // test needed so RelidByRelfilenumber doesn't misbehave
  if (relfilenumber === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  heaprel = RelidByRelfilenumber(reltablespace, relfilenumber);
  if (heaprel === 0) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return ObjectIdGetDatum(heaprel);
  }
}

/**
 * Get the pathname (relative to $PGDATA) of a relation
 *
 * See comments for pg_relation_filenode.
 */
export function pg_relation_filepath(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let tuple: HeapTupleData = null;
  let relform: FormData_pg_class = null;
  let backend: ProcNumber = 0;
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tuple === null) {
    fcinfo.isnull = true;
    return 0;
  }
  relform = FormData_pg_class.of(GETSTRUCT(tuple));
  const rlocator = RelFileLocator.alloc();
  if (relform.relkind === 114 /* 'r' */ || relform.relkind === 105 /* 'i' */ || relform.relkind === 83 /* 'S' */ || relform.relkind === 116 /* 't' */ || relform.relkind === 109 /* 'm' */) {
    // This logic should match RelationInitPhysicalAddr
    if (relform.reltablespace) {
      rlocator.spcOid = relform.reltablespace;
    } else {
      rlocator.spcOid = MyDatabaseTableSpace;
    }
    if (rlocator.spcOid === GLOBALTABLESPACE_OID) {
      rlocator.dbOid = InvalidOid;
    } else {
      rlocator.dbOid = MyDatabaseId;
    }
    if (relform.relfilenode) {
      rlocator.relNumber = relform.relfilenode;
    } else {
      // Consult the relation mapper
      rlocator.relNumber = RelationMapOidToFilenumber(relid, relform.relisshared);
    }
  } else {
    // no storage, return NULL
    rlocator.relNumber = InvalidRelFileNumber;
    // some compilers generate warnings without these next two lines
    rlocator.dbOid = InvalidOid;
    rlocator.spcOid = InvalidOid;
  }
  if (rlocator.relNumber === 0) {
    ReleaseSysCache(tuple);
    fcinfo.isnull = true;
    return 0;
  }
  // Determine owning backend.
  switch (relform.relpersistence) {
    case RELPERSISTENCE_UNLOGGED:
    case RELPERSISTENCE_PERMANENT:
      backend = -1;
      break;
    case RELPERSISTENCE_TEMP:
      if (isTempOrTempToastNamespace(relform.relnamespace)) {
        backend = ParallelLeaderProcNumber === -1 ? MyProcNumber : ParallelLeaderProcNumber;
      } else {
        // Do it the hard way.
        backend = GetTempNamespaceProcNumber(relform.relnamespace);
      }
      break;
    default:
      throw elog(21, $c, 1036, 'pg_relation_filepath')("invalid relpersistence: %c", relform.relpersistence);
      backend = -1; // placate compiler
      break;
  }
  ReleaseSysCache(tuple);
  let path = RelPathStr.alloc();
  setPlain(path, GetRelationPath(rlocator.dbOid, rlocator.spcOid, rlocator.relNumber, backend, MAIN_FORKNUM), 72);
  return cstring_to_text(path.str) ?? 0;
}
