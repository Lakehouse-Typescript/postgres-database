// view.c
//   use rewrite rules to construct views
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/view.c
import { relation_close, relation_open } from '../access/common/relation.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { query_uses_temp_object } from '../catalog/dependency.ts';
import { RangeVarGetAndCheckCreationNamespace } from '../catalog/namespace.ts';
import { getObjectDescription } from '../catalog/objectaddress.ts';
import { recordDependencyOnCurrentExtension } from '../catalog/pg_depend.ts';
import { AlterTableInternal, BuildDescForRelation, CheckTableNotInUse, DefineRelation } from './tablecmds.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, list_make1_impl } from '../nodes/list.ts';
import { makeColumnDef, makeDefElem } from '../nodes/makefuncs.ts';
import { exprCollation, exprType, exprTypmod } from '../nodes/nodeFuncs.ts';
import { makeString } from '../nodes/value.ts';
import { parse_analyze_fixedparams } from '../parser/analyze.ts';
import { DefineQueryRewrite } from '../rewrite/rewriteDefine.ts';
import { view_query_is_auto_updatable } from '../rewrite/rewriteHandler.ts';
import { format_type_with_typemod } from '../utils/adt/format_type.ts';
import { get_collation_name, type_is_collatable } from '../utils/cache/lsyscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { RELKIND_VIEW, RELPERSISTENCE_PERMANENT, RELPERSISTENCE_TEMP, RELPERSISTENCE_UNLOGGED } from '../../include/catalog/pg_class_d.ts';
import { CMD_SELECT, T_AlterTableCmd, T_CreateStmt, T_CreateTableAsStmt, T_List, T_Query, T_RawStmt } from '../../include/nodes/nodes.ts';
import { AT_AddColumnToView, AT_ReplaceRelOptions, AlterTableCmd, CASCADED_CHECK_OPTION, CreateStmt, LOCAL_CHECK_OPTION, RawStmt } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, list_length, list_make_ptr_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { ONCOMMIT_NOOP } from '../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock, NoLock } from '../../include/storage/lockdefs.ts';
import { $, Ptr, assignAs, makeNode } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ColumnDef, DefElem, Query, ViewStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { RangeVar, TargetEntry } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'view.c';

/**
 * DefineVirtualRelation
 *
 * Create a view relation and use the rules system to store the query
 * for the view.
 *
 * EventTriggerAlterTableStart must have been called already.
 */
export function DefineVirtualRelation(relation: RangeVar, tlist: List, replace: boolean, options: List, viewParse: Query): ObjectAddress {
  const viewOid = [0];
  let lockmode: LOCKMODE = 0;
  let attrList: List = null;
  let t: ListCell = null;
  // create a list of ColumnDef nodes based on the names and types of the
  // (non-junk) targetlist items from the view's SELECT list.
  attrList = null;
  for (let t__state = { l: tlist, i: 0 } as ForEachState; t__state.l !== null && t__state.i < t__state.l.length ? (t = ListCell.at(t__state.l.elements, t__state.i), 1) : (t = null, 0); t__state.i++) {
    const tle: TargetEntry = t.ptr_value;
    if (!tle.resjunk) {
      const def: ColumnDef = makeColumnDef(tle.resname, exprType(tle.expr as any as Node), exprTypmod(tle.expr as any as Node), exprCollation(tle.expr as any as Node));
      // It's possible that the column is of a collatable type but the
      // collation could not be resolved, so double-check.
      if (type_is_collatable(exprType(tle.expr as any as Node))) {
        if (def.collOid === 0) {
          throw ereport(21, $c, 75, 'DefineVirtualRelation')(errcode(34209924), errmsg("could not determine which collation to use for view column \"%s\"", def.colname), errhint("Use the COLLATE clause to set the collation explicitly."));
        }
      } else {
      }
      attrList = lappend(attrList, def);
    }
  }
  // Look up, check permissions on, and lock the creation namespace; also
  // check for a preexisting view with the same name.  This will also set
  // relation->relpersistence to RELPERSISTENCE_TEMP if the selected
  // namespace is temporary.
  lockmode = replace ? AccessExclusiveLock : NoLock;
  RangeVarGetAndCheckCreationNamespace(relation, lockmode, viewOid);
  if (viewOid[0] !== 0 && replace) {
    let rel: RelationData = null;
    let descriptor: TupleDescData = null;
    let atcmds: List = null;
    let atcmd: AlterTableCmd = null;
    // Relation is already locked, but we must build a relcache entry.
    rel = relation_open(viewOid[0], NoLock);
    // Make sure it *is* a view.
    if (rel.rd_rel.relkind !== RELKIND_VIEW) {
      throw ereport(21, $c, 110, 'DefineVirtualRelation')(errcode(151027844), errmsg("\"%s\" is not a view", rel.rd_rel.relname.data));
    }
    // Also check it's not in use already
    CheckTableNotInUse(rel, $("CREATE OR REPLACE VIEW"));
    // Due to the namespace visibility rules for temporary objects, we
    // should only end up replacing a temporary view with another
    // temporary view, and similarly for permanent views.
    // Create a tuple descriptor to compare against the existing view, and
    // verify that the old column list is an initial prefix of the new
    // column list.
    descriptor = BuildDescForRelation(attrList);
    checkViewColumns(descriptor, rel.rd_att);
    // If new attributes have been added, we must add pg_attribute entries
    // for them.  It is convenient (although overkill) to use the ALTER
    // TABLE ADD COLUMN infrastructure for this.
    //
    // Note that we must do this before updating the query for the view,
    // since the rules system requires that the correct view columns be in
    // place when defining the new rules.
    //
    // Also note that ALTER TABLE doesn't run parse transformation on
    // AT_AddColumnToView commands.  The ColumnDef we supply must be ready
    // to execute as-is.
    if (list_length(attrList) > rel.rd_att.natts) {
      let c: ListCell = null;
      let skip: number = rel.rd_att.natts;
      for (let c__state = { l: attrList, i: 0 } as ForEachState; c__state.l !== null && c__state.i < c__state.l.length ? (c = ListCell.at(c__state.l.elements, c__state.i), 1) : (c = null, 0); c__state.i++) {
        if (skip > 0) {
          skip--;
          continue;
        }
        atcmd = makeNode(AlterTableCmd, T_AlterTableCmd);
        atcmd.subtype = AT_AddColumnToView;
        atcmd.def = c.ptr_value;
        atcmds = lappend(atcmds, atcmd);
      }
      // EventTriggerAlterTableStart called by ProcessUtilitySlow
      AlterTableInternal(viewOid[0], atcmds, true);
      // Make the new view columns visible
      CommandCounterIncrement();
    }
    // Update the query for the view.
    //
    // Note that we must do this before updating the view options, because
    // the new options may not be compatible with the old view query (for
    // example if we attempt to add the WITH CHECK OPTION, we require that
    // the new view be automatically updatable, but the old view may not
    // have been).
    StoreViewQuery(viewOid[0], viewParse, replace);
    // Make the new view query visible
    CommandCounterIncrement();
    // Update the view's options.
    //
    // The new options list replaces the existing options list, even if
    // it's empty.
    atcmd = makeNode(AlterTableCmd, T_AlterTableCmd);
    atcmd.subtype = AT_ReplaceRelOptions;
    atcmd.def = options as any as Node;
    atcmds = list_make1_impl(T_List, list_make_ptr_cell(atcmd));
    // EventTriggerAlterTableStart called by ProcessUtilitySlow
    AlterTableInternal(viewOid[0], atcmds, true);
    const address = new ObjectAddress();
    // There is very little to do here to update the view's dependencies.
    // Most view-level dependency relationships, such as those on the
    // owner, schema, and associated composite type, aren't changing.
    // Because we don't allow changing type or collation of an existing
    // view column, those dependencies of the existing columns don't
    // change either, while the AT_AddColumnToView machinery took care of
    // adding such dependencies for new view columns.  The dependencies of
    // the view's query could have changed arbitrarily, but that was dealt
    // with inside StoreViewQuery.  What remains is only to check that
    // view replacement is allowed when we're creating an extension.
    address.classId = 1259;
    address.objectId = viewOid[0];
    address.objectSubId = 0;
    recordDependencyOnCurrentExtension(address, true);
    // Seems okay, so return the OID of the pre-existing view.
    relation_close(rel, NoLock); // keep the lock!
    return address;
  } else {
    const createStmt: CreateStmt = makeNode(CreateStmt, T_CreateStmt);
    // Set the parameters for keys/inheritance etc. All of these are
    // uninteresting for views...
    createStmt.relation = relation;
    createStmt.tableElts = attrList;
    createStmt.inhRelations = null;
    createStmt.constraints = null;
    createStmt.options = options;
    createStmt.oncommit = ONCOMMIT_NOOP;
    createStmt.tablespacename = null;
    createStmt.if_not_exists = false;
    let address = new ObjectAddress();
    // Create the relation (this will error out if there's an existing
    // view, so we don't need more code to complain if "replace" is
    // false).
    assignAs(ObjectAddress, address, DefineRelation(createStmt, RELKIND_VIEW, InvalidOid, null, null));
    // Make the new view relation visible
    CommandCounterIncrement();
    // Store the query for the view
    StoreViewQuery(address.objectId, viewParse, replace);
    return address;
  }
}

/**
 * Verify that the columns associated with proposed new view definition match
 * the columns of the old view.  This is similar to equalRowTypes(), with code
 * added to generate specific complaints.  Also, we allow the new view to have
 * more columns than the old.
 */
export function checkViewColumns(newdesc: TupleDescData, olddesc: TupleDescData): void {
  let i: number = 0;
  if (newdesc.natts < olddesc.natts) {
    throw ereport(21, $c, 271, 'checkViewColumns')(errcode(101056644), errmsg("cannot drop columns from view"));
  }
  for (i = 0; i < olddesc.natts; i++) {
    const newattr: FormData_pg_attribute = TupleDescAttr(newdesc, i);
    const oldattr: FormData_pg_attribute = TupleDescAttr(olddesc, i);
    // XXX msg not right, but we don't support DROP COL on view anyway
    if (newattr.attisdropped !== oldattr.attisdropped) {
      throw ereport(21, $c, 282, 'checkViewColumns')(errcode(101056644), errmsg("cannot drop columns from view"));
    }
    if (strcmp(newattr.attname.data, oldattr.attname.data) !== 0) {
      throw ereport(21, $c, 287, 'checkViewColumns')(errcode(101056644), errmsg("cannot change name of view column \"%s\" to \"%s\"", oldattr.attname.data, newattr.attname.data), errhint("Use ALTER VIEW ... RENAME COLUMN ... to change name of view column instead."));
    }
    // We cannot allow type, typmod, or collation to change, since these
    // properties may be embedded in Vars of other views/rules referencing
    // this one.  Other column attributes can be ignored.
    if (newattr.atttypid !== oldattr.atttypid || newattr.atttypmod !== oldattr.atttypmod) {
      throw ereport(21, $c, 301, 'checkViewColumns')(errcode(101056644), errmsg("cannot change data type of view column \"%s\" from %s to %s", oldattr.attname.data, format_type_with_typemod(oldattr.atttypid, oldattr.atttypmod), format_type_with_typemod(newattr.atttypid, newattr.atttypmod)));
    }
    // At this point, attcollations should be both valid or both invalid,
    // so applying get_collation_name unconditionally should be fine.
    if (newattr.attcollation !== oldattr.attcollation) {
      throw ereport(21, $c, 315, 'checkViewColumns')(errcode(101056644), errmsg("cannot change collation of view column \"%s\" from \"%s\" to \"%s\"", oldattr.attname.data, get_collation_name(oldattr.attcollation), get_collation_name(newattr.attcollation)));
    }
  }
  // We ignore the constraint fields.  The new view desc can't have any
  // constraints, and the only ones that could be on the old view are
  // defaults, which we are happy to leave in place.
}

export function DefineViewRules(viewOid: Oid, viewParse: Query, replace: boolean): void {
  // Set up the ON SELECT rule.  Since the query has already been through
  // parse analysis, we use DefineQueryRewrite() directly.
  DefineQueryRewrite(pstrdup($("_RETURN")), viewOid, null, CMD_SELECT, true, replace, list_make1_impl(T_List, list_make_ptr_cell(viewParse)));
  // Someday: automatic ON INSERT, etc
}

/**
 * DefineView
 *   Execute a CREATE VIEW command.
 */
export function DefineView(stmt: ViewStmt, queryString: Ptr, stmt_location: number, stmt_len: number): ObjectAddress {
  let rawstmt: RawStmt = null;
  let viewParse: Query = null;
  let view: RangeVar = null;
  let cell: ListCell = null;
  let check_option: boolean = false;
  // Run parse analysis to convert the raw parse tree to a Query.  Note this
  // also acquires sufficient locks on the source table(s).
  rawstmt = makeNode(RawStmt, T_RawStmt);
  rawstmt.stmt = stmt.query;
  rawstmt.stmt_location = stmt_location;
  rawstmt.stmt_len = stmt_len;
  viewParse = parse_analyze_fixedparams(rawstmt, queryString, null, 0, null);
  // The grammar should ensure that the result is a single SELECT Query.
  // However, it doesn't forbid SELECT INTO, so we have to check for that.
  if ((viewParse as any as Node).type !== T_Query) {
    throw elog(21, $c, 382, 'DefineView')("unexpected parse analysis result");
  }
  if (viewParse.utilityStmt !== null && viewParse.utilityStmt.type === T_CreateTableAsStmt) {
    throw ereport(21, $c, 385, 'DefineView')(errcode(1088), errmsg("views must not contain SELECT INTO"));
  }
  if (viewParse.commandType !== CMD_SELECT) {
    throw elog(21, $c, 389, 'DefineView')("unexpected parse analysis result");
  }
  // Check for unsupported cases.  These tests are redundant with ones in
  // DefineQueryRewrite(), but that function will complain about a bogus ON
  // SELECT rule, and we'd rather the message complain about a view.
  if (viewParse.hasModifyingCTE) {
    throw ereport(21, $c, 397, 'DefineView')(errcode(1088), errmsg("views must not contain data-modifying statements in WITH"));
  }
  // If the user specified the WITH CHECK OPTION, add it to the list of
  // reloptions.
  if (stmt.withCheckOption === LOCAL_CHECK_OPTION) {
    stmt.options = lappend(stmt.options, makeDefElem($("check_option"), makeString($("local")) as any as Node, -1));
  } else if (stmt.withCheckOption === CASCADED_CHECK_OPTION) {
    stmt.options = lappend(stmt.options, makeDefElem($("check_option"), makeString($("cascaded")) as any as Node, -1));
  }
  // Check that the view is auto-updatable if WITH CHECK OPTION was
  // specified.
  check_option = false;
  for (let cell__state = { l: stmt.options, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const defel: DefElem = cell.ptr_value;
    if (strcmp(defel.defname, $("check_option")) === 0) {
      check_option = true;
    }
  }
  // If the check option is specified, look to see if the view is actually
  // auto-updatable or not.
  if (check_option) {
    const view_updatable_error: Ptr = view_query_is_auto_updatable(viewParse, true);
    if (view_updatable_error) {
      throw ereport(21, $c, 438, 'DefineView')(errcode(1088), errmsg("WITH CHECK OPTION is supported only on automatically updatable views"), errhint("%s", view_updatable_error));
    }
  }
  // If a list of column names was given, run through and insert these into
  // the actual query tree. - thomas 2000-03-08
  if (stmt.aliases !== null) {
    let alist_item: ListCell = list_head(stmt.aliases);
    let targetList: ListCell = null;
    for (let targetList__state = { l: viewParse.targetList, i: 0 } as ForEachState; targetList__state.l !== null && targetList__state.i < targetList__state.l.length ? (targetList = ListCell.at(targetList__state.l.elements, targetList__state.i), 1) : (targetList = null, 0); targetList__state.i++) {
      const te: TargetEntry = targetList.ptr_value;
      // junk columns don't get aliases
      if (te.resjunk) {
        continue;
      }
      te.resname = pstrdup(alist_item.ptr_value.sval);
      alist_item = lnext(stmt.aliases, alist_item);
      if (alist_item === null) {
        break;
      }
      // done assigning aliases
    }
    if (alist_item !== null) {
      throw ereport(21, $c, 467, 'DefineView')(errcode(16801924), errmsg("CREATE VIEW specifies more column names than columns"));
    }
  }
  // Unlogged views are not sensible.
  if (stmt.view.relpersistence === RELPERSISTENCE_UNLOGGED) {
    throw ereport(21, $c, 475, 'DefineView')(errcode(16801924), errmsg("views cannot be unlogged because they do not have storage"));
  }
  // If the user didn't explicitly ask for a temporary view, check whether
  // we need one implicitly.  We allow TEMP to be inserted automatically as
  // long as the CREATE command is consistent with that --- no explicit
  // schema name.
  view = copyObjectImpl(stmt.view); // don't corrupt original command
  const temp_object = new ObjectAddress();
  if (view.relpersistence === RELPERSISTENCE_PERMANENT && query_uses_temp_object(viewParse, temp_object)) {
    view.relpersistence = RELPERSISTENCE_TEMP;
    ereport(18, $c, 490, 'DefineView')?.(errmsg("view \"%s\" will be a temporary view", view.relname), errdetail("It depends on temporary %s.", getObjectDescription(temp_object, false)));
  }
  let address = new ObjectAddress();
  // Create the view relation
  //
  // NOTE: if it already exists and replace is false, the xact will be
  // aborted.
  assignAs(ObjectAddress, address, DefineVirtualRelation(view, viewParse.targetList, stmt.replace, stmt.options, viewParse));
  return address;
}

/** Use the rules system to store the query for the view. */
export function StoreViewQuery(viewOid: Oid, viewParse: Query, replace: boolean): void {
  // Now create the rules associated with the view.
  DefineViewRules(viewOid, viewParse, replace);
}
