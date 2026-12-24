// test_parser.c
//   Simple example of a text search parser
//
// Copyright (c) 2007-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_parser/test_parser.c
import { pstrdup } from '../../backend/utils/mmgr/mcxt.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocObjs, asArr, charArray, elemAt, struct } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer, Int32GetDatum } from '../../runtime/datum.ts';
import { pfree } from '../../runtime/memory.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';

/** self-defined type */
export class ParserState extends Struct {
  /** text to parse */
  buffer: Ptr = null;
  /** length of the text in buffer */
  len: number = 0;
  /** position of the parser */
  pos: number = 0;
  $copy(s: any): void { this.buffer = s.buffer; this.len = s.len; this.pos = s.pos; }
  $clear(): void { this.buffer = null; this.len = 0; this.pos = 0; }
  static at(p: ParserState, i: number): ParserState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["buffer", 0, "ptr", 0], ["len", 8, "i32", 0], ["pos", 12, "i32", 0]];
}

export class LexDescr extends Struct {
  lexid: number = 0;
  alias: Ptr = null;
  descr: Ptr = null;
  $copy(s: any): void { this.lexid = s.lexid; this.alias = s.alias; this.descr = s.descr; }
  $clear(): void { this.lexid = 0; this.alias = null; this.descr = null; }
  static at(p: LexDescr, i: number): LexDescr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["lexid", 0, "i32", 0], ["alias", 8, "ptr", 0], ["descr", 16, "ptr", 0]];
}

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// types

// self-defined type

// text to parse

// length of the text in buffer

// position of the parser

/** functions */
let pg_finfo_testprs_start$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_testprs_start(): Pg_finfo_record {
  return pg_finfo_testprs_start$my_finfo;
}

let pg_finfo_testprs_getlexeme$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_testprs_getlexeme(): Pg_finfo_record {
  return pg_finfo_testprs_getlexeme$my_finfo;
}

let pg_finfo_testprs_end$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_testprs_end(): Pg_finfo_record {
  return pg_finfo_testprs_end$my_finfo;
}

let pg_finfo_testprs_lextype$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_testprs_lextype(): Pg_finfo_record {
  return pg_finfo_testprs_lextype$my_finfo;
}

export function testprs_start(fcinfo: FunctionCallInfoBaseData): Datum {
  const pst: ParserState = new ParserState();
  pst.buffer = DatumGetPointer(fcinfo.args[0].value);
  pst.len = DatumGetInt32(fcinfo.args[1].value);
  pst.pos = 0;
  return pst ?? 0;
}

export function testprs_getlexeme(fcinfo: FunctionCallInfoBaseData): Datum {
  const pst: ParserState = DatumGetPointer(fcinfo.args[0].value);
  const t: Arr<Ptr> = DatumGetPointer(fcinfo.args[1].value);
  const tlen: Arr<number> = asArr(DatumGetPointer(fcinfo.args[2].value), "i32");
  const startpos: number = pst.pos;
  let type: number = 0;
  t[0] = pst.buffer.$add(pst.pos);
  if (pst.pos < pst.len && pst.buffer.$i8(pst.pos) === 32 /* ' ' */) {
    // blank type
    type = 12;
    // go to the next non-space character
    while (pst.pos < pst.len && pst.buffer.$i8(pst.pos) === 32 /* ' ' */) {
      pst.pos++;
    }
  } else {
    // word type
    type = 3;
    // go to the next space character
    while (pst.pos < pst.len && pst.buffer.$i8(pst.pos) !== 32 /* ' ' */) {
      pst.pos++;
    }
  }
  tlen[0] = pst.pos - startpos;
  // we are finished if (*tlen == 0)
  if (tlen[0] === 0) {
    type = 0;
  }
  return Int32GetDatum(type);
}

export function testprs_end(fcinfo: FunctionCallInfoBaseData): Datum {
  const pst: ParserState = DatumGetPointer(fcinfo.args[0].value);
  pfree(pst);
  return 0;
}

export function testprs_lextype(fcinfo: FunctionCallInfoBaseData): Datum {
  // Remarks: - we have to return the blanks for headline reason - we use
  // the same lexids like Teodor in the default word parser; in this way we
  // can reuse the headline function of the default word parser.
  const descr: LexDescr = allocObjs(LexDescr, 3);
  // there are only two types in this parser
  descr.lexid = 3;
  descr.alias = pstrdup($("word"));
  descr.descr = pstrdup($("Word"));
  LexDescr.at(descr, 1).lexid = 12;
  LexDescr.at(descr, 1).alias = pstrdup($("blank"));
  LexDescr.at(descr, 1).descr = pstrdup($("Space symbols"));
  LexDescr.at(descr, 2).lexid = 0;
  return descr ?? 0;
}
