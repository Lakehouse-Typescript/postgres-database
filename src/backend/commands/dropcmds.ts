// dropcmds.c
//   handle various "DROP" operations
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/dropcmds.c
import { table_close } from '../access/table/table.ts';
import { MyXactFlags, set_MyXactFlags } from '../access/transam/xact.ts';
import { object_ownercheck } from '../catalog/aclchk.ts';
import { add_exact_object_address, free_object_addresses, new_object_addresses, performMultipleDeletions } from '../catalog/dependency.ts';
import { LookupNamespaceNoError, NameListToString, RangeVarGetRelidExtended, isTempNamespace, makeRangeVarFromNameList } from '../catalog/namespace.ts';
import { check_object_ownership, get_object_address, get_object_namespace } from '../catalog/objectaddress.ts';
import { list_copy_head, list_copy_tail, list_make1_impl } from '../nodes/list.ts';
import { LookupTypeNameOid, TypeNameListToString, TypeNameToString } from '../parser/parse_type.ts';
import { get_func_prokind } from '../utils/cache/lsyscache.ts';
import { errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { XACT_FLAGS_ACCESSEDTEMPNAMESPACE } from '../../include/access/xact.ts';
import { RVR_MISSING_OK } from '../../include/catalog/namespace.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { PROKIND_AGGREGATE } from '../../include/catalog/pg_proc_d.ts';
import { T_List } from '../../include/nodes/nodes.ts';
import { OBJECT_ACCESS_METHOD, OBJECT_AGGREGATE, OBJECT_AMOP, OBJECT_AMPROC, OBJECT_ATTRIBUTE, OBJECT_CAST, OBJECT_COLLATION, OBJECT_COLUMN, OBJECT_CONVERSION, OBJECT_DATABASE, OBJECT_DEFACL, OBJECT_DEFAULT, OBJECT_DOMAIN, OBJECT_DOMCONSTRAINT, OBJECT_EVENT_TRIGGER, OBJECT_EXTENSION, OBJECT_FDW, OBJECT_FOREIGN_SERVER, OBJECT_FOREIGN_TABLE, OBJECT_FUNCTION, OBJECT_INDEX, OBJECT_LANGUAGE, OBJECT_LARGEOBJECT, OBJECT_MATVIEW, OBJECT_OPCLASS, OBJECT_OPERATOR, OBJECT_OPFAMILY, OBJECT_PARAMETER_ACL, OBJECT_POLICY, OBJECT_PROCEDURE, OBJECT_PUBLICATION, OBJECT_PUBLICATION_EXCLUDED_REL, OBJECT_PUBLICATION_NAMESPACE, OBJECT_PUBLICATION_REL, OBJECT_ROLE, OBJECT_ROUTINE, OBJECT_RULE, OBJECT_SCHEMA, OBJECT_SEQUENCE, OBJECT_STATISTIC_EXT, OBJECT_SUBSCRIPTION, OBJECT_TABCONSTRAINT, OBJECT_TABLE, OBJECT_TABLESPACE, OBJECT_TRANSFORM, OBJECT_TRIGGER, OBJECT_TSCONFIGURATION, OBJECT_TSDICTIONARY, OBJECT_TSPARSER, OBJECT_TSTEMPLATE, OBJECT_TYPE, OBJECT_USER_MAPPING, OBJECT_VIEW } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_last_cell, list_length, list_make_ptr_cell, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { AccessExclusiveLock, NoLock } from '../../include/storage/lockdefs.ts';
import { $, Arr, Ptr, assignAs, cloneAs } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import type { ObjectAddresses } from '../catalog/dependency.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { DropStmt, ObjectType, ObjectWithArgs, TypeName } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../include/nodes/primnodes.ts';
import type { String } from '../../include/nodes/value.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'dropcmds.c';

/**
 * Drop one or more objects.
 *
 * We don't currently handle all object types here.  Relations, for example,
 * require special handling, because (for example) indexes have additional
 * locking requirements.
 *
 * We look up all the objects first, and then delete them in a single
 * performMultipleDeletions() call.  This avoids unnecessary DROP RESTRICT
 * errors if there are dependencies between them.
 */
export function RemoveObjects(stmt: DropStmt): void {
  let objects: ObjectAddresses = null;
  let cell1: ListCell = null;
  objects = new_object_addresses();
  for (let cell1__state = { l: stmt.objects, i: 0 } as ForEachState; cell1__state.l !== null && cell1__state.i < cell1__state.l.length ? (cell1 = ListCell.at(cell1__state.l.elements, cell1__state.i), 1) : (cell1 = null, 0); cell1__state.i++) {
    const object: Node = cell1.ptr_value;
    const relation = [null] as Arr<RelationData>;
    let namespaceId: Oid = 0;
    let address = new ObjectAddress();
    // Get an ObjectAddress for the object.
    assignAs(ObjectAddress, address, get_object_address(stmt.removeType, object, relation, AccessExclusiveLock, stmt.missing_ok));
    // Issue NOTICE if supplied object was not found.  Note this is only
    // relevant in the missing_ok case, because otherwise
    // get_object_address would have thrown an error.
    if (address.objectId === 0) {
      does_not_exist_skipping(stmt.removeType, object);
      continue;
    }
    // Although COMMENT ON FUNCTION, SECURITY LABEL ON FUNCTION, etc. are
    // happy to operate on an aggregate as on any other function, we have
    // historically not allowed this for DROP FUNCTION.
    if (stmt.removeType === OBJECT_FUNCTION) {
      if (get_func_prokind(address.objectId) === PROKIND_AGGREGATE) {
        throw ereport(21, $c, 94, 'RemoveObjects')(errcode(151027844), errmsg("\"%s\" is an aggregate function", NameListToString((object as any as ObjectWithArgs).objname)), errhint("Use DROP AGGREGATE to drop aggregate functions."));
      }
    }
    // Check permissions.
    namespaceId = get_object_namespace(address);
    if (namespaceId === 0 || !object_ownercheck(NamespaceRelationId, namespaceId, GetUserId())) {
      check_object_ownership(GetUserId(), stmt.removeType, cloneAs(ObjectAddress, address), object, relation[0]);
    }
    // Make note if a temporary namespace has been accessed in this
    // transaction.
    if (namespaceId !== 0 && isTempNamespace(namespaceId)) {
      set_MyXactFlags((MyXactFlags >>> 0 | XACT_FLAGS_ACCESSEDTEMPNAMESPACE) >>> 0 | 0);
    }
    // Release any relcache reference count, but keep lock until commit.
    if (relation[0]) {
      table_close(relation[0], NoLock);
    }
    add_exact_object_address(address, objects);
  }
  // Here we really delete them.
  performMultipleDeletions(objects, stmt.behavior, 0);
  free_object_addresses(objects);
}

/**
 * owningrel_does_not_exist_skipping
 *   Subroutine for RemoveObjects
 *
 * After determining that a specification for a rule or trigger returns that
 * the specified object does not exist, test whether its owning relation, and
 * its schema, exist or not; if they do, return false --- the trigger or rule
 * itself is missing instead.  If the owning relation or its schema do not
 * exist, fill the error message format string and name, and return true.
 */
export function owningrel_does_not_exist_skipping(object: List, msg: Arr<Ptr>, name: Arr<Ptr>): boolean {
  let parent_object: List = null;
  let parent_rel: RangeVar = null;
  parent_object = list_copy_head(object, list_length(object) - 1);
  if (schema_does_not_exist_skipping(parent_object, msg, name)) {
    return true;
  }
  parent_rel = makeRangeVarFromNameList(parent_object);
  if (!(RangeVarGetRelidExtended(parent_rel, 0, RVR_MISSING_OK, null, null) !== 0)) {
    msg[0] = $("relation \"%s\" does not exist, skipping");
    name[0] = NameListToString(parent_object);
    return true;
  }
  return false;
}

/**
 * schema_does_not_exist_skipping
 *   Subroutine for RemoveObjects
 *
 * After determining that a specification for a schema-qualifiable object
 * refers to an object that does not exist, test whether the specified schema
 * exists or not.  If no schema was specified, or if the schema does exist,
 * return false -- the object itself is missing instead.  If the specified
 * schema does not exist, fill the error message format string and the
 * specified schema name, and return true.
 */
export function schema_does_not_exist_skipping(object: List, msg: Arr<Ptr>, name: Arr<Ptr>): boolean {
  let rel: RangeVar = null;
  rel = makeRangeVarFromNameList(object);
  if (rel.schemaname !== null && LookupNamespaceNoError(rel.schemaname) === 0) {
    msg[0] = $("schema \"%s\" does not exist, skipping");
    name[0] = rel.schemaname;
    return true;
  }
  return false;
}

/**
 * type_in_list_does_not_exist_skipping
 *   Subroutine for RemoveObjects
 *
 * After determining that a specification for a function, cast, aggregate or
 * operator returns that the specified object does not exist, test whether the
 * involved datatypes, and their schemas, exist or not; if they do, return
 * false --- the original object itself is missing instead.  If the datatypes
 * or schemas do not exist, fill the error message format string and the
 * missing name, and return true.
 *
 * First parameter is a list of TypeNames.
 */
export function type_in_list_does_not_exist_skipping(typenames: List, msg: Arr<Ptr>, name: Arr<Ptr>): boolean {
  let l: ListCell = null;
  for (let l__state = { l: typenames, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const typeName: TypeName = l.ptr_value;
    if (typeName !== null) {
      if (!(LookupTypeNameOid(null, typeName, true) !== 0)) {
        // type doesn't exist, try to find why
        if (schema_does_not_exist_skipping(typeName.names, msg, name)) {
          return true;
        }
        msg[0] = $("type \"%s\" does not exist, skipping");
        name[0] = TypeNameToString(typeName);
        return true;
      }
    }
  }
  return false;
}

/**
 * does_not_exist_skipping
 *   Subroutine for RemoveObjects
 *
 * Generate a NOTICE stating that the named object was not found, and is
 * being skipped.  This is only relevant when "IF EXISTS" is used; otherwise,
 * get_object_address() in RemoveObjects would have thrown an ERROR.
 */
export function does_not_exist_skipping(objtype: ObjectType, object: Node): void {
  const msg = [null] as Arr<Ptr>;
  const name = [null] as Arr<Ptr>;
  let args: Ptr = null;
  switch (objtype) {
    case OBJECT_ACCESS_METHOD:
      msg[0] = $("access method \"%s\" does not exist, skipping");
      name[0] = (object as any as String).sval;
      break;
    case OBJECT_TYPE:
    case OBJECT_DOMAIN:
      {
        const typ: TypeName = object as any as TypeName;
        if (!schema_does_not_exist_skipping(typ.names, msg, name)) {
          msg[0] = $("type \"%s\" does not exist, skipping");
          name[0] = TypeNameToString(typ);
        }
      }
      break;
    case OBJECT_COLLATION:
      if (!schema_does_not_exist_skipping(object as any as List, msg, name)) {
        msg[0] = $("collation \"%s\" does not exist, skipping");
        name[0] = NameListToString(object as any as List);
      }
      break;
    case OBJECT_CONVERSION:
      if (!schema_does_not_exist_skipping(object as any as List, msg, name)) {
        msg[0] = $("conversion \"%s\" does not exist, skipping");
        name[0] = NameListToString(object as any as List);
      }
      break;
    case OBJECT_SCHEMA:
      msg[0] = $("schema \"%s\" does not exist, skipping");
      name[0] = (object as any as String).sval;
      break;
    case OBJECT_STATISTIC_EXT:
      if (!schema_does_not_exist_skipping(object as any as List, msg, name)) {
        msg[0] = $("statistics object \"%s\" does not exist, skipping");
        name[0] = NameListToString(object as any as List);
      }
      break;
    case OBJECT_TSPARSER:
      if (!schema_does_not_exist_skipping(object as any as List, msg, name)) {
        msg[0] = $("text search parser \"%s\" does not exist, skipping");
        name[0] = NameListToString(object as any as List);
      }
      break;
    case OBJECT_TSDICTIONARY:
      if (!schema_does_not_exist_skipping(object as any as List, msg, name)) {
        msg[0] = $("text search dictionary \"%s\" does not exist, skipping");
        name[0] = NameListToString(object as any as List);
      }
      break;
    case OBJECT_TSTEMPLATE:
      if (!schema_does_not_exist_skipping(object as any as List, msg, name)) {
        msg[0] = $("text search template \"%s\" does not exist, skipping");
        name[0] = NameListToString(object as any as List);
      }
      break;
    case OBJECT_TSCONFIGURATION:
      if (!schema_does_not_exist_skipping(object as any as List, msg, name)) {
        msg[0] = $("text search configuration \"%s\" does not exist, skipping");
        name[0] = NameListToString(object as any as List);
      }
      break;
    case OBJECT_EXTENSION:
      msg[0] = $("extension \"%s\" does not exist, skipping");
      name[0] = (object as any as String).sval;
      break;
    case OBJECT_FUNCTION:
      {
        const owa: ObjectWithArgs = object as any as ObjectWithArgs;
        if (!schema_does_not_exist_skipping(owa.objname, msg, name) && !type_in_list_does_not_exist_skipping(owa.objargs, msg, name)) {
          msg[0] = $("function %s(%s) does not exist, skipping");
          name[0] = NameListToString(owa.objname);
          args = TypeNameListToString(owa.objargs);
        }
        break;
      }
    case OBJECT_PROCEDURE:
      {
        const owa: ObjectWithArgs = object as any as ObjectWithArgs;
        if (!schema_does_not_exist_skipping(owa.objname, msg, name) && !type_in_list_does_not_exist_skipping(owa.objargs, msg, name)) {
          msg[0] = $("procedure %s(%s) does not exist, skipping");
          name[0] = NameListToString(owa.objname);
          args = TypeNameListToString(owa.objargs);
        }
        break;
      }
    case OBJECT_ROUTINE:
      {
        const owa: ObjectWithArgs = object as any as ObjectWithArgs;
        if (!schema_does_not_exist_skipping(owa.objname, msg, name) && !type_in_list_does_not_exist_skipping(owa.objargs, msg, name)) {
          msg[0] = $("routine %s(%s) does not exist, skipping");
          name[0] = NameListToString(owa.objname);
          args = TypeNameListToString(owa.objargs);
        }
        break;
      }
    case OBJECT_AGGREGATE:
      {
        const owa: ObjectWithArgs = object as any as ObjectWithArgs;
        if (!schema_does_not_exist_skipping(owa.objname, msg, name) && !type_in_list_does_not_exist_skipping(owa.objargs, msg, name)) {
          msg[0] = $("aggregate %s(%s) does not exist, skipping");
          name[0] = NameListToString(owa.objname);
          args = TypeNameListToString(owa.objargs);
        }
        break;
      }
    case OBJECT_OPERATOR:
      {
        const owa: ObjectWithArgs = object as any as ObjectWithArgs;
        if (!schema_does_not_exist_skipping(owa.objname, msg, name) && !type_in_list_does_not_exist_skipping(owa.objargs, msg, name)) {
          msg[0] = $("operator %s does not exist, skipping");
          name[0] = NameListToString(owa.objname);
        }
        break;
      }
    case OBJECT_LANGUAGE:
      msg[0] = $("language \"%s\" does not exist, skipping");
      name[0] = (object as any as String).sval;
      break;
    case OBJECT_CAST:
      {
        if (!type_in_list_does_not_exist_skipping(list_make1_impl(T_List, list_make_ptr_cell(list_nth_cell(object as any as List, 0).ptr_value)), msg, name) && !type_in_list_does_not_exist_skipping(list_make1_impl(T_List, list_make_ptr_cell(list_nth_cell(object as any as List, 1).ptr_value)), msg, name)) {
          // XXX quote or no quote?
          msg[0] = $("cast from type %s to type %s does not exist, skipping");
          name[0] = TypeNameToString(list_nth_cell(object as any as List, 0).ptr_value);
          args = TypeNameToString(list_nth_cell(object as any as List, 1).ptr_value);
        }
      }
      break;
    case OBJECT_TRANSFORM:
      if (!type_in_list_does_not_exist_skipping(list_make1_impl(T_List, list_make_ptr_cell(list_nth_cell(object as any as List, 0).ptr_value)), msg, name)) {
        msg[0] = $("transform for type %s language \"%s\" does not exist, skipping");
        name[0] = TypeNameToString(list_nth_cell(object as any as List, 0).ptr_value);
        args = list_nth_cell(object as any as List, 1).ptr_value.sval;
      }
      break;
    case OBJECT_TRIGGER:
      if (!owningrel_does_not_exist_skipping(object as any as List, msg, name)) {
        msg[0] = $("trigger \"%s\" for relation \"%s\" does not exist, skipping");
        name[0] = list_last_cell(object as any as List).ptr_value.sval;
        args = NameListToString(list_copy_head(object as any as List, list_length(object as any as List) - 1));
      }
      break;
    case OBJECT_POLICY:
      if (!owningrel_does_not_exist_skipping(object as any as List, msg, name)) {
        msg[0] = $("policy \"%s\" for relation \"%s\" does not exist, skipping");
        name[0] = list_last_cell(object as any as List).ptr_value.sval;
        args = NameListToString(list_copy_head(object as any as List, list_length(object as any as List) - 1));
      }
      break;
    case OBJECT_EVENT_TRIGGER:
      msg[0] = $("event trigger \"%s\" does not exist, skipping");
      name[0] = (object as any as String).sval;
      break;
    case OBJECT_RULE:
      if (!owningrel_does_not_exist_skipping(object as any as List, msg, name)) {
        msg[0] = $("rule \"%s\" for relation \"%s\" does not exist, skipping");
        name[0] = list_last_cell(object as any as List).ptr_value.sval;
        args = NameListToString(list_copy_head(object as any as List, list_length(object as any as List) - 1));
      }
      break;
    case OBJECT_FDW:
      msg[0] = $("foreign-data wrapper \"%s\" does not exist, skipping");
      name[0] = (object as any as String).sval;
      break;
    case OBJECT_FOREIGN_SERVER:
      msg[0] = $("server \"%s\" does not exist, skipping");
      name[0] = (object as any as String).sval;
      break;
    case OBJECT_OPCLASS:
      {
        const opcname: List = list_copy_tail(object as any as List, 1);
        if (!schema_does_not_exist_skipping(opcname, msg, name)) {
          msg[0] = $("operator class \"%s\" does not exist for access method \"%s\", skipping");
          name[0] = NameListToString(opcname);
          args = list_nth_cell(object as any as List, 0).ptr_value.sval;
        }
      }
      break;
    case OBJECT_OPFAMILY:
      {
        const opfname: List = list_copy_tail(object as any as List, 1);
        if (!schema_does_not_exist_skipping(opfname, msg, name)) {
          msg[0] = $("operator family \"%s\" does not exist for access method \"%s\", skipping");
          name[0] = NameListToString(opfname);
          args = list_nth_cell(object as any as List, 0).ptr_value.sval;
        }
      }
      break;
    case OBJECT_PUBLICATION:
      msg[0] = $("publication \"%s\" does not exist, skipping");
      name[0] = (object as any as String).sval;
      break;
    case OBJECT_COLUMN:
    case OBJECT_DATABASE:
    case OBJECT_FOREIGN_TABLE:
    case OBJECT_INDEX:
    case OBJECT_MATVIEW:
    case OBJECT_ROLE:
    case OBJECT_SEQUENCE:
    case OBJECT_SUBSCRIPTION:
    case OBJECT_TABLE:
    case OBJECT_TABLESPACE:
    case OBJECT_VIEW:
      // These are handled elsewhere, so if someone gets here the code
      // is probably wrong or should be revisited.
      throw elog(21, $c, 496, 'does_not_exist_skipping')("unsupported object type: %d", objtype | 0);
      break;
    case OBJECT_AMOP:
    case OBJECT_AMPROC:
    case OBJECT_ATTRIBUTE:
    case OBJECT_DEFAULT:
    case OBJECT_DEFACL:
    case OBJECT_DOMCONSTRAINT:
    case OBJECT_LARGEOBJECT:
    case OBJECT_PARAMETER_ACL:
    case OBJECT_PUBLICATION_EXCLUDED_REL:
    case OBJECT_PUBLICATION_NAMESPACE:
    case OBJECT_PUBLICATION_REL:
    case OBJECT_TABCONSTRAINT:
    case OBJECT_USER_MAPPING:
      // These are currently not used or needed.
      throw elog(21, $c, 513, 'does_not_exist_skipping')("unsupported object type: %d", objtype | 0);
      break;
  }
  // no default, to let compiler warn about missing case
  if (msg[0] === null) {
    throw elog(21, $c, 519, 'does_not_exist_skipping')("unrecognized object type: %d", objtype | 0);
  }
  if (args === null) {
    ereport(18, $c, 522, 'does_not_exist_skipping')?.(errmsg(msg[0], name[0]));
  } else {
    ereport(18, $c, 524, 'does_not_exist_skipping')?.(errmsg(msg[0], name[0], args));
  }
}
