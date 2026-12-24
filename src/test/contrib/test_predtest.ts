// test_predtest.c
//   Test correctness of optimizer's predicate proof logic.
//
// Copyright (c) 2018-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_predtest/test_predtest.c
import { heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../../backend/access/common/tupdesc.ts';
import { BlessTupleDesc } from '../../backend/executor/execTuples.ts';
import { SPI_connect, SPI_execute_plan, SPI_finish, SPI_getbinval, SPI_plan_get_cached_plan, SPI_prepare, SPI_processed, SPI_tuptable } from '../../backend/executor/spi.ts';
import { make_ands_implicit } from '../../backend/nodes/makefuncs.ts';
import { predicate_implied_by, predicate_refuted_by } from '../../backend/optimizer/util/predtest.ts';
import { text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { BOOLOID } from '../../include/catalog/pg_type_d.ts';
import { SPI_OK_FINISH, SPI_OK_SELECT } from '../../include/executor/spi.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { CMD_SELECT } from '../../include/nodes/nodes.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { $, Arr, Datum, Ptr, charArray, newArray, padArray, struct } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetPointer } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { _SPI_plan } from '../../include/executor/spi_priv.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { Plan, PlannedStmt } from '../../include/nodes/plannodes.ts';
import type { Expr } from '../../include/nodes/primnodes.ts';
import type { CachedPlan } from '../../include/utils/plancache.ts';

/** For error reports. */
const $c = 'test_predtest.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

/** test_predtest(query text) returns record */
let pg_finfo_test_predtest$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_predtest(): Pg_finfo_record {
  return pg_finfo_test_predtest$my_finfo;
}

export function test_predtest(fcinfo: FunctionCallInfoBaseData): Datum {
  const txt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const query_string: Ptr = text_to_cstring(txt);
  let spiplan: _SPI_plan = null;
  let spirc: number = 0;
  let tupdesc: TupleDescData = null;
  let s_i_holds: boolean = false;
  let w_i_holds: boolean = false;
  let s_r_holds: boolean = false;
  let w_r_holds: boolean = false;
  let cplan: CachedPlan = null;
  let stmt: PlannedStmt = null;
  let plan: Plan = null;
  let clause1: Expr = null;
  let clause2: Expr = null;
  let strong_implied_by: boolean = false;
  let weak_implied_by: boolean = false;
  let strong_refuted_by: boolean = false;
  let weak_refuted_by: boolean = false;
  let i: number = 0;
  // We use SPI to parse, plan, and execute the test query
  SPI_connect();
  // First, plan and execute the query, and inspect the results.  To the
  // extent that the query fully exercises the two expressions, this
  // provides an experimental indication of whether implication or
  // refutation holds.
  spiplan = SPI_prepare(query_string, 0, null);
  if (spiplan === null) {
    throw elog(21, $c, 67, 'test_predtest')("SPI_prepare failed for \"%s\"", query_string);
  }
  spirc = SPI_execute_plan(spiplan, null, null, true, 0);
  if (spirc !== SPI_OK_SELECT) {
    throw elog(21, $c, 71, 'test_predtest')("failed to execute \"%s\"", query_string);
  }
  tupdesc = SPI_tuptable.tupdesc;
  if (tupdesc.natts !== 2 || TupleDescAttr(tupdesc, 0).atttypid !== BOOLOID || TupleDescAttr(tupdesc, 1).atttypid !== BOOLOID) {
    throw elog(21, $c, 76, 'test_predtest')("test_predtest query must yield two boolean columns");
  }
  s_i_holds = w_i_holds = s_r_holds = w_r_holds = true;
  for (i = 0; BigInt.asUintN(64, BigInt(i)) < SPI_processed; i++) {
    const tup: HeapTupleData = SPI_tuptable.vals[i];
    let dat: Datum = 0;
    const isnull = [false];
    let c1: number = 0;
    let c2: number = 0;
    // Extract column values in a 3-way representation
    dat = SPI_getbinval(tup, tupdesc, 1, isnull);
    if (isnull[0]) {
      c1 = 110 /* 'n' */;
    } else if (DatumGetBool(dat)) {
      c1 = 116 /* 't' */;
    } else {
      c1 = 102 /* 'f' */;
    }
    dat = SPI_getbinval(tup, tupdesc, 2, isnull);
    if (isnull[0]) {
      c2 = 110 /* 'n' */;
    } else if (DatumGetBool(dat)) {
      c2 = 116 /* 't' */;
    } else {
      c2 = 102 /* 'f' */;
    }
    // Check for violations of various proof conditions
    // strong implication: truth of c2 implies truth of c1
    if (c2 === 116 /* 't' */ && c1 !== 116 /* 't' */) {
      s_i_holds = false;
    }
    // weak implication: non-falsity of c2 implies non-falsity of c1
    if (c2 !== 102 /* 'f' */ && c1 === 102 /* 'f' */) {
      w_i_holds = false;
    }
    // strong refutation: truth of c2 implies falsity of c1
    if (c2 === 116 /* 't' */ && c1 !== 102 /* 'f' */) {
      s_r_holds = false;
    }
    // weak refutation: truth of c2 implies non-truth of c1
    if (c2 === 116 /* 't' */ && c1 === 116 /* 't' */) {
      w_r_holds = false;
    }
  }
  // Strong refutation implies weak refutation, so we should never observe
  // s_r_holds = true with w_r_holds = false.
  //
  // We can't make a comparable assertion for implication since moving from
  // strong to weak implication expands the allowed values of "A" from true
  // to either true or NULL.
  //
  // If this fails it constitutes a bug not with the proofs but with either
  // this test module or a more core part of expression evaluation since we
  // are validating the logical correctness of the observed result rather
  // than the proof.
  if (s_r_holds && !w_r_holds) {
    elog(19, $c, 134, 'test_predtest')?.("s_r_holds was true; w_r_holds must not be false");
  }
  // Now, dig the clause querytrees out of the plan, and see what predtest.c
  // does with them.
  cplan = SPI_plan_get_cached_plan(spiplan);
  if (cplan === null || list_length(cplan.stmt_list) !== 1) {
    throw elog(21, $c, 143, 'test_predtest')("test_predtest query string must contain exactly one query");
  }
  stmt = list_nth_cell(cplan.stmt_list, 0).ptr_value;
  if (stmt.commandType !== CMD_SELECT) {
    throw elog(21, $c, 146, 'test_predtest')("test_predtest query must be a SELECT");
  }
  plan = stmt.planTree;
  clause1 = list_nth_cell(plan.targetlist, 0).ptr_value.expr;
  clause2 = list_nth_cell(plan.targetlist, 1).ptr_value.expr;
  // Because the clauses are in the SELECT list, preprocess_expression did
  // not pass them through canonicalize_qual nor make_ands_implicit.
  //
  // We can't do canonicalize_qual here, since it's unclear whether the
  // expressions ought to be treated as WHERE or CHECK clauses. Fortunately,
  // useful test expressions wouldn't be affected by those transformations
  // anyway.  We should do make_ands_implicit, though.
  //
  // Another way in which this does not exactly duplicate the normal usage
  // of the proof functions is that they are often given qual clauses
  // containing RestrictInfo nodes.  But since predtest.c just looks through
  // those anyway, it seems OK to not worry about that point.
  clause1 = make_ands_implicit(clause1) as any as Expr;
  clause2 = make_ands_implicit(clause2) as any as Expr;
  strong_implied_by = predicate_implied_by(clause1 as any as List, clause2 as any as List, false);
  weak_implied_by = predicate_implied_by(clause1 as any as List, clause2 as any as List, true);
  strong_refuted_by = predicate_refuted_by(clause1 as any as List, clause2 as any as List, false);
  weak_refuted_by = predicate_refuted_by(clause1 as any as List, clause2 as any as List, true);
  // Issue warning if any proof is demonstrably incorrect.
  if (strong_implied_by && !s_i_holds) {
    elog(19, $c, 189, 'test_predtest')?.("strong_implied_by result is incorrect");
  }
  if (weak_implied_by && !w_i_holds) {
    elog(19, $c, 191, 'test_predtest')?.("weak_implied_by result is incorrect");
  }
  if (strong_refuted_by && !s_r_holds) {
    elog(19, $c, 193, 'test_predtest')?.("strong_refuted_by result is incorrect");
  }
  if (weak_refuted_by && !w_r_holds) {
    elog(19, $c, 195, 'test_predtest')?.("weak_refuted_by result is incorrect");
  }
  // As with our earlier check of the logical consistency of whether strong
  // and weak refutation hold, we ought never prove strong refutation
  // without also proving weak refutation.
  //
  // Also as earlier we cannot make the same guarantee about implication
  // proofs.
  //
  // A warning here suggests a bug in the proof code.
  if (strong_refuted_by && !weak_refuted_by) {
    elog(19, $c, 208, 'test_predtest')?.("strong_refuted_by was proven; weak_refuted_by should also be proven");
  }
  // Clean up and return a record of the results.
  if (SPI_finish() !== SPI_OK_FINISH) {
    throw elog(21, $c, 214, 'test_predtest')("SPI_finish failed");
  }
  tupdesc = CreateTemplateTupleDesc(8);
  TupleDescInitEntry(tupdesc, 1, $("strong_implied_by"), BOOLOID, -1, 0);
  TupleDescInitEntry(tupdesc, 2, $("weak_implied_by"), BOOLOID, -1, 0);
  TupleDescInitEntry(tupdesc, 3, $("strong_refuted_by"), BOOLOID, -1, 0);
  TupleDescInitEntry(tupdesc, 4, $("weak_refuted_by"), BOOLOID, -1, 0);
  TupleDescInitEntry(tupdesc, 5, $("s_i_holds"), BOOLOID, -1, 0);
  TupleDescInitEntry(tupdesc, 6, $("w_i_holds"), BOOLOID, -1, 0);
  TupleDescInitEntry(tupdesc, 7, $("s_r_holds"), BOOLOID, -1, 0);
  TupleDescInitEntry(tupdesc, 8, $("w_r_holds"), BOOLOID, -1, 0);
  TupleDescFinalize(tupdesc);
  tupdesc = BlessTupleDesc(tupdesc);
  const values = newArray<Datum>(8, 0);
  values[0] = BoolGetDatum(strong_implied_by);
  values[1] = BoolGetDatum(weak_implied_by);
  values[2] = BoolGetDatum(strong_refuted_by);
  values[3] = BoolGetDatum(weak_refuted_by);
  values[4] = BoolGetDatum(s_i_holds);
  values[5] = BoolGetDatum(w_i_holds);
  values[6] = BoolGetDatum(s_r_holds);
  values[7] = BoolGetDatum(w_r_holds);
  const nulls = padArray(newArray(8, false), [false]);
  return HeapTupleGetDatum(heap_form_tuple(tupdesc, values, nulls));
}
