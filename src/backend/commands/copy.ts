// copy.c
//   Implements the COPY utility command
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/copy.c
import { table_close, table_openrv } from '../access/table/table.ts';
import { XactReadOnly } from '../access/transam/xact.ts';
import { BeginCopyFrom, CopyFrom, EndCopyFrom } from './copyfrom.ts';
import { BeginCopyTo, DoCopyTo, EndCopyTo } from './copyto.ts';
import { defGetBoolean, defGetInt64, defGetString, errorConflictingDefElem } from './define.ts';
import { ExecCheckPermissions } from '../executor/execMain.ts';
import { bms_add_member, bms_add_range, bms_del_member, bms_is_member, bms_next_member } from '../nodes/bitmapset.ts';
import { lappend, lappend_int, list_make1_impl, list_member_int } from '../nodes/list.ts';
import { makeRangeVar, make_ands_implicit } from '../nodes/makefuncs.ts';
import { fix_opfuncids } from '../nodes/nodeFuncs.ts';
import { canonicalize_qual } from '../optimizer/prep/prepqual.ts';
import { eval_const_expressions } from '../optimizer/util/clauses.ts';
import { pull_varattnos } from '../optimizer/util/var.ts';
import { coerce_to_boolean } from '../parser/parse_coerce.ts';
import { assign_expr_collations } from '../parser/parse_collate.ts';
import { transformExpr } from '../parser/parse_expr.ts';
import { parser_errposition } from '../parser/parse_node.ts';
import { addNSItemToQuery, addRangeTableEntryForRelation } from '../parser/parse_relation.ts';
import { PreventCommandIfReadOnly } from '../tcop/utility.ts';
import { has_privs_of_role } from '../utils/adt/acl.ts';
import { namestrcmp } from '../utils/adt/name.ts';
import { pg_strtoint32_safe, pg_strtoint64 } from '../utils/adt/numutils.ts';
import { get_attname, get_namespace_name } from '../utils/cache/lsyscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { check_enable_rls } from '../utils/misc/rls.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { pg_char_to_encoding_private } from '../../common/encnames.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../include/access/sysattr.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../include/access/tupdesc.inline.ts';
import { ROLE_PG_EXECUTE_SERVER_PROGRAM, ROLE_PG_READ_SERVER_FILES, ROLE_PG_WRITE_SERVER_FILES } from '../../include/catalog/pg_authid_d.ts';
import { RELKIND_PARTITIONED_TABLE } from '../../include/catalog/pg_class_d.ts';
import { COPY_FORMAT_BINARY, COPY_FORMAT_CSV, COPY_FORMAT_JSON, COPY_FORMAT_TEXT, COPY_HEADER_FALSE, COPY_HEADER_MATCH, COPY_HEADER_TRUE, COPY_LOG_VERBOSITY_DEFAULT, COPY_LOG_VERBOSITY_SILENT, COPY_LOG_VERBOSITY_VERBOSE, COPY_ON_ERROR_IGNORE, COPY_ON_ERROR_SET_NULL, COPY_ON_ERROR_STOP, CopyFormatOptions } from '../../include/commands/copy.ts';
import { ErrorSaveContext } from '../../include/nodes/miscnodes.ts';
import { T_A_Star, T_ColumnRef, T_ErrorSaveContext, T_Integer, T_List, T_RawStmt, T_ResTarget, T_SelectStmt, T_String } from '../../include/nodes/nodes.ts';
import { ACL_INSERT, ACL_SELECT, A_Star, ColumnRef, RawStmt, ResTarget, SelectStmt } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_make_ptr_cell } from '../../include/nodes/pg_list.inline.ts';
import { EXPR_KIND_COPY_WHERE } from '../../include/parser/parse_node.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessShareLock, NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { RLS_ENABLED } from '../../include/utils/rls.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Ptr, makeNode, toInt16 } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { strchr, strcmp, strlen, strncmp } from '../../runtime/libc.ts';
import type { CopyToStateData } from './copyto.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { CompactAttribute, TupleDescData } from '../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { CopyLogVerbosityChoice, CopyOnErrorChoice } from '../../include/commands/copy.ts';
import type { CopyFromStateData } from '../../include/commands/copyfrom_internal.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { CopyStmt, DefElem, RTEPermissionInfo } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Expr, RangeVar } from '../../include/nodes/primnodes.ts';
import type { Integer, String } from '../../include/nodes/value.ts';
import type { ParseNamespaceItem, ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'copy.c';

/**
 *  DoCopy executes the SQL COPY statement
 *
 * Either unload or reload contents of table <relation>, depending on <from>.
 * (<from> = true means we are inserting into the table.)  In the "TO" case
 * we also support copying the output of an arbitrary SELECT, INSERT, UPDATE
 * or DELETE query.
 *
 * If <pipe> is false, transfer is between the table and the file named
 * <filename>.  Otherwise, transfer is between the table and our regular
 * input/output stream. The latter could be either stdin/stdout or a
 * socket, depending on whether we're running under Postmaster control.
 *
 * Do not allow a Postgres user without the 'pg_read_server_files' or
 * 'pg_write_server_files' role to read from or write to a file.
 *
 * Do not allow the copy if user doesn't have proper permission to access
 * the table or the specifically requested columns.
 */
export function DoCopy(pstate: ParseState, stmt: CopyStmt, stmt_location: number, stmt_len: number, processed: Arr<bigint>): void {
  const is_from: boolean = stmt.is_from;
  const pipe: boolean = stmt.filename === null;
  let rel: RelationData = null;
  let relid: Oid = 0;
  let query: RawStmt = null;
  let whereClause: Node = null;
  // Disallow COPY to/from file or program except to users with the
  // appropriate role.
  if (!pipe) {
    if (stmt.is_program) {
      if (!has_privs_of_role(GetUserId(), ROLE_PG_EXECUTE_SERVER_PROGRAM)) {
        throw ereport(21, $c, 84, 'DoCopy')(errcode(16797828), errmsg("permission denied to COPY to or from an external program"), errdetail("Only roles with privileges of the \"%s\" role may COPY to or from an external program.", "pg_execute_server_program"), errhint("Anyone can COPY to stdout or from stdin. psql's \\copy command also works for anyone."));
      }
    } else {
      if (is_from && !has_privs_of_role(GetUserId(), ROLE_PG_READ_SERVER_FILES)) {
        throw ereport(21, $c, 95, 'DoCopy')(errcode(16797828), errmsg("permission denied to COPY from a file"), errdetail("Only roles with privileges of the \"%s\" role may COPY from a file.", "pg_read_server_files"), errhint("Anyone can COPY to stdout or from stdin. psql's \\copy command also works for anyone."));
      }
      if (!is_from && !has_privs_of_role(GetUserId(), ROLE_PG_WRITE_SERVER_FILES)) {
        throw ereport(21, $c, 104, 'DoCopy')(errcode(16797828), errmsg("permission denied to COPY to a file"), errdetail("Only roles with privileges of the \"%s\" role may COPY to a file.", "pg_write_server_files"), errhint("Anyone can COPY to stdout or from stdin. psql's \\copy command also works for anyone."));
      }
    }
  }
  if (stmt.relation) {
    const lockmode: LOCKMODE = is_from ? RowExclusiveLock : AccessShareLock;
    let nsitem: ParseNamespaceItem = null;
    let perminfo: RTEPermissionInfo = null;
    let tupDesc: TupleDescData = null;
    let attnums: List = null;
    let cur: ListCell = null;
    // Open and lock the relation, using the appropriate lock type.
    rel = table_openrv(stmt.relation, lockmode);
    relid = rel.rd_id;
    nsitem = addRangeTableEntryForRelation(pstate, rel, lockmode, null, false, false);
    perminfo = nsitem.p_perminfo;
    perminfo.requiredPerms = BigInt.asUintN(64, BigInt(is_from ? ACL_INSERT : ACL_SELECT));
    if (stmt.whereClause) {
      const expr_attrs = [null] as Arr<Bitmapset>;
      let i: number = 0;
      // Add nsitem to query namespace
      addNSItemToQuery(pstate, nsitem, false, true, true);
      // Transform the raw expression tree
      whereClause = transformExpr(pstate, stmt.whereClause, EXPR_KIND_COPY_WHERE);
      // Make sure it yields a boolean result
      whereClause = coerce_to_boolean(pstate, whereClause, $("WHERE"));
      // We have to fix its collations too
      assign_expr_collations(pstate, whereClause);
      // Identify all columns used in the WHERE clause's expression.  If
      // there's a whole-row reference, replace it with a range of all
      // the user columns (caution: that'll include dropped columns).
      pull_varattnos(whereClause, 1, expr_attrs);
      if (bms_is_member(0 - FirstLowInvalidHeapAttributeNumber, expr_attrs[0])) {
        expr_attrs[0] = bms_add_range(expr_attrs[0], 1 - FirstLowInvalidHeapAttributeNumber, rel.rd_rel.relnatts - FirstLowInvalidHeapAttributeNumber);
        expr_attrs[0] = bms_del_member(expr_attrs[0], 0 - FirstLowInvalidHeapAttributeNumber);
      }
      // Now we can scan each column needed in the WHERE clause
      i = -1;
      while ((i = bms_next_member(expr_attrs[0], i)) >= 0) {
        const attno: AttrNumber = toInt16(i + FirstLowInvalidHeapAttributeNumber);
        let att: FormData_pg_attribute = null; // removed above
        // Prohibit system columns in the WHERE clause.  They won't
        // have been filled yet when the filtering happens.  (We could
        // allow tableoid, but right now it isn't really useful: it
        // will read as the target table's OID.  Any conceivable use
        // for such a WHERE clause would probably wish it to read as
        // the target partition's OID, which is not known yet.
        // Disallow it to keep flexibility to change that sometime.)
        if (attno < 0) {
          throw ereport(21, $c, 186, 'DoCopy')(errcode(393348), errmsg("system columns are not supported in COPY FROM WHERE conditions"), errdetail("Column \"%s\" is a system column.", get_attname(rel.rd_id, attno, false)));
        }
        // Prohibit generated columns in the WHERE clause.  Stored
        // generated columns are not yet computed when the filtering
        // happens.  Virtual generated columns could probably work (we
        // would need to expand them somewhere around here), but for
        // now we keep them consistent with the stored variant.
        att = TupleDescAttr(rel.rd_att, attno - 1);
        if (att.attgenerated !== 0 && !att.attisdropped) {
          throw ereport(21, $c, 201, 'DoCopy')(errcode(393348), errmsg("generated columns are not supported in COPY FROM WHERE conditions"), errdetail("Column \"%s\" is a generated column.", get_attname(rel.rd_id, attno, false)));
        }
      }
      // Reduce WHERE clause to standard list-of-AND-terms form
      whereClause = eval_const_expressions(null, whereClause);
      whereClause = canonicalize_qual(whereClause as any as Expr, false) as any as Node;
      whereClause = make_ands_implicit(whereClause as any as Expr) as any as Node;
      fix_opfuncids(whereClause);
    }
    tupDesc = rel.rd_att;
    attnums = CopyGetAttnums(tupDesc, rel, stmt.attlist);
    for (let cur__state = { l: attnums, i: 0 } as ForEachState; cur__state.l !== null && cur__state.i < cur__state.l.length ? (cur = ListCell.at(cur__state.l.elements, cur__state.i), 1) : (cur = null, 0); cur__state.i++) {
      let attno: number = 0;
      let bms: Arr<Bitmapset> = null;
      attno = cur.int_value - FirstLowInvalidHeapAttributeNumber;
      bms = is_from ? perminfo.insertedCols$ : perminfo.selectedCols$;
      bms[0] = bms_add_member(bms[0], attno);
    }
    ExecCheckPermissions(pstate.p_rtable, list_make1_impl(T_List, list_make_ptr_cell(perminfo)), true);
    // Permission check for row security policies.
    //
    // check_enable_rls will ereport(ERROR) if the user has requested
    // something invalid and will otherwise indicate if we should enable
    // RLS (returns RLS_ENABLED) or not for this COPY statement.
    //
    // If the relation has a row security policy and we are to apply it
    // then perform a "query" copy and allow the normal query processing
    // to handle the policies.
    //
    // If RLS is not enabled for this, then just fall through to the
    // normal non-filtering relation handling.
    if (check_enable_rls(relid, InvalidOid, false) === RLS_ENABLED) {
      let select: SelectStmt = null;
      let cr: ColumnRef = null;
      let target: ResTarget = null;
      let from: RangeVar = null;
      let targetList: List = null;
      if (is_from) {
        throw ereport(21, $c, 253, 'DoCopy')(errcode(1088), errmsg("COPY FROM not supported with row-level security"), errhint("Use INSERT statements instead."));
      }
      // Build target list
      //
      // If no columns are specified in the attribute list of the COPY
      // command, then the target list is 'all' columns. Therefore, '*'
      // should be used as the target list for the resulting SELECT
      // statement.
      //
      // In the case that columns are specified in the attribute list,
      // create a ColumnRef and ResTarget for each column and add them
      // to the target list for the resulting SELECT statement.
      if (stmt.attlist === null) {
        cr = makeNode(ColumnRef, T_ColumnRef);
        cr.fields = list_make1_impl(T_List, list_make_ptr_cell(makeNode(A_Star, T_A_Star)));
        cr.location = -1;
        target = makeNode(ResTarget, T_ResTarget);
        target.name = null;
        target.indirection = null;
        target.val = cr as any as Node;
        target.location = -1;
        targetList = list_make1_impl(T_List, list_make_ptr_cell(target));
      } else {
        let lc: ListCell = null;
        for (let lc__state = { l: stmt.attlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          // Build the ColumnRef for each column.  The ColumnRef
          // 'fields' property is a String node that corresponds to
          // the column name respectively.
          cr = makeNode(ColumnRef, T_ColumnRef);
          cr.fields = list_make1_impl(T_List, list_make_ptr_cell(lc.ptr_value));
          cr.location = -1;
          // Build the ResTarget and add the ColumnRef to it.
          target = makeNode(ResTarget, T_ResTarget);
          target.name = null;
          target.indirection = null;
          target.val = cr as any as Node;
          target.location = -1;
          // Add each column to the SELECT statement's target list
          targetList = lappend(targetList, target);
        }
      }
      // Build RangeVar for from clause, fully qualified based on the
      // relation which we have opened and locked.  Use "ONLY" so that
      // COPY retrieves rows from only the target table not any
      // inheritance children, the same as when RLS doesn't apply.
      //
      // However, when copying data from a partitioned table, we don't
      // use "ONLY", since we need to retrieve rows from its descendant
      // tables too.
      from = makeRangeVar(get_namespace_name(rel.rd_rel.relnamespace), pstrdup(rel.rd_rel.relname.data), -1);
      from.inh = rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE;
      // Build query
      select = makeNode(SelectStmt, T_SelectStmt);
      select.targetList = targetList;
      select.fromClause = list_make1_impl(T_List, list_make_ptr_cell(from));
      query = makeNode(RawStmt, T_RawStmt);
      query.stmt = select as any as Node;
      query.stmt_location = stmt_location;
      query.stmt_len = stmt_len;
      // Close the relation for now, but keep the lock on it to prevent
      // changes between now and when we start the query-based COPY.
      //
      // We'll reopen it later as part of the query-based COPY.
      table_close(rel, NoLock);
      rel = null;
    }
  } else {
    query = makeNode(RawStmt, T_RawStmt);
    query.stmt = stmt.query;
    query.stmt_location = stmt_location;
    query.stmt_len = stmt_len;
    relid = InvalidOid;
    rel = null;
  }
  if (is_from) {
    let cstate: CopyFromStateData = null;
    // check read-only transaction and parallel mode
    if (XactReadOnly && !rel.rd_islocaltemp) {
      PreventCommandIfReadOnly($("COPY FROM"));
    }
    cstate = BeginCopyFrom(pstate, rel, whereClause, stmt.filename, stmt.is_program, null, stmt.attlist, stmt.options);
    processed[0] = CopyFrom(cstate); // copy from file to database
    EndCopyFrom(cstate);
  } else {
    let cstate: CopyToStateData = null;
    cstate = BeginCopyTo(pstate, rel, query, relid, stmt.filename, stmt.is_program, null, stmt.attlist, stmt.options);
    processed[0] = DoCopyTo(cstate); // copy from database to file
    EndCopyTo(cstate);
  }
  if (rel !== null) {
    table_close(rel, NoLock);
  }
}

/**
 * Extract the CopyFormatOptions.header_line value from a DefElem.
 *
 * Parses the HEADER option for COPY, which can be a boolean, an integer greater
 * than or equal to zero (number of lines to skip), or the special value
 * "match".
 */
export function defGetCopyHeaderOption(def: DefElem, is_from: boolean): number {
  let ival: number = COPY_HEADER_FALSE;
  // If no parameter value given, assume "true" is meant.
  if (def.arg === null) {
    return COPY_HEADER_TRUE;
  }
  // Allow an integer value greater than or equal to zero (integers
  // specified as strings are also accepted, mainly for file_fdw foreign
  // table options), "true", "false", "on", "off", or "match".
  switch (def.arg.type) {
    case T_Integer:
      ival = (def.arg as any as Integer).ival;
      break;
    default:
      {
        const sval: Ptr = defGetString(def);
        // The set of strings accepted here should match up with the
        // grammar's opt_boolean_or_string production.
        if (pg_strcasecmp(sval, $("true")) === 0) {
          return COPY_HEADER_TRUE;
        }
        if (pg_strcasecmp(sval, $("false")) === 0) {
          return COPY_HEADER_FALSE;
        }
        if (pg_strcasecmp(sval, $("on")) === 0) {
          return COPY_HEADER_TRUE;
        }
        if (pg_strcasecmp(sval, $("off")) === 0) {
          return COPY_HEADER_FALSE;
        }
        if (pg_strcasecmp(sval, $("match")) === 0) {
          if (!is_from) {
            throw ereport(21, $c, 437, 'defGetCopyHeaderOption')(errcode(1088), errmsg("cannot use \"%s\" with HEADER in COPY TO", sval));
          }
          return COPY_HEADER_MATCH;
        } else {
          const escontext = new ErrorSaveContext();
          escontext.type = T_ErrorSaveContext;
          // Check if the header is a valid integer
          ival = pg_strtoint32_safe(sval, escontext as any as Node);
          if (escontext.error_occurred) {
            throw ereport(21, $c, 450, 'defGetCopyHeaderOption')(errcode(16801924), errmsg("%s requires a Boolean value, an integer value greater than or equal to zero, or the string \"%s\"", def.defname, "match"));
          }
          // - translator: first %s is the name of a COPY option, e.g. ON_ERROR,
          // second %s is the special value "match" for that option
        }
      }
      break;
  }
  if (ival < 0) {
    throw ereport(21, $c, 464, 'defGetCopyHeaderOption')(errcode(50856066), errmsg("a negative integer value cannot be specified for %s", def.defname));
  }
  if (!is_from && ival > 1) {
    throw ereport(21, $c, 470, 'defGetCopyHeaderOption')(errcode(1088), errmsg("cannot use multi-line header in COPY TO"));
  }
  return ival;
}

/** Extract a CopyOnErrorChoice value from a DefElem. */
export function defGetCopyOnErrorChoice(def: DefElem, pstate: ParseState, is_from: boolean): CopyOnErrorChoice {
  const sval: Ptr = defGetString(def);
  if (!is_from) {
    throw ereport(21, $c, 486, 'defGetCopyOnErrorChoice')(errcode(50856066), errmsg("COPY %s cannot be used with %s", "ON_ERROR", "COPY TO"), parser_errposition(pstate, def.location));
  }
  // - translator: first %s is the name of a COPY option, e.g. ON_ERROR,
  // second %s is a COPY with direction, e.g. COPY TO
  if (pg_strcasecmp(sval, $("stop")) === 0) {
    return COPY_ON_ERROR_STOP;
  }
  if (pg_strcasecmp(sval, $("ignore")) === 0) {
    return COPY_ON_ERROR_IGNORE;
  }
  if (pg_strcasecmp(sval, $("set_null")) === 0) {
    return COPY_ON_ERROR_SET_NULL;
  }
  throw ereport(21, $c, 500, 'defGetCopyOnErrorChoice')(errcode(50856066), errmsg("COPY %s \"%s\" not recognized", "ON_ERROR", sval), parser_errposition(pstate, def.location));
  // - translator: first %s is the name of a COPY option, e.g. ON_ERROR
  return COPY_ON_ERROR_STOP; // keep compiler quiet
}

/**
 * Extract REJECT_LIMIT value from a DefElem.
 *
 * REJECT_LIMIT can be specified in two ways: as an int64 for the COPY command
 * option or as a single-quoted string for the foreign table option using
 * file_fdw. Therefore this function needs to handle both formats.
 */
export function defGetCopyRejectLimitOption(def: DefElem): bigint {
  let reject_limit: bigint = 0n;
  if (def.arg === null) {
    throw ereport(21, $c, 521, 'defGetCopyRejectLimitOption')(errcode(16801924), errmsg("%s requires a numeric value", def.defname));
  } else if (def.arg.type === T_String) {
    reject_limit = pg_strtoint64((def.arg as any as String).sval);
  } else {
    reject_limit = defGetInt64(def);
  }
  if (reject_limit <= 0n) {
    throw ereport(21, $c, 531, 'defGetCopyRejectLimitOption')(errcode(50856066), errmsg("REJECT_LIMIT (%ld) must be greater than zero", reject_limit));
  }
  return reject_limit;
}

/** Extract a CopyLogVerbosityChoice value from a DefElem. */
export function defGetCopyLogVerbosityChoice(def: DefElem, pstate: ParseState): CopyLogVerbosityChoice {
  let sval: Ptr = null;
  // Allow "silent", "default", or "verbose" values.
  sval = defGetString(def);
  if (pg_strcasecmp(sval, $("silent")) === 0) {
    return 4294967295;
  }
  if (pg_strcasecmp(sval, $("default")) === 0) {
    return COPY_LOG_VERBOSITY_DEFAULT;
  }
  if (pg_strcasecmp(sval, $("verbose")) === 0) {
    return COPY_LOG_VERBOSITY_VERBOSE;
  }
  throw ereport(21, $c, 558, 'defGetCopyLogVerbosityChoice')(errcode(50856066), errmsg("COPY %s \"%s\" not recognized", "LOG_VERBOSITY", sval), parser_errposition(pstate, def.location));
  // - translator: first %s is the name of a COPY option, e.g. ON_ERROR
  return COPY_LOG_VERBOSITY_DEFAULT; // keep compiler quiet
}

/**
 * Process the statement option list for COPY.
 *
 * Scan the options list (a list of DefElem) and transpose the information
 * into *opts_out, applying appropriate error checking.
 *
 * If 'opts_out' is not NULL, it is assumed to be filled with zeroes initially.
 *
 * This is exported so that external users of the COPY API can sanity-check
 * a list of options.  In that usage, 'opts_out' can be passed as NULL and
 * the collected data is just leaked until CurrentMemoryContext is reset.
 *
 * Note that additional checking, such as whether column names listed in FORCE
 * QUOTE actually exist, has to be applied later.  This just checks for
 * self-consistency of the options list.
 */
export function ProcessCopyOptions(pstate: ParseState, opts_out: CopyFormatOptions, is_from: boolean, options: List): void {
  let format_specified: boolean = false;
  let freeze_specified: boolean = false;
  let header_specified: boolean = false;
  let on_error_specified: boolean = false;
  let log_verbosity_specified: boolean = false;
  let reject_limit_specified: boolean = false;
  let force_array_specified: boolean = false;
  let option: ListCell = null;
  // Support external use for option sanity checking
  if (opts_out === null) {
    opts_out = new CopyFormatOptions();
  }
  opts_out.file_encoding = -1;
  // default format
  opts_out.format = COPY_FORMAT_TEXT;
  // Extract options from the statement node tree
  for (let option__state = { l: options, i: 0 } as ForEachState; option__state.l !== null && option__state.i < option__state.l.length ? (option = ListCell.at(option__state.l.elements, option__state.i), 1) : (option = null, 0); option__state.i++) {
    const defel: DefElem = option.ptr_value;
    if (strcmp(defel.defname, $("format")) === 0) {
      const fmt: Ptr = defGetString(defel);
      if (format_specified) {
        errorConflictingDefElem(defel, pstate);
      }
      format_specified = true;
      if (strcmp(fmt, $("text")) === 0) {
        opts_out.format = COPY_FORMAT_TEXT;
      } else if (strcmp(fmt, $("csv")) === 0) {
        opts_out.format = COPY_FORMAT_CSV;
      } else if (strcmp(fmt, $("binary")) === 0) {
        opts_out.format = COPY_FORMAT_BINARY;
      } else if (strcmp(fmt, $("json")) === 0) {
        opts_out.format = COPY_FORMAT_JSON;
      } else {
        throw ereport(21, $c, 626, 'ProcessCopyOptions')(errcode(50856066), errmsg("COPY format \"%s\" not recognized", fmt), parser_errposition(pstate, defel.location));
      }
    } else if (strcmp(defel.defname, $("freeze")) === 0) {
      if (freeze_specified) {
        errorConflictingDefElem(defel, pstate);
      }
      freeze_specified = true;
      opts_out.freeze = defGetBoolean(defel);
    } else if (strcmp(defel.defname, $("delimiter")) === 0) {
      if (opts_out.delim) {
        errorConflictingDefElem(defel, pstate);
      }
      opts_out.delim = defGetString(defel);
    } else if (strcmp(defel.defname, $("null")) === 0) {
      if (opts_out.null_print) {
        errorConflictingDefElem(defel, pstate);
      }
      opts_out.null_print = defGetString(defel);
    } else if (strcmp(defel.defname, $("default")) === 0) {
      if (opts_out.default_print) {
        errorConflictingDefElem(defel, pstate);
      }
      opts_out.default_print = defGetString(defel);
    } else if (strcmp(defel.defname, $("header")) === 0) {
      if (header_specified) {
        errorConflictingDefElem(defel, pstate);
      }
      header_specified = true;
      opts_out.header_line = defGetCopyHeaderOption(defel, is_from);
    } else if (strcmp(defel.defname, $("quote")) === 0) {
      if (opts_out.quote) {
        errorConflictingDefElem(defel, pstate);
      }
      opts_out.quote = defGetString(defel);
    } else if (strcmp(defel.defname, $("escape")) === 0) {
      if (opts_out.escape) {
        errorConflictingDefElem(defel, pstate);
      }
      opts_out.escape = defGetString(defel);
    } else if (strcmp(defel.defname, $("force_quote")) === 0) {
      if (opts_out.force_quote !== null || opts_out.force_quote_all) {
        errorConflictingDefElem(defel, pstate);
      }
      if (defel.arg !== null && defel.arg.type === T_A_Star) {
        opts_out.force_quote_all = true;
      } else if (defel.arg !== null && defel.arg.type === T_List) {
        opts_out.force_quote = defel.arg as any as List;
      } else {
        throw ereport(21, $c, 684, 'ProcessCopyOptions')(errcode(50856066), errmsg("argument to option \"%s\" must be a list of column names", defel.defname), parser_errposition(pstate, defel.location));
      }
    } else if (strcmp(defel.defname, $("force_not_null")) === 0) {
      if (opts_out.force_notnull !== null || opts_out.force_notnull_all) {
        errorConflictingDefElem(defel, pstate);
      }
      if (defel.arg !== null && defel.arg.type === T_A_Star) {
        opts_out.force_notnull_all = true;
      } else if (defel.arg !== null && defel.arg.type === T_List) {
        opts_out.force_notnull = defel.arg as any as List;
      } else {
        throw ereport(21, $c, 699, 'ProcessCopyOptions')(errcode(50856066), errmsg("argument to option \"%s\" must be a list of column names", defel.defname), parser_errposition(pstate, defel.location));
      }
    } else if (strcmp(defel.defname, $("force_null")) === 0) {
      if (opts_out.force_null !== null || opts_out.force_null_all) {
        errorConflictingDefElem(defel, pstate);
      }
      if (defel.arg !== null && defel.arg.type === T_A_Star) {
        opts_out.force_null_all = true;
      } else if (defel.arg !== null && defel.arg.type === T_List) {
        opts_out.force_null = defel.arg as any as List;
      } else {
        throw ereport(21, $c, 714, 'ProcessCopyOptions')(errcode(50856066), errmsg("argument to option \"%s\" must be a list of column names", defel.defname), parser_errposition(pstate, defel.location));
      }
    } else if (strcmp(defel.defname, $("convert_selectively")) === 0) {
      // Undocumented, not-accessible-from-SQL option: convert only the
      // named columns to binary form, storing the rest as NULLs. It's
      // allowed for the column list to be NIL.
      if (opts_out.convert_selectively) {
        errorConflictingDefElem(defel, pstate);
      }
      opts_out.convert_selectively = true;
      if (defel.arg === null || defel.arg.type === T_List) {
        opts_out.convert_select = defel.arg as any as List;
      } else {
        throw ereport(21, $c, 733, 'ProcessCopyOptions')(errcode(50856066), errmsg("argument to option \"%s\" must be a list of column names", defel.defname), parser_errposition(pstate, defel.location));
      }
    } else if (strcmp(defel.defname, $("encoding")) === 0) {
      if (opts_out.file_encoding >= 0) {
        errorConflictingDefElem(defel, pstate);
      }
      opts_out.file_encoding = pg_char_to_encoding_private(defGetString(defel));
      if (opts_out.file_encoding < 0) {
        throw ereport(21, $c, 745, 'ProcessCopyOptions')(errcode(50856066), errmsg("argument to option \"%s\" must be a valid encoding name", defel.defname), parser_errposition(pstate, defel.location));
      }
    } else if (strcmp(defel.defname, $("force_array")) === 0) {
      if (force_array_specified) {
        errorConflictingDefElem(defel, pstate);
      }
      force_array_specified = true;
      opts_out.force_array = defGetBoolean(defel);
    } else if (strcmp(defel.defname, $("on_error")) === 0) {
      if (on_error_specified) {
        errorConflictingDefElem(defel, pstate);
      }
      on_error_specified = true;
      opts_out.on_error = defGetCopyOnErrorChoice(defel, pstate, is_from);
    } else if (strcmp(defel.defname, $("log_verbosity")) === 0) {
      if (log_verbosity_specified) {
        errorConflictingDefElem(defel, pstate);
      }
      log_verbosity_specified = true;
      opts_out.log_verbosity = defGetCopyLogVerbosityChoice(defel, pstate);
    } else if (strcmp(defel.defname, $("reject_limit")) === 0) {
      if (reject_limit_specified) {
        errorConflictingDefElem(defel, pstate);
      }
      reject_limit_specified = true;
      opts_out.reject_limit = defGetCopyRejectLimitOption(defel);
    } else {
      throw ereport(21, $c, 780, 'ProcessCopyOptions')(errcode(16801924), errmsg("option \"%s\" not recognized", defel.defname), parser_errposition(pstate, defel.location));
    }
  }
  // Check for incompatible options (must do these three before inserting
  // defaults)
  if (opts_out.delim !== null && (opts_out.format === COPY_FORMAT_BINARY || opts_out.format === COPY_FORMAT_JSON)) {
    throw ereport(21, $c, 794, 'ProcessCopyOptions')(errcode(16801924), opts_out.format === COPY_FORMAT_BINARY ? errmsg("cannot specify %s in BINARY mode", "DELIMITER") : errmsg("cannot specify %s in JSON mode", "DELIMITER"));
  }
  if (opts_out.null_print !== null && (opts_out.format === COPY_FORMAT_BINARY || opts_out.format === COPY_FORMAT_JSON)) {
    throw ereport(21, $c, 803, 'ProcessCopyOptions')(errcode(16801924), opts_out.format === COPY_FORMAT_BINARY ? errmsg("cannot specify %s in BINARY mode", "NULL") : errmsg("cannot specify %s in JSON mode", "NULL"));
  }
  if (opts_out.default_print !== null && (opts_out.format === COPY_FORMAT_BINARY || opts_out.format === COPY_FORMAT_JSON)) {
    throw ereport(21, $c, 812, 'ProcessCopyOptions')(errcode(16801924), opts_out.format === COPY_FORMAT_BINARY ? errmsg("cannot specify %s in BINARY mode", "DEFAULT") : errmsg("cannot specify %s in JSON mode", "DEFAULT"));
  }
  // Set defaults for omitted options
  if (opts_out.delim === null) {
    opts_out.delim = opts_out.format === COPY_FORMAT_CSV ? $(",") : $("\t");
  }
  if (opts_out.null_print === null) {
    opts_out.null_print = opts_out.format === COPY_FORMAT_CSV ? $("") : $("\\N");
  }
  opts_out.null_print_len = strlen(opts_out.null_print) | 0;
  if (opts_out.format === COPY_FORMAT_CSV) {
    if (opts_out.quote === null) {
      opts_out.quote = $("\"");
    }
    if (opts_out.escape === null) {
      opts_out.escape = opts_out.quote;
    }
  }
  // Only single-byte delimiter strings are supported.
  if (strlen(opts_out.delim) !== 1) {
    throw ereport(21, $c, 836, 'ProcessCopyOptions')(errcode(1088), errmsg("COPY delimiter must be a single one-byte character"));
  }
  // Disallow end-of-line characters
  if (strchr(opts_out.delim, 13 /* \xd */) !== null || strchr(opts_out.delim, 10 /* \xa */) !== null) {
    throw ereport(21, $c, 843, 'ProcessCopyOptions')(errcode(50856066), errmsg("COPY delimiter cannot be newline or carriage return"));
  }
  if (strchr(opts_out.null_print, 13 /* \xd */) !== null || strchr(opts_out.null_print, 10 /* \xa */) !== null) {
    throw ereport(21, $c, 849, 'ProcessCopyOptions')(errcode(50856066), errmsg("COPY null representation cannot use newline or carriage return"));
  }
  if (opts_out.default_print) {
    opts_out.default_print_len = strlen(opts_out.default_print) | 0;
    if (strchr(opts_out.default_print, 13 /* \xd */) !== null || strchr(opts_out.default_print, 10 /* \xa */) !== null) {
      throw ereport(21, $c, 859, 'ProcessCopyOptions')(errcode(50856066), errmsg("COPY default representation cannot use newline or carriage return"));
    }
  }
  // Disallow unsafe delimiter characters in non-CSV mode.  We can't allow
  // backslash because it would be ambiguous.  We can't allow the other
  // cases because data characters matching the delimiter must be
  // backslashed, and certain backslash combinations are interpreted
  // non-literally by COPY IN.  Disallowing all lower case ASCII letters is
  // more than strictly necessary, but seems best for consistency and
  // future-proofing.  Likewise we disallow all digits though only octal
  // digits are actually dangerous.
  if (opts_out.format !== COPY_FORMAT_CSV && strchr($("\\.abcdefghijklmnopqrstuvwxyz0123456789"), opts_out.delim.$i8(0)) !== null) {
    throw ereport(21, $c, 877, 'ProcessCopyOptions')(errcode(50856066), errmsg("COPY delimiter cannot be \"%s\"", opts_out.delim));
  }
  // Check header
  if (opts_out.header_line !== COPY_HEADER_FALSE && (opts_out.format === COPY_FORMAT_BINARY || opts_out.format === COPY_FORMAT_JSON)) {
    throw ereport(21, $c, 885, 'ProcessCopyOptions')(errcode(1088), opts_out.format === COPY_FORMAT_BINARY ? errmsg("cannot specify %s in BINARY mode", "HEADER") : errmsg("cannot specify %s in JSON mode", "HEADER"));
  }
  // - translator: %s is the name of a COPY option, e.g. ON_ERROR
  // Check quote
  if (opts_out.format !== COPY_FORMAT_CSV && opts_out.quote !== null) {
    throw ereport(21, $c, 894, 'ProcessCopyOptions')(errcode(1088), errmsg("COPY %s requires CSV mode", "QUOTE"));
  }
  // - translator: %s is the name of a COPY option, e.g. ON_ERROR
  if (opts_out.format === COPY_FORMAT_CSV && strlen(opts_out.quote) !== 1) {
    throw ereport(21, $c, 900, 'ProcessCopyOptions')(errcode(1088), errmsg("COPY quote must be a single one-byte character"));
  }
  if (opts_out.format === COPY_FORMAT_CSV && opts_out.delim.$i8(0) === opts_out.quote.$i8(0)) {
    throw ereport(21, $c, 905, 'ProcessCopyOptions')(errcode(50856066), errmsg("COPY delimiter and quote must be different"));
  }
  // Check escape
  if (opts_out.format !== COPY_FORMAT_CSV && opts_out.escape !== null) {
    throw ereport(21, $c, 911, 'ProcessCopyOptions')(errcode(1088), errmsg("COPY %s requires CSV mode", "ESCAPE"));
  }
  // - translator: %s is the name of a COPY option, e.g. ON_ERROR
  if (opts_out.format === COPY_FORMAT_CSV && strlen(opts_out.escape) !== 1) {
    throw ereport(21, $c, 917, 'ProcessCopyOptions')(errcode(1088), errmsg("COPY escape must be a single one-byte character"));
  }
  // Check force_quote
  if (opts_out.format !== COPY_FORMAT_CSV && (opts_out.force_quote !== null || opts_out.force_quote_all)) {
    throw ereport(21, $c, 923, 'ProcessCopyOptions')(errcode(1088), errmsg("COPY %s requires CSV mode", "FORCE_QUOTE"));
  }
  // - translator: %s is the name of a COPY option, e.g. ON_ERROR
  if ((opts_out.force_quote !== null || opts_out.force_quote_all) && is_from) {
    throw ereport(21, $c, 928, 'ProcessCopyOptions')(errcode(1088), errmsg("COPY %s cannot be used with %s", "FORCE_QUOTE", "COPY FROM"));
  }
  // - translator: first %s is the name of a COPY option, e.g. ON_ERROR,
  // second %s is a COPY with direction, e.g. COPY TO
  // Check force_notnull
  if (opts_out.format !== COPY_FORMAT_CSV && (opts_out.force_notnull !== null || opts_out.force_notnull_all)) {
    throw ereport(21, $c, 938, 'ProcessCopyOptions')(errcode(1088), errmsg("COPY %s requires CSV mode", "FORCE_NOT_NULL"));
  }
  // - translator: %s is the name of a COPY option, e.g. ON_ERROR
  if ((opts_out.force_notnull !== null || opts_out.force_notnull_all) && !is_from) {
    throw ereport(21, $c, 944, 'ProcessCopyOptions')(errcode(50856066), errmsg("COPY %s cannot be used with %s", "FORCE_NOT_NULL", "COPY TO"));
  }
  // - translator: first %s is the name of a COPY option, e.g. ON_ERROR,
  // second %s is a COPY with direction, e.g. COPY TO
  // Check force_null
  if (opts_out.format !== COPY_FORMAT_CSV && (opts_out.force_null !== null || opts_out.force_null_all)) {
    throw ereport(21, $c, 954, 'ProcessCopyOptions')(errcode(1088), errmsg("COPY %s requires CSV mode", "FORCE_NULL"));
  }
  // - translator: %s is the name of a COPY option, e.g. ON_ERROR
  if ((opts_out.force_null !== null || opts_out.force_null_all) && !is_from) {
    throw ereport(21, $c, 961, 'ProcessCopyOptions')(errcode(50856066), errmsg("COPY %s cannot be used with %s", "FORCE_NULL", "COPY TO"));
  }
  // - translator: first %s is the name of a COPY option, e.g. ON_ERROR,
  // second %s is a COPY with direction, e.g. COPY TO
  // Don't allow the delimiter to appear in the null string.
  if (strchr(opts_out.null_print, opts_out.delim.$i8(0)) !== null) {
    throw ereport(21, $c, 970, 'ProcessCopyOptions')(errcode(50856066), errmsg("COPY delimiter character must not appear in the %s specification", "NULL"));
  }
  // - translator: %s is the name of a COPY option, e.g. NULL
  // Don't allow the CSV quote char to appear in the null string.
  if (opts_out.format === COPY_FORMAT_CSV && strchr(opts_out.null_print, opts_out.quote.$i8(0)) !== null) {
    throw ereport(21, $c, 979, 'ProcessCopyOptions')(errcode(50856066), errmsg("CSV quote character must not appear in the %s specification", "NULL"));
  }
  // - translator: %s is the name of a COPY option, e.g. NULL
  // Check freeze
  if (opts_out.freeze && !is_from) {
    throw ereport(21, $c, 987, 'ProcessCopyOptions')(errcode(50856066), errmsg("COPY %s cannot be used with %s", "FREEZE", "COPY TO"));
  }
  // - translator: first %s is the name of a COPY option, e.g. ON_ERROR,
  // second %s is a COPY with direction, e.g. COPY TO
  // Check json format
  if (opts_out.format === COPY_FORMAT_JSON && is_from) {
    throw ereport(21, $c, 996, 'ProcessCopyOptions')(errcode(50856066), errmsg("COPY %s is not supported for %s", "FORMAT JSON", "COPY FROM"));
  }
  if (opts_out.format !== COPY_FORMAT_JSON && opts_out.force_array) {
    throw ereport(21, $c, 1001, 'ProcessCopyOptions')(errcode(50856066), errmsg("COPY %s can only be used with JSON mode", "FORCE_ARRAY"));
  }
  if (opts_out.default_print) {
    if (!is_from) {
      throw ereport(21, $c, 1008, 'ProcessCopyOptions')(errcode(1088), errmsg("COPY %s cannot be used with %s", "DEFAULT", "COPY TO"));
    }
    // - translator: first %s is the name of a COPY option, e.g. ON_ERROR,
    // second %s is a COPY with direction, e.g. COPY TO
    // Don't allow the delimiter to appear in the default string.
    if (strchr(opts_out.default_print, opts_out.delim.$i8(0)) !== null) {
      throw ereport(21, $c, 1017, 'ProcessCopyOptions')(errcode(1088), errmsg("COPY delimiter character must not appear in the %s specification", "DEFAULT"));
    }
    // - translator: %s is the name of a COPY option, e.g. NULL
    // Don't allow the CSV quote char to appear in the default string.
    if (opts_out.format === COPY_FORMAT_CSV && strchr(opts_out.default_print, opts_out.quote.$i8(0)) !== null) {
      throw ereport(21, $c, 1026, 'ProcessCopyOptions')(errcode(1088), errmsg("CSV quote character must not appear in the %s specification", "DEFAULT"));
    }
    // - translator: %s is the name of a COPY option, e.g. NULL
    // Don't allow the NULL and DEFAULT string to be the same
    if (opts_out.null_print_len === opts_out.default_print_len && strncmp(opts_out.null_print, opts_out.default_print, opts_out.null_print_len) === 0) {
      throw ereport(21, $c, 1036, 'ProcessCopyOptions')(errcode(1088), errmsg("NULL specification and DEFAULT specification cannot be the same"));
    }
  }
  // Check on_error
  if (opts_out.format === COPY_FORMAT_BINARY && opts_out.on_error !== COPY_ON_ERROR_STOP) {
    throw ereport(21, $c, 1042, 'ProcessCopyOptions')(errcode(16801924), errmsg("only ON_ERROR STOP is allowed in BINARY mode"));
  }
  if (opts_out.reject_limit !== 0n && opts_out.on_error !== COPY_ON_ERROR_IGNORE) {
    throw ereport(21, $c, 1047, 'ProcessCopyOptions')(errcode(50856066), errmsg("COPY %s requires %s to be set to %s", "REJECT_LIMIT", "ON_ERROR", "IGNORE"));
  }
  // - translator: first and second %s are the names of COPY option, e.g.
  // ON_ERROR, third is the value of the COPY option, e.g. IGNORE
}

/**
 * CopyGetAttnums - build an integer list of attnums to be copied
 *
 * The input attnamelist is either the user-specified column list,
 * or NIL if there was none (in which case we want all the non-dropped
 * columns).
 *
 * We don't include generated columns in the generated full list and we don't
 * allow them to be specified explicitly.  They don't make sense for COPY
 * FROM, but we could possibly allow them for COPY TO.  But this way it's at
 * least ensured that whatever we copy out can be copied back in.
 *
 * rel can be NULL ... it's only used for error reports.
 */
export function CopyGetAttnums(tupDesc: TupleDescData, rel: RelationData, attnamelist: List): List {
  let attnums: List = null;
  if (attnamelist === null) {
    // Generate default column list
    const attr_count: number = tupDesc.natts;
    let i: number = 0;
    for (i = 0; i < attr_count; i++) {
      const attr: CompactAttribute = TupleDescCompactAttr(tupDesc, i);
      if (attr.attisdropped || attr.attgenerated) {
        continue;
      }
      attnums = lappend_int(attnums, i + 1);
    }
  } else {
    // Validate the user-supplied list and extract attnums
    let l: ListCell = null;
    for (let l__state = { l: attnamelist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const name: Ptr = l.ptr_value.sval;
      let attnum: number = 0;
      let i: number = 0;
      // Lookup column name
      attnum = InvalidAttrNumber;
      for (i = 0; i < tupDesc.natts; i++) {
        const att: FormData_pg_attribute = TupleDescAttr(tupDesc, i);
        if (att.attisdropped) {
          continue;
        }
        if (namestrcmp(att.attname, name) === 0) {
          if (att.attgenerated) {
            throw ereport(21, $c, 1111, 'CopyGetAttnums')(errcode(393348), errmsg("column \"%s\" is a generated column", name), errdetail("Generated columns cannot be used in COPY."));
          }
          attnum = att.attnum;
          break;
        }
      }
      if (attnum === InvalidAttrNumber) {
        if (rel !== null) {
          throw ereport(21, $c, 1123, 'CopyGetAttnums')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", name, rel.rd_rel.relname.data));
        } else {
          throw ereport(21, $c, 1128, 'CopyGetAttnums')(errcode(50360452), errmsg("column \"%s\" does not exist", name));
        }
      }
      // Check for duplicates
      if (list_member_int(attnums, attnum)) {
        throw ereport(21, $c, 1135, 'CopyGetAttnums')(errcode(16806020), errmsg("column \"%s\" specified more than once", name));
      }
      attnums = lappend_int(attnums, attnum);
    }
  }
  return attnums;
}
