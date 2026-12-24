// print.c
//   various print routines (used mostly for debugging)
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/nodes/print.c
//
// HISTORY
//   AUTHOR      DATE      MAJOR EVENT
//   Andrew Yu      Oct 26, 1994  file creation
import { debugtup } from '../access/common/printtup.ts';
import { nodeToStringWithLocations } from './outfuncs.ts';
import { get_rte_attribute_name } from '../parser/parse_relation.ts';
import { getTypeOutputInfo, get_func_name, get_opname } from '../utils/cache/lsyscache.ts';
import { errdetail_internal, errmsg_internal } from '../utils/error/elog.ts';
import { OidOutputFunctionCall } from '../utils/fmgr/fmgr.ts';
import { appendStringInfo, initStringInfo } from '../../common/stringinfo.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { get_leftop, get_rightop } from '../../include/nodes/nodeFuncs.inline.ts';
import { T_Const, T_FuncExpr, T_OpExpr, T_Var } from '../../include/nodes/nodes.ts';
import { RTE_CTE, RTE_FUNCTION, RTE_GROUP, RTE_JOIN, RTE_NAMEDTUPLESTORE, RTE_RELATION, RTE_RESULT, RTE_SUBQUERY, RTE_TABLEFUNC, RTE_VALUES } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth, lnext } from '../../include/nodes/pg_list.inline.ts';
import { INDEX_VAR, INNER_VAR, OUTER_VAR } from '../../include/nodes/primnodes.ts';
import { $, Ptr, newBytes } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import { fflush, pg_printf, stdout } from '../../runtime/stdio.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { RangeTblEntry } from '../../include/nodes/parsenodes.ts';
import type { EquivalenceClass, EquivalenceMember, PathKey } from '../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Const, FuncExpr, OpExpr, TargetEntry, Var } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';

export const LINELEN = 78;

/** For error reports. */
const $c = 'print.c';

/**
 * print
 *   print contents of Node to stdout
 */
export function print(obj: any): void {
  let s: Ptr = null;
  let f: Ptr = null;
  s = nodeToStringWithLocations(obj);
  f = format_node_dump(s);
  pfree(s);
  pg_printf("%s\n", f);
  fflush(stdout);
  pfree(f);
}

/**
 * pprint
 *   pretty-print contents of Node to stdout
 */
export function pprint(obj: any): void {
  let s: Ptr = null;
  let f: Ptr = null;
  s = nodeToStringWithLocations(obj);
  f = pretty_format_node_dump(s);
  pfree(s);
  pg_printf("%s\n", f);
  fflush(stdout);
  pfree(f);
}

/**
 * elog_node_display
 *   send pretty-printed contents of Node to postmaster log
 */
export function elog_node_display(lev: number, title: Ptr, obj: any, pretty: boolean): void {
  let s: Ptr = null;
  let f: Ptr = null;
  s = nodeToStringWithLocations(obj);
  if (pretty) {
    f = pretty_format_node_dump(s);
  } else {
    f = format_node_dump(s);
  }
  pfree(s);
  ereport(lev, $c, 83, 'elog_node_display')?.(errmsg_internal("%s:", title), errdetail_internal("%s", f));
  pfree(f);
}

/**
 * Format a nodeToString output for display on a terminal.
 *
 * The result is a palloc'd string.
 *
 * This version just tries to break at whitespace.
 */
export function format_node_dump(dump: Ptr): Ptr {
  let i: number = 0;
  let j: number = 0;
  let k: number = 0;
  const str = new StringInfoData();
  initStringInfo(str);
  i = 0;
  const line = newBytes(79);
  for (;;) {
    for (j = 0; j < LINELEN && dump.$m.i8[dump.$o + i] !== 0 /* \x0 */; i++, j++) {
      line.$m.i8[line.$o + j] = dump.$m.i8[dump.$o + i];
    }
    if (dump.$m.i8[dump.$o + i] === 0 /* \x0 */) {
      break;
    }
    if (dump.$m.i8[dump.$o + i] === 32 /* ' ' */) {
      // ok to break at adjacent space
      i++;
    } else {
      for (k = j - 1; k > 0; k--) {
        if (line.$m.i8[line.$o + k] === 32 /* ' ' */) {
          break;
        }
      }
      if (k > 0) {
        // back up; will reprint all after space
        i -= j - k - 1;
        j = k;
      }
    }
    line.$m.i8[line.$o + j] = 0 /* \x0 */;
    appendStringInfo(str, "%s\n", line);
  }
  if (j > 0) {
    line.$m.i8[line.$o + j] = 0 /* \x0 */;
    appendStringInfo(str, "%s\n", line);
  }
  return str.data;
}

/**
 * Format a nodeToString output for display on a terminal.
 *
 * The result is a palloc'd string.
 *
 * This version tries to indent intelligently.
 */
export function pretty_format_node_dump(dump: Ptr): Ptr {
  let indentLev: number = 0;
  let indentDist: number = 0;
  let i: number = 0;
  let j: number = 0;
  const str = new StringInfoData();
  initStringInfo(str);
  indentLev = 0; // logical indent level
  indentDist = 0; // physical indent distance
  i = 0;
  const line = newBytes(79);
  for (;;) {
    for (j = 0; j < indentDist; j++) {
      line.$m.i8[line.$o + j] = 32 /* ' ' */;
    }
    for (; j < LINELEN && dump.$m.i8[dump.$o + i] !== 0 /* \x0 */; i++, j++) {
      line.$m.i8[line.$o + j] = dump.$m.i8[dump.$o + i];
      switch (line.$m.i8[line.$o + j]) {
        case 125 /* '}' */:
          if (j !== indentDist) {
            // print data before the }
            line.$m.i8[line.$o + j] = 0 /* \x0 */;
            appendStringInfo(str, "%s\n", line);
          }
          // print the } at indentDist
          line.$m.i8[line.$o + indentDist] = 125 /* '}' */;
          line.$m.i8[line.$o + (indentDist + 1)] = 0 /* \x0 */;
          appendStringInfo(str, "%s\n", line);
          // outdent
          if (indentLev > 0) {
            indentLev--;
            indentDist = indentLev * 3 < 60 ? indentLev * 3 : 60;
          }
          j = indentDist - 1;
          // j will equal indentDist on next loop iteration
          // suppress whitespace just after }
          while (dump.$m.i8[dump.$o + (i + 1)] === 32 /* ' ' */) {
            i++;
          }
          break;
        case 41 /* ')' */:
          // force line break after ), unless another ) follows
          if (dump.$m.i8[dump.$o + (i + 1)] !== 41 /* ')' */) {
            line.$m.i8[line.$o + (j + 1)] = 0 /* \x0 */;
            appendStringInfo(str, "%s\n", line);
            j = indentDist - 1;
            while (dump.$m.i8[dump.$o + (i + 1)] === 32 /* ' ' */) {
              i++;
            }
          }
          break;
        case 123 /* '{' */:
          // force line break before {
          if (j !== indentDist) {
            line.$m.i8[line.$o + j] = 0 /* \x0 */;
            appendStringInfo(str, "%s\n", line);
          }
          // indent
          indentLev++;
          indentDist = indentLev * 3 < 60 ? indentLev * 3 : 60;
          for (j = 0; j < indentDist; j++) {
            line.$m.i8[line.$o + j] = 32 /* ' ' */;
          }
          line.$m.i8[line.$o + j] = dump.$m.i8[dump.$o + i];
          break;
        case 58 /* ':' */:
          // force line break before :
          if (j !== indentDist) {
            line.$m.i8[line.$o + j] = 0 /* \x0 */;
            appendStringInfo(str, "%s\n", line);
          }
          j = indentDist;
          line.$m.i8[line.$o + j] = dump.$m.i8[dump.$o + i];
          break;
      }
    }
    line.$m.i8[line.$o + j] = 0 /* \x0 */;
    if (dump.$m.i8[dump.$o + i] === 0 /* \x0 */) {
      break;
    }
    appendStringInfo(str, "%s\n", line);
  }
  if (j > 0) {
    appendStringInfo(str, "%s\n", line);
  }
  return str.data;
}

/**
 * print_rt
 *   print contents of range table
 */
export function print_rt(rtable: List): void {
  let l: ListCell = null;
  let i: number = 1;
  pg_printf("resno\trefname  \trelid\tinFromCl\n");
  pg_printf("-----\t---------\t-----\t--------\n");
  for (let l__state = { l: rtable, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rte: RangeTblEntry = l.ptr_value;
    switch (rte.rtekind) {
      case RTE_RELATION:
        pg_printf("%d\t%s\t%u\t%c", i, rte.eref.aliasname, rte.relid, rte.relkind);
        break;
      case RTE_SUBQUERY:
        pg_printf("%d\t%s\t[subquery]", i, rte.eref.aliasname);
        break;
      case RTE_JOIN:
        pg_printf("%d\t%s\t[join]", i, rte.eref.aliasname);
        break;
      case RTE_FUNCTION:
        pg_printf("%d\t%s\t[rangefunction]", i, rte.eref.aliasname);
        break;
      case RTE_TABLEFUNC:
        pg_printf("%d\t%s\t[table function]", i, rte.eref.aliasname);
        break;
      case RTE_VALUES:
        pg_printf("%d\t%s\t[values list]", i, rte.eref.aliasname);
        break;
      case RTE_CTE:
        pg_printf("%d\t%s\t[cte]", i, rte.eref.aliasname);
        break;
      case RTE_NAMEDTUPLESTORE:
        pg_printf("%d\t%s\t[tuplestore]", i, rte.eref.aliasname);
        break;
      case RTE_RESULT:
        pg_printf("%d\t%s\t[result]", i, rte.eref.aliasname);
        break;
      case RTE_GROUP:
        pg_printf("%d\t%s\t[group]", i, rte.eref.aliasname);
        break;
      default:
        pg_printf("%d\t%s\t[unknown rtekind]", i, rte.eref.aliasname);
    }
    pg_printf("\t%s\t%s\n", rte.inh ? $("inh") : $(""), rte.inFromCl ? $("inFromCl") : $(""));
    i++;
  }
}

/**
 * print_expr
 *   print an expression
 */
export function print_expr(expr: Node, rtable: List): void {
  if (expr === null) {
    pg_printf("<>");
    return;
  }
  if (expr.type === T_Var) {
    const var_: Var = expr as any as Var;
    let relname: Ptr = null;
    let attname: Ptr = null;
    switch (var_.varno) {
      case INNER_VAR:
        relname = $("INNER");
        attname = $("?");
        break;
      case OUTER_VAR:
        relname = $("OUTER");
        attname = $("?");
        break;
      case INDEX_VAR:
        relname = $("INDEX");
        attname = $("?");
        break;
      default:
        {
          let rte: RangeTblEntry = null;
          rte = list_nth(rtable, var_.varno - 1);
          relname = rte.eref.aliasname;
          attname = get_rte_attribute_name(rte, var_.varattno);
        }
        break;
    }
    pg_printf("%s.%s", relname, attname);
  } else if (expr.type === T_Const) {
    const c: Const = expr as any as Const;
    const typoutput = [0];
    const typIsVarlena = [false];
    let outputstr: Ptr = null;
    if (c.constisnull) {
      pg_printf("NULL");
      return;
    }
    getTypeOutputInfo(c.consttype, typoutput, typIsVarlena);
    outputstr = OidOutputFunctionCall(typoutput[0], c.constvalue);
    pg_printf("%s", outputstr);
    pfree(outputstr);
  } else if (expr.type === T_OpExpr) {
    const e: OpExpr = expr as any as OpExpr;
    let opname: Ptr = null;
    opname = get_opname(e.opno);
    if (list_length(e.args) > 1) {
      print_expr(get_leftop(e), rtable);
      pg_printf(" %s ", opname !== null ? opname : $("(invalid operator)"));
      print_expr(get_rightop(e), rtable);
    } else {
      pg_printf("%s ", opname !== null ? opname : $("(invalid operator)"));
      print_expr(get_leftop(e), rtable);
    }
  } else if (expr.type === T_FuncExpr) {
    const e: FuncExpr = expr as any as FuncExpr;
    let funcname: Ptr = null;
    let l: ListCell = null;
    funcname = get_func_name(e.funcid);
    pg_printf("%s(", funcname !== null ? funcname : $("(invalid function)"));
    for (let l__state = { l: e.args, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      print_expr(l.ptr_value, rtable);
      if (lnext(e.args, l)) {
        pg_printf(",");
      }
    }
    pg_printf(")");
  } else {
    pg_printf("unknown expr");
  }
}

/**
 * print_pathkeys -
 *   pathkeys list of PathKeys
 */
export function print_pathkeys(pathkeys: List, rtable: List): void {
  let i: ListCell = null;
  pg_printf("(");
  for (let i__state = { l: pathkeys, i: 0 } as ForEachState; i__state.l !== null && i__state.i < i__state.l.length ? (i = ListCell.at(i__state.l.elements, i__state.i), 1) : (i = null, 0); i__state.i++) {
    const pathkey: PathKey = i.ptr_value;
    let eclass: EquivalenceClass = null;
    let k: ListCell = null;
    let first: boolean = true;
    eclass = pathkey.pk_eclass;
    // chase up, in case pathkey is non-canonical
    while (eclass.ec_merged) {
      eclass = eclass.ec_merged;
    }
    pg_printf("(");
    for (let k__state = { l: eclass.ec_members, i: 0 } as ForEachState; k__state.l !== null && k__state.i < k__state.l.length ? (k = ListCell.at(k__state.l.elements, k__state.i), 1) : (k = null, 0); k__state.i++) {
      const mem: EquivalenceMember = k.ptr_value;
      if (first) {
        first = false;
      } else {
        pg_printf(", ");
      }
      print_expr(mem.em_expr as any as Node, rtable);
    }
    pg_printf(")");
    if (lnext(pathkeys, i)) {
      pg_printf(", ");
    }
  }
  pg_printf(")\n");
}

/**
 * print_tl
 *   print targetlist in a more legible way.
 */
export function print_tl(tlist: List, rtable: List): void {
  let tl: ListCell = null;
  pg_printf("(\n");
  for (let tl__state = { l: tlist, i: 0 } as ForEachState; tl__state.l !== null && tl__state.i < tl__state.l.length ? (tl = ListCell.at(tl__state.l.elements, tl__state.i), 1) : (tl = null, 0); tl__state.i++) {
    const tle: TargetEntry = tl.ptr_value;
    pg_printf("\t%d %s\t", tle.resno, tle.resname ? tle.resname : $("<null>"));
    if (tle.ressortgroupref !== 0) {
      pg_printf("(%u):\t", tle.ressortgroupref);
    } else {
      pg_printf("    :\t");
    }
    print_expr(tle.expr as any as Node, rtable);
    pg_printf("\n");
  }
  pg_printf(")\n");
}

/**
 * print_slot
 *   print out the tuple with the given TupleTableSlot
 */
export function print_slot(slot: TupleTableSlot): void {
  if (slot === null || (slot.tts_flags & 2) !== 0) {
    pg_printf("tuple is null.\n");
    return;
  }
  if (slot.tts_tupleDescriptor === null) {
    pg_printf("no tuple descriptor.\n");
    return;
  }
  debugtup(slot, null);
}
