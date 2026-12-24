// fsmfuncs.c
//   Functions to investigate FSM pages
//
// These functions are restricted to superusers for the fear of introducing
// security holes if the input checking isn't as water-tight as it should.
// You'd need to be superuser to obtain a raw page image anyway, so
// there's hardly any use case for using these without superuser-rights
// anyway.
//
// Copyright (c) 2007-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   contrib/pageinspect/fsmfuncs.c
import { cstring_to_text_with_len } from '../../backend/utils/adt/varlena.ts';
import { errcode, errmsg } from '../../backend/utils/error/elog.ts';
import { pg_detoast_datum } from '../../backend/utils/fmgr/fmgr.ts';
import { superuser } from '../../backend/utils/misc/superuser.ts';
import { appendStringInfo, initStringInfo } from '../../common/stringinfo.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { PageGetContents, PageIsNew } from '../../include/storage/bufpage.inline.ts';
import { FSMPageData, NodesPerPage } from '../../include/storage/fsm_internals.ts';
import { Datum, Ptr, struct } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { get_page_from_raw } from './rawpage.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';

/** For error reports. */
const $c = 'fsmfuncs.c';

/** Dumps the contents of a FSM page. */
let pg_finfo_fsm_page_contents$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_fsm_page_contents(): Pg_finfo_record {
  return pg_finfo_fsm_page_contents$my_finfo;
}

export function fsm_page_contents(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  let page: Ptr = null;
  let fsmpage: FSMPageData = null;
  let i: number = 0;
  if (!superuser()) {
    throw ereport(21, $c, 44, 'fsm_page_contents')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  page = get_page_from_raw(raw_page);
  if (PageIsNew(page)) {
    fcinfo.isnull = true;
    return 0;
  }
  fsmpage = FSMPageData.of(PageGetContents(page));
  const sinfo = new StringInfoData();
  initStringInfo(sinfo);
  for (i = 0; i < NodesPerPage; i++) {
    if (fsmpage.fp_nodes$at(i) !== 0) {
      appendStringInfo(sinfo, "%d: %d\n", i, fsmpage.fp_nodes$at(i));
    }
  }
  appendStringInfo(sinfo, "fp_next_slot: %d\n", fsmpage.fp_next_slot);
  return cstring_to_text_with_len(sinfo.data, sinfo.len) ?? 0;
}
