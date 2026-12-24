// tsquery_rewrite.c
//   Utilities for reconstructing tsquery
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/tsquery_rewrite.c
import { SPI_connect, SPI_cursor_close, SPI_cursor_fetch, SPI_cursor_open, SPI_finish, SPI_freeplan, SPI_freetuptable, SPI_getbinval, SPI_gettypeid, SPI_prepare, SPI_processed, SPI_tuptable } from '../../executor/spi.ts';
import { QT2QTN, QTN2QT, QTNBinary, QTNClearFlags, QTNCopy, QTNEq, QTNFree, QTNSort, QTNTernary, QTNodeCompare } from './tsquery_util.ts';
import { text_to_cstring } from './varlena.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { CurrentMemoryContext } from '../mmgr/mcxt.ts';
import { TSQUERYOID } from '../../../include/catalog/pg_type_d.ts';
import { HDRSIZETQ, OP_NOT, QI_OPR, QueryItem, TSQueryData } from '../../../include/tsearch/ts_type.ts';
import { DatumGetTSQuery, DatumGetTSQueryCopy } from '../../../include/tsearch/ts_type.inline.ts';
import { QTN_NOCHANGE } from '../../../include/tsearch/ts_utils.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Arr, Datum, Ptr, newArray, samePtr, typed } from '../../../runtime/c.ts';
import { DatumGetPointer, SET_VARSIZE } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { _SPI_plan } from '../../../include/executor/spi_priv.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { QTNode } from '../../../include/tsearch/ts_utils.ts';
import type { PortalData } from '../../../include/utils/portal.ts';

/** For error reports. */
const $c = 'tsquery_rewrite.c';

/**
 * If "node" is equal to "ex", return a copy of "subs" instead.
 * If "ex" matches a subset of node's children, return a modified version
 * of "node" in which those children are replaced with a copy of "subs".
 * Otherwise return "node" unmodified.
 *
 * The QTN_NOCHANGE bit is set in successfully modified nodes, so that
 * we won't uselessly recurse into them.
 * Also, set *isfind true if we make a replacement.
 */
export function findeq(node: QTNode, ex: QTNode, subs: QTNode, isfind: Arr<boolean>): QTNode {
  // Can't match unless signature matches and node type matches.
  if ((node.sign & ex.sign) >>> 0 !== ex.sign || node.valnode.type !== ex.valnode.type) {
    return node;
  }
  // Ignore nodes marked NOCHANGE, too.
  if (node.flags & QTN_NOCHANGE) {
    return node;
  }
  if (node.valnode.type === QI_OPR) {
    // Must be same operator.
    if (node.valnode.qoperator.oper !== ex.valnode.qoperator.oper) {
      return node;
    }
    if (node.nchild === ex.nchild) {
      // Simple case: when same number of children, match if equal.
      // (This is reliable when the children were sorted earlier.)
      if (QTNEq(node, ex)) {
        // Match; delete node and return a copy of subs instead.
        QTNFree(node);
        if (subs) {
          node = QTNCopy(subs);
          node.flags = (node.flags | QTN_NOCHANGE) >>> 0;
        } else {
          node = null;
        }
        isfind[0] = true;
      }
    } else if (node.nchild > ex.nchild && ex.nchild > 0) {
      // AND and OR are commutative/associative, so we should check if a
      // subset of the children match.  For example, if node is A|B|C,
      // and ex is B|C, we have a match after we notionally convert node
      // to A|(B|C).  This does not work for NOT or PHRASE nodes, but we
      // can't get here for those node types because they have a fixed
      // number of children.
      //
      // Because we expect that the children are sorted, it suffices to
      // make one pass through the two lists to find the matches.
      let matched: Arr<boolean> = null;
      let nmatched: number = 0;
      let i: number = 0;
      let j: number = 0;
      // Assert that the subset rule is OK
      // matched[] will record which children of node matched
      matched = newArray(node.nchild, false);
      nmatched = 0;
      i = j = 0;
      while (i < node.nchild && j < ex.nchild) {
        const cmp: number = QTNodeCompare(node.child[i], ex.child[j]);
        if (cmp === 0) {
          // match!
          matched[i] = true;
          nmatched++;
          i++, j++;
        } else if (cmp < 0) {
          // node->child[i] has no match, ignore it
          i++;
        } else {
          // ex->child[j] has no match; we can give up immediately
          break;
        }
      }
      if (nmatched === ex.nchild) {
        // collapse out the matched children of node
        j = 0;
        for (i = 0; i < node.nchild; i++) {
          if (matched[i]) {
            QTNFree(node.child[i]);
          } else {
            node.child[j++] = node.child[i];
          }
        }
        // and instead insert a copy of subs
        if (subs) {
          subs = QTNCopy(subs);
          subs.flags = (subs.flags | QTN_NOCHANGE) >>> 0;
          node.child[j++] = subs;
        }
        node.nchild = j;
        // At this point we might have a node with zero or one child,
        // which should be simplified.  But we leave it to our caller
        // (dofindsubquery) to take care of that.
        // Re-sort the node to put new child in the right place.  This
        // is a bit bogus, because it won't matter for findsubquery's
        // remaining processing, and it's insufficient to prepare the
        // tree for another search (we would need to re-flatten as
        // well, and we don't want to do that because we'd lose the
        // QTN_NOCHANGE marking on the new child).  But it's needed to
        // keep the results the same as the regression tests expect.
        QTNSort(node);
        isfind[0] = true;
      }
      pfree(typed(matched, "bool"));
    }
  } else {
    if (node.valnode.qoperand.valcrc !== ex.valnode.qoperand.valcrc) {
      return node;
    } else if (QTNEq(node, ex)) {
      QTNFree(node);
      if (subs) {
        node = QTNCopy(subs);
        node.flags = (node.flags | QTN_NOCHANGE) >>> 0;
      } else {
        node = null;
      }
      isfind[0] = true;
    }
  }
  return node;
}

/**
 * Recursive guts of findsubquery(): attempt to replace "ex" with "subs"
 * at the root node, and if we failed to do so, recursively match against
 * child nodes.
 *
 * Delete any void subtrees resulting from the replacement.
 * In the following example '5' is replaced by empty operand:
 *
 *   AND    ->    6
 *  /   \
 * 5   OR
 *   /  \
 *    6  5
 */
export function dofindsubquery(root: QTNode, ex: QTNode, subs: QTNode, isfind: Arr<boolean>): QTNode {
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  // also, since it's a bit expensive, let's check for query cancel.
  CHECK_FOR_INTERRUPTS();
  // match at the node itself
  root = findeq(root, ex, subs, isfind);
  // unless we matched here, consider matches at child nodes
  if (root !== null && (root.flags & QTN_NOCHANGE) === 0 && root.valnode.type === QI_OPR) {
    let i: number = 0;
    let j: number = 0;
    // Any subtrees that are replaced by NULL must be dropped from the
    // tree.
    for (i = 0; i < root.nchild; i++) {
      root.child[j] = dofindsubquery(root.child[i], ex, subs, isfind);
      if (root.child[j]) {
        j++;
      }
    }
    root.nchild = j;
    // If we have just zero or one remaining child node, simplify out this
    // operator node.
    if (root.nchild === 0) {
      QTNFree(root);
      root = null;
    } else if (root.nchild === 1 && root.valnode.qoperator.oper !== OP_NOT) {
      const nroot: QTNode = root.child[0];
      pfree(root);
      root = nroot;
    }
  }
  return root;
}

/**
 * Substitute "subs" for "ex" throughout the QTNode tree at root.
 *
 * If isfind isn't NULL, set *isfind to show whether we made any substitution.
 *
 * Both "root" and "ex" must have been through QTNTernary and QTNSort
 * to ensure reliable matching.
 */
export function findsubquery(root: QTNode, ex: QTNode, subs: QTNode, isfind: Arr<boolean>): QTNode {
  const DidFind = [false];
  root = dofindsubquery(root, ex, subs, DidFind);
  if (isfind) {
    isfind[0] = DidFind[0];
  }
  return root;
}

export function tsquery_rewrite_query(fcinfo: FunctionCallInfoBaseData): Datum {
  const query: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[0].value);
  const in_: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let rewritten: TSQueryData = query;
  const outercontext: MemoryContextData = CurrentMemoryContext;
  let oldcontext: MemoryContextData = null;
  let tree: QTNode = null;
  let buf: Ptr = null;
  let plan: _SPI_plan = null;
  let portal: PortalData = null;
  const isnull = [false];
  if (query.size === 0) {
    if (!samePtr(in_, DatumGetPointer(fcinfo.args[1].value))) {
      pfree(in_);
    }
    return rewritten ?? 0;
  }
  tree = QT2QTN(QueryItem.from(query, 8), QueryItem.from(query, 8).$add(query.size * QueryItem.$size));
  QTNTernary(tree);
  QTNSort(tree);
  buf = text_to_cstring(in_);
  SPI_connect();
  if ((plan = SPI_prepare(buf, 0, null)) === null) {
    throw elog(21, $c, 308, 'tsquery_rewrite_query')("SPI_prepare(\"%s\") failed", buf);
  }
  if ((portal = SPI_cursor_open(null, plan, null, null, true)) === null) {
    throw elog(21, $c, 311, 'tsquery_rewrite_query')("SPI_cursor_open(\"%s\") failed", buf);
  }
  SPI_cursor_fetch(portal, true, 100);
  if (SPI_tuptable === null || SPI_tuptable.tupdesc.natts !== 2 || SPI_gettypeid(SPI_tuptable.tupdesc, 1) !== TSQUERYOID || SPI_gettypeid(SPI_tuptable.tupdesc, 2) !== TSQUERYOID) {
    throw ereport(21, $c, 319, 'tsquery_rewrite_query')(errcode(50856066), errmsg("ts_rewrite query must return two tsquery columns"));
  }
  while (SPI_processed > 0n && tree !== null) {
    let i: bigint = 0n;
    for (i = 0n; i < SPI_processed && tree !== null; i++) {
      const qdata: Datum = SPI_getbinval(SPI_tuptable.vals[Number(i)], SPI_tuptable.tupdesc, 1, isnull);
      let sdata: Datum = 0;
      if (isnull[0]) {
        continue;
      }
      sdata = SPI_getbinval(SPI_tuptable.vals[Number(i)], SPI_tuptable.tupdesc, 2, isnull);
      if (!isnull[0]) {
        const qtex: TSQueryData = DatumGetTSQuery(qdata);
        const qtsubs: TSQueryData = DatumGetTSQuery(sdata);
        let qex: QTNode = null;
        let qsubs: QTNode = null;
        if (qtex.size === 0) {
          if (!samePtr(qtex, TSQueryData.of(DatumGetPointer(qdata)))) {
            pfree(qtex);
          }
          if (!samePtr(qtsubs, TSQueryData.of(DatumGetPointer(sdata)))) {
            pfree(qtsubs);
          }
          continue;
        }
        qex = QT2QTN(QueryItem.from(qtex, 8), QueryItem.from(qtex, 8).$add(qtex.size * QueryItem.$size));
        QTNTernary(qex);
        QTNSort(qex);
        if (qtsubs.size) {
          qsubs = QT2QTN(QueryItem.from(qtsubs, 8), QueryItem.from(qtsubs, 8).$add(qtsubs.size * QueryItem.$size));
        }
        oldcontext = MemoryContextSwitchTo(outercontext);
        tree = findsubquery(tree, qex, qsubs, null);
        MemoryContextSwitchTo(oldcontext);
        QTNFree(qex);
        if (!samePtr(qtex, TSQueryData.of(DatumGetPointer(qdata)))) {
          pfree(qtex);
        }
        QTNFree(qsubs);
        if (!samePtr(qtsubs, TSQueryData.of(DatumGetPointer(sdata)))) {
          pfree(qtsubs);
        }
        if (tree) {
          // ready the tree for another pass
          QTNClearFlags(tree, QTN_NOCHANGE);
          QTNTernary(tree);
          QTNSort(tree);
        }
      }
    }
    SPI_freetuptable(SPI_tuptable);
    SPI_cursor_fetch(portal, true, 100);
  }
  SPI_freetuptable(SPI_tuptable);
  SPI_cursor_close(portal);
  SPI_freeplan(plan);
  SPI_finish();
  if (tree) {
    QTNBinary(tree);
    rewritten = QTN2QT(tree);
    QTNFree(tree);
    if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
      pfree(query);
    }
  } else {
    SET_VARSIZE(rewritten, HDRSIZETQ);
    rewritten.size = 0;
  }
  pfree(buf);
  if (!samePtr(in_, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(in_);
  }
  return rewritten ?? 0;
}

export function tsquery_rewrite(fcinfo: FunctionCallInfoBaseData): Datum {
  const query: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[0].value);
  const ex: TSQueryData = DatumGetTSQuery(fcinfo.args[1].value);
  const subst: TSQueryData = DatumGetTSQuery(fcinfo.args[2].value);
  let rewritten: TSQueryData = query;
  let tree: QTNode = null;
  let qex: QTNode = null;
  let subs: QTNode = null;
  if (query.size === 0 || ex.size === 0) {
    if (!samePtr(ex, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
      pfree(ex);
    }
    if (!samePtr(subst, TSQueryData.of(DatumGetPointer(fcinfo.args[2].value)))) {
      pfree(subst);
    }
    return rewritten ?? 0;
  }
  tree = QT2QTN(QueryItem.from(query, 8), QueryItem.from(query, 8).$add(query.size * QueryItem.$size));
  QTNTernary(tree);
  QTNSort(tree);
  qex = QT2QTN(QueryItem.from(ex, 8), QueryItem.from(ex, 8).$add(ex.size * QueryItem.$size));
  QTNTernary(qex);
  QTNSort(qex);
  if (subst.size) {
    subs = QT2QTN(QueryItem.from(subst, 8), QueryItem.from(subst, 8).$add(subst.size * QueryItem.$size));
  }
  tree = findsubquery(tree, qex, subs, null);
  QTNFree(qex);
  QTNFree(subs);
  if (tree === null) {
    SET_VARSIZE(rewritten, HDRSIZETQ);
    rewritten.size = 0;
    if (!samePtr(ex, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
      pfree(ex);
    }
    if (!samePtr(subst, TSQueryData.of(DatumGetPointer(fcinfo.args[2].value)))) {
      pfree(subst);
    }
    return rewritten ?? 0;
  } else {
    QTNBinary(tree);
    rewritten = QTN2QT(tree);
    QTNFree(tree);
  }
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(query);
  }
  if (!samePtr(ex, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(ex);
  }
  if (!samePtr(subst, TSQueryData.of(DatumGetPointer(fcinfo.args[2].value)))) {
    pfree(subst);
  }
  return rewritten ?? 0;
}
