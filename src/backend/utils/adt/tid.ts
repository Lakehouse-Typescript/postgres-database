// tid.c
//   Functions for the built-in type tuple id
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/tid.c
//
// NOTES
//   input routine largely stolen from boxin().
import { table_close, table_open, table_openrv } from '../../access/table/table.ts';
import { table_tuple_get_latest_tid } from '../../access/table/tableam.ts';
import { RecoveryInProgress } from '../../access/transam/xlog.ts';
import { aclcheck_error, pg_class_aclcheck } from '../../catalog/aclchk.ts';
import { makeRangeVarFromNameList } from '../../catalog/namespace.ts';
import { get_relkind_objtype } from '../../catalog/objectaddress.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgint } from '../../libpq/pqformat.ts';
import { get_tle_by_resno } from '../../parser/parse_relation.ts';
import { ItemPointerCompare } from '../../storage/page/itemptr.ts';
import { textToQualifiedNameList } from './varlena.ts';
import { get_namespace_name } from '../cache/lsyscache.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { GetUserId } from '../init/miscinit.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { GetLatestSnapshot, RegisterSnapshot, UnregisterSnapshot } from '../time/snapmgr.ts';
import { SelfItemPointerAttributeNumber } from '../../../include/access/sysattr.ts';
import { table_beginscan_tid, table_endscan } from '../../../include/access/tableam.inline.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { RELKIND_VIEW } from '../../../include/catalog/pg_class_d.ts';
import { TIDOID } from '../../../include/catalog/pg_type_d.ts';
import { hash_any, hash_any_extended } from '../../../include/common/hashfn.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint16, pq_sendint32 } from '../../../include/libpq/pqformat.inline.ts';
import { CMD_SELECT, T_Var } from '../../../include/nodes/nodes.ts';
import { ACL_SELECT } from '../../../include/nodes/parsenodes.ts';
import { list_length, list_nth, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { BlockIdData } from '../../../include/storage/block.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { DatumGetItemPointer, ItemPointerCopy, ItemPointerGetBlockNumberNoCheck, ItemPointerGetDatum, ItemPointerGetOffsetNumberNoCheck, ItemPointerSet } from '../../../include/storage/itemptr.inline.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { USHRT_MAX } from '../../../include/system.ts';
import { ACLCHECK_OK } from '../../../include/utils/acl.ts';
import { $, Arr, Datum, Mem, Ptr, memOf, newArray, newBytes, offOf, ptrTo, sizeof, toInt16 } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetCString, DatumGetInt64, DatumGetPointer, Int32GetDatum, Int64GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { errno, set_errno, strcmp, strtoul, strtoull } from '../../../runtime/libc.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { TableScanDescData } from '../../../include/access/relscan.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Query, RangeTblEntry } from '../../../include/nodes/parsenodes.ts';
import type { RangeVar, TargetEntry, Var } from '../../../include/nodes/primnodes.ts';
import type { RewriteRule, RuleLock } from '../../../include/rewrite/prs2lock.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { AclResult } from '../../../include/utils/acl.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';

export const NTIDARGS = 2;
export const RDELIM = 41;
export const DELIM = 44;
export const LDELIM = 40;

/** For error reports. */
const $c = 'tid.c';

/** tidin */
export function tidin(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  let p$: Mem = null, p = 0;
  let i: number = 0;
  let result: ItemPointerData = null;
  let blockNumber: BlockNumber = 0;
  let offsetNumber: OffsetNumber = 0;
  const badp = [null] as Arr<Ptr>;
  let cvt: number = 0;
  const coord: Arr<Ptr> = newArray(2, null);
  for (i = 0, p$ = memOf(str), p = offOf(str); p$.i8[p] !== 0 && i < NTIDARGS && p$.i8[p] !== RDELIM; ptrTo(p$, p++)) {
    if (p$.i8[p] === DELIM || p$.i8[p] === LDELIM && i === 0) {
      coord[i++] = ptrTo(p$, p + 1);
    }
  }
  if (i < NTIDARGS) {
    errsave(escontext, $c, 70, 'tidin')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "tid", str));
    return 0;
  }
  set_errno(0);
  cvt = Number(BigInt.asIntN(64, strtoull(coord[0], badp, 10)));
  if (errno !== 0 || badp[0].$i8(0) !== DELIM) {
    errsave(escontext, $c, 78, 'tidin')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "tid", str));
    return 0;
  }
  blockNumber = cvt >>> 0;
  // Cope with possibility that unsigned long is wider than BlockNumber, in
  // which case strtoul will not raise an error for some values that are out
  // of the range of BlockNumber.  (See similar code in uint32in_subr().)
  if (cvt !== blockNumber && cvt !== (blockNumber | 0)) {
    errsave(escontext, $c, 92, 'tidin')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "tid", str));
    return 0;
  }
  cvt = Number(strtoull(coord[1], badp, 10));
  if (errno !== 0 || badp[0].$i8(0) !== RDELIM || cvt > USHRT_MAX) {
    errsave(escontext, $c, 101, 'tidin')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "tid", str));
    return 0;
  }
  offsetNumber = cvt & 0xffff;
  result = ItemPointerData.palloc();
  ItemPointerSet(result, blockNumber, offsetNumber);
  return ItemPointerGetDatum(result);
}

/** tidout */
export function tidout(fcinfo: FunctionCallInfoBaseData): Datum {
  const itemPtr: ItemPointerData = DatumGetItemPointer(fcinfo.args[0].value);
  let blockNumber: BlockNumber = 0;
  let offsetNumber: OffsetNumber = 0;
  blockNumber = ItemPointerGetBlockNumberNoCheck(itemPtr);
  offsetNumber = ItemPointerGetOffsetNumberNoCheck(itemPtr);
  const buf = newBytes(32);
  // Perhaps someday we should output this as a record.
  pg_snprintf(buf, 32, "(%u,%u)", blockNumber, offsetNumber);
  return CStringGetDatum(pstrdup(buf));
}

/** tidrecv      - converts external binary format to tid */
export function tidrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let result: ItemPointerData = null;
  let blockNumber: BlockNumber = 0;
  let offsetNumber: OffsetNumber = 0;
  blockNumber = pq_getmsgint(buf, 4);
  offsetNumber = pq_getmsgint(buf, 2) & 0xffff;
  result = ItemPointerData.palloc();
  ItemPointerSet(result, blockNumber, offsetNumber);
  return ItemPointerGetDatum(result);
}

/** tidsend      - converts tid to binary format */
export function tidsend(fcinfo: FunctionCallInfoBaseData): Datum {
  const itemPtr: ItemPointerData = DatumGetItemPointer(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint32(buf, ItemPointerGetBlockNumberNoCheck(itemPtr));
  pq_sendint16(buf, ItemPointerGetOffsetNumberNoCheck(itemPtr));
  return pq_endtypsend(buf) ?? 0;
}

/** PUBLIC ROUTINES                             * */
export function tideq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: ItemPointerData = DatumGetItemPointer(fcinfo.args[0].value);
  const arg2: ItemPointerData = DatumGetItemPointer(fcinfo.args[1].value);
  return BoolGetDatum(ItemPointerCompare(arg1, arg2) === 0);
}

export function tidne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: ItemPointerData = DatumGetItemPointer(fcinfo.args[0].value);
  const arg2: ItemPointerData = DatumGetItemPointer(fcinfo.args[1].value);
  return BoolGetDatum(ItemPointerCompare(arg1, arg2) !== 0);
}

export function tidlt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: ItemPointerData = DatumGetItemPointer(fcinfo.args[0].value);
  const arg2: ItemPointerData = DatumGetItemPointer(fcinfo.args[1].value);
  return BoolGetDatum(ItemPointerCompare(arg1, arg2) < 0);
}

export function tidle(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: ItemPointerData = DatumGetItemPointer(fcinfo.args[0].value);
  const arg2: ItemPointerData = DatumGetItemPointer(fcinfo.args[1].value);
  return BoolGetDatum(ItemPointerCompare(arg1, arg2) <= 0);
}

export function tidgt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: ItemPointerData = DatumGetItemPointer(fcinfo.args[0].value);
  const arg2: ItemPointerData = DatumGetItemPointer(fcinfo.args[1].value);
  return BoolGetDatum(ItemPointerCompare(arg1, arg2) > 0);
}

export function tidge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: ItemPointerData = DatumGetItemPointer(fcinfo.args[0].value);
  const arg2: ItemPointerData = DatumGetItemPointer(fcinfo.args[1].value);
  return BoolGetDatum(ItemPointerCompare(arg1, arg2) >= 0);
}

export function bttidcmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: ItemPointerData = DatumGetItemPointer(fcinfo.args[0].value);
  const arg2: ItemPointerData = DatumGetItemPointer(fcinfo.args[1].value);
  return Int32GetDatum(ItemPointerCompare(arg1, arg2));
}

export function tidlarger(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: ItemPointerData = DatumGetItemPointer(fcinfo.args[0].value);
  const arg2: ItemPointerData = DatumGetItemPointer(fcinfo.args[1].value);
  return ItemPointerGetDatum(ItemPointerCompare(arg1, arg2) >= 0 ? arg1 : arg2);
}

export function tidsmaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: ItemPointerData = DatumGetItemPointer(fcinfo.args[0].value);
  const arg2: ItemPointerData = DatumGetItemPointer(fcinfo.args[1].value);
  return ItemPointerGetDatum(ItemPointerCompare(arg1, arg2) <= 0 ? arg1 : arg2);
}

export function hashtid(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: ItemPointerData = DatumGetItemPointer(fcinfo.args[0].value);
  // While you'll probably have a lot of trouble with a compiler that
  // insists on appending pad space to struct ItemPointerData, we can at
  // least make this code work, by not using sizeof(ItemPointerData).
  // Instead rely on knowing the sizes of the component fields.
  return hash_any(key, 6);
}

export function hashtidextended(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: ItemPointerData = DatumGetItemPointer(fcinfo.args[0].value);
  const seed: bigint = BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value));
  // As above
  return hash_any_extended(key, 6, seed);
}

/**
 * Extract the block number from a TID
 *
 * Returns int8 because BlockNumber is uint32, which exceeds the range of int4.
 */
export function tid_block(fcinfo: FunctionCallInfoBaseData): Datum {
  const tid: ItemPointerData = DatumGetItemPointer(fcinfo.args[0].value);
  // need to use NoCheck, as tidin allows InvalidBlockNumber
  return Int64GetDatum(BigInt(ItemPointerGetBlockNumberNoCheck(tid)));
}

/**
 * Extract the offset number from a TID
 *
 * Returns int4 because OffsetNumber is uint16, which exceeds the range of
 * int2.
 */
export function tid_offset(fcinfo: FunctionCallInfoBaseData): Datum {
  const tid: ItemPointerData = DatumGetItemPointer(fcinfo.args[0].value);
  // need to use NoCheck, as tidin allows InvalidOffsetNumber
  return Int32GetDatum(ItemPointerGetOffsetNumberNoCheck(tid));
}

// Functions to get latest tid of a specified tuple.
//
// Maybe these implementations should be moved to another place

/**
 * Utility wrapper for current CTID functions.
 *   Returns the latest version of a tuple pointing at "tid" for
 *   relation "rel".
 */
export function currtid_internal(rel: RelationData, tid: ItemPointerData): ItemPointerData {
  let result: ItemPointerData = null;
  let aclresult: AclResult = 0;
  let snapshot: SnapshotData = null;
  let scan: TableScanDescData = null;
  result = ItemPointerData.palloc();
  aclresult = pg_class_aclcheck(rel.rd_id, GetUserId(), 2n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, get_relkind_objtype(rel.rd_rel.relkind), rel.rd_rel.relname.data);
  }
  if (rel.rd_rel.relkind === RELKIND_VIEW) {
    return currtid_for_view(rel, tid);
  }
  if (!(rel.rd_rel.relkind === 114 /* 'r' */ || rel.rd_rel.relkind === 105 /* 'i' */ || rel.rd_rel.relkind === 83 /* 'S' */ || rel.rd_rel.relkind === 116 /* 't' */ || rel.rd_rel.relkind === 109 /* 'm' */)) {
    throw ereport(21, $c, 344, 'currtid_internal')(errcode(1088), errmsg("cannot look at latest visible tid for relation \"%s.%s\"", get_namespace_name(rel.rd_rel.relnamespace), rel.rd_rel.relname.data));
  }
  // Temporary and unlogged relations are inaccessible during recovery.
  if (rel.rd_rel.relpersistence !== 112 /* 'p' */ && RecoveryInProgress()) {
    throw ereport(21, $c, 352, 'currtid_internal')(errcode(1088), errmsg("cannot access temporary or unlogged relations during recovery"));
  }
  ItemPointerCopy(tid, result);
  snapshot = RegisterSnapshot(GetLatestSnapshot());
  scan = table_beginscan_tid(rel, snapshot);
  table_tuple_get_latest_tid(scan, result);
  table_endscan(scan);
  UnregisterSnapshot(snapshot);
  return result;
}

/**
 * Handle CTIDs of views.
 *   CTID should be defined in the view and it must
 *   correspond to the CTID of a base relation.
 */
export function currtid_for_view(viewrel: RelationData, tid: ItemPointerData): ItemPointerData {
  const att: TupleDescData = viewrel.rd_att;
  let rulelock: RuleLock = null;
  let rewrite: RewriteRule = null;
  let i: number = 0;
  const natts: number = att.natts;
  let tididx: number = -1;
  for (i = 0; i < natts; i++) {
    const attr: FormData_pg_attribute = TupleDescAttr(att, i);
    if (strcmp(attr.attname.data, $("ctid")) === 0) {
      if (attr.atttypid !== TIDOID) {
        throw ereport(21, $c, 389, 'currtid_for_view')(errcode(1088), errmsg("ctid isn't of type TID"));
      }
      tididx = i;
      break;
    }
  }
  if (tididx < 0) {
    throw ereport(21, $c, 397, 'currtid_for_view')(errcode(1088), errmsg("currtid cannot handle views with no CTID"));
  }
  rulelock = viewrel.rd_rules;
  if (rulelock === null) {
    throw ereport(21, $c, 402, 'currtid_for_view')(errcode(1088), errmsg("the view has no rules"));
  }
  for (i = 0; i < rulelock.numLocks; i++) {
    rewrite = rulelock.rules[i];
    if (rewrite.event === CMD_SELECT) {
      let query: Query = null;
      let tle: TargetEntry = null;
      if (list_length(rewrite.actions) !== 1) {
        throw ereport(21, $c, 414, 'currtid_for_view')(errcode(1088), errmsg("only one select rule is allowed in views"));
      }
      query = list_nth_cell(rewrite.actions, 0).ptr_value;
      tle = get_tle_by_resno(query.targetList, toInt16(tididx + 1));
      if (tle !== null && tle.expr !== null && (tle.expr as any as Node).type === T_Var) {
        const var_: Var = tle.expr as any as Var;
        let rte: RangeTblEntry = null;
        if (!(var_.varno < 0) && var_.varattno === SelfItemPointerAttributeNumber) {
          rte = list_nth(query.rtable, var_.varno - 1);
          if (rte) {
            let result: ItemPointerData = null;
            let rel: RelationData = null;
            rel = table_open(rte.relid, AccessShareLock);
            result = currtid_internal(rel, tid);
            table_close(rel, AccessShareLock);
            return result;
          }
        }
      }
      break;
    }
  }
  throw elog(21, $c, 443, 'currtid_for_view')("currtid cannot handle this view");
  return null;
}

/**
 * currtid_byrelname
 *   Get the latest tuple version of the tuple pointing at a CTID, for a
 *   given relation name.
 */
export function currtid_byrelname(fcinfo: FunctionCallInfoBaseData): Datum {
  const relname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const tid: ItemPointerData = DatumGetItemPointer(fcinfo.args[1].value);
  let result: ItemPointerData = null;
  let relrv: RangeVar = null;
  let rel: RelationData = null;
  relrv = makeRangeVarFromNameList(textToQualifiedNameList(relname));
  rel = table_openrv(relrv, AccessShareLock);
  // grab the latest tuple version associated to this CTID
  result = currtid_internal(rel, tid);
  table_close(rel, AccessShareLock);
  return ItemPointerGetDatum(result);
}
