// execCurrent.c
//   executor support for WHERE CURRENT OF cursor
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/executor/execCurrent.c
import { format_type_be } from '../utils/adt/format_type.ts';
import { text_to_cstring } from '../utils/adt/varlena.ts';
import { get_rel_name } from '../utils/cache/lsyscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { GetPortalByName } from '../utils/mmgr/portalmem.ts';
import { SelfItemPointerAttributeNumber } from '../../include/access/sysattr.ts';
import { REFCURSOROID } from '../../include/catalog/pg_type_d.ts';
import { slot_getsysattr } from '../../include/executor/tuptable.inline.ts';
import { T_AppendState, T_BitmapHeapScanState, T_CustomScanState, T_ForeignScanState, T_IndexOnlyScanState, T_IndexScanState, T_LimitState, T_ResultState, T_SampleScanState, T_SeqScanState, T_SubqueryScanState, T_TidRangeScanState, T_TidScanState } from '../../include/nodes/nodes.ts';
import { ParamExternData } from '../../include/nodes/params.ts';
import { ROW_MARK_KEYSHARE } from '../../include/nodes/plannodes.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerIsValid } from '../../include/storage/itemptr.inline.ts';
import { PORTAL_ONE_SELECT } from '../../include/utils/portal.ts';
import { Arr, Datum, Ptr, setPlain } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import type { IndexScanDescData } from '../../include/access/relscan.ts';
import type { Index } from '../../include/c.ts';
import type { QueryDesc } from '../../include/executor/execdesc.ts';
import type { AppendState, ExecRowMark, ExprContext, IndexOnlyScanState, PlanState, ScanState, SubqueryScanState } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamListInfoData } from '../../include/nodes/params.ts';
import type { CurrentOfExpr } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { PortalData } from '../../include/utils/portal.ts';

/** For error reports. */
const $c = 'execCurrent.c';

/**
 * execCurrentOf
 *
 * Given a CURRENT OF expression and the OID of a table, determine which row
 * of the table is currently being scanned by the cursor named by CURRENT OF,
 * and return the row's TID into *current_tid.
 *
 * Returns true if a row was identified.  Returns false if the cursor is valid
 * for the table but is not currently scanning a row of the table (this is a
 * legal situation in inheritance cases).  Raises error if cursor is not a
 * valid updatable scan of the specified table.
 */
export function execCurrentOf(cexpr: CurrentOfExpr, econtext: ExprContext, table_oid: Oid, current_tid: ItemPointerData): boolean {
  let cursor_name: Ptr = null;
  let table_name: Ptr = null;
  let portal: PortalData = null;
  let queryDesc: QueryDesc = null;
  // Get the cursor name --- may have to look up a parameter reference
  if (cexpr.cursor_name) {
    cursor_name = cexpr.cursor_name;
  } else {
    cursor_name = fetch_cursor_param_value(econtext, cexpr.cursor_param);
  }
  // Fetch table name for possible use in error messages
  table_name = get_rel_name(table_oid);
  if (table_name === null) {
    throw elog(21, $c, 63, 'execCurrentOf')("cache lookup failed for relation %u", table_oid);
  }
  // Find the cursor's portal
  portal = GetPortalByName(cursor_name);
  if (portal === null) {
    throw ereport(21, $c, 68, 'execCurrentOf')(errcode(259), errmsg("cursor \"%s\" does not exist", cursor_name));
  }
  // We have to watch out for non-SELECT queries as well as held cursors,
  // both of which may have null queryDesc.
  if (portal.strategy !== PORTAL_ONE_SELECT) {
    throw ereport(21, $c, 77, 'execCurrentOf')(errcode(258), errmsg("cursor \"%s\" is not a SELECT query", cursor_name));
  }
  queryDesc = portal.queryDesc;
  if (queryDesc === null || queryDesc.estate === null) {
    throw ereport(21, $c, 83, 'execCurrentOf')(errcode(258), errmsg("cursor \"%s\" is held from a previous transaction", cursor_name));
  }
  // We have two different strategies depending on whether the cursor uses
  // FOR UPDATE/SHARE or not.  The reason for supporting both is that the
  // FOR UPDATE code is able to identify a target table in many cases where
  // the other code can't, while the non-FOR-UPDATE case allows use of WHERE
  // CURRENT OF with an insensitive cursor.
  if (queryDesc.estate.es_rowmarks) {
    let erm: ExecRowMark = null;
    let i: Index = 0;
    // Here, the query must have exactly one FOR UPDATE/SHARE reference to
    // the target table, and we dig the ctid info out of that.
    erm = null;
    for (i = 0; i < queryDesc.estate.es_range_table_size; i++) {
      const thiserm: ExecRowMark = queryDesc.estate.es_rowmarks[i];
      if (thiserm === null || !(thiserm.markType <= ROW_MARK_KEYSHARE)) {
        continue;
      }
      // ignore non-FOR UPDATE/SHARE items
      if (thiserm.relid === table_oid) {
        if (erm) {
          throw ereport(21, $c, 116, 'execCurrentOf')(errcode(258), errmsg("cursor \"%s\" has multiple FOR UPDATE/SHARE references to table \"%s\"", cursor_name, table_name));
        }
        erm = thiserm;
      }
    }
    if (erm === null) {
      throw ereport(21, $c, 125, 'execCurrentOf')(errcode(258), errmsg("cursor \"%s\" does not have a FOR UPDATE/SHARE reference to table \"%s\"", cursor_name, table_name));
    }
    // The cursor must have a current result row: per the SQL spec, it's
    // an error if not.
    if (portal.atStart || portal.atEnd) {
      throw ereport(21, $c, 135, 'execCurrentOf')(errcode(258), errmsg("cursor \"%s\" is not positioned on a row", cursor_name));
    }
    // Return the currently scanned TID, if there is one
    if (ItemPointerIsValid(erm.curCtid)) {
      setPlain(current_tid, erm.curCtid, 6);
      return true;
    }
    // This table didn't produce the cursor's current row; some other
    // inheritance child of the same parent must have.  Signal caller to
    // do nothing on this table.
    return false;
  } else {
    // Without FOR UPDATE, we dig through the cursor's plan to find the
    // scan node.  Fail if it's not there or buried underneath
    // aggregation.
    let scanstate: ScanState = null;
    const pending_rescan = [false];
    scanstate = search_plan_tree(queryDesc.planstate, table_oid, pending_rescan);
    if (scanstate === null) {
      throw ereport(21, $c, 167, 'execCurrentOf')(errcode(258), errmsg("cursor \"%s\" is not a simply updatable scan of table \"%s\"", cursor_name, table_name));
    }
    // The cursor must have a current result row: per the SQL spec, it's
    // an error if not.  We test this at the top level, rather than at the
    // scan node level, because in inheritance cases any one table scan
    // could easily not be on a row. We want to return false, not raise
    // error, if the passed-in table OID is for one of the inactive scans.
    if (portal.atStart || portal.atEnd) {
      throw ereport(21, $c, 180, 'execCurrentOf')(errcode(258), errmsg("cursor \"%s\" is not positioned on a row", cursor_name));
    }
    // Now OK to return false if we found an inactive scan.  It is
    // inactive either if it's not positioned on a row, or there's a
    // rescan pending for it.
    if (scanstate.ss_ScanTupleSlot === null || (scanstate.ss_ScanTupleSlot.tts_flags & 2) !== 0 || pending_rescan[0]) {
      return false;
    }
    // Extract TID of the scan's current row.  The mechanism for this is
    // in principle scan-type-dependent, but for most scan types, we can
    // just dig the TID out of the physical scan tuple.
    if ((scanstate as any as Node).type === T_IndexOnlyScanState) {
      // For IndexOnlyScan, the tuple stored in ss_ScanTupleSlot may be
      // a virtual tuple that does not have the ctid column, so we have
      // to get the TID from xs_heaptid.
      const scan: IndexScanDescData = (scanstate as any as IndexOnlyScanState).ioss_ScanDesc;
      setPlain(current_tid, scan.xs_heaptid, 6);
    } else {
      // Default case: try to fetch TID from the scan node's current
      // tuple.  As an extra cross-check, verify tableoid in the current
      // tuple.  If the scan hasn't provided a physical tuple, we have
      // to fail.
      let ldatum: Datum = 0;
      const lisnull = [false];
      let tuple_tid: ItemPointerData = null;
      ldatum = slot_getsysattr(scanstate.ss_ScanTupleSlot, SelfItemPointerAttributeNumber, lisnull);
      if (lisnull[0]) {
        throw ereport(21, $c, 237, 'execCurrentOf')(errcode(258), errmsg("cursor \"%s\" is not a simply updatable scan of table \"%s\"", cursor_name, table_name));
      }
      tuple_tid = ItemPointerData.of(DatumGetPointer(ldatum));
      setPlain(current_tid, tuple_tid, 6);
    }
    return true;
  }
}

/**
 * fetch_cursor_param_value
 *
 * Fetch the string value of a param, verifying it is of type REFCURSOR.
 */
export function fetch_cursor_param_value(econtext: ExprContext, paramId: number): Ptr {
  const paramInfo: ParamListInfoData = econtext.ecxt_param_list_info;
  if (paramInfo !== null && paramId > 0 && paramId <= paramInfo.numParams) {
    let prm: ParamExternData = null;
    // give hook a chance in case parameter is dynamic
    if (paramInfo.paramFetch !== null) {
      const prmdata = new ParamExternData();
      prm = paramInfo.paramFetch(paramInfo, paramId, false, prmdata);
    } else {
      prm = paramInfo.params[paramId - 1];
    }
    if (prm.ptype !== 0 && !prm.isnull) {
      // safety check in case hook did something unexpected
      if (prm.ptype !== REFCURSOROID) {
        throw ereport(21, $c, 278, 'fetch_cursor_param_value')(errcode(67141764), errmsg("type of parameter %d (%s) does not match that when preparing the plan (%s)", paramId, format_type_be(prm.ptype), format_type_be(1790)));
      }
      // We know that refcursor uses text's I/O routines
      return text_to_cstring(DatumGetPointer(prm.value));
    }
  }
  throw ereport(21, $c, 290, 'fetch_cursor_param_value')(errcode(67137668), errmsg("no value found for parameter %d", paramId));
  return null;
}

/**
 * search_plan_tree
 *
 * Search through a PlanState tree for a scan node on the specified table.
 * Return NULL if not found or multiple candidates.
 *
 * CAUTION: this function is not charged simply with finding some candidate
 * scan, but with ensuring that that scan returned the plan tree's current
 * output row.  That's why we must reject multiple-match cases.
 *
 * If a candidate is found, set *pending_rescan to true if that candidate
 * or any node above it has a pending rescan action, i.e. chgParam != NULL.
 * That indicates that we shouldn't consider the node to be positioned on a
 * valid tuple, even if its own state would indicate that it is.  (Caller
 * must initialize *pending_rescan to false, and should not trust its state
 * if multiple candidates are found.)
 */
export function search_plan_tree(node: PlanState, table_oid: Oid, pending_rescan: Arr<boolean>): ScanState {
  let result: ScanState = null;
  if (node === null) {
    return null;
  }
  switch ((node as any as Node).type) {
    // Relation scan nodes can all be treated alike: check to see if
    // they are scanning the specified table.
    //
    // ForeignScan and CustomScan might not have a currentRelation, in
    // which case we just ignore them.  (We dare not descend to any
    // child plan nodes they might have, since we do not know the
    // relationship of such a node's current output tuple to the
    // children's current outputs.)
    case T_SeqScanState:
    case T_SampleScanState:
    case T_IndexScanState:
    case T_IndexOnlyScanState:
    case T_BitmapHeapScanState:
    case T_TidScanState:
    case T_TidRangeScanState:
    case T_ForeignScanState:
    case T_CustomScanState:
      {
        const sstate: ScanState = node as any as ScanState;
        if (sstate.ss_currentRelation !== null && sstate.ss_currentRelation.rd_id === table_oid) {
          result = sstate;
        }
        break;
      }
    // For Append, we can check each input node.  It is safe to
    // descend to the inputs because only the input that resulted in
    // the Append's current output node could be positioned on a tuple
    // at all; the other inputs are either at EOF or not yet started.
    // Hence, if the desired table is scanned by some
    // currently-inactive input node, we will find that node but then
    // our caller will realize that it didn't emit the tuple of
    // interest.
    //
    // We do need to watch out for multiple matches (possible if
    // Append was from UNION ALL rather than an inheritance tree).
    //
    // Note: we can NOT descend through MergeAppend similarly, since
    // its inputs are likely all active, and we don't know which one
    // returned the current output tuple.  (Perhaps that could be
    // fixed if we were to let this code know more about MergeAppend's
    // internal state, but it does not seem worth the trouble.  Users
    // should not expect plans for ORDER BY queries to be considered
    // simply-updatable, since they won't be if the sorting is
    // implemented by a Sort node.)
    case T_AppendState:
      {
        const astate: AppendState = node as any as AppendState;
        let i: number = 0;
        for (i = 0; i < astate.as_nplans; i++) {
          const elem: ScanState = search_plan_tree(astate.appendplans[i], table_oid, pending_rescan);
          if (elem === null) {
            continue;
          }
          if (result) {
            return null; // multiple matches
          }
          result = elem;
        }
        break;
      }
    // Result and Limit can be descended through (these are safe
    // because they always return their input's current row)
    case T_ResultState:
    case T_LimitState:
      result = search_plan_tree(node.lefttree, table_oid, pending_rescan);
      break;
    // SubqueryScan too, but it keeps the child in a different place
    case T_SubqueryScanState:
      result = search_plan_tree((node as any as SubqueryScanState).subplan, table_oid, pending_rescan);
      break;
    default:
      // Otherwise, assume we can't descend through it
      break;
  }
  // If we found a candidate at or below this node, then this node's
  // chgParam indicates a pending rescan that will affect the candidate.
  if (result !== null && node.chgParam !== null) {
    pending_rescan[0] = true;
  }
  return result;
}
