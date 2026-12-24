// pl_funcs.c    - Misc functions for the PL/pgSQL
//       procedural language
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/pl/plpgsql/src/pl_funcs.c
import { SPI_freeplan } from '../../../backend/executor/spi.ts';
import { bms_add_member, bms_copy, bms_free, bms_is_member } from '../../../backend/nodes/bitmapset.ts';
import { MemoryContextDelete } from '../../../backend/utils/mmgr/mcxt.ts';
import { FETCH_ABSOLUTE, FETCH_BACKWARD, FETCH_FORWARD, FETCH_RELATIVE } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_head } from '../../../include/nodes/pg_list.inline.ts';
import { PLPGSQL_DTYPE_PROMISE, PLPGSQL_DTYPE_REC, PLPGSQL_DTYPE_RECFIELD, PLPGSQL_DTYPE_ROW, PLPGSQL_DTYPE_VAR, PLPGSQL_GETDIAG_COLUMN_NAME, PLPGSQL_GETDIAG_CONSTRAINT_NAME, PLPGSQL_GETDIAG_CONTEXT, PLPGSQL_GETDIAG_DATATYPE_NAME, PLPGSQL_GETDIAG_ERROR_CONTEXT, PLPGSQL_GETDIAG_ERROR_DETAIL, PLPGSQL_GETDIAG_ERROR_HINT, PLPGSQL_GETDIAG_MESSAGE_TEXT, PLPGSQL_GETDIAG_RETURNED_SQLSTATE, PLPGSQL_GETDIAG_ROUTINE_OID, PLPGSQL_GETDIAG_ROW_COUNT, PLPGSQL_GETDIAG_SCHEMA_NAME, PLPGSQL_GETDIAG_TABLE_NAME, PLPGSQL_LABEL_LOOP, PLPGSQL_NSTYPE_LABEL, PLPGSQL_NSTYPE_VAR, PLPGSQL_PROMISE_NONE, PLPGSQL_RAISEOPTION_COLUMN, PLPGSQL_RAISEOPTION_CONSTRAINT, PLPGSQL_RAISEOPTION_DATATYPE, PLPGSQL_RAISEOPTION_DETAIL, PLPGSQL_RAISEOPTION_ERRCODE, PLPGSQL_RAISEOPTION_HINT, PLPGSQL_RAISEOPTION_MESSAGE, PLPGSQL_RAISEOPTION_SCHEMA, PLPGSQL_RAISEOPTION_TABLE, PLPGSQL_STMT_ASSERT, PLPGSQL_STMT_ASSIGN, PLPGSQL_STMT_BLOCK, PLPGSQL_STMT_CALL, PLPGSQL_STMT_CASE, PLPGSQL_STMT_CLOSE, PLPGSQL_STMT_COMMIT, PLPGSQL_STMT_DYNEXECUTE, PLPGSQL_STMT_DYNFORS, PLPGSQL_STMT_EXECSQL, PLPGSQL_STMT_EXIT, PLPGSQL_STMT_FETCH, PLPGSQL_STMT_FORC, PLPGSQL_STMT_FOREACH_A, PLPGSQL_STMT_FORI, PLPGSQL_STMT_FORS, PLPGSQL_STMT_GETDIAG, PLPGSQL_STMT_IF, PLPGSQL_STMT_LOOP, PLPGSQL_STMT_OPEN, PLPGSQL_STMT_PERFORM, PLPGSQL_STMT_RAISE, PLPGSQL_STMT_RETURN, PLPGSQL_STMT_RETURN_NEXT, PLPGSQL_STMT_RETURN_QUERY, PLPGSQL_STMT_ROLLBACK, PLPGSQL_STMT_WHILE, PLpgSQL_nsitem } from './plpgsql.ts';
import { $, Arr, Ptr, allocOf, intPtr } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { strcmp, strcpy, strlen } from '../../../runtime/libc.ts';
import { fflush, pg_printf, stdout } from '../../../runtime/stdio.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { CachedFunction } from '../../../include/utils/funccache.ts';
import type { PLpgSQL_case_when, PLpgSQL_condition, PLpgSQL_datum, PLpgSQL_diag_item, PLpgSQL_exception, PLpgSQL_expr, PLpgSQL_function, PLpgSQL_getdiag_kind, PLpgSQL_if_elsif, PLpgSQL_label_type, PLpgSQL_nsitem_type, PLpgSQL_raise_option, PLpgSQL_rec, PLpgSQL_recfield, PLpgSQL_row, PLpgSQL_stmt, PLpgSQL_stmt_assert, PLpgSQL_stmt_assign, PLpgSQL_stmt_block, PLpgSQL_stmt_call, PLpgSQL_stmt_case, PLpgSQL_stmt_close, PLpgSQL_stmt_commit, PLpgSQL_stmt_dynexecute, PLpgSQL_stmt_dynfors, PLpgSQL_stmt_execsql, PLpgSQL_stmt_exit, PLpgSQL_stmt_fetch, PLpgSQL_stmt_forc, PLpgSQL_stmt_foreach_a, PLpgSQL_stmt_fori, PLpgSQL_stmt_fors, PLpgSQL_stmt_getdiag, PLpgSQL_stmt_if, PLpgSQL_stmt_loop, PLpgSQL_stmt_open, PLpgSQL_stmt_perform, PLpgSQL_stmt_raise, PLpgSQL_stmt_return, PLpgSQL_stmt_return_next, PLpgSQL_stmt_return_query, PLpgSQL_stmt_rollback, PLpgSQL_stmt_while, PLpgSQL_var } from './plpgsql.ts';

export type plpgsql_stmt_walker_callback = (a0: PLpgSQL_stmt, a1: any) => void;

export type plpgsql_expr_walker_callback = (a0: PLpgSQL_expr, a1: any) => void;

/** For error reports. */
const $c = 'pl_funcs.c';

// Local variables for namespace handling
//
// The namespace structure actually forms a tree, of which only one linear
// list or "chain" (from the youngest item to the root) is accessible from
// any one plpgsql statement.  During initial parsing of a function, ns_top
// points to the youngest item accessible from the block currently being
// parsed.  We store the entire tree, however, since at runtime we will need
// to access the chain that's relevant to any one statement.
//
// Block boundaries in the namespace chain are marked by PLPGSQL_NSTYPE_LABEL
// items.
export let ns_top: PLpgSQL_nsitem = null;
export function set_ns_top(v: PLpgSQL_nsitem): PLpgSQL_nsitem { return (ns_top = v); }

/** plpgsql_ns_init      Initialize namespace processing for a new function */
export function plpgsql_ns_init(): void {
  ns_top = null;
}

/** plpgsql_ns_push      Create a new namespace level */
export function plpgsql_ns_push(label: Ptr, label_type: PLpgSQL_label_type): void {
  if (label === null) {
    label = $("");
  }
  plpgsql_ns_additem(PLPGSQL_NSTYPE_LABEL, label_type | 0, label);
}

/** plpgsql_ns_pop      Pop entries back to (and including) the last label */
export function plpgsql_ns_pop(): void {
  while (ns_top.itemtype !== PLPGSQL_NSTYPE_LABEL) {
    ns_top = ns_top.prev;
  }
  ns_top = ns_top.prev;
}

/** plpgsql_ns_top      Fetch the current namespace chain end */
export function plpgsql_ns_top(): PLpgSQL_nsitem {
  return ns_top;
}

/** plpgsql_ns_additem    Add an item to the current namespace chain */
export function plpgsql_ns_additem(itemtype: PLpgSQL_nsitem_type, itemno: number, name: Ptr): void {
  let nse: PLpgSQL_nsitem = null;
  // first item added must be a label
  nse = allocOf(PLpgSQL_nsitem, 16 /* name */ + strlen(name) + 1);
  nse.itemtype = itemtype;
  nse.itemno = itemno;
  nse.prev = ns_top;
  strcpy(nse.name, name);
  ns_top = nse;
}

/**
 * plpgsql_ns_lookup    Lookup an identifier in the given namespace chain
 *
 * Note that this only searches for variables, not labels.
 *
 * If localmode is true, only the topmost block level is searched.
 *
 * name1 must be non-NULL.  Pass NULL for name2 and/or name3 if parsing a name
 * with fewer than three components.
 *
 * If names_used isn't NULL, *names_used receives the number of names
 * matched: 0 if no match, 1 if name1 matched an unqualified variable name,
 * 2 if name1 and name2 matched a block label + variable name.
 *
 * Note that name3 is never directly matched to anything.  However, if it
 * isn't NULL, we will disregard qualified matches to scalar variables.
 * Similarly, if name2 isn't NULL, we disregard unqualified matches to
 * scalar variables.
 */
export function plpgsql_ns_lookup(ns_cur: PLpgSQL_nsitem, localmode: boolean, name1: Ptr, name2: Ptr, name3: Ptr, names_used: Arr<number>): PLpgSQL_nsitem {
  // Outer loop iterates once per block level in the namespace chain
  while (ns_cur !== null) {
    let nsitem: PLpgSQL_nsitem = null;
    // Check this level for unqualified match to variable name
    for (nsitem = ns_cur; nsitem.itemtype !== PLPGSQL_NSTYPE_LABEL; nsitem = nsitem.prev) {
      if (strcmp(nsitem.name, name1) === 0) {
        if (name2 === null || nsitem.itemtype !== PLPGSQL_NSTYPE_VAR) {
          if (names_used) {
            names_used[0] = 1;
          }
          return nsitem;
        }
      }
    }
    // Check this level for qualified match to variable name
    if (name2 !== null && strcmp(nsitem.name, name1) === 0) {
      for (nsitem = ns_cur; nsitem.itemtype !== PLPGSQL_NSTYPE_LABEL; nsitem = nsitem.prev) {
        if (strcmp(nsitem.name, name2) === 0) {
          if (name3 === null || nsitem.itemtype !== PLPGSQL_NSTYPE_VAR) {
            if (names_used) {
              names_used[0] = 2;
            }
            return nsitem;
          }
        }
      }
    }
    if (localmode) {
      break;
    }
    // do not look into upper levels
    ns_cur = nsitem.prev;
  }
  // This is just to suppress possibly-uninitialized-variable warnings
  if (names_used) {
    names_used[0] = 0;
  }
  return null; // No match found
}

/** plpgsql_ns_lookup_label    Lookup a label in the given namespace chain */
export function plpgsql_ns_lookup_label(ns_cur: PLpgSQL_nsitem, name: Ptr): PLpgSQL_nsitem {
  while (ns_cur !== null) {
    if (ns_cur.itemtype === PLPGSQL_NSTYPE_LABEL && strcmp(ns_cur.name, name) === 0) {
      return ns_cur;
    }
    ns_cur = ns_cur.prev;
  }
  return null; // label not found
}

/** plpgsql_ns_find_nearest_loop    Find innermost loop label in namespace chain */
export function plpgsql_ns_find_nearest_loop(ns_cur: PLpgSQL_nsitem): PLpgSQL_nsitem {
  while (ns_cur !== null) {
    if (ns_cur.itemtype === PLPGSQL_NSTYPE_LABEL && ns_cur.itemno === PLPGSQL_LABEL_LOOP) {
      return ns_cur;
    }
    ns_cur = ns_cur.prev;
  }
  return null; // no loop found
}

/** Statement type as a string, for use in error messages etc. */
export function plpgsql_stmt_typename(stmt: PLpgSQL_stmt): Ptr {
  switch (stmt.cmd_type) {
    case PLPGSQL_STMT_BLOCK:
      return $("statement block");
    case PLPGSQL_STMT_ASSIGN:
      return $("assignment");
    case PLPGSQL_STMT_IF:
      return $("IF");
    case PLPGSQL_STMT_CASE:
      return $("CASE");
    case PLPGSQL_STMT_LOOP:
      return $("LOOP");
    case PLPGSQL_STMT_WHILE:
      return $("WHILE");
    case PLPGSQL_STMT_FORI:
      return $("FOR with integer loop variable");
    case PLPGSQL_STMT_FORS:
      return $("FOR over SELECT rows");
    case PLPGSQL_STMT_FORC:
      return $("FOR over cursor");
    case PLPGSQL_STMT_FOREACH_A:
      return $("FOREACH over array");
    case PLPGSQL_STMT_EXIT:
      return (stmt as any as PLpgSQL_stmt_exit).is_exit ? $("EXIT") : $("CONTINUE");
    case PLPGSQL_STMT_RETURN:
      return $("RETURN");
    case PLPGSQL_STMT_RETURN_NEXT:
      return $("RETURN NEXT");
    case PLPGSQL_STMT_RETURN_QUERY:
      return $("RETURN QUERY");
    case PLPGSQL_STMT_RAISE:
      return $("RAISE");
    case PLPGSQL_STMT_ASSERT:
      return $("ASSERT");
    case PLPGSQL_STMT_EXECSQL:
      return $("SQL statement");
    case PLPGSQL_STMT_DYNEXECUTE:
      return $("EXECUTE");
    case PLPGSQL_STMT_DYNFORS:
      return $("FOR over EXECUTE statement");
    case PLPGSQL_STMT_GETDIAG:
      return (stmt as any as PLpgSQL_stmt_getdiag).is_stacked ? $("GET STACKED DIAGNOSTICS") : $("GET DIAGNOSTICS");
    case PLPGSQL_STMT_OPEN:
      return $("OPEN");
    case PLPGSQL_STMT_FETCH:
      return (stmt as any as PLpgSQL_stmt_fetch).is_move ? $("MOVE") : $("FETCH");
    case PLPGSQL_STMT_CLOSE:
      return $("CLOSE");
    case PLPGSQL_STMT_PERFORM:
      return $("PERFORM");
    case PLPGSQL_STMT_CALL:
      return (stmt as any as PLpgSQL_stmt_call).is_call ? $("CALL") : $("DO");
    case PLPGSQL_STMT_COMMIT:
      return $("COMMIT");
    case PLPGSQL_STMT_ROLLBACK:
      return $("ROLLBACK");
  }
  return $("unknown");
}

/** GET DIAGNOSTICS item name as a string, for use in error messages etc. */
export function plpgsql_getdiag_kindname(kind: PLpgSQL_getdiag_kind): Ptr {
  switch (kind) {
    case PLPGSQL_GETDIAG_ROW_COUNT:
      return $("ROW_COUNT");
    case PLPGSQL_GETDIAG_ROUTINE_OID:
      return $("PG_ROUTINE_OID");
    case PLPGSQL_GETDIAG_CONTEXT:
      return $("PG_CONTEXT");
    case PLPGSQL_GETDIAG_ERROR_CONTEXT:
      return $("PG_EXCEPTION_CONTEXT");
    case PLPGSQL_GETDIAG_ERROR_DETAIL:
      return $("PG_EXCEPTION_DETAIL");
    case PLPGSQL_GETDIAG_ERROR_HINT:
      return $("PG_EXCEPTION_HINT");
    case PLPGSQL_GETDIAG_RETURNED_SQLSTATE:
      return $("RETURNED_SQLSTATE");
    case PLPGSQL_GETDIAG_COLUMN_NAME:
      return $("COLUMN_NAME");
    case PLPGSQL_GETDIAG_CONSTRAINT_NAME:
      return $("CONSTRAINT_NAME");
    case PLPGSQL_GETDIAG_DATATYPE_NAME:
      return $("PG_DATATYPE_NAME");
    case PLPGSQL_GETDIAG_MESSAGE_TEXT:
      return $("MESSAGE_TEXT");
    case PLPGSQL_GETDIAG_TABLE_NAME:
      return $("TABLE_NAME");
    case PLPGSQL_GETDIAG_SCHEMA_NAME:
      return $("SCHEMA_NAME");
  }
  return $("unknown");
}

// Support for recursing through a PL/pgSQL statement tree
//
// The point of this code is to encapsulate knowledge of where the
// sub-statements and expressions are in a statement tree, avoiding
// duplication of code.  The caller supplies two callbacks, one to
// be invoked on statements and one to be invoked on expressions.
// (The recursion should be started by invoking the statement callback
// on function->action.)  The statement callback should do any
// statement-type-specific action it needs, then recurse by calling
// plpgsql_statement_tree_walker().  The expression callback can be a
// no-op if no per-expression behavior is needed.

/**
 * As in nodeFuncs.h, we respectfully decline to support the C standard's
 * position that a pointer to struct is incompatible with "void *".  Instead,
 * silence related compiler warnings using casts in this macro wrapper.
 */
export function plpgsql_statement_tree_walker_impl(stmt: PLpgSQL_stmt, stmt_callback: (a0: PLpgSQL_stmt, a1: any) => void, expr_callback: (a0: PLpgSQL_expr, a1: any) => void, context: any): void {
  switch (stmt.cmd_type) {
    case PLPGSQL_STMT_BLOCK:
      {
        const bstmt: PLpgSQL_stmt_block = stmt as any as PLpgSQL_stmt_block;
        {
          let st: PLpgSQL_stmt = null;
          let st__outerloop: PLpgSQL_stmt = intPtr(1);
          for (; st__outerloop; st__outerloop = null) {
            for (let st__state = { l: bstmt.body, i: 0 } as ForEachState; st__state.l !== null && st__state.i < st__state.l.length && (st = ListCell.at(st__state.l.elements, st__state.i).ptr_value, true); st__state.i++) {
              stmt_callback(st, context);
            }
          }
        }
        if (bstmt.exceptions) {
          {
            let exc: PLpgSQL_exception = null;
            let exc__outerloop: PLpgSQL_exception = intPtr(1);
            for (; exc__outerloop; exc__outerloop = null) {
              for (let exc__state = { l: bstmt.exceptions.exc_list, i: 0 } as ForEachState; exc__state.l !== null && exc__state.i < exc__state.l.length && (exc = ListCell.at(exc__state.l.elements, exc__state.i).ptr_value, true); exc__state.i++) {
                // conditions list has no interesting sub-structure
                {
                  let st: PLpgSQL_stmt = null;
                  let st__outerloop: PLpgSQL_stmt = intPtr(1);
                  for (; st__outerloop; st__outerloop = null) {
                    for (let st__state = { l: exc.action, i: 0 } as ForEachState; st__state.l !== null && st__state.i < st__state.l.length && (st = ListCell.at(st__state.l.elements, st__state.i).ptr_value, true); st__state.i++) {
                      stmt_callback(st, context);
                    }
                  }
                }
              }
            }
          }
        }
        break;
      }
    case PLPGSQL_STMT_ASSIGN:
      {
        const astmt: PLpgSQL_stmt_assign = stmt as any as PLpgSQL_stmt_assign;
        expr_callback(astmt.expr, context);
        break;
      }
    case PLPGSQL_STMT_IF:
      {
        const ifstmt: PLpgSQL_stmt_if = stmt as any as PLpgSQL_stmt_if;
        expr_callback(ifstmt.cond, context);
        {
          let st: PLpgSQL_stmt = null;
          let st__outerloop: PLpgSQL_stmt = intPtr(1);
          for (; st__outerloop; st__outerloop = null) {
            for (let st__state = { l: ifstmt.then_body, i: 0 } as ForEachState; st__state.l !== null && st__state.i < st__state.l.length && (st = ListCell.at(st__state.l.elements, st__state.i).ptr_value, true); st__state.i++) {
              stmt_callback(st, context);
            }
          }
        }
        {
          let elif: PLpgSQL_if_elsif = null;
          let elif__outerloop: PLpgSQL_if_elsif = intPtr(1);
          for (; elif__outerloop; elif__outerloop = null) {
            for (let elif__state = { l: ifstmt.elsif_list, i: 0 } as ForEachState; elif__state.l !== null && elif__state.i < elif__state.l.length && (elif = ListCell.at(elif__state.l.elements, elif__state.i).ptr_value, true); elif__state.i++) {
              expr_callback(elif.cond, context);
              {
                let st: PLpgSQL_stmt = null;
                let st__outerloop: PLpgSQL_stmt = intPtr(1);
                for (; st__outerloop; st__outerloop = null) {
                  for (let st__state = { l: elif.stmts, i: 0 } as ForEachState; st__state.l !== null && st__state.i < st__state.l.length && (st = ListCell.at(st__state.l.elements, st__state.i).ptr_value, true); st__state.i++) {
                    stmt_callback(st, context);
                  }
                }
              }
            }
          }
        }
        {
          let st: PLpgSQL_stmt = null;
          let st__outerloop: PLpgSQL_stmt = intPtr(1);
          for (; st__outerloop; st__outerloop = null) {
            for (let st__state = { l: ifstmt.else_body, i: 0 } as ForEachState; st__state.l !== null && st__state.i < st__state.l.length && (st = ListCell.at(st__state.l.elements, st__state.i).ptr_value, true); st__state.i++) {
              stmt_callback(st, context);
            }
          }
        }
        break;
      }
    case PLPGSQL_STMT_CASE:
      {
        const cstmt: PLpgSQL_stmt_case = stmt as any as PLpgSQL_stmt_case;
        expr_callback(cstmt.t_expr, context);
        {
          let cwt: PLpgSQL_case_when = null;
          let cwt__outerloop: PLpgSQL_case_when = intPtr(1);
          for (; cwt__outerloop; cwt__outerloop = null) {
            for (let cwt__state = { l: cstmt.case_when_list, i: 0 } as ForEachState; cwt__state.l !== null && cwt__state.i < cwt__state.l.length && (cwt = ListCell.at(cwt__state.l.elements, cwt__state.i).ptr_value, true); cwt__state.i++) {
              expr_callback(cwt.expr, context);
              {
                let st: PLpgSQL_stmt = null;
                let st__outerloop: PLpgSQL_stmt = intPtr(1);
                for (; st__outerloop; st__outerloop = null) {
                  for (let st__state = { l: cwt.stmts, i: 0 } as ForEachState; st__state.l !== null && st__state.i < st__state.l.length && (st = ListCell.at(st__state.l.elements, st__state.i).ptr_value, true); st__state.i++) {
                    stmt_callback(st, context);
                  }
                }
              }
            }
          }
        }
        {
          let st: PLpgSQL_stmt = null;
          let st__outerloop: PLpgSQL_stmt = intPtr(1);
          for (; st__outerloop; st__outerloop = null) {
            for (let st__state = { l: cstmt.else_stmts, i: 0 } as ForEachState; st__state.l !== null && st__state.i < st__state.l.length && (st = ListCell.at(st__state.l.elements, st__state.i).ptr_value, true); st__state.i++) {
              stmt_callback(st, context);
            }
          }
        }
        break;
      }
    case PLPGSQL_STMT_LOOP:
      {
        const lstmt: PLpgSQL_stmt_loop = stmt as any as PLpgSQL_stmt_loop;
        {
          let st: PLpgSQL_stmt = null;
          let st__outerloop: PLpgSQL_stmt = intPtr(1);
          for (; st__outerloop; st__outerloop = null) {
            for (let st__state = { l: lstmt.body, i: 0 } as ForEachState; st__state.l !== null && st__state.i < st__state.l.length && (st = ListCell.at(st__state.l.elements, st__state.i).ptr_value, true); st__state.i++) {
              stmt_callback(st, context);
            }
          }
        }
        break;
      }
    case PLPGSQL_STMT_WHILE:
      {
        const wstmt: PLpgSQL_stmt_while = stmt as any as PLpgSQL_stmt_while;
        expr_callback(wstmt.cond, context);
        {
          let st: PLpgSQL_stmt = null;
          let st__outerloop: PLpgSQL_stmt = intPtr(1);
          for (; st__outerloop; st__outerloop = null) {
            for (let st__state = { l: wstmt.body, i: 0 } as ForEachState; st__state.l !== null && st__state.i < st__state.l.length && (st = ListCell.at(st__state.l.elements, st__state.i).ptr_value, true); st__state.i++) {
              stmt_callback(st, context);
            }
          }
        }
        break;
      }
    case PLPGSQL_STMT_FORI:
      {
        const fori: PLpgSQL_stmt_fori = stmt as any as PLpgSQL_stmt_fori;
        expr_callback(fori.lower, context);
        expr_callback(fori.upper, context);
        expr_callback(fori.step, context);
        {
          let st: PLpgSQL_stmt = null;
          let st__outerloop: PLpgSQL_stmt = intPtr(1);
          for (; st__outerloop; st__outerloop = null) {
            for (let st__state = { l: fori.body, i: 0 } as ForEachState; st__state.l !== null && st__state.i < st__state.l.length && (st = ListCell.at(st__state.l.elements, st__state.i).ptr_value, true); st__state.i++) {
              stmt_callback(st, context);
            }
          }
        }
        break;
      }
    case PLPGSQL_STMT_FORS:
      {
        const fors: PLpgSQL_stmt_fors = stmt as any as PLpgSQL_stmt_fors;
        {
          let st: PLpgSQL_stmt = null;
          let st__outerloop: PLpgSQL_stmt = intPtr(1);
          for (; st__outerloop; st__outerloop = null) {
            for (let st__state = { l: fors.body, i: 0 } as ForEachState; st__state.l !== null && st__state.i < st__state.l.length && (st = ListCell.at(st__state.l.elements, st__state.i).ptr_value, true); st__state.i++) {
              stmt_callback(st, context);
            }
          }
        }
        expr_callback(fors.query, context);
        break;
      }
    case PLPGSQL_STMT_FORC:
      {
        const forc: PLpgSQL_stmt_forc = stmt as any as PLpgSQL_stmt_forc;
        {
          let st: PLpgSQL_stmt = null;
          let st__outerloop: PLpgSQL_stmt = intPtr(1);
          for (; st__outerloop; st__outerloop = null) {
            for (let st__state = { l: forc.body, i: 0 } as ForEachState; st__state.l !== null && st__state.i < st__state.l.length && (st = ListCell.at(st__state.l.elements, st__state.i).ptr_value, true); st__state.i++) {
              stmt_callback(st, context);
            }
          }
        }
        expr_callback(forc.argquery, context);
        break;
      }
    case PLPGSQL_STMT_FOREACH_A:
      {
        const fstmt: PLpgSQL_stmt_foreach_a = stmt as any as PLpgSQL_stmt_foreach_a;
        expr_callback(fstmt.expr, context);
        {
          let st: PLpgSQL_stmt = null;
          let st__outerloop: PLpgSQL_stmt = intPtr(1);
          for (; st__outerloop; st__outerloop = null) {
            for (let st__state = { l: fstmt.body, i: 0 } as ForEachState; st__state.l !== null && st__state.i < st__state.l.length && (st = ListCell.at(st__state.l.elements, st__state.i).ptr_value, true); st__state.i++) {
              stmt_callback(st, context);
            }
          }
        }
        break;
      }
    case PLPGSQL_STMT_EXIT:
      {
        const estmt: PLpgSQL_stmt_exit = stmt as any as PLpgSQL_stmt_exit;
        expr_callback(estmt.cond, context);
        break;
      }
    case PLPGSQL_STMT_RETURN:
      {
        const rstmt: PLpgSQL_stmt_return = stmt as any as PLpgSQL_stmt_return;
        expr_callback(rstmt.expr, context);
        break;
      }
    case PLPGSQL_STMT_RETURN_NEXT:
      {
        const rstmt: PLpgSQL_stmt_return_next = stmt as any as PLpgSQL_stmt_return_next;
        expr_callback(rstmt.expr, context);
        break;
      }
    case PLPGSQL_STMT_RETURN_QUERY:
      {
        const rstmt: PLpgSQL_stmt_return_query = stmt as any as PLpgSQL_stmt_return_query;
        expr_callback(rstmt.query, context);
        expr_callback(rstmt.dynquery, context);
        {
          let ex: PLpgSQL_expr = null;
          let ex__outerloop: PLpgSQL_expr = intPtr(1);
          for (; ex__outerloop; ex__outerloop = null) {
            for (let ex__state = { l: rstmt.params, i: 0 } as ForEachState; ex__state.l !== null && ex__state.i < ex__state.l.length && (ex = ListCell.at(ex__state.l.elements, ex__state.i).ptr_value, true); ex__state.i++) {
              expr_callback(ex, context);
            }
          }
        }
        break;
      }
    case PLPGSQL_STMT_RAISE:
      {
        const rstmt: PLpgSQL_stmt_raise = stmt as any as PLpgSQL_stmt_raise;
        {
          let ex: PLpgSQL_expr = null;
          let ex__outerloop: PLpgSQL_expr = intPtr(1);
          for (; ex__outerloop; ex__outerloop = null) {
            for (let ex__state = { l: rstmt.params, i: 0 } as ForEachState; ex__state.l !== null && ex__state.i < ex__state.l.length && (ex = ListCell.at(ex__state.l.elements, ex__state.i).ptr_value, true); ex__state.i++) {
              expr_callback(ex, context);
            }
          }
        }
        {
          let opt: PLpgSQL_raise_option = null;
          let opt__outerloop: PLpgSQL_raise_option = intPtr(1);
          for (; opt__outerloop; opt__outerloop = null) {
            for (let opt__state = { l: rstmt.options, i: 0 } as ForEachState; opt__state.l !== null && opt__state.i < opt__state.l.length && (opt = ListCell.at(opt__state.l.elements, opt__state.i).ptr_value, true); opt__state.i++) {
              expr_callback(opt.expr, context);
            }
          }
        }
        break;
      }
    case PLPGSQL_STMT_ASSERT:
      {
        const astmt: PLpgSQL_stmt_assert = stmt as any as PLpgSQL_stmt_assert;
        expr_callback(astmt.cond, context);
        expr_callback(astmt.message, context);
        break;
      }
    case PLPGSQL_STMT_EXECSQL:
      {
        const xstmt: PLpgSQL_stmt_execsql = stmt as any as PLpgSQL_stmt_execsql;
        expr_callback(xstmt.sqlstmt, context);
        break;
      }
    case PLPGSQL_STMT_DYNEXECUTE:
      {
        const dstmt: PLpgSQL_stmt_dynexecute = stmt as any as PLpgSQL_stmt_dynexecute;
        expr_callback(dstmt.query, context);
        {
          let ex: PLpgSQL_expr = null;
          let ex__outerloop: PLpgSQL_expr = intPtr(1);
          for (; ex__outerloop; ex__outerloop = null) {
            for (let ex__state = { l: dstmt.params, i: 0 } as ForEachState; ex__state.l !== null && ex__state.i < ex__state.l.length && (ex = ListCell.at(ex__state.l.elements, ex__state.i).ptr_value, true); ex__state.i++) {
              expr_callback(ex, context);
            }
          }
        }
        break;
      }
    case PLPGSQL_STMT_DYNFORS:
      {
        const dstmt: PLpgSQL_stmt_dynfors = stmt as any as PLpgSQL_stmt_dynfors;
        {
          let st: PLpgSQL_stmt = null;
          let st__outerloop: PLpgSQL_stmt = intPtr(1);
          for (; st__outerloop; st__outerloop = null) {
            for (let st__state = { l: dstmt.body, i: 0 } as ForEachState; st__state.l !== null && st__state.i < st__state.l.length && (st = ListCell.at(st__state.l.elements, st__state.i).ptr_value, true); st__state.i++) {
              stmt_callback(st, context);
            }
          }
        }
        expr_callback(dstmt.query, context);
        {
          let ex: PLpgSQL_expr = null;
          let ex__outerloop: PLpgSQL_expr = intPtr(1);
          for (; ex__outerloop; ex__outerloop = null) {
            for (let ex__state = { l: dstmt.params, i: 0 } as ForEachState; ex__state.l !== null && ex__state.i < ex__state.l.length && (ex = ListCell.at(ex__state.l.elements, ex__state.i).ptr_value, true); ex__state.i++) {
              expr_callback(ex, context);
            }
          }
        }
        break;
      }
    case PLPGSQL_STMT_GETDIAG:
      {
        // no interesting sub-structure
        break;
      }
    case PLPGSQL_STMT_OPEN:
      {
        const ostmt: PLpgSQL_stmt_open = stmt as any as PLpgSQL_stmt_open;
        expr_callback(ostmt.argquery, context);
        expr_callback(ostmt.query, context);
        expr_callback(ostmt.dynquery, context);
        {
          let ex: PLpgSQL_expr = null;
          let ex__outerloop: PLpgSQL_expr = intPtr(1);
          for (; ex__outerloop; ex__outerloop = null) {
            for (let ex__state = { l: ostmt.params, i: 0 } as ForEachState; ex__state.l !== null && ex__state.i < ex__state.l.length && (ex = ListCell.at(ex__state.l.elements, ex__state.i).ptr_value, true); ex__state.i++) {
              expr_callback(ex, context);
            }
          }
        }
        break;
      }
    case PLPGSQL_STMT_FETCH:
      {
        const fstmt: PLpgSQL_stmt_fetch = stmt as any as PLpgSQL_stmt_fetch;
        expr_callback(fstmt.expr, context);
        break;
      }
    case PLPGSQL_STMT_CLOSE:
      {
        // no interesting sub-structure
        break;
      }
    case PLPGSQL_STMT_PERFORM:
      {
        const pstmt: PLpgSQL_stmt_perform = stmt as any as PLpgSQL_stmt_perform;
        expr_callback(pstmt.expr, context);
        break;
      }
    case PLPGSQL_STMT_CALL:
      {
        const cstmt: PLpgSQL_stmt_call = stmt as any as PLpgSQL_stmt_call;
        expr_callback(cstmt.expr, context);
        break;
      }
    case PLPGSQL_STMT_COMMIT:
    case PLPGSQL_STMT_ROLLBACK:
      {
        // no interesting sub-structure
        break;
      }
    default:
      throw elog(21, $c, 595, 'plpgsql_statement_tree_walker_impl')("unrecognized cmd_type: %d", stmt.cmd_type);
      break;
  }
}

/**
 * Mark assignment source expressions that have local target variables,
 * that is, the target variable is declared within the exception block
 * most closely containing the assignment itself.  (Such target variables
 * need not be preserved if the assignment's source expression raises an
 * error, since the variable will no longer be accessible afterwards.
 * Detecting this allows better optimization.)
 *
 * This code need not be called if the plpgsql function contains no exception
 * blocks, because mark_expr_as_assignment_source will have set all the flags
 * to true already.  Also, we need not reconsider default-value expressions
 * for variables, because variable declarations are necessarily within the
 * nearest exception block.  (In DECLARE ... BEGIN ... EXCEPTION ... END, the
 * variable initializations are done before entering the exception scope.)
 *
 * Within the recursion, local_dnos is a Bitmapset of dnos of variables
 * known to be declared within the current exception level.
 */
export function mark_stmt(stmt: PLpgSQL_stmt, local_dnos: Bitmapset): void {
  if (stmt === null) {
    return;
  }
  if (stmt.cmd_type === PLPGSQL_STMT_BLOCK) {
    const block: PLpgSQL_stmt_block = stmt as any as PLpgSQL_stmt_block;
    if (block.exceptions) {
      // The block creates a new exception scope, so variables declared
      // at outer levels are nonlocal.  For that matter, so are any
      // variables declared in the block's DECLARE section.  Hence, we
      // must pass down empty local_dnos.
      plpgsql_statement_tree_walker_impl(stmt, mark_stmt as any, mark_expr as any, null);
    } else {
      // Otherwise, the block does not create a new exception scope, and
      // any variables it declares can also be considered local within
      // it.  Note that only initializable datum types (VAR, REC) are
      // included in initvarnos; but that's sufficient for our purposes.
      local_dnos = bms_copy(local_dnos);
      for (let i: number = 0; i < block.n_initvars; i++) {
        local_dnos = bms_add_member(local_dnos, block.initvarnos[i]);
      }
      plpgsql_statement_tree_walker_impl(stmt, mark_stmt as any, mark_expr as any, local_dnos);
      bms_free(local_dnos);
    }
  } else {
    plpgsql_statement_tree_walker_impl(stmt, mark_stmt as any, mark_expr as any, local_dnos);
  }
}

export function mark_expr(expr: PLpgSQL_expr, local_dnos: Bitmapset): void {
  // If this expression has an assignment target, check whether the target
  // is local, and mark the expression accordingly.
  if (expr !== null && expr.target_param >= 0) {
    expr.target_is_local = bms_is_member(expr.target_param, local_dnos);
  }
}

export function plpgsql_mark_local_assignment_targets(func: PLpgSQL_function): void {
  let local_dnos: Bitmapset = null;
  // Function parameters can be treated as local targets at outer level
  local_dnos = null;
  for (let i: number = 0; i < func.fn_nargs; i++) {
    local_dnos = bms_add_member(local_dnos, func.fn_argvarnos[i]);
  }
  mark_stmt(func.action as any as PLpgSQL_stmt, local_dnos);
  bms_free(local_dnos);
}

/**
 * Release memory when a PL/pgSQL function is no longer needed
 *
 * This code only needs to deal with cleaning up PLpgSQL_expr nodes,
 * which may contain references to saved SPI Plans that must be freed.
 * The function tree itself, along with subsidiary data, is freed in
 * one swoop by freeing the function's permanent memory context.
 */
export function free_stmt(stmt: PLpgSQL_stmt, context: any): void {
  if (stmt === null) {
    return;
  }
  plpgsql_statement_tree_walker_impl(stmt, free_stmt, free_expr, null);
}

export function free_expr(expr: PLpgSQL_expr, context: any): void {
  if (expr !== null && expr.plan !== null) {
    SPI_freeplan(expr.plan);
    expr.plan = null;
  }
}

export function plpgsql_free_function_memory(func: PLpgSQL_function): void {
  let i: number = 0;
  // Better not call this on an in-use function
  // Release plans associated with variable declarations
  for (i = 0; i < func.ndatums; i++) {
    const d: PLpgSQL_datum = func.datums[i];
    switch (d.dtype) {
      case PLPGSQL_DTYPE_VAR:
      case PLPGSQL_DTYPE_PROMISE:
        {
          const var_: PLpgSQL_var = d as any as PLpgSQL_var;
          free_expr(var_.default_val, null);
          free_expr(var_.cursor_explicit_expr, null);
        }
        break;
      case PLPGSQL_DTYPE_ROW:
        break;
      case PLPGSQL_DTYPE_REC:
        {
          const rec: PLpgSQL_rec = d as any as PLpgSQL_rec;
          free_expr(rec.default_val, null);
        }
        break;
      case PLPGSQL_DTYPE_RECFIELD:
        break;
      default:
        throw elog(21, $c, 751, 'plpgsql_free_function_memory')("unrecognized data type: %d", d.dtype);
    }
  }
  func.ndatums = 0;
  // Release plans in statement tree
  free_stmt(func.action as any as PLpgSQL_stmt, null);
  func.action = null;
  // And finally, release all memory except the PLpgSQL_function struct
  // itself (which has to be kept around because there may be multiple
  // fn_extra pointers to it).
  if (func.fn_cxt) {
    MemoryContextDelete(func.fn_cxt);
  }
  func.fn_cxt = null;
}

/** Deletion callback used by funccache.c */
export function plpgsql_delete_callback(cfunc: CachedFunction): void {
  plpgsql_free_function_memory(cfunc as any as PLpgSQL_function);
}

// Debug functions for analyzing the compiled code
//
// Sadly, there doesn't seem to be any way to let plpgsql_statement_tree_walker
// bear some of the burden for this.
export let dump_indent: number = 0;
export function set_dump_indent(v: number): number { return (dump_indent = v); }

export function dump_ind(): void {
  let i: number = 0;
  for (i = 0; i < dump_indent; i++) {
    pg_printf(" ");
  }
}

export function dump_stmt(stmt: PLpgSQL_stmt): void {
  pg_printf("%3d:", stmt.lineno);
  switch (stmt.cmd_type) {
    case PLPGSQL_STMT_BLOCK:
      dump_block(stmt as any as PLpgSQL_stmt_block);
      break;
    case PLPGSQL_STMT_ASSIGN:
      dump_assign(stmt as any as PLpgSQL_stmt_assign);
      break;
    case PLPGSQL_STMT_IF:
      dump_if(stmt as any as PLpgSQL_stmt_if);
      break;
    case PLPGSQL_STMT_CASE:
      dump_case(stmt as any as PLpgSQL_stmt_case);
      break;
    case PLPGSQL_STMT_LOOP:
      dump_loop(stmt as any as PLpgSQL_stmt_loop);
      break;
    case PLPGSQL_STMT_WHILE:
      dump_while(stmt as any as PLpgSQL_stmt_while);
      break;
    case PLPGSQL_STMT_FORI:
      dump_fori(stmt as any as PLpgSQL_stmt_fori);
      break;
    case PLPGSQL_STMT_FORS:
      dump_fors(stmt as any as PLpgSQL_stmt_fors);
      break;
    case PLPGSQL_STMT_FORC:
      dump_forc(stmt as any as PLpgSQL_stmt_forc);
      break;
    case PLPGSQL_STMT_FOREACH_A:
      dump_foreach_a(stmt as any as PLpgSQL_stmt_foreach_a);
      break;
    case PLPGSQL_STMT_EXIT:
      dump_exit(stmt as any as PLpgSQL_stmt_exit);
      break;
    case PLPGSQL_STMT_RETURN:
      dump_return(stmt as any as PLpgSQL_stmt_return);
      break;
    case PLPGSQL_STMT_RETURN_NEXT:
      dump_return_next(stmt as any as PLpgSQL_stmt_return_next);
      break;
    case PLPGSQL_STMT_RETURN_QUERY:
      dump_return_query(stmt as any as PLpgSQL_stmt_return_query);
      break;
    case PLPGSQL_STMT_RAISE:
      dump_raise(stmt as any as PLpgSQL_stmt_raise);
      break;
    case PLPGSQL_STMT_ASSERT:
      dump_assert(stmt as any as PLpgSQL_stmt_assert);
      break;
    case PLPGSQL_STMT_EXECSQL:
      dump_execsql(stmt as any as PLpgSQL_stmt_execsql);
      break;
    case PLPGSQL_STMT_DYNEXECUTE:
      dump_dynexecute(stmt as any as PLpgSQL_stmt_dynexecute);
      break;
    case PLPGSQL_STMT_DYNFORS:
      dump_dynfors(stmt as any as PLpgSQL_stmt_dynfors);
      break;
    case PLPGSQL_STMT_GETDIAG:
      dump_getdiag(stmt as any as PLpgSQL_stmt_getdiag);
      break;
    case PLPGSQL_STMT_OPEN:
      dump_open(stmt as any as PLpgSQL_stmt_open);
      break;
    case PLPGSQL_STMT_FETCH:
      dump_fetch(stmt as any as PLpgSQL_stmt_fetch);
      break;
    case PLPGSQL_STMT_CLOSE:
      dump_close(stmt as any as PLpgSQL_stmt_close);
      break;
    case PLPGSQL_STMT_PERFORM:
      dump_perform(stmt as any as PLpgSQL_stmt_perform);
      break;
    case PLPGSQL_STMT_CALL:
      dump_call(stmt as any as PLpgSQL_stmt_call);
      break;
    case PLPGSQL_STMT_COMMIT:
      dump_commit(stmt as any as PLpgSQL_stmt_commit);
      break;
    case PLPGSQL_STMT_ROLLBACK:
      dump_rollback(stmt as any as PLpgSQL_stmt_rollback);
      break;
    default:
      throw elog(21, $c, 916, 'dump_stmt')("unrecognized cmd_type: %d", stmt.cmd_type);
      break;
  }
}

export function dump_stmts(stmts: List): void {
  let s: ListCell = null;
  dump_indent += 2;
  for (let s__state = { l: stmts, i: 0 } as ForEachState; s__state.l !== null && s__state.i < s__state.l.length ? (s = ListCell.at(s__state.l.elements, s__state.i), 1) : (s = null, 0); s__state.i++) {
    dump_stmt(s.ptr_value);
  }
  dump_indent -= 2;
}

export function dump_block(block: PLpgSQL_stmt_block): void {
  let name: Ptr = null;
  if (block.label === null) {
    name = $("*unnamed*");
  } else {
    name = block.label;
  }
  dump_ind();
  pg_printf("BLOCK <<%s>>\n", name);
  dump_stmts(block.body);
  if (block.exceptions) {
    let e: ListCell = null;
    for (let e__state = { l: block.exceptions.exc_list, i: 0 } as ForEachState; e__state.l !== null && e__state.i < e__state.l.length ? (e = ListCell.at(e__state.l.elements, e__state.i), 1) : (e = null, 0); e__state.i++) {
      const exc: PLpgSQL_exception = e.ptr_value;
      let cond: PLpgSQL_condition = null;
      dump_ind();
      pg_printf("    EXCEPTION WHEN ");
      for (cond = exc.conditions; cond; cond = cond.next) {
        if (cond !== exc.conditions) {
          pg_printf(" OR ");
        }
        pg_printf("%s", cond.condname);
      }
      pg_printf(" THEN\n");
      dump_stmts(exc.action);
    }
  }
  dump_ind();
  pg_printf("    END -- %s\n", name);
}

export function dump_assign(stmt: PLpgSQL_stmt_assign): void {
  dump_ind();
  pg_printf("ASSIGN var %d := ", stmt.varno);
  dump_expr(stmt.expr);
  pg_printf("\n");
}

export function dump_if(stmt: PLpgSQL_stmt_if): void {
  let l: ListCell = null;
  dump_ind();
  pg_printf("IF ");
  dump_expr(stmt.cond);
  pg_printf(" THEN\n");
  dump_stmts(stmt.then_body);
  for (let l__state = { l: stmt.elsif_list, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const elif: PLpgSQL_if_elsif = l.ptr_value;
    dump_ind();
    pg_printf("    ELSIF ");
    dump_expr(elif.cond);
    pg_printf(" THEN\n");
    dump_stmts(elif.stmts);
  }
  if (stmt.else_body !== null) {
    dump_ind();
    pg_printf("    ELSE\n");
    dump_stmts(stmt.else_body);
  }
  dump_ind();
  pg_printf("    ENDIF\n");
}

export function dump_case(stmt: PLpgSQL_stmt_case): void {
  let l: ListCell = null;
  dump_ind();
  pg_printf("CASE %d ", stmt.t_varno);
  if (stmt.t_expr) {
    dump_expr(stmt.t_expr);
  }
  pg_printf("\n");
  dump_indent += 6;
  for (let l__state = { l: stmt.case_when_list, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const cwt: PLpgSQL_case_when = l.ptr_value;
    dump_ind();
    pg_printf("WHEN ");
    dump_expr(cwt.expr);
    pg_printf("\n");
    dump_ind();
    pg_printf("THEN\n");
    dump_indent += 2;
    dump_stmts(cwt.stmts);
    dump_indent -= 2;
  }
  if (stmt.have_else) {
    dump_ind();
    pg_printf("ELSE\n");
    dump_indent += 2;
    dump_stmts(stmt.else_stmts);
    dump_indent -= 2;
  }
  dump_indent -= 6;
  dump_ind();
  pg_printf("    ENDCASE\n");
}

export function dump_loop(stmt: PLpgSQL_stmt_loop): void {
  dump_ind();
  pg_printf("LOOP\n");
  dump_stmts(stmt.body);
  dump_ind();
  pg_printf("    ENDLOOP\n");
}

export function dump_while(stmt: PLpgSQL_stmt_while): void {
  dump_ind();
  pg_printf("WHILE ");
  dump_expr(stmt.cond);
  pg_printf("\n");
  dump_stmts(stmt.body);
  dump_ind();
  pg_printf("    ENDWHILE\n");
}

export function dump_fori(stmt: PLpgSQL_stmt_fori): void {
  dump_ind();
  pg_printf("FORI %s %s\n", stmt.var.refname, stmt.reverse ? $("REVERSE") : $("NORMAL"));
  dump_indent += 2;
  dump_ind();
  pg_printf("    lower = ");
  dump_expr(stmt.lower);
  pg_printf("\n");
  dump_ind();
  pg_printf("    upper = ");
  dump_expr(stmt.upper);
  pg_printf("\n");
  if (stmt.step) {
    dump_ind();
    pg_printf("    step = ");
    dump_expr(stmt.step);
    pg_printf("\n");
  }
  dump_indent -= 2;
  dump_stmts(stmt.body);
  dump_ind();
  pg_printf("    ENDFORI\n");
}

export function dump_fors(stmt: PLpgSQL_stmt_fors): void {
  dump_ind();
  pg_printf("FORS %s ", stmt.var.refname);
  dump_expr(stmt.query);
  pg_printf("\n");
  dump_stmts(stmt.body);
  dump_ind();
  pg_printf("    ENDFORS\n");
}

export function dump_forc(stmt: PLpgSQL_stmt_forc): void {
  dump_ind();
  pg_printf("FORC %s ", stmt.var.refname);
  pg_printf("curvar=%d\n", stmt.curvar);
  dump_indent += 2;
  if (stmt.argquery !== null) {
    dump_ind();
    pg_printf("  arguments = ");
    dump_expr(stmt.argquery);
    pg_printf("\n");
  }
  dump_indent -= 2;
  dump_stmts(stmt.body);
  dump_ind();
  pg_printf("    ENDFORC\n");
}

export function dump_foreach_a(stmt: PLpgSQL_stmt_foreach_a): void {
  dump_ind();
  pg_printf("FOREACHA var %d ", stmt.varno);
  if (stmt.slice !== 0) {
    pg_printf("SLICE %d ", stmt.slice);
  }
  pg_printf("IN ");
  dump_expr(stmt.expr);
  pg_printf("\n");
  dump_stmts(stmt.body);
  dump_ind();
  pg_printf("    ENDFOREACHA");
}

export function dump_open(stmt: PLpgSQL_stmt_open): void {
  dump_ind();
  pg_printf("OPEN curvar=%d\n", stmt.curvar);
  dump_indent += 2;
  if (stmt.argquery !== null) {
    dump_ind();
    pg_printf("  arguments = '");
    dump_expr(stmt.argquery);
    pg_printf("'\n");
  }
  if (stmt.query !== null) {
    dump_ind();
    pg_printf("  query = '");
    dump_expr(stmt.query);
    pg_printf("'\n");
  }
  if (stmt.dynquery !== null) {
    dump_ind();
    pg_printf("  execute = '");
    dump_expr(stmt.dynquery);
    pg_printf("'\n");
    if (stmt.params !== null) {
      let lc: ListCell = null;
      let i: number = 0;
      dump_indent += 2;
      dump_ind();
      pg_printf("    USING\n");
      dump_indent += 2;
      i = 1;
      for (let lc__state = { l: stmt.params, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        dump_ind();
        pg_printf("    parameter $%d: ", i++);
        dump_expr(lc.ptr_value);
        pg_printf("\n");
      }
      dump_indent -= 4;
    }
  }
  dump_indent -= 2;
}

export function dump_fetch(stmt: PLpgSQL_stmt_fetch): void {
  dump_ind();
  if (!stmt.is_move) {
    pg_printf("FETCH curvar=%d\n", stmt.curvar);
    dump_cursor_direction(stmt);
    dump_indent += 2;
    if (stmt.target !== null) {
      dump_ind();
      pg_printf("    target = %d %s\n", stmt.target.dno, stmt.target.refname);
    }
    dump_indent -= 2;
  } else {
    pg_printf("MOVE curvar=%d\n", stmt.curvar);
    dump_cursor_direction(stmt);
  }
}

export function dump_cursor_direction(stmt: PLpgSQL_stmt_fetch): void {
  dump_indent += 2;
  dump_ind();
  switch (stmt.direction) {
    case FETCH_FORWARD:
      pg_printf("    FORWARD ");
      break;
    case FETCH_BACKWARD:
      pg_printf("    BACKWARD ");
      break;
    case FETCH_ABSOLUTE:
      pg_printf("    ABSOLUTE ");
      break;
    case FETCH_RELATIVE:
      pg_printf("    RELATIVE ");
      break;
    default:
      pg_printf("??? unknown cursor direction %d", stmt.direction);
  }
  if (stmt.expr) {
    dump_expr(stmt.expr);
    pg_printf("\n");
  } else {
    pg_printf("%ld\n", stmt.how_many);
  }
  dump_indent -= 2;
}

export function dump_close(stmt: PLpgSQL_stmt_close): void {
  dump_ind();
  pg_printf("CLOSE curvar=%d\n", stmt.curvar);
}

export function dump_perform(stmt: PLpgSQL_stmt_perform): void {
  dump_ind();
  pg_printf("PERFORM expr = ");
  dump_expr(stmt.expr);
  pg_printf("\n");
}

export function dump_call(stmt: PLpgSQL_stmt_call): void {
  dump_ind();
  pg_printf("%s expr = ", stmt.is_call ? $("CALL") : $("DO"));
  dump_expr(stmt.expr);
  pg_printf("\n");
}

export function dump_commit(stmt: PLpgSQL_stmt_commit): void {
  dump_ind();
  if (stmt.chain) {
    pg_printf("COMMIT AND CHAIN\n");
  } else {
    pg_printf("COMMIT\n");
  }
}

export function dump_rollback(stmt: PLpgSQL_stmt_rollback): void {
  dump_ind();
  if (stmt.chain) {
    pg_printf("ROLLBACK AND CHAIN\n");
  } else {
    pg_printf("ROLLBACK\n");
  }
}

export function dump_exit(stmt: PLpgSQL_stmt_exit): void {
  dump_ind();
  pg_printf("%s", stmt.is_exit ? $("EXIT") : $("CONTINUE"));
  if (stmt.label !== null) {
    pg_printf(" label='%s'", stmt.label);
  }
  if (stmt.cond !== null) {
    pg_printf(" WHEN ");
    dump_expr(stmt.cond);
  }
  pg_printf("\n");
}

export function dump_return(stmt: PLpgSQL_stmt_return): void {
  dump_ind();
  pg_printf("RETURN ");
  if (stmt.retvarno >= 0) {
    pg_printf("variable %d", stmt.retvarno);
  } else if (stmt.expr !== null) {
    dump_expr(stmt.expr);
  } else {
    pg_printf("NULL");
  }
  pg_printf("\n");
}

export function dump_return_next(stmt: PLpgSQL_stmt_return_next): void {
  dump_ind();
  pg_printf("RETURN NEXT ");
  if (stmt.retvarno >= 0) {
    pg_printf("variable %d", stmt.retvarno);
  } else if (stmt.expr !== null) {
    dump_expr(stmt.expr);
  } else {
    pg_printf("NULL");
  }
  pg_printf("\n");
}

export function dump_return_query(stmt: PLpgSQL_stmt_return_query): void {
  dump_ind();
  if (stmt.query) {
    pg_printf("RETURN QUERY ");
    dump_expr(stmt.query);
    pg_printf("\n");
  } else {
    pg_printf("RETURN QUERY EXECUTE ");
    dump_expr(stmt.dynquery);
    pg_printf("\n");
    if (stmt.params !== null) {
      let lc: ListCell = null;
      let i: number = 0;
      dump_indent += 2;
      dump_ind();
      pg_printf("    USING\n");
      dump_indent += 2;
      i = 1;
      for (let lc__state = { l: stmt.params, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        dump_ind();
        pg_printf("    parameter $%d: ", i++);
        dump_expr(lc.ptr_value);
        pg_printf("\n");
      }
      dump_indent -= 4;
    }
  }
}

export function dump_raise(stmt: PLpgSQL_stmt_raise): void {
  let lc: ListCell = null;
  let i: number = 0;
  dump_ind();
  pg_printf("RAISE level=%d", stmt.elog_level);
  if (stmt.condname) {
    pg_printf(" condname='%s'", stmt.condname);
  }
  if (stmt.message) {
    pg_printf(" message='%s'", stmt.message);
  }
  pg_printf("\n");
  dump_indent += 2;
  for (let lc__state = { l: stmt.params, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    dump_ind();
    pg_printf("    parameter %d: ", i++);
    dump_expr(lc.ptr_value);
    pg_printf("\n");
  }
  if (stmt.options) {
    dump_ind();
    pg_printf("    USING\n");
    dump_indent += 2;
    for (let lc__state = { l: stmt.options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const opt: PLpgSQL_raise_option = lc.ptr_value;
      dump_ind();
      switch (opt.opt_type) {
        case PLPGSQL_RAISEOPTION_ERRCODE:
          pg_printf("    ERRCODE = ");
          break;
        case PLPGSQL_RAISEOPTION_MESSAGE:
          pg_printf("    MESSAGE = ");
          break;
        case PLPGSQL_RAISEOPTION_DETAIL:
          pg_printf("    DETAIL = ");
          break;
        case PLPGSQL_RAISEOPTION_HINT:
          pg_printf("    HINT = ");
          break;
        case PLPGSQL_RAISEOPTION_COLUMN:
          pg_printf("    COLUMN = ");
          break;
        case PLPGSQL_RAISEOPTION_CONSTRAINT:
          pg_printf("    CONSTRAINT = ");
          break;
        case PLPGSQL_RAISEOPTION_DATATYPE:
          pg_printf("    DATATYPE = ");
          break;
        case PLPGSQL_RAISEOPTION_TABLE:
          pg_printf("    TABLE = ");
          break;
        case PLPGSQL_RAISEOPTION_SCHEMA:
          pg_printf("    SCHEMA = ");
          break;
      }
      dump_expr(opt.expr);
      pg_printf("\n");
    }
    dump_indent -= 2;
  }
  dump_indent -= 2;
}

export function dump_assert(stmt: PLpgSQL_stmt_assert): void {
  dump_ind();
  pg_printf("ASSERT ");
  dump_expr(stmt.cond);
  pg_printf("\n");
  dump_indent += 2;
  if (stmt.message !== null) {
    dump_ind();
    pg_printf("    MESSAGE = ");
    dump_expr(stmt.message);
    pg_printf("\n");
  }
  dump_indent -= 2;
}

export function dump_execsql(stmt: PLpgSQL_stmt_execsql): void {
  dump_ind();
  pg_printf("EXECSQL ");
  dump_expr(stmt.sqlstmt);
  pg_printf("\n");
  dump_indent += 2;
  if (stmt.target !== null) {
    dump_ind();
    pg_printf("    INTO%s target = %d %s\n", stmt.strict ? $(" STRICT") : $(""), stmt.target.dno, stmt.target.refname);
  }
  dump_indent -= 2;
}

export function dump_dynexecute(stmt: PLpgSQL_stmt_dynexecute): void {
  dump_ind();
  pg_printf("EXECUTE ");
  dump_expr(stmt.query);
  pg_printf("\n");
  dump_indent += 2;
  if (stmt.target !== null) {
    dump_ind();
    pg_printf("    INTO%s target = %d %s\n", stmt.strict ? $(" STRICT") : $(""), stmt.target.dno, stmt.target.refname);
  }
  if (stmt.params !== null) {
    let lc: ListCell = null;
    let i: number = 0;
    dump_ind();
    pg_printf("    USING\n");
    dump_indent += 2;
    i = 1;
    for (let lc__state = { l: stmt.params, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      dump_ind();
      pg_printf("    parameter %d: ", i++);
      dump_expr(lc.ptr_value);
      pg_printf("\n");
    }
    dump_indent -= 2;
  }
  dump_indent -= 2;
}

export function dump_dynfors(stmt: PLpgSQL_stmt_dynfors): void {
  dump_ind();
  pg_printf("FORS %s EXECUTE ", stmt.var.refname);
  dump_expr(stmt.query);
  pg_printf("\n");
  if (stmt.params !== null) {
    let lc: ListCell = null;
    let i: number = 0;
    dump_indent += 2;
    dump_ind();
    pg_printf("    USING\n");
    dump_indent += 2;
    i = 1;
    for (let lc__state = { l: stmt.params, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      dump_ind();
      pg_printf("    parameter $%d: ", i++);
      dump_expr(lc.ptr_value);
      pg_printf("\n");
    }
    dump_indent -= 4;
  }
  dump_stmts(stmt.body);
  dump_ind();
  pg_printf("    ENDFORS\n");
}

export function dump_getdiag(stmt: PLpgSQL_stmt_getdiag): void {
  let lc: ListCell = null;
  dump_ind();
  pg_printf("GET %s DIAGNOSTICS ", stmt.is_stacked ? $("STACKED") : $("CURRENT"));
  for (let lc__state = { l: stmt.diag_items, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const diag_item: PLpgSQL_diag_item = lc.ptr_value;
    if (lc !== list_head(stmt.diag_items)) {
      pg_printf(", ");
    }
    pg_printf("{var %d} = %s", diag_item.target, plpgsql_getdiag_kindname(diag_item.kind));
  }
  pg_printf("\n");
}

export function dump_expr(expr: PLpgSQL_expr): void {
  pg_printf("'%s'", expr.query);
  if (expr.target_param >= 0) {
    pg_printf(" target %d%s", expr.target_param, expr.target_is_local ? $(" (local)") : $(""));
  }
}

export function plpgsql_dumptree(func: PLpgSQL_function): void {
  let i: number = 0;
  let d: PLpgSQL_datum = null;
  pg_printf("\nExecution tree of successfully compiled PL/pgSQL function %s:\n", func.fn_signature);
  pg_printf("\nFunction's data area:\n");
  for (i = 0; i < func.ndatums; i++) {
    d = func.datums[i];
    pg_printf("    entry %d: ", i);
    switch (d.dtype) {
      case PLPGSQL_DTYPE_VAR:
      case PLPGSQL_DTYPE_PROMISE:
        {
          const var_: PLpgSQL_var = d as any as PLpgSQL_var;
          pg_printf("VAR %-16s type %s (typoid %u) atttypmod %d\n", var_.refname, var_.datatype.typname, var_.datatype.typoid, var_.datatype.atttypmod);
          if (var_.isconst) {
            pg_printf("                                  CONSTANT\n");
          }
          if (var_.notnull) {
            pg_printf("                                  NOT NULL\n");
          }
          if (var_.default_val !== null) {
            pg_printf("                                  DEFAULT ");
            dump_expr(var_.default_val);
            pg_printf("\n");
          }
          if (var_.cursor_explicit_expr !== null) {
            if (var_.cursor_explicit_argrow >= 0) {
              pg_printf("                                  CURSOR argument row %d\n", var_.cursor_explicit_argrow);
            }
            pg_printf("                                  CURSOR IS ");
            dump_expr(var_.cursor_explicit_expr);
            pg_printf("\n");
          }
          if (var_.promise !== PLPGSQL_PROMISE_NONE) {
            pg_printf("                                  PROMISE %d\n", var_.promise | 0);
          }
        }
        break;
      case PLPGSQL_DTYPE_ROW:
        {
          const row: PLpgSQL_row = d as any as PLpgSQL_row;
          pg_printf("ROW %-16s fields", row.refname);
          for (let j: number = 0; j < row.nfields; j++) {
            pg_printf(" %s=var %d", row.fieldnames[j], row.varnos[j]);
          }
          pg_printf("\n");
        }
        break;
      case PLPGSQL_DTYPE_REC:
        pg_printf("REC %-16s typoid %u\n", (d as any as PLpgSQL_rec).refname, (d as any as PLpgSQL_rec).rectypeid);
        if ((d as any as PLpgSQL_rec).isconst) {
          pg_printf("                                  CONSTANT\n");
        }
        if ((d as any as PLpgSQL_rec).notnull) {
          pg_printf("                                  NOT NULL\n");
        }
        if ((d as any as PLpgSQL_rec).default_val !== null) {
          pg_printf("                                  DEFAULT ");
          dump_expr((d as any as PLpgSQL_rec).default_val);
          pg_printf("\n");
        }
        break;
      case PLPGSQL_DTYPE_RECFIELD:
        pg_printf("RECFIELD %-16s of REC %d\n", (d as any as PLpgSQL_recfield).fieldname, (d as any as PLpgSQL_recfield).recparentno);
        break;
      default:
        pg_printf("??? unknown data type %d\n", d.dtype);
    }
  }
  pg_printf("\nFunction's statements:\n");
  dump_indent = 0;
  pg_printf("%3d:", func.action.lineno);
  dump_block(func.action);
  pg_printf("\nEnd of execution tree of function %s\n\n", func.fn_signature);
  fflush(stdout);
}
