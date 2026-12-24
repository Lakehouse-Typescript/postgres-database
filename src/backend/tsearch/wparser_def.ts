// wparser_def.c
//   Default text search parser
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/tsearch/wparser_def.c
import { defGetString } from '../commands/define.ts';
import { pg_strtoint32 } from '../utils/adt/numutils.ts';
import { pg_database_locale, pg_iswalnum, pg_iswalpha, pg_iswdigit, pg_iswlower, pg_iswprint, pg_iswpunct, pg_iswspace, pg_iswupper, pg_iswxdigit } from '../utils/adt/pg_locale.ts';
import { TS_execute, TS_execute_locations } from '../utils/adt/tsvector_op.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { GetDatabaseEncoding, pg_database_encoding_max_length, pg_dsplen, pg_mb2wchar_with_len, pg_mblen_range } from '../utils/mb/mbutils.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { PG_INT16_MAX, PG_INT32_MAX } from '../../include/c.ts';
import { PG_UTF8 } from '../../include/mb/pg_wchar.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { INT_MAX } from '../../include/system.ts';
import { HeadlineWordEntry, LexDescr } from '../../include/tsearch/ts_public.ts';
import { QueryItem } from '../../include/tsearch/ts_type.ts';
import { DatumGetTSQuery } from '../../include/tsearch/ts_type.inline.ts';
import { TS_EXEC_EMPTY, TS_NO, TS_YES } from '../../include/tsearch/ts_utils.ts';
import { pg_strcasecmp, pg_strncasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocObjs, arrDiff, asArr, elemAt, firstOf, numbers, reallocOf, samePtr, shr64, structArray, subArr, toInt16, typed } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer, Int32GetDatum } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { pg_wchar } from '../../include/mb/pg_wchar.ts';
import type { DefElem } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { HeadlineParsedText } from '../../include/tsearch/ts_public.ts';
import type { QueryOperand, TSQueryData } from '../../include/tsearch/ts_type.ts';
import type { ExecPhraseData, TSTernaryValue } from '../../include/tsearch/ts_utils.ts';
import type { pg_locale_struct } from '../../include/utils/pg_locale.ts';

export const HOST = 6;
export const URLPATH = 18;
export const A_NEXT = 0;
export const A_PUSH = 4;
export const A_BINGO = 1;
export const NUMWORD = 3;
export const ASCIIWORD = 1;
export const WORD_T = 2;
export const UNSIGNEDINT = 22;
export const A_POP = 2;
export const A_CLEAR = 16;
export const SIGNEDINT = 21;
export const SPACE = 12;
export const DECIMAL_T = 20;
export const A_RERUN = 8;
export const A_CLRALL = 64;
export const VERSIONNUMBER = 8;
export const SCIENTIFIC = 7;
export const XMLENTITY = 23;
export const A_MERGE = 32;
export const TAG_T = 13;
export const EMAIL = 4;
export const FILEPATH = 19;
export const URL_T = 5;
export const PROTOCOL = 14;
export const ASCIIHWORD = 16;
export const HWORD = 17;
export const NUMHWORD = 15;
export const PARTHWORD = 10;
export const ASCIIPARTHWORD = 11;
export const NUMPARTHWORD = 9;
export const LASTNUM = 23;
export const TPS_Base: number = 0;
export const TPS_InNumWord: number = 1;
export const TPS_InAsciiWord: number = 2;
export const TPS_InWord: number = 3;
export const TPS_InUnsignedInt: number = 4;
export const TPS_InSignedIntFirst: number = 5;
export const TPS_InSignedInt: number = 6;
export const TPS_InSpace: number = 7;
export const TPS_InUDecimalFirst: number = 8;
export const TPS_InUDecimal: number = 9;
export const TPS_InDecimalFirst: number = 10;
export const TPS_InDecimal: number = 11;
export const TPS_InVerVersion: number = 12;
export const TPS_InSVerVersion: number = 13;
export const TPS_InVersionFirst: number = 14;
export const TPS_InVersion: number = 15;
export const TPS_InMantissaFirst: number = 16;
export const TPS_InMantissaSign: number = 17;
export const TPS_InMantissa: number = 18;
export const TPS_InXMLEntityFirst: number = 19;
export const TPS_InXMLEntity: number = 20;
export const TPS_InXMLEntityNumFirst: number = 21;
export const TPS_InXMLEntityNum: number = 22;
export const TPS_InXMLEntityHexNumFirst: number = 23;
export const TPS_InXMLEntityHexNum: number = 24;
export const TPS_InXMLEntityEnd: number = 25;
export const TPS_InTagFirst: number = 26;
export const TPS_InXMLBegin: number = 27;
export const TPS_InTagCloseFirst: number = 28;
export const TPS_InTagName: number = 29;
export const TPS_InTagBeginEnd: number = 30;
export const TPS_InTag: number = 31;
export const TPS_InTagEscapeK: number = 32;
export const TPS_InTagEscapeKK: number = 33;
export const TPS_InTagBackSleshed: number = 34;
export const TPS_InTagEnd: number = 35;
export const TPS_InCommentFirst: number = 36;
export const TPS_InCommentLast: number = 37;
export const TPS_InComment: number = 38;
export const TPS_InCloseCommentFirst: number = 39;
export const TPS_InCloseCommentLast: number = 40;
export const TPS_InCommentEnd: number = 41;
export const TPS_InHostFirstDomain: number = 42;
export const TPS_InHostDomainSecond: number = 43;
export const TPS_InHostDomain: number = 44;
export const TPS_InPortFirst: number = 45;
export const TPS_InPort: number = 46;
export const TPS_InHostFirstAN: number = 47;
export const TPS_InHost: number = 48;
export const TPS_InEmail: number = 49;
export const TPS_InFileFirst: number = 50;
export const TPS_InFileTwiddle: number = 51;
export const TPS_InPathFirst: number = 52;
export const TPS_InPathFirstFirst: number = 53;
export const TPS_InPathSecond: number = 54;
export const TPS_InFile: number = 55;
export const TPS_InFileNext: number = 56;
export const TPS_InURLPathFirst: number = 57;
export const TPS_InURLPathStart: number = 58;
export const TPS_InURLPath: number = 59;
export const TPS_InFURL: number = 60;
export const TPS_InProtocolFirst: number = 61;
export const TPS_InProtocolSecond: number = 62;
export const TPS_InProtocolEnd: number = 63;
export const TPS_InHyphenAsciiWordFirst: number = 64;
export const TPS_InHyphenAsciiWord: number = 65;
export const TPS_InHyphenWordFirst: number = 66;
export const TPS_InHyphenWord: number = 67;
export const TPS_InHyphenNumWordFirst: number = 68;
export const TPS_InHyphenNumWord: number = 69;
export const TPS_InHyphenDigitLookahead: number = 70;
export const TPS_InParseHyphen: number = 71;
export const TPS_InParseHyphenHyphen: number = 72;
export const TPS_InHyphenWordPart: number = 73;
export const TPS_InHyphenAsciiWordPart: number = 74;
export const TPS_InHyphenNumWordPart: number = 75;
export const TPS_InHyphenUnsignedInt: number = 76;
export const TPS_Null: number = 77;

export type TParserState = number;

export type TParserCharTest = (a0: TParser) => number;

export type TParserSpecial = (a0: TParser) => void;

export class TParserStateActionItem extends Struct {
  isclass: (a0: TParser) => number = null;
  c: number = 0;
  flags: number = 0;
  tostate: number = 0;
  type: number = 0;
  special: (a0: TParser) => void = null;
  $copy(s: any): void { this.isclass = s.isclass; this.c = s.c; this.flags = s.flags; this.tostate = s.tostate; this.type = s.type; this.special = s.special; }
  $clear(): void { this.isclass = null; this.c = 0; this.flags = 0; this.tostate = 0; this.type = 0; this.special = null; }
  static at(p: TParserStateActionItem, i: number): TParserStateActionItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["isclass", 0, "ptr", 0], ["c", 8, "i8", 0], ["flags", 10, "u16", 0], ["tostate", 12, "e32", 0], ["type", 16, "i32", 0], ["special", 24, "ptr", 0]];
}

export class TParserPosition extends Struct {
  /** position of parser in bytes */
  posbyte: number = 0;
  /** position of parser in characters */
  poschar: number = 0;
  /** length of current char */
  charlen: number = 0;
  /** length of token-so-far in bytes */
  lenbytetoken: number = 0;
  /** and in chars */
  lenchartoken: number = 0;
  state: number = 0;
  prev: TParserPosition = null;
  pushedAtAction: TParserStateActionItem = null;
  $copy(s: any): void { this.posbyte = s.posbyte; this.poschar = s.poschar; this.charlen = s.charlen; this.lenbytetoken = s.lenbytetoken; this.lenchartoken = s.lenchartoken; this.state = s.state; this.prev = s.prev; this.pushedAtAction = s.pushedAtAction; }
  $clear(): void { this.posbyte = 0; this.poschar = 0; this.charlen = 0; this.lenbytetoken = 0; this.lenchartoken = 0; this.state = 0; this.prev = null; this.pushedAtAction = null; }
  static at(p: TParserPosition, i: number): TParserPosition { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["posbyte", 0, "i32", 0], ["poschar", 4, "i32", 0], ["charlen", 8, "i32", 0], ["lenbytetoken", 12, "i32", 0], ["lenchartoken", 16, "i32", 0], ["state", 20, "e32", 0], ["prev", 24, "ptr", 0], ["pushedAtAction", 32, "ptr", 0]];
}

export class TParser extends Struct {
  /** multibyte string */
  str: Ptr = null;
  /** length of mbstring */
  lenstr: number = 0;
  /** wide character string for C-locale */
  pgwstr: Arr<pg_wchar> = null;
  charmaxlen: number = 0;
  state: TParserPosition = null;
  ignore: boolean = false;
  wanthost: boolean = false;
  c: number = 0;
  token: Ptr = null;
  lenbytetoken: number = 0;
  lenchartoken: number = 0;
  type: number = 0;
  $copy(s: any): void { this.str = s.str; this.lenstr = s.lenstr; this.pgwstr = s.pgwstr; this.charmaxlen = s.charmaxlen; this.state = s.state; this.ignore = s.ignore; this.wanthost = s.wanthost; this.c = s.c; this.token = s.token; this.lenbytetoken = s.lenbytetoken; this.lenchartoken = s.lenchartoken; this.type = s.type; }
  $clear(): void { this.str = null; this.lenstr = 0; this.pgwstr = null; this.charmaxlen = 0; this.state = null; this.ignore = false; this.wanthost = false; this.c = 0; this.token = null; this.lenbytetoken = 0; this.lenchartoken = 0; this.type = 0; }
  static at(p: TParser, i: number): TParser { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["str", 0, "ptr", 0], ["lenstr", 8, "i32", 0], ["pgwstr", 16, "ptr", 0], ["charmaxlen", 24, "i32", 0], ["state", 32, "ptr", 0], ["ignore", 40, "bool", 0], ["wanthost", 41, "bool", 0], ["c", 42, "i8", 0], ["token", 48, "ptr", 0], ["lenbytetoken", 56, "i32", 0], ["lenchartoken", 60, "i32", 0], ["type", 64, "i32", 0]];
}

/** main table of per-state parser actions */
export class TParserStateAction extends Struct {
  /** the actual state info */
  action: TParserStateActionItem = null;
  /** only for Assert crosscheck */
  state: number = 0;
  $copy(s: any): void { this.action = s.action; this.state = s.state; }
  $clear(): void { this.action = null; this.state = 0; }
  static at(p: TParserStateAction, i: number): TParserStateAction { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["action", 0, "ptr", 0], ["state", 8, "e32", 0]];
}

export class CoverPos extends Struct {
  /** fragment's starting word index */
  startpos: number = 0;
  /** ending word index (inclusive) */
  endpos: number = 0;
  /** number of interesting words */
  poslen: number = 0;
  /** total number of words */
  curlen: number = 0;
  /** chosen? */
  chosen: boolean = false;
  /** excluded? */
  excluded: boolean = false;
  $copy(s: any): void { this.startpos = s.startpos; this.endpos = s.endpos; this.poslen = s.poslen; this.curlen = s.curlen; this.chosen = s.chosen; this.excluded = s.excluded; }
  $clear(): void { this.startpos = 0; this.endpos = 0; this.poslen = 0; this.curlen = 0; this.chosen = false; this.excluded = false; }
  static at(p: CoverPos, i: number): CoverPos { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["startpos", 0, "i32", 0], ["endpos", 4, "i32", 0], ["poslen", 8, "i32", 0], ["curlen", 12, "i32", 0], ["chosen", 16, "bool", 0], ["excluded", 17, "bool", 0]];
}

export class hlCheck extends Struct {
  words: HeadlineWordEntry = null;
  len: number = 0;
  $copy(s: any): void { this.words = s.words; this.len = s.len; }
  $clear(): void { this.words = null; this.len = 0; }
  static at(p: hlCheck, i: number): hlCheck { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["words", 0, "ptr", 0], ["len", 8, "i32", 0]];
}

/** For error reports. */
const $c = 'wparser_def.c';

// Define me to enable tracing of parser behavior
// #define WPARSER_TRACE
// Output token categories
export const tok_alias: Arr<Ptr> = [$(""), $("asciiword"), $("word"), $("numword"), $("email"), $("url"), $("host"), $("sfloat"), $("version"), $("hword_numpart"), $("hword_part"), $("hword_asciipart"), $("blank"), $("tag"), $("protocol"), $("numhword"), $("asciihword"), $("hword"), $("url_path"), $("file"), $("float"), $("int"), $("uint"), $("entity")];
export const lex_descr: Arr<Ptr> = [$(""), $("Word, all ASCII"), $("Word, all letters"), $("Word, letters and digits"), $("Email address"), $("URL"), $("Host"), $("Scientific notation"), $("Version number"), $("Hyphenated word part, letters and digits"), $("Hyphenated word part, all letters"), $("Hyphenated word part, all ASCII"), $("Space symbols"), $("XML tag"), $("Protocol head"), $("Hyphenated word, letters and digits"), $("Hyphenated word, all ASCII"), $("Hyphenated word, all letters"), $("URL path"), $("File or path name"), $("Decimal notation"), $("Signed integer"), $("Unsigned integer"), $("XML entity")];

// Parser states

// last state (fake value)

// forward declaration

// any p_is* functions
// except p_iseq

// special handler for
// special cases...

// Flag bits in TParserStateActionItem.flags

// position of parser in bytes

// position of parser in characters

// length of current char

// length of token-so-far in bytes

// and in chars

// string and position information

// multibyte string

// length of mbstring

// wide character string for C-locale

// State of parse

// silly char

// out

/** forward decls here */
export function newTParserPosition(prev: TParserPosition): TParserPosition {
  const res: TParserPosition = new TParserPosition();
  if (prev) {
    res.$set(prev);
  } else {
    res.$zero();
  }
  res.prev = prev;
  res.pushedAtAction = null;
  return res;
}

export function TParserInit(str: Ptr, len: number): TParser {
  const prs: TParser = new TParser();
  prs.charmaxlen = pg_database_encoding_max_length();
  prs.str = str;
  prs.lenstr = len;
  prs.pgwstr = numbers(Uint32Array, prs.lenstr + 1);
  pg_mb2wchar_with_len(prs.str, prs.pgwstr, prs.lenstr);
  prs.state = newTParserPosition(null);
  prs.state.state = TPS_Base;
  return prs;
}

/**
 * As an alternative to a full TParserInit one can create a
 * TParserCopy which basically is a regular TParser without a private
 * copy of the string - instead it uses the one from another TParser.
 * This is useful because at some places TParsers are created
 * recursively and the repeated copying around of the strings can
 * cause major inefficiency if the source string is long.
 * The new parser starts parsing at the original's current position.
 *
 * Obviously one must not close the original TParser before the copy.
 */
export function TParserCopyInit(orig: TParser): TParser {
  const prs: TParser = new TParser();
  prs.charmaxlen = orig.charmaxlen;
  prs.str = orig.str.$add(orig.state.posbyte);
  prs.lenstr = orig.lenstr - orig.state.posbyte;
  if (orig.pgwstr) {
    prs.pgwstr = subArr(orig.pgwstr, orig.state.poschar);
  }
  prs.state = newTParserPosition(null);
  prs.state.state = TPS_Base;
  return prs;
}

export function TParserClose(prs: TParser): void {
  while (prs.state) {
    const ptr: TParserPosition = prs.state.prev;
    pfree(prs.state);
    prs.state = ptr;
  }
  if (prs.pgwstr) {
    pfree(typed(prs.pgwstr, "u32"));
  }
  pfree(prs);
}

/** Close a parser created with TParserCopyInit */
export function TParserCopyClose(prs: TParser): void {
  while (prs.state) {
    const ptr: TParserPosition = prs.state.prev;
    pfree(prs.state);
    prs.state = ptr;
  }
  pfree(prs);
}

// Character-type support functions using the database default locale. If the
// locale is C, and the input character is non-ascii, the value to be returned
// is determined by the 'nonascii' macro argument.

/**
 * In C locale with a multibyte encoding, any non-ASCII symbol is considered
 * an alpha character, but not a member of other char classes.
 */
export function p_isalnum(prs: TParser): number {
  const locale: pg_locale_struct = pg_database_locale();
  let wc: pg_wchar = 0;
  wc = prs.pgwstr[prs.state.poschar];
  if (prs.charmaxlen > 1 && locale.ctype_is_c && wc > 0x7f) {
    return 1;
  }
  return +pg_iswalnum(wc, pg_database_locale());
}

export function p_isnotalnum(prs: TParser): number {
  return +(p_isalnum(prs) === 0);
}

export function p_isalpha(prs: TParser): number {
  const locale: pg_locale_struct = pg_database_locale();
  let wc: pg_wchar = 0;
  wc = prs.pgwstr[prs.state.poschar];
  if (prs.charmaxlen > 1 && locale.ctype_is_c && wc > 0x7f) {
    return 1;
  }
  return +pg_iswalpha(wc, pg_database_locale());
}

export function p_isnotalpha(prs: TParser): number {
  return +(p_isalpha(prs) === 0);
}

export function p_isdigit(prs: TParser): number {
  const locale: pg_locale_struct = pg_database_locale();
  let wc: pg_wchar = 0;
  wc = prs.pgwstr[prs.state.poschar];
  if (prs.charmaxlen > 1 && locale.ctype_is_c && wc > 0x7f) {
    return 0;
  }
  return +pg_iswdigit(wc, pg_database_locale());
}

export function p_isnotdigit(prs: TParser): number {
  return +(p_isdigit(prs) === 0);
}

export function p_islower(prs: TParser): number {
  const locale: pg_locale_struct = pg_database_locale();
  let wc: pg_wchar = 0;
  wc = prs.pgwstr[prs.state.poschar];
  if (prs.charmaxlen > 1 && locale.ctype_is_c && wc > 0x7f) {
    return 0;
  }
  return +pg_iswlower(wc, pg_database_locale());
}

export function p_isnotlower(prs: TParser): number {
  return +(p_islower(prs) === 0);
}

export function p_isprint(prs: TParser): number {
  const locale: pg_locale_struct = pg_database_locale();
  let wc: pg_wchar = 0;
  wc = prs.pgwstr[prs.state.poschar];
  if (prs.charmaxlen > 1 && locale.ctype_is_c && wc > 0x7f) {
    return 0;
  }
  return +pg_iswprint(wc, pg_database_locale());
}

export function p_isnotprint(prs: TParser): number {
  return +(p_isprint(prs) === 0);
}

export function p_ispunct(prs: TParser): number {
  const locale: pg_locale_struct = pg_database_locale();
  let wc: pg_wchar = 0;
  wc = prs.pgwstr[prs.state.poschar];
  if (prs.charmaxlen > 1 && locale.ctype_is_c && wc > 0x7f) {
    return 0;
  }
  return +pg_iswpunct(wc, pg_database_locale());
}

export function p_isnotpunct(prs: TParser): number {
  return +(p_ispunct(prs) === 0);
}

export function p_isspace(prs: TParser): number {
  const locale: pg_locale_struct = pg_database_locale();
  let wc: pg_wchar = 0;
  wc = prs.pgwstr[prs.state.poschar];
  if (prs.charmaxlen > 1 && locale.ctype_is_c && wc > 0x7f) {
    return 0;
  }
  return +pg_iswspace(wc, pg_database_locale());
}

export function p_isnotspace(prs: TParser): number {
  return +(p_isspace(prs) === 0);
}

export function p_isupper(prs: TParser): number {
  const locale: pg_locale_struct = pg_database_locale();
  let wc: pg_wchar = 0;
  wc = prs.pgwstr[prs.state.poschar];
  if (prs.charmaxlen > 1 && locale.ctype_is_c && wc > 0x7f) {
    return 0;
  }
  return +pg_iswupper(wc, pg_database_locale());
}

export function p_isnotupper(prs: TParser): number {
  return +(p_isupper(prs) === 0);
}

export function p_isxdigit(prs: TParser): number {
  const locale: pg_locale_struct = pg_database_locale();
  let wc: pg_wchar = 0;
  wc = prs.pgwstr[prs.state.poschar];
  if (prs.charmaxlen > 1 && locale.ctype_is_c && wc > 0x7f) {
    return 0;
  }
  return +pg_iswxdigit(wc, pg_database_locale());
}

export function p_isnotxdigit(prs: TParser): number {
  return +(p_isxdigit(prs) === 0);
}

/** p_iseq should be used only for ascii symbols */
export function p_iseq(prs: TParser, c: number): number {
  return prs.state.charlen === 1 && prs.str.$add(prs.state.posbyte).$i8(0) === c ? 1 : 0;
}

export function p_isEOF(prs: TParser): number {
  return prs.state.posbyte === prs.lenstr || prs.state.charlen === 0 ? 1 : 0;
}

export function p_iseqC(prs: TParser): number {
  return p_iseq(prs, prs.c);
}

export function p_isneC(prs: TParser): number {
  return +(p_iseq(prs, prs.c) === 0);
}

export function p_isascii(prs: TParser): number {
  return prs.state.charlen === 1 && (prs.str.$add(prs.state.posbyte).$i8(0) & 0xff & -128) === 0 ? 1 : 0;
}

export function p_isasclet(prs: TParser): number {
  return p_isascii(prs) !== 0 && p_isalpha(prs) !== 0 ? 1 : 0;
}

export function p_isurlchar(prs: TParser): number {
  let ch: number = 0;
  // no non-ASCII need apply
  if (prs.state.charlen !== 1) {
    return 0;
  }
  ch = prs.str.$add(prs.state.posbyte).$i8(0);
  // no spaces or control characters
  if (ch <= 0x20 || ch >= 0x7f) {
    return 0;
  }
  // reject characters disallowed by RFC 3986
  switch (ch) {
    case 34 /* '"' */:
    case 60 /* '<' */:
    case 62 /* '>' */:
    case 92 /* '\' */:
    case 94 /* '^' */:
    case 96 /* '`' */:
    case 123 /* '{' */:
    case 124 /* '|' */:
    case 125 /* '}' */:
      return 0;
  }
  return 1;
}

/** deliberately suppress unused-function complaints for the above */
export function _make_compiler_happy(): void {
  p_isalnum(null);
  p_isnotalnum(null);
  p_isalpha(null);
  p_isnotalpha(null);
  p_isdigit(null);
  p_isnotdigit(null);
  p_islower(null);
  p_isnotlower(null);
  p_isprint(null);
  p_isnotprint(null);
  p_ispunct(null);
  p_isnotpunct(null);
  p_isspace(null);
  p_isnotspace(null);
  p_isupper(null);
  p_isnotupper(null);
  p_isxdigit(null);
  p_isnotxdigit(null);
  p_isEOF(null);
  p_iseqC(null);
  p_isneC(null);
}

export function SpecialTags(prs: TParser): void {
  switch (prs.state.lenchartoken) {
    case 8: // </script
      if (pg_strncasecmp(prs.token, $("</script"), 8) === 0) {
        prs.ignore = false;
      }
      break;
    case 7: // <script || </style
      if (pg_strncasecmp(prs.token, $("</style"), 7) === 0) {
        prs.ignore = false;
      } else if (pg_strncasecmp(prs.token, $("<script"), 7) === 0) {
        prs.ignore = true;
      }
      break;
    case 6: // <style
      if (pg_strncasecmp(prs.token, $("<style"), 6) === 0) {
        prs.ignore = true;
      }
      break;
    default:
      break;
  }
}

export function SpecialFURL(prs: TParser): void {
  prs.wanthost = true;
  prs.state.posbyte -= prs.state.lenbytetoken;
  prs.state.poschar -= prs.state.lenchartoken;
}

export function SpecialHyphen(prs: TParser): void {
  prs.state.posbyte -= prs.state.lenbytetoken;
  prs.state.poschar -= prs.state.lenchartoken;
}

export function SpecialVerVersion(prs: TParser): void {
  prs.state.posbyte -= prs.state.lenbytetoken;
  prs.state.poschar -= prs.state.lenchartoken;
  prs.state.lenbytetoken = 0;
  prs.state.lenchartoken = 0;
}

export function p_isstophost(prs: TParser): number {
  if (prs.wanthost) {
    prs.wanthost = false;
    return 1;
  }
  return 0;
}

export function p_isignore(prs: TParser): number {
  return prs.ignore ? 1 : 0;
}

export function p_ishost(prs: TParser): number {
  const tmpprs: TParser = TParserCopyInit(prs);
  let res: number = 0;
  tmpprs.wanthost = true;
  // Check stack depth before recursing.  (Since TParserGet() doesn't
  // normally recurse, we put the cost of checking here not there.)
  check_stack_depth();
  if (TParserGet(tmpprs) && tmpprs.type === HOST) {
    prs.state.posbyte += tmpprs.lenbytetoken;
    prs.state.poschar += tmpprs.lenchartoken;
    prs.state.lenbytetoken += tmpprs.lenbytetoken;
    prs.state.lenchartoken += tmpprs.lenchartoken;
    prs.state.charlen = tmpprs.state.charlen;
    res = 1;
  }
  TParserCopyClose(tmpprs);
  return res;
}

export function p_isURLPath(prs: TParser): number {
  const tmpprs: TParser = TParserCopyInit(prs);
  let res: number = 0;
  tmpprs.state = newTParserPosition(tmpprs.state);
  tmpprs.state.state = TPS_InURLPathFirst;
  // Check stack depth before recursing.  (Since TParserGet() doesn't
  // normally recurse, we put the cost of checking here not there.)
  check_stack_depth();
  if (TParserGet(tmpprs) && tmpprs.type === URLPATH) {
    prs.state.posbyte += tmpprs.lenbytetoken;
    prs.state.poschar += tmpprs.lenchartoken;
    prs.state.lenbytetoken += tmpprs.lenbytetoken;
    prs.state.lenchartoken += tmpprs.lenchartoken;
    prs.state.charlen = tmpprs.state.charlen;
    res = 1;
  }
  TParserCopyClose(tmpprs);
  return res;
}

/**
 * returns true if current character has zero display length or
 * it's a special sign in several languages. Such characters
 * aren't a word-breaker although they aren't an isalpha.
 * In beginning of word they aren't a part of it.
 */
let p_isspecial$strange_letter: Arr<pg_wchar> = new Uint32Array([0x903, 0x93e, 0x93f, 0x940, 0x949, 0x94a, 0x94b, 0x94c, 0x982, 0x983, 0x9be, 0x9bf, 0x9c0, 0x9c7, 0x9c8, 0x9cb, 0x9cc, 0x9d7, 0xa03, 0xa3e, 0xa3f, 0xa40, 0xa83, 0xabe, 0xabf, 0xac0, 0xac9, 0xacb, 0xacc, 0xb02, 0xb03, 0xb3e, 0xb40, 0xb47, 0xb48, 0xb4b, 0xb4c, 0xb57, 0xbbe, 0xbbf, 0xbc1, 0xbc2, 0xbc6, 0xbc7, 0xbc8, 0xbca, 0xbcb, 0xbcc, 0xbd7, 0xc01, 0xc02, 0xc03, 0xc41, 0xc42, 0xc43, 0xc44, 0xc82, 0xc83, 0xcbe, 0xcc0, 0xcc1, 0xcc2, 0xcc3, 0xcc4, 0xcc7, 0xcc8, 0xcca, 0xccb, 0xcd5, 0xcd6, 0xd02, 0xd03, 0xd3e, 0xd3f, 0xd40, 0xd46, 0xd47, 0xd48, 0xd4a, 0xd4b, 0xd4c, 0xd57, 0xd82, 0xd83, 0xdcf, 0xdd0, 0xdd1, 0xdd8, 0xdd9, 0xdda, 0xddb, 0xddc, 0xddd, 0xdde, 0xddf, 0xdf2, 0xdf3, 0xf3e, 0xf3f, 0xf7f, 0x102b, 0x102c, 0x1031, 0x1038, 0x103b, 0x103c, 0x1056, 0x1057, 0x1062, 0x1063, 0x1064, 0x1067, 0x1068, 0x1069, 0x106a, 0x106b, 0x106c, 0x106d, 0x1083, 0x1084, 0x1087, 0x1088, 0x1089, 0x108a, 0x108b, 0x108c, 0x108f, 0x17b6, 0x17be, 0x17bf, 0x17c0, 0x17c1, 0x17c2, 0x17c3, 0x17c4, 0x17c5, 0x17c7, 0x17c8, 0x1923, 0x1924, 0x1925, 0x1926, 0x1929, 0x192a, 0x192b, 0x1930, 0x1931, 0x1933, 0x1934, 0x1935, 0x1936, 0x1937, 0x1938, 0x19b0, 0x19b1, 0x19b2, 0x19b3, 0x19b4, 0x19b5, 0x19b6, 0x19b7, 0x19b8, 0x19b9, 0x19ba, 0x19bb, 0x19bc, 0x19bd, 0x19be, 0x19bf, 0x19c0, 0x19c8, 0x19c9, 0x1a19, 0x1a1a, 0x1a1b, 0x1b04, 0x1b35, 0x1b3b, 0x1b3d, 0x1b3e, 0x1b3f, 0x1b40, 0x1b41, 0x1b43, 0x1b44, 0x1b82, 0x1ba1, 0x1ba6, 0x1ba7, 0x1baa, 0x1c24, 0x1c25, 0x1c26, 0x1c27, 0x1c28, 0x1c29, 0x1c2a, 0x1c2b, 0x1c34, 0x1c35, 0xa823, 0xa824, 0xa827, 0xa880, 0xa881, 0xa8b4, 0xa8b5, 0xa8b6, 0xa8b7, 0xa8b8, 0xa8b9, 0xa8ba, 0xa8bb, 0xa8bc, 0xa8bd, 0xa8be, 0xa8bf, 0xa8c0, 0xa8c1, 0xa8c2, 0xa8c3, 0xa952, 0xa953, 0xaa2f, 0xaa30, 0xaa33, 0xaa34, 0xaa4d]);

export function p_isspecial(prs: TParser): number {
  // pg_dsplen could return -1 which means error or control character
  if (pg_dsplen(prs.str.$add(prs.state.posbyte)) === 0) {
    return 1;
  }
  // Unicode Characters in the 'Mark, Spacing Combining' Category That
  // characters are not alpha although they are not breakers of word too.
  // Check that only in utf encoding, because other encodings aren't supported
  // by postgres or even exists.
  if (GetDatabaseEncoding() === PG_UTF8) {
    const c = prs.pgwstr[prs.state.poschar];
    let low = 0, high = 228;
    while (low < high) {
      const middle = low + (high - low >> 1), letter = p_isspecial$strange_letter[middle];
      if (letter === c) {
        return 1;
      } else if (letter < c) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
  }
  return 0;
}

// Table of state/action of parser
export const actionTPS_Base: TParserStateActionItem[] = structArray(TParserStateActionItem, 13, [{ isclass: p_isEOF, c: 0, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 60 /* '<' */, flags: A_PUSH, tostate: TPS_InTagFirst, type: 0, special: null }, { isclass: p_isignore, c: 0, flags: A_NEXT, tostate: TPS_InSpace, type: 0, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_InAsciiWord, type: 0, special: null }, { isclass: p_isalpha, c: 0, flags: A_NEXT, tostate: TPS_InWord, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InUnsignedInt, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_PUSH, tostate: TPS_InSignedIntFirst, type: 0, special: null }, { isclass: p_iseqC, c: 43 /* '+' */, flags: A_PUSH, tostate: TPS_InSignedIntFirst, type: 0, special: null }, { isclass: p_iseqC, c: 38 /* '&' */, flags: A_PUSH, tostate: TPS_InXMLEntityFirst, type: 0, special: null }, { isclass: p_iseqC, c: 126 /* '~' */, flags: A_PUSH, tostate: TPS_InFileTwiddle, type: 0, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_PUSH, tostate: TPS_InFileFirst, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_PUSH, tostate: TPS_InPathFirstFirst, type: 0, special: null }, { isclass: null, c: 0, flags: A_NEXT, tostate: TPS_InSpace, type: 0, special: null }]);
export const actionTPS_InNumWord: TParserStateActionItem[] = structArray(TParserStateActionItem, 8, [{ isclass: p_isEOF, c: 0, flags: A_BINGO, tostate: TPS_Base, type: NUMWORD, special: null }, { isclass: p_isalnum, c: 0, flags: A_NEXT, tostate: TPS_InNumWord, type: 0, special: null }, { isclass: p_isspecial, c: 0, flags: A_NEXT, tostate: TPS_InNumWord, type: 0, special: null }, { isclass: p_iseqC, c: 64 /* '@' */, flags: A_PUSH, tostate: TPS_InEmail, type: 0, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_PUSH, tostate: TPS_InFileFirst, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_PUSH, tostate: TPS_InFileNext, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_PUSH, tostate: TPS_InHyphenNumWordFirst, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO, tostate: TPS_Base, type: NUMWORD, special: null }]);
export const actionTPS_InAsciiWord: TParserStateActionItem[] = structArray(TParserStateActionItem, 15, [{ isclass: p_isEOF, c: 0, flags: A_BINGO, tostate: TPS_Base, type: ASCIIWORD, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_PUSH, tostate: TPS_InHostFirstDomain, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_PUSH, tostate: TPS_InFileNext, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_PUSH, tostate: TPS_InHostFirstAN, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_PUSH, tostate: TPS_InHyphenAsciiWordFirst, type: 0, special: null }, { isclass: p_iseqC, c: 95 /* '_' */, flags: A_PUSH, tostate: TPS_InHostFirstAN, type: 0, special: null }, { isclass: p_iseqC, c: 64 /* '@' */, flags: A_PUSH, tostate: TPS_InEmail, type: 0, special: null }, { isclass: p_iseqC, c: 58 /* ':' */, flags: A_PUSH, tostate: TPS_InProtocolFirst, type: 0, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_PUSH, tostate: TPS_InFileFirst, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_PUSH, tostate: TPS_InHost, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InNumWord, type: 0, special: null }, { isclass: p_isalpha, c: 0, flags: A_NEXT, tostate: TPS_InWord, type: 0, special: null }, { isclass: p_isspecial, c: 0, flags: A_NEXT, tostate: TPS_InWord, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO, tostate: TPS_Base, type: ASCIIWORD, special: null }]);
export const actionTPS_InWord: TParserStateActionItem[] = structArray(TParserStateActionItem, 6, [{ isclass: p_isEOF, c: 0, flags: A_BINGO, tostate: TPS_Base, type: WORD_T, special: null }, { isclass: p_isalpha, c: 0, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isspecial, c: 0, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InNumWord, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_PUSH, tostate: TPS_InHyphenWordFirst, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO, tostate: TPS_Base, type: WORD_T, special: null }]);
export const actionTPS_InUnsignedInt: TParserStateActionItem[] = structArray(TParserStateActionItem, 14, [{ isclass: p_isEOF, c: 0, flags: A_BINGO, tostate: TPS_Base, type: UNSIGNEDINT, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_PUSH, tostate: TPS_InHostFirstDomain, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_PUSH, tostate: TPS_InUDecimalFirst, type: 0, special: null }, { isclass: p_iseqC, c: 101 /* 'e' */, flags: A_PUSH, tostate: TPS_InMantissaFirst, type: 0, special: null }, { isclass: p_iseqC, c: 69 /* 'E' */, flags: A_PUSH, tostate: TPS_InMantissaFirst, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_PUSH, tostate: TPS_InHostFirstAN, type: 0, special: null }, { isclass: p_iseqC, c: 95 /* '_' */, flags: A_PUSH, tostate: TPS_InHostFirstAN, type: 0, special: null }, { isclass: p_iseqC, c: 64 /* '@' */, flags: A_PUSH, tostate: TPS_InEmail, type: 0, special: null }, { isclass: p_isasclet, c: 0, flags: A_PUSH, tostate: TPS_InHost, type: 0, special: null }, { isclass: p_isalpha, c: 0, flags: A_NEXT, tostate: TPS_InNumWord, type: 0, special: null }, { isclass: p_isspecial, c: 0, flags: A_NEXT, tostate: TPS_InNumWord, type: 0, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_PUSH, tostate: TPS_InFileFirst, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO, tostate: TPS_Base, type: UNSIGNEDINT, special: null }]);
export const actionTPS_InSignedIntFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT | A_CLEAR, tostate: TPS_InSignedInt, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InSignedInt: TParserStateActionItem[] = structArray(TParserStateActionItem, 6, [{ isclass: p_isEOF, c: 0, flags: A_BINGO, tostate: TPS_Base, type: SIGNEDINT, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_PUSH, tostate: TPS_InDecimalFirst, type: 0, special: null }, { isclass: p_iseqC, c: 101 /* 'e' */, flags: A_PUSH, tostate: TPS_InMantissaFirst, type: 0, special: null }, { isclass: p_iseqC, c: 69 /* 'E' */, flags: A_PUSH, tostate: TPS_InMantissaFirst, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO, tostate: TPS_Base, type: SIGNEDINT, special: null }]);
export const actionTPS_InSpace: TParserStateActionItem[] = structArray(TParserStateActionItem, 9, [{ isclass: p_isEOF, c: 0, flags: A_BINGO, tostate: TPS_Base, type: SPACE, special: null }, { isclass: p_iseqC, c: 60 /* '<' */, flags: A_BINGO, tostate: TPS_Base, type: SPACE, special: null }, { isclass: p_isignore, c: 0, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_BINGO, tostate: TPS_Base, type: SPACE, special: null }, { isclass: p_iseqC, c: 43 /* '+' */, flags: A_BINGO, tostate: TPS_Base, type: SPACE, special: null }, { isclass: p_iseqC, c: 38 /* '&' */, flags: A_BINGO, tostate: TPS_Base, type: SPACE, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_BINGO, tostate: TPS_Base, type: SPACE, special: null }, { isclass: p_isnotalnum, c: 0, flags: A_NEXT, tostate: TPS_InSpace, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO, tostate: TPS_Base, type: SPACE, special: null }]);
export const actionTPS_InUDecimalFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_CLEAR, tostate: TPS_InUDecimal, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InUDecimal: TParserStateActionItem[] = structArray(TParserStateActionItem, 6, [{ isclass: p_isEOF, c: 0, flags: A_BINGO, tostate: TPS_Base, type: DECIMAL_T, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InUDecimal, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_PUSH, tostate: TPS_InVersionFirst, type: 0, special: null }, { isclass: p_iseqC, c: 101 /* 'e' */, flags: A_PUSH, tostate: TPS_InMantissaFirst, type: 0, special: null }, { isclass: p_iseqC, c: 69 /* 'E' */, flags: A_PUSH, tostate: TPS_InMantissaFirst, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO, tostate: TPS_Base, type: DECIMAL_T, special: null }]);
export const actionTPS_InDecimalFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_CLEAR, tostate: TPS_InDecimal, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InDecimal: TParserStateActionItem[] = structArray(TParserStateActionItem, 6, [{ isclass: p_isEOF, c: 0, flags: A_BINGO, tostate: TPS_Base, type: DECIMAL_T, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InDecimal, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_PUSH, tostate: TPS_InVerVersion, type: 0, special: null }, { isclass: p_iseqC, c: 101 /* 'e' */, flags: A_PUSH, tostate: TPS_InMantissaFirst, type: 0, special: null }, { isclass: p_iseqC, c: 69 /* 'E' */, flags: A_PUSH, tostate: TPS_InMantissaFirst, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO, tostate: TPS_Base, type: DECIMAL_T, special: null }]);
export const actionTPS_InVerVersion: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_RERUN, tostate: TPS_InSVerVersion, type: 0, special: SpecialVerVersion }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InSVerVersion: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_InUnsignedInt, type: SPACE, special: null }, { isclass: null, c: 0, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InVersionFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_CLEAR, tostate: TPS_InVersion, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InVersion: TParserStateActionItem[] = structArray(TParserStateActionItem, 4, [{ isclass: p_isEOF, c: 0, flags: A_BINGO, tostate: TPS_Base, type: VERSIONNUMBER, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InVersion, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_PUSH, tostate: TPS_InVersionFirst, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO, tostate: TPS_Base, type: VERSIONNUMBER, special: null }]);
export const actionTPS_InMantissaFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 5, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_CLEAR, tostate: TPS_InMantissa, type: 0, special: null }, { isclass: p_iseqC, c: 43 /* '+' */, flags: A_NEXT, tostate: TPS_InMantissaSign, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_NEXT, tostate: TPS_InMantissaSign, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InMantissaSign: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_CLEAR, tostate: TPS_InMantissa, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InMantissa: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_BINGO, tostate: TPS_Base, type: SCIENTIFIC, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InMantissa, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO, tostate: TPS_Base, type: SCIENTIFIC, special: null }]);
export const actionTPS_InXMLEntityFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 6, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 35 /* '#' */, flags: A_NEXT, tostate: TPS_InXMLEntityNumFirst, type: 0, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_InXMLEntity, type: 0, special: null }, { isclass: p_iseqC, c: 58 /* ':' */, flags: A_NEXT, tostate: TPS_InXMLEntity, type: 0, special: null }, { isclass: p_iseqC, c: 95 /* '_' */, flags: A_NEXT, tostate: TPS_InXMLEntity, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InXMLEntity: TParserStateActionItem[] = structArray(TParserStateActionItem, 8, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isalnum, c: 0, flags: A_NEXT, tostate: TPS_InXMLEntity, type: 0, special: null }, { isclass: p_iseqC, c: 58 /* ':' */, flags: A_NEXT, tostate: TPS_InXMLEntity, type: 0, special: null }, { isclass: p_iseqC, c: 95 /* '_' */, flags: A_NEXT, tostate: TPS_InXMLEntity, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_NEXT, tostate: TPS_InXMLEntity, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_NEXT, tostate: TPS_InXMLEntity, type: 0, special: null }, { isclass: p_iseqC, c: 59 /* ';' */, flags: A_NEXT, tostate: TPS_InXMLEntityEnd, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InXMLEntityNumFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 5, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 120 /* 'x' */, flags: A_NEXT, tostate: TPS_InXMLEntityHexNumFirst, type: 0, special: null }, { isclass: p_iseqC, c: 88 /* 'X' */, flags: A_NEXT, tostate: TPS_InXMLEntityHexNumFirst, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InXMLEntityNum, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InXMLEntityHexNumFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isxdigit, c: 0, flags: A_NEXT, tostate: TPS_InXMLEntityHexNum, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InXMLEntityNum: TParserStateActionItem[] = structArray(TParserStateActionItem, 4, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InXMLEntityNum, type: 0, special: null }, { isclass: p_iseqC, c: 59 /* ';' */, flags: A_NEXT, tostate: TPS_InXMLEntityEnd, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InXMLEntityHexNum: TParserStateActionItem[] = structArray(TParserStateActionItem, 4, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isxdigit, c: 0, flags: A_NEXT, tostate: TPS_InXMLEntityHexNum, type: 0, special: null }, { isclass: p_iseqC, c: 59 /* ';' */, flags: A_NEXT, tostate: TPS_InXMLEntityEnd, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InXMLEntityEnd: TParserStateActionItem[] = structArray(TParserStateActionItem, 1, [{ isclass: null, c: 0, flags: A_BINGO | A_CLEAR, tostate: TPS_Base, type: XMLENTITY, special: null }]);
export const actionTPS_InTagFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 8, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_PUSH, tostate: TPS_InTagCloseFirst, type: 0, special: null }, { isclass: p_iseqC, c: 33 /* '!' */, flags: A_PUSH, tostate: TPS_InCommentFirst, type: 0, special: null }, { isclass: p_iseqC, c: 63 /* '?' */, flags: A_PUSH, tostate: TPS_InXMLBegin, type: 0, special: null }, { isclass: p_isasclet, c: 0, flags: A_PUSH, tostate: TPS_InTagName, type: 0, special: null }, { isclass: p_iseqC, c: 58 /* ':' */, flags: A_PUSH, tostate: TPS_InTagName, type: 0, special: null }, { isclass: p_iseqC, c: 95 /* '_' */, flags: A_PUSH, tostate: TPS_InTagName, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InXMLBegin: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 120 /* 'x' */, flags: A_NEXT, tostate: TPS_InTag, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);

// <?xml ...
// XXX do we wants states for the m and l ?  Right now this accepts <?xZ
export const actionTPS_InTagCloseFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_InTagName, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InTagName: TParserStateActionItem[] = structArray(TParserStateActionItem, 10, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_NEXT, tostate: TPS_InTagBeginEnd, type: 0, special: null }, { isclass: p_iseqC, c: 62 /* '>' */, flags: A_NEXT, tostate: TPS_InTagEnd, type: 0, special: SpecialTags }, { isclass: p_isspace, c: 0, flags: A_NEXT, tostate: TPS_InTag, type: 0, special: SpecialTags }, { isclass: p_isalnum, c: 0, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 58 /* ':' */, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 95 /* '_' */, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);

// <br/> case
export const actionTPS_InTagBeginEnd: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 62 /* '>' */, flags: A_NEXT, tostate: TPS_InTagEnd, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InTag: TParserStateActionItem[] = structArray(TParserStateActionItem, 19, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 62 /* '>' */, flags: A_NEXT, tostate: TPS_InTagEnd, type: 0, special: SpecialTags }, { isclass: p_iseqC, c: 39 /* ''' */, flags: A_NEXT, tostate: TPS_InTagEscapeK, type: 0, special: null }, { isclass: p_iseqC, c: 34 /* '"' */, flags: A_NEXT, tostate: TPS_InTagEscapeKK, type: 0, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 61 /* '=' */, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 95 /* '_' */, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 35 /* '#' */, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 58 /* ':' */, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 38 /* '&' */, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 63 /* '?' */, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 37 /* '%' */, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 126 /* '~' */, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isspace, c: 0, flags: A_NEXT, tostate: TPS_Null, type: 0, special: SpecialTags }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InTagEscapeK: TParserStateActionItem[] = structArray(TParserStateActionItem, 4, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 92 /* '\' */, flags: A_PUSH, tostate: TPS_InTagBackSleshed, type: 0, special: null }, { isclass: p_iseqC, c: 39 /* ''' */, flags: A_NEXT, tostate: TPS_InTag, type: 0, special: null }, { isclass: null, c: 0, flags: A_NEXT, tostate: TPS_InTagEscapeK, type: 0, special: null }]);
export const actionTPS_InTagEscapeKK: TParserStateActionItem[] = structArray(TParserStateActionItem, 4, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 92 /* '\' */, flags: A_PUSH, tostate: TPS_InTagBackSleshed, type: 0, special: null }, { isclass: p_iseqC, c: 34 /* '"' */, flags: A_NEXT, tostate: TPS_InTag, type: 0, special: null }, { isclass: null, c: 0, flags: A_NEXT, tostate: TPS_InTagEscapeKK, type: 0, special: null }]);
export const actionTPS_InTagBackSleshed: TParserStateActionItem[] = structArray(TParserStateActionItem, 2, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: null, c: 0, flags: A_MERGE, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InTagEnd: TParserStateActionItem[] = structArray(TParserStateActionItem, 1, [{ isclass: null, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_Base, type: TAG_T, special: null }]);
export const actionTPS_InCommentFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 5, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_NEXT, tostate: TPS_InCommentLast, type: 0, special: null }, { isclass: p_iseqC, c: 68 /* 'D' */, flags: A_NEXT, tostate: TPS_InTag, type: 0, special: null }, { isclass: p_iseqC, c: 100 /* 'd' */, flags: A_NEXT, tostate: TPS_InTag, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);

// <!DOCTYPE ...>
export const actionTPS_InCommentLast: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_NEXT, tostate: TPS_InComment, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InComment: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_NEXT, tostate: TPS_InCloseCommentFirst, type: 0, special: null }, { isclass: null, c: 0, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InCloseCommentFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_NEXT, tostate: TPS_InCloseCommentLast, type: 0, special: null }, { isclass: null, c: 0, flags: A_NEXT, tostate: TPS_InComment, type: 0, special: null }]);
export const actionTPS_InCloseCommentLast: TParserStateActionItem[] = structArray(TParserStateActionItem, 4, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 62 /* '>' */, flags: A_NEXT, tostate: TPS_InCommentEnd, type: 0, special: null }, { isclass: null, c: 0, flags: A_NEXT, tostate: TPS_InComment, type: 0, special: null }]);
export const actionTPS_InCommentEnd: TParserStateActionItem[] = structArray(TParserStateActionItem, 1, [{ isclass: null, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_Base, type: TAG_T, special: null }]);
export const actionTPS_InHostFirstDomain: TParserStateActionItem[] = structArray(TParserStateActionItem, 4, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_InHostDomainSecond, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InHost, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InHostDomainSecond: TParserStateActionItem[] = structArray(TParserStateActionItem, 8, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_InHostDomain, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_PUSH, tostate: TPS_InHost, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_PUSH, tostate: TPS_InHostFirstAN, type: 0, special: null }, { isclass: p_iseqC, c: 95 /* '_' */, flags: A_PUSH, tostate: TPS_InHostFirstAN, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_PUSH, tostate: TPS_InHostFirstDomain, type: 0, special: null }, { isclass: p_iseqC, c: 64 /* '@' */, flags: A_PUSH, tostate: TPS_InEmail, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InHostDomain: TParserStateActionItem[] = structArray(TParserStateActionItem, 12, [{ isclass: p_isEOF, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_Base, type: HOST, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_InHostDomain, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_PUSH, tostate: TPS_InHost, type: 0, special: null }, { isclass: p_iseqC, c: 58 /* ':' */, flags: A_PUSH, tostate: TPS_InPortFirst, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_PUSH, tostate: TPS_InHostFirstAN, type: 0, special: null }, { isclass: p_iseqC, c: 95 /* '_' */, flags: A_PUSH, tostate: TPS_InHostFirstAN, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_PUSH, tostate: TPS_InHostFirstDomain, type: 0, special: null }, { isclass: p_iseqC, c: 64 /* '@' */, flags: A_PUSH, tostate: TPS_InEmail, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isstophost, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_InURLPathStart, type: HOST, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_PUSH, tostate: TPS_InFURL, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_Base, type: HOST, special: null }]);
export const actionTPS_InPortFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InPort, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InPort: TParserStateActionItem[] = structArray(TParserStateActionItem, 5, [{ isclass: p_isEOF, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_Base, type: HOST, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InPort, type: 0, special: null }, { isclass: p_isstophost, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_InURLPathStart, type: HOST, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_PUSH, tostate: TPS_InFURL, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_Base, type: HOST, special: null }]);
export const actionTPS_InHostFirstAN: TParserStateActionItem[] = structArray(TParserStateActionItem, 4, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InHost, type: 0, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_InHost, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InHost: TParserStateActionItem[] = structArray(TParserStateActionItem, 8, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InHost, type: 0, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_InHost, type: 0, special: null }, { isclass: p_iseqC, c: 64 /* '@' */, flags: A_PUSH, tostate: TPS_InEmail, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_PUSH, tostate: TPS_InHostFirstDomain, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_PUSH, tostate: TPS_InHostFirstAN, type: 0, special: null }, { isclass: p_iseqC, c: 95 /* '_' */, flags: A_PUSH, tostate: TPS_InHostFirstAN, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InEmail: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isstophost, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_ishost, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_Base, type: EMAIL, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InFileFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 7, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_InFile, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InFile, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_NEXT, tostate: TPS_InPathFirst, type: 0, special: null }, { isclass: p_iseqC, c: 95 /* '_' */, flags: A_NEXT, tostate: TPS_InFile, type: 0, special: null }, { isclass: p_iseqC, c: 126 /* '~' */, flags: A_PUSH, tostate: TPS_InFileTwiddle, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InFileTwiddle: TParserStateActionItem[] = structArray(TParserStateActionItem, 6, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_InFile, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InFile, type: 0, special: null }, { isclass: p_iseqC, c: 95 /* '_' */, flags: A_NEXT, tostate: TPS_InFile, type: 0, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_NEXT, tostate: TPS_InFileFirst, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InPathFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 7, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_InFile, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InFile, type: 0, special: null }, { isclass: p_iseqC, c: 95 /* '_' */, flags: A_NEXT, tostate: TPS_InFile, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_NEXT, tostate: TPS_InPathSecond, type: 0, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_NEXT, tostate: TPS_InFileFirst, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InPathFirstFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 4, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_NEXT, tostate: TPS_InPathSecond, type: 0, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_NEXT, tostate: TPS_InFileFirst, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InPathSecond: TParserStateActionItem[] = structArray(TParserStateActionItem, 5, [{ isclass: p_isEOF, c: 0, flags: A_BINGO | A_CLEAR, tostate: TPS_Base, type: FILEPATH, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_NEXT | A_PUSH, tostate: TPS_InFileFirst, type: 0, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_BINGO | A_CLEAR, tostate: TPS_Base, type: FILEPATH, special: null }, { isclass: p_isspace, c: 0, flags: A_BINGO | A_CLEAR, tostate: TPS_Base, type: FILEPATH, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InFile: TParserStateActionItem[] = structArray(TParserStateActionItem, 8, [{ isclass: p_isEOF, c: 0, flags: A_BINGO, tostate: TPS_Base, type: FILEPATH, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_InFile, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InFile, type: 0, special: null }, { isclass: p_iseqC, c: 46 /* '.' */, flags: A_PUSH, tostate: TPS_InFileNext, type: 0, special: null }, { isclass: p_iseqC, c: 95 /* '_' */, flags: A_NEXT, tostate: TPS_InFile, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_NEXT, tostate: TPS_InFile, type: 0, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_PUSH, tostate: TPS_InFileFirst, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO, tostate: TPS_Base, type: FILEPATH, special: null }]);
export const actionTPS_InFileNext: TParserStateActionItem[] = structArray(TParserStateActionItem, 5, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isasclet, c: 0, flags: A_CLEAR, tostate: TPS_InFile, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_CLEAR, tostate: TPS_InFile, type: 0, special: null }, { isclass: p_iseqC, c: 95 /* '_' */, flags: A_CLEAR, tostate: TPS_InFile, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InURLPathFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isurlchar, c: 0, flags: A_NEXT, tostate: TPS_InURLPath, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InURLPathStart: TParserStateActionItem[] = structArray(TParserStateActionItem, 1, [{ isclass: null, c: 0, flags: A_NEXT, tostate: TPS_InURLPath, type: 0, special: null }]);
export const actionTPS_InURLPath: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_BINGO, tostate: TPS_Base, type: URLPATH, special: null }, { isclass: p_isurlchar, c: 0, flags: A_NEXT, tostate: TPS_InURLPath, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO, tostate: TPS_Base, type: URLPATH, special: null }]);
export const actionTPS_InFURL: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isURLPath, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_Base, type: URL_T, special: SpecialFURL }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InProtocolFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_NEXT, tostate: TPS_InProtocolSecond, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InProtocolSecond: TParserStateActionItem[] = structArray(TParserStateActionItem, 3, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_iseqC, c: 47 /* \x2f */, flags: A_NEXT, tostate: TPS_InProtocolEnd, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InProtocolEnd: TParserStateActionItem[] = structArray(TParserStateActionItem, 1, [{ isclass: null, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_Base, type: PROTOCOL, special: null }]);
export const actionTPS_InHyphenAsciiWordFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 5, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_InHyphenAsciiWord, type: 0, special: null }, { isclass: p_isalpha, c: 0, flags: A_NEXT, tostate: TPS_InHyphenWord, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InHyphenDigitLookahead, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InHyphenAsciiWord: TParserStateActionItem[] = structArray(TParserStateActionItem, 7, [{ isclass: p_isEOF, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_InParseHyphen, type: ASCIIHWORD, special: SpecialHyphen }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_InHyphenAsciiWord, type: 0, special: null }, { isclass: p_isalpha, c: 0, flags: A_NEXT, tostate: TPS_InHyphenWord, type: 0, special: null }, { isclass: p_isspecial, c: 0, flags: A_NEXT, tostate: TPS_InHyphenWord, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InHyphenNumWord, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_PUSH, tostate: TPS_InHyphenAsciiWordFirst, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_InParseHyphen, type: ASCIIHWORD, special: SpecialHyphen }]);
export const actionTPS_InHyphenWordFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 4, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isalpha, c: 0, flags: A_NEXT, tostate: TPS_InHyphenWord, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InHyphenDigitLookahead, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InHyphenWord: TParserStateActionItem[] = structArray(TParserStateActionItem, 6, [{ isclass: p_isEOF, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_InParseHyphen, type: HWORD, special: SpecialHyphen }, { isclass: p_isalpha, c: 0, flags: A_NEXT, tostate: TPS_InHyphenWord, type: 0, special: null }, { isclass: p_isspecial, c: 0, flags: A_NEXT, tostate: TPS_InHyphenWord, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InHyphenNumWord, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_PUSH, tostate: TPS_InHyphenWordFirst, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_InParseHyphen, type: HWORD, special: SpecialHyphen }]);
export const actionTPS_InHyphenNumWordFirst: TParserStateActionItem[] = structArray(TParserStateActionItem, 4, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isalpha, c: 0, flags: A_NEXT, tostate: TPS_InHyphenNumWord, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InHyphenDigitLookahead, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InHyphenNumWord: TParserStateActionItem[] = structArray(TParserStateActionItem, 5, [{ isclass: p_isEOF, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_InParseHyphen, type: NUMHWORD, special: SpecialHyphen }, { isclass: p_isalnum, c: 0, flags: A_NEXT, tostate: TPS_InHyphenNumWord, type: 0, special: null }, { isclass: p_isspecial, c: 0, flags: A_NEXT, tostate: TPS_InHyphenNumWord, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_PUSH, tostate: TPS_InHyphenNumWordFirst, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO | A_CLRALL, tostate: TPS_InParseHyphen, type: NUMHWORD, special: SpecialHyphen }]);
export const actionTPS_InHyphenDigitLookahead: TParserStateActionItem[] = structArray(TParserStateActionItem, 5, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InHyphenDigitLookahead, type: 0, special: null }, { isclass: p_isalpha, c: 0, flags: A_NEXT, tostate: TPS_InHyphenNumWord, type: 0, special: null }, { isclass: p_isspecial, c: 0, flags: A_NEXT, tostate: TPS_InHyphenNumWord, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InParseHyphen: TParserStateActionItem[] = structArray(TParserStateActionItem, 6, [{ isclass: p_isEOF, c: 0, flags: A_RERUN, tostate: TPS_Base, type: 0, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_InHyphenAsciiWordPart, type: 0, special: null }, { isclass: p_isalpha, c: 0, flags: A_NEXT, tostate: TPS_InHyphenWordPart, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_PUSH, tostate: TPS_InHyphenUnsignedInt, type: 0, special: null }, { isclass: p_iseqC, c: 45 /* '-' */, flags: A_PUSH, tostate: TPS_InParseHyphenHyphen, type: 0, special: null }, { isclass: null, c: 0, flags: A_RERUN, tostate: TPS_Base, type: 0, special: null }]);
export const actionTPS_InParseHyphenHyphen: TParserStateActionItem[] = structArray(TParserStateActionItem, 4, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isalnum, c: 0, flags: A_BINGO | A_CLEAR, tostate: TPS_InParseHyphen, type: SPACE, special: null }, { isclass: p_isspecial, c: 0, flags: A_BINGO | A_CLEAR, tostate: TPS_InParseHyphen, type: SPACE, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);
export const actionTPS_InHyphenWordPart: TParserStateActionItem[] = structArray(TParserStateActionItem, 5, [{ isclass: p_isEOF, c: 0, flags: A_BINGO, tostate: TPS_Base, type: PARTHWORD, special: null }, { isclass: p_isalpha, c: 0, flags: A_NEXT, tostate: TPS_InHyphenWordPart, type: 0, special: null }, { isclass: p_isspecial, c: 0, flags: A_NEXT, tostate: TPS_InHyphenWordPart, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InHyphenNumWordPart, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO, tostate: TPS_InParseHyphen, type: PARTHWORD, special: null }]);
export const actionTPS_InHyphenAsciiWordPart: TParserStateActionItem[] = structArray(TParserStateActionItem, 6, [{ isclass: p_isEOF, c: 0, flags: A_BINGO, tostate: TPS_Base, type: ASCIIPARTHWORD, special: null }, { isclass: p_isasclet, c: 0, flags: A_NEXT, tostate: TPS_InHyphenAsciiWordPart, type: 0, special: null }, { isclass: p_isalpha, c: 0, flags: A_NEXT, tostate: TPS_InHyphenWordPart, type: 0, special: null }, { isclass: p_isspecial, c: 0, flags: A_NEXT, tostate: TPS_InHyphenWordPart, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_InHyphenNumWordPart, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO, tostate: TPS_InParseHyphen, type: ASCIIPARTHWORD, special: null }]);
export const actionTPS_InHyphenNumWordPart: TParserStateActionItem[] = structArray(TParserStateActionItem, 4, [{ isclass: p_isEOF, c: 0, flags: A_BINGO, tostate: TPS_Base, type: NUMPARTHWORD, special: null }, { isclass: p_isalnum, c: 0, flags: A_NEXT, tostate: TPS_InHyphenNumWordPart, type: 0, special: null }, { isclass: p_isspecial, c: 0, flags: A_NEXT, tostate: TPS_InHyphenNumWordPart, type: 0, special: null }, { isclass: null, c: 0, flags: A_BINGO, tostate: TPS_InParseHyphen, type: NUMPARTHWORD, special: null }]);
export const actionTPS_InHyphenUnsignedInt: TParserStateActionItem[] = structArray(TParserStateActionItem, 5, [{ isclass: p_isEOF, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isdigit, c: 0, flags: A_NEXT, tostate: TPS_Null, type: 0, special: null }, { isclass: p_isalpha, c: 0, flags: A_CLEAR, tostate: TPS_InHyphenNumWordPart, type: 0, special: null }, { isclass: p_isspecial, c: 0, flags: A_CLEAR, tostate: TPS_InHyphenNumWordPart, type: 0, special: null }, { isclass: null, c: 0, flags: A_POP, tostate: TPS_Null, type: 0, special: null }]);

// main table of per-state parser actions
// the actual state info
// only for Assert crosscheck
// order must be the same as in typedef enum {} TParserState!!
export const Actions: TParserStateAction[] = structArray(TParserStateAction, 77, [{ action: firstOf(actionTPS_Base), state: TPS_Base }, { action: firstOf(actionTPS_InNumWord), state: TPS_InNumWord }, { action: firstOf(actionTPS_InAsciiWord), state: TPS_InAsciiWord }, { action: firstOf(actionTPS_InWord), state: TPS_InWord }, { action: firstOf(actionTPS_InUnsignedInt), state: TPS_InUnsignedInt }, { action: firstOf(actionTPS_InSignedIntFirst), state: TPS_InSignedIntFirst }, { action: firstOf(actionTPS_InSignedInt), state: TPS_InSignedInt }, { action: firstOf(actionTPS_InSpace), state: TPS_InSpace }, { action: firstOf(actionTPS_InUDecimalFirst), state: TPS_InUDecimalFirst }, { action: firstOf(actionTPS_InUDecimal), state: TPS_InUDecimal }, { action: firstOf(actionTPS_InDecimalFirst), state: TPS_InDecimalFirst }, { action: firstOf(actionTPS_InDecimal), state: TPS_InDecimal }, { action: firstOf(actionTPS_InVerVersion), state: TPS_InVerVersion }, { action: firstOf(actionTPS_InSVerVersion), state: TPS_InSVerVersion }, { action: firstOf(actionTPS_InVersionFirst), state: TPS_InVersionFirst }, { action: firstOf(actionTPS_InVersion), state: TPS_InVersion }, { action: firstOf(actionTPS_InMantissaFirst), state: TPS_InMantissaFirst }, { action: firstOf(actionTPS_InMantissaSign), state: TPS_InMantissaSign }, { action: firstOf(actionTPS_InMantissa), state: TPS_InMantissa }, { action: firstOf(actionTPS_InXMLEntityFirst), state: TPS_InXMLEntityFirst }, { action: firstOf(actionTPS_InXMLEntity), state: TPS_InXMLEntity }, { action: firstOf(actionTPS_InXMLEntityNumFirst), state: TPS_InXMLEntityNumFirst }, { action: firstOf(actionTPS_InXMLEntityNum), state: TPS_InXMLEntityNum }, { action: firstOf(actionTPS_InXMLEntityHexNumFirst), state: TPS_InXMLEntityHexNumFirst }, { action: firstOf(actionTPS_InXMLEntityHexNum), state: TPS_InXMLEntityHexNum }, { action: firstOf(actionTPS_InXMLEntityEnd), state: TPS_InXMLEntityEnd }, { action: firstOf(actionTPS_InTagFirst), state: TPS_InTagFirst }, { action: firstOf(actionTPS_InXMLBegin), state: TPS_InXMLBegin }, { action: firstOf(actionTPS_InTagCloseFirst), state: TPS_InTagCloseFirst }, { action: firstOf(actionTPS_InTagName), state: TPS_InTagName }, { action: firstOf(actionTPS_InTagBeginEnd), state: TPS_InTagBeginEnd }, { action: firstOf(actionTPS_InTag), state: TPS_InTag }, { action: firstOf(actionTPS_InTagEscapeK), state: TPS_InTagEscapeK }, { action: firstOf(actionTPS_InTagEscapeKK), state: TPS_InTagEscapeKK }, { action: firstOf(actionTPS_InTagBackSleshed), state: TPS_InTagBackSleshed }, { action: firstOf(actionTPS_InTagEnd), state: TPS_InTagEnd }, { action: firstOf(actionTPS_InCommentFirst), state: TPS_InCommentFirst }, { action: firstOf(actionTPS_InCommentLast), state: TPS_InCommentLast }, { action: firstOf(actionTPS_InComment), state: TPS_InComment }, { action: firstOf(actionTPS_InCloseCommentFirst), state: TPS_InCloseCommentFirst }, { action: firstOf(actionTPS_InCloseCommentLast), state: TPS_InCloseCommentLast }, { action: firstOf(actionTPS_InCommentEnd), state: TPS_InCommentEnd }, { action: firstOf(actionTPS_InHostFirstDomain), state: TPS_InHostFirstDomain }, { action: firstOf(actionTPS_InHostDomainSecond), state: TPS_InHostDomainSecond }, { action: firstOf(actionTPS_InHostDomain), state: TPS_InHostDomain }, { action: firstOf(actionTPS_InPortFirst), state: TPS_InPortFirst }, { action: firstOf(actionTPS_InPort), state: TPS_InPort }, { action: firstOf(actionTPS_InHostFirstAN), state: TPS_InHostFirstAN }, { action: firstOf(actionTPS_InHost), state: TPS_InHost }, { action: firstOf(actionTPS_InEmail), state: TPS_InEmail }, { action: firstOf(actionTPS_InFileFirst), state: TPS_InFileFirst }, { action: firstOf(actionTPS_InFileTwiddle), state: TPS_InFileTwiddle }, { action: firstOf(actionTPS_InPathFirst), state: TPS_InPathFirst }, { action: firstOf(actionTPS_InPathFirstFirst), state: TPS_InPathFirstFirst }, { action: firstOf(actionTPS_InPathSecond), state: TPS_InPathSecond }, { action: firstOf(actionTPS_InFile), state: TPS_InFile }, { action: firstOf(actionTPS_InFileNext), state: TPS_InFileNext }, { action: firstOf(actionTPS_InURLPathFirst), state: TPS_InURLPathFirst }, { action: firstOf(actionTPS_InURLPathStart), state: TPS_InURLPathStart }, { action: firstOf(actionTPS_InURLPath), state: TPS_InURLPath }, { action: firstOf(actionTPS_InFURL), state: TPS_InFURL }, { action: firstOf(actionTPS_InProtocolFirst), state: TPS_InProtocolFirst }, { action: firstOf(actionTPS_InProtocolSecond), state: TPS_InProtocolSecond }, { action: firstOf(actionTPS_InProtocolEnd), state: TPS_InProtocolEnd }, { action: firstOf(actionTPS_InHyphenAsciiWordFirst), state: TPS_InHyphenAsciiWordFirst }, { action: firstOf(actionTPS_InHyphenAsciiWord), state: TPS_InHyphenAsciiWord }, { action: firstOf(actionTPS_InHyphenWordFirst), state: TPS_InHyphenWordFirst }, { action: firstOf(actionTPS_InHyphenWord), state: TPS_InHyphenWord }, { action: firstOf(actionTPS_InHyphenNumWordFirst), state: TPS_InHyphenNumWordFirst }, { action: firstOf(actionTPS_InHyphenNumWord), state: TPS_InHyphenNumWord }, { action: firstOf(actionTPS_InHyphenDigitLookahead), state: TPS_InHyphenDigitLookahead }, { action: firstOf(actionTPS_InParseHyphen), state: TPS_InParseHyphen }, { action: firstOf(actionTPS_InParseHyphenHyphen), state: TPS_InParseHyphenHyphen }, { action: firstOf(actionTPS_InHyphenWordPart), state: TPS_InHyphenWordPart }, { action: firstOf(actionTPS_InHyphenAsciiWordPart), state: TPS_InHyphenAsciiWordPart }, { action: firstOf(actionTPS_InHyphenNumWordPart), state: TPS_InHyphenNumWordPart }, { action: firstOf(actionTPS_InHyphenUnsignedInt), state: TPS_InHyphenUnsignedInt }]);

export function TParserGet(prs: TParser): boolean {
  let item: TParserStateActionItem = null;
  CHECK_FOR_INTERRUPTS();
  if (prs.state.posbyte >= prs.lenstr) {
    return false;
  }
  prs.token = prs.str.$add(prs.state.posbyte);
  prs.state.pushedAtAction = null;
  // look at string
  while (prs.state.posbyte <= prs.lenstr) {
    if (prs.state.posbyte === prs.lenstr) {
      prs.state.charlen = 0;
    } else {
      prs.state.charlen = prs.charmaxlen === 1 ? prs.charmaxlen : pg_mblen_range(prs.str.$add(prs.state.posbyte), prs.str.$add(prs.lenstr));
    }
    if (prs.state.pushedAtAction) {
      // After a POP, pick up at the next test
      item = TParserStateActionItem.at(prs.state.pushedAtAction, 1);
      prs.state.pushedAtAction = null;
    } else {
      item = Actions[prs.state.state].action;
    }
    // find action by character class
    while (item.isclass) {
      prs.c = item.c;
      if (item.isclass(prs) !== 0) {
        break;
      }
      item = TParserStateActionItem.at(item, 1);
    }
    // call special handler if exists
    if (item.special) {
      item.special(prs);
    }
    // BINGO, token is found
    if (item.flags & A_BINGO) {
      prs.lenbytetoken = prs.state.lenbytetoken;
      prs.lenchartoken = prs.state.lenchartoken;
      prs.state.lenbytetoken = prs.state.lenchartoken = 0;
      prs.type = item.type;
    }
    // do various actions by flags
    if (item.flags & A_POP) {
      // pop stored state in stack
      const ptr: TParserPosition = prs.state.prev;
      pfree(prs.state);
      prs.state = ptr;
    } else if (item.flags & A_PUSH) {
      // push (store) state in stack
      prs.state.pushedAtAction = item; // remember where we push
      prs.state = newTParserPosition(prs.state);
    } else if (item.flags & A_CLEAR) {
      // clear previous pushed state
      let ptr: TParserPosition = null;
      ptr = prs.state.prev.prev;
      pfree(prs.state.prev);
      prs.state.prev = ptr;
    } else if (item.flags & A_CLRALL) {
      // clear all previous pushed state
      let ptr: TParserPosition = null;
      while (prs.state.prev) {
        ptr = prs.state.prev.prev;
        pfree(prs.state.prev);
        prs.state.prev = ptr;
      }
    } else if (item.flags & A_MERGE) {
      // merge posinfo with current and pushed state
      const ptr: TParserPosition = prs.state;
      prs.state = prs.state.prev;
      prs.state.posbyte = ptr.posbyte;
      prs.state.poschar = ptr.poschar;
      prs.state.charlen = ptr.charlen;
      prs.state.lenbytetoken = ptr.lenbytetoken;
      prs.state.lenchartoken = ptr.lenchartoken;
      pfree(ptr);
    }
    // set new state if pointed
    if (item.tostate !== TPS_Null) {
      prs.state.state = item.tostate;
    }
    // check for go away
    if ((item.flags & A_BINGO) !== 0 || prs.state.posbyte >= prs.lenstr && (item.flags & A_RERUN) === 0) {
      break;
    }
    // go to beginning of loop if we should rerun or we just restore state
    if (item.flags & (A_RERUN | A_POP)) {
      continue;
    }
    // move forward
    if (prs.state.charlen) {
      prs.state.posbyte += prs.state.charlen;
      prs.state.lenbytetoken += prs.state.charlen;
      prs.state.poschar++;
      prs.state.lenchartoken++;
    }
  }
  return item !== null && (item.flags & A_BINGO) !== 0;
}

export function prsd_lextype(fcinfo: FunctionCallInfoBaseData): Datum {
  const descr: LexDescr = allocObjs(LexDescr, 24);
  let i: number = 0;
  for (i = 1; i <= LASTNUM; i++) {
    LexDescr.at(descr, i - 1).lexid = i;
    LexDescr.at(descr, i - 1).alias = pstrdup(tok_alias[i]);
    LexDescr.at(descr, i - 1).descr = pstrdup(lex_descr[i]);
  }
  LexDescr.at(descr, LASTNUM).lexid = 0;
  return descr ?? 0;
}

export function prsd_start(fcinfo: FunctionCallInfoBaseData): Datum {
  return TParserInit(DatumGetPointer(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value)) ?? 0;
}

export function prsd_nexttoken(fcinfo: FunctionCallInfoBaseData): Datum {
  const p: TParser = DatumGetPointer(fcinfo.args[0].value);
  const t: Arr<Ptr> = DatumGetPointer(fcinfo.args[1].value);
  const tlen: Arr<number> = asArr(DatumGetPointer(fcinfo.args[2].value), "i32");
  if (!TParserGet(p)) {
    return Int32GetDatum(0);
  }
  t[0] = p.token;
  tlen[0] = p.lenbytetoken;
  return Int32GetDatum(p.type);
}

export function prsd_end(fcinfo: FunctionCallInfoBaseData): Datum {
  const p: TParser = DatumGetPointer(fcinfo.args[0].value);
  TParserClose(p);
  return 0;
}

// ts_headline support begins here

// token type classification macros

// Macros useful in headline selection.  These rely on availability of
// "HeadlineParsedText *prs" describing some text, and "int shortword"
// describing the "short word" length parameter.

// Interesting words are non-repeated search terms

// Don't want to end at a non-word or a short word, unless interesting

// one cover (well, really one fragment) for mark_hl_fragments

// fragment's starting word index

// ending word index (inclusive)

// number of interesting words

// total number of words

// chosen?

// excluded?

// callback data for checkcondition_HL

/**
 * TS_execute callback for matching a tsquery operand to headline words
 *
 * Note: it's tempting to report words[] indexes as pos values to save
 * searching in hlCover; but that would screw up phrase matching, which
 * expects to measure distances in lexemes not tokens.
 */
export function checkcondition_HL(opaque: any, val: QueryOperand, data: ExecPhraseData): TSTernaryValue {
  const checkval: hlCheck = opaque;
  let i: number = 0;
  // scan words array for matching items
  for (i = 0; i < checkval.len; i++) {
    if (samePtr(HeadlineWordEntry.at(checkval.words, i).item, val)) {
      // if data == NULL, don't need to report positions
      if (data === null) {
        return TS_YES;
      }
      if (data.pos === null) {
        data.pos = numbers(Uint16Array, checkval.len);
        data.allocated = true;
        data.npos = 1;
        data.pos[0] = HeadlineWordEntry.at(checkval.words, i).pos;
      } else if (data.pos[data.npos - 1] < HeadlineWordEntry.at(checkval.words, i).pos) {
        data.pos[data.npos++] = HeadlineWordEntry.at(checkval.words, i).pos;
      }
    }
  }
  if (data !== null && data.npos > 0) {
    return TS_YES;
  }
  return TS_NO;
}

/**
 * hlCover: try to find a substring of prs' word list that satisfies query
 *
 * locations is the result of TS_execute_locations() for the query.
 * We use this to identify plausible subranges of the query.
 *
 * *nextpos is the lexeme position (NOT word index) to start the search
 * at.  Caller should initialize this to zero.  If successful, we'll
 * advance it to the next place to search at.
 *
 * On success, sets *p to first word index and *q to last word index of the
 * cover substring, and returns true.
 *
 * The result is a minimal cover, in the sense that both *p and *q will be
 * words used in the query.
 */
export function hlCover(prs: HeadlineParsedText, query: TSQueryData, locations: List, nextpos: Arr<number>, p: Arr<number>, q: Arr<number>): boolean {
  let pos: number = nextpos[0];
  // This loop repeats when our selected word-range fails the query
  for (;;) {
    let posb: number = 0;
    let pose: number = 0;
    let lc: ListCell = null;
    // For each AND'ed query term or phrase, find its first occurrence at
    // or after pos; set pose to the maximum of those positions.
    //
    // We need not consider ORs or NOTs here; see the comments for
    // TS_execute_locations().  Rechecking the match with TS_execute(),
    // below, will deal with any ensuing imprecision.
    pose = -1;
    for (let lc__state = { l: locations, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const pdata: ExecPhraseData = lc.ptr_value;
      let first: number = -1;
      for (let i: number = 0; i < pdata.npos; i++) {
        // For phrase matches, use the ending lexeme
        const endp: number = pdata.pos[i];
        if (endp >= pos) {
          first = endp;
          break;
        }
      }
      if (first < 0) {
        return false; // no more matches for this term
      }
      if (first > pose) {
        pose = first;
      }
    }
    if (pose < 0) {
      return false; // we only get here if empty list
    }
    // Now, for each AND'ed query term or phrase, find its last occurrence
    // at or before pose; set posb to the minimum of those positions.
    //
    // We start posb at INT_MAX - 1 to guarantee no overflow if we compute
    // posb + 1 below.
    posb = INT_MAX - 1;
    for (let lc__state = { l: locations, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const pdata: ExecPhraseData = lc.ptr_value;
      let last: number = -1;
      for (let i: number = pdata.npos - 1; i >= 0; i--) {
        // For phrase matches, use the starting lexeme
        const startp: number = pdata.pos[i] - pdata.width;
        if (startp <= pose) {
          last = startp;
          break;
        }
      }
      if (last < posb) {
        posb = last;
      }
    }
    // We could end up with posb to the left of pos, in case some phrase
    // match crosses pos.  Try the match starting at pos anyway, since the
    // result of TS_execute_locations is imprecise for phrase matches OR'd
    // with plain matches; that is, if the query is "(A <-> B) | C" then C
    // could match at pos even though the phrase match would have to
    // extend to the left of pos.
    posb = posb > pos ? posb : pos;
    // This test probably always succeeds, but be paranoid
    if (posb <= pose) {
      // posb .. pose is now the shortest, earliest-after-pos range of
      // lexeme positions containing all the query terms.  It will
      // contain all phrase matches, too, except in the corner case
      // described just above.
      //
      // Now convert these lexeme positions to indexes in prs->words[].
      let idxb: number = -1;
      let idxe: number = -1;
      for (let i: number = 0; i < prs.curwords; i++) {
        if (HeadlineWordEntry.at(prs.words, i).item === null) {
          continue;
        }
        if (idxb < 0 && HeadlineWordEntry.at(prs.words, i).pos >= posb) {
          idxb = i;
        }
        if (HeadlineWordEntry.at(prs.words, i).pos <= pose) {
          idxe = i;
        } else {
          break;
        }
      }
      // This test probably always succeeds, but be paranoid
      if (idxb >= 0 && idxe >= idxb) {
        // Finally, check that the selected range satisfies the query.
        // This should succeed in all simple cases; but odd cases
        // involving non-top-level NOT conditions or phrase matches
        // OR'd with other things could fail, since the result of
        // TS_execute_locations doesn't fully represent such things.
        const ch = new hlCheck();
        ch.words = HeadlineWordEntry.at(prs.words, idxb);
        ch.len = idxe - idxb + 1;
        if (TS_execute(QueryItem.from(query, 8), ch, TS_EXEC_EMPTY, checkcondition_HL)) {
          // Match!  Advance *nextpos and return the word range.
          nextpos[0] = posb + 1;
          p[0] = idxb;
          q[0] = idxe;
          return true;
        }
      }
    }
    // Advance pos and try again.  Any later workable match must start
    // beyond posb.
    pos = posb + 1;
  }
  // Can't get here, but stupider compilers complain if we leave it off
  return false;
}

/**
 * Apply suitable highlight marking to words selected by headline selector
 *
 * The words from startpos to endpos inclusive are marked per highlightall
 */
export function mark_fragment(prs: HeadlineParsedText, highlightall: boolean, startpos: number, endpos: number): void {
  let i: number = 0;
  for (i = startpos; i <= endpos; i++) {
    if (HeadlineWordEntry.at(prs.words, i).item) {
      HeadlineWordEntry.at(prs.words, i).selected = 1;
    }
    if (!highlightall) {
      if ((HeadlineWordEntry.at(prs.words, i).type | 0) === 13) {
        HeadlineWordEntry.at(prs.words, i).replace = 1;
      } else if ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17) {
        HeadlineWordEntry.at(prs.words, i).skip = 1;
      }
    } else {
      if ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17) {
        HeadlineWordEntry.at(prs.words, i).skip = 1;
      }
    }
    HeadlineWordEntry.at(prs.words, i).in = (HeadlineWordEntry.at(prs.words, i).repeated | 0 ? 0 : 1) >>> 0;
  }
}

/**
 * split a cover substring into fragments not longer than max_words
 *
 * At entry, *startpos and *endpos are the (remaining) bounds of the cover
 * substring.  They are updated to hold the bounds of the next fragment.
 *
 * *curlen and *poslen are set to the fragment's length, in words and
 * interesting words respectively.
 */
export function get_next_fragment(prs: HeadlineParsedText, startpos: Arr<number>, endpos: Arr<number>, curlen: Arr<number>, poslen: Arr<number>, max_words: number): void {
  let i: number = 0;
  // Objective: select a fragment of words between startpos and endpos such
  // that it has at most max_words and both ends have query words. If the
  // startpos and endpos are the endpoints of the cover and the cover has
  // fewer words than max_words, then this function should just return the
  // cover
  // first move startpos to an item
  for (i = startpos[0]; i <= endpos[0]; i++) {
    startpos[0] = i;
    if (HeadlineWordEntry.at(prs.words, i).item !== null && HeadlineWordEntry.at(prs.words, i).repeated === 0) {
      break;
    }
  }
  // cut endpos to have only max_words
  curlen[0] = 0;
  poslen[0] = 0;
  for (i = startpos[0]; i <= endpos[0] && curlen[0] < max_words; i++) {
    if (!((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17))) {
      curlen[0] += 1;
    }
    if (HeadlineWordEntry.at(prs.words, i).item !== null && HeadlineWordEntry.at(prs.words, i).repeated === 0) {
      poslen[0] += 1;
    }
  }
  // if the cover was cut then move back endpos to a query item
  if (endpos[0] > i) {
    endpos[0] = i;
    for (i = endpos[0]; i >= startpos[0]; i--) {
      endpos[0] = i;
      if (HeadlineWordEntry.at(prs.words, i).item !== null && HeadlineWordEntry.at(prs.words, i).repeated === 0) {
        break;
      }
      if (!((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17))) {
        curlen[0] -= 1;
      }
    }
  }
}

/**
 * Headline selector used when MaxFragments > 0
 *
 * Note: in this mode, highlightall is disregarded for phrase selection;
 * it only controls presentation details.
 */
export function mark_hl_fragments(prs: HeadlineParsedText, query: TSQueryData, locations: List, highlightall: boolean, shortword: number, min_words: number, max_words: number, max_fragments: number): void {
  const poslen = [0];
  const curlen = [0];
  let i: number = 0;
  let f: number = 0;
  let num_f: number = 0;
  let stretch: number = 0;
  let maxstretch: number = 0;
  let posmarker: number = 0;
  const startpos = [0];
  const endpos = [0];
  const nextpos = [0];
  const p = [0];
  const q = [0];
  let numcovers: number = 0;
  let maxcovers: number = 32;
  let minI: number = 0;
  let minwords: number = 0;
  let maxitems: number = 0;
  let covers: CoverPos = null;
  covers = allocObjs(CoverPos, maxcovers);
  // get all covers
  while (hlCover(prs, query, locations, nextpos, p, q)) {
    startpos[0] = p[0];
    endpos[0] = q[0];
    // Break the cover into smaller fragments such that each fragment has
    // at most max_words. Also ensure that each end of each fragment is a
    // query word. This will allow us to stretch the fragment in either
    // direction
    while (startpos[0] <= endpos[0]) {
      get_next_fragment(prs, startpos, endpos, curlen, poslen, max_words);
      if (numcovers >= maxcovers) {
        maxcovers = maxcovers * 2;
        covers = reallocOf(covers, CoverPos, CoverPos.$size * maxcovers);
      }
      CoverPos.at(covers, numcovers).startpos = startpos[0];
      CoverPos.at(covers, numcovers).endpos = endpos[0];
      CoverPos.at(covers, numcovers).curlen = curlen[0];
      CoverPos.at(covers, numcovers).poslen = poslen[0];
      CoverPos.at(covers, numcovers).chosen = false;
      CoverPos.at(covers, numcovers).excluded = false;
      numcovers++;
      startpos[0] = endpos[0] + 1;
      endpos[0] = q[0];
    }
  }
  // choose best covers
  for (f = 0; f < max_fragments; f++) {
    maxitems = 0;
    minwords = PG_INT32_MAX;
    minI = -1;
    // Choose the cover that contains max items. In case of tie choose the
    // one with smaller number of words.
    for (i = 0; i < numcovers; i++) {
      if (!CoverPos.at(covers, i).chosen && !CoverPos.at(covers, i).excluded && (maxitems < CoverPos.at(covers, i).poslen || maxitems === CoverPos.at(covers, i).poslen && minwords > CoverPos.at(covers, i).curlen)) {
        maxitems = CoverPos.at(covers, i).poslen;
        minwords = CoverPos.at(covers, i).curlen;
        minI = i;
      }
    }
    // if a cover was found mark it
    if (minI >= 0) {
      CoverPos.at(covers, minI).chosen = true;
      // adjust the size of cover
      startpos[0] = CoverPos.at(covers, minI).startpos;
      endpos[0] = CoverPos.at(covers, minI).endpos;
      curlen[0] = CoverPos.at(covers, minI).curlen;
      // stretch the cover if cover size is lower than max_words
      if (curlen[0] < max_words) {
        // divide the stretch on both sides of cover
        maxstretch = Math.trunc((max_words - curlen[0]) / 2);
        // first stretch the startpos stop stretching if 1. we hit the
        // beginning of document 2. exceed maxstretch 3. we hit an
        // already marked fragment
        stretch = 0;
        posmarker = startpos[0];
        for (i = startpos[0] - 1; i >= 0 && stretch < maxstretch && HeadlineWordEntry.at(prs.words, i).in === 0; i--) {
          if (!((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17))) {
            curlen[0]++;
            stretch++;
          }
          posmarker = i;
        }
        // cut back startpos till we find a good endpoint
        for (i = posmarker; i < startpos[0] && (((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17) || (HeadlineWordEntry.at(prs.words, i).type | 0) === 7 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 8 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 20 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 21 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 22 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 14 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 23) || (HeadlineWordEntry.at(prs.words, i).len | 0) <= shortword) && !(HeadlineWordEntry.at(prs.words, i).item !== null && HeadlineWordEntry.at(prs.words, i).repeated === 0)); i++) {
          if (!((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17))) {
            curlen[0]--;
          }
        }
        startpos[0] = i;
        // now stretch the endpos as much as possible
        posmarker = endpos[0];
        for (i = endpos[0] + 1; i < prs.curwords && curlen[0] < max_words && HeadlineWordEntry.at(prs.words, i).in === 0; i++) {
          if (!((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17))) {
            curlen[0]++;
          }
          posmarker = i;
        }
        // cut back endpos till we find a good endpoint
        for (i = posmarker; i > endpos[0] && (((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17) || (HeadlineWordEntry.at(prs.words, i).type | 0) === 7 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 8 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 20 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 21 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 22 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 14 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 23) || (HeadlineWordEntry.at(prs.words, i).len | 0) <= shortword) && !(HeadlineWordEntry.at(prs.words, i).item !== null && HeadlineWordEntry.at(prs.words, i).repeated === 0)); i--) {
          if (!((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17))) {
            curlen[0]--;
          }
        }
        endpos[0] = i;
      }
      CoverPos.at(covers, minI).startpos = startpos[0];
      CoverPos.at(covers, minI).endpos = endpos[0];
      CoverPos.at(covers, minI).curlen = curlen[0];
      // Mark the chosen fragments (covers)
      mark_fragment(prs, highlightall, startpos[0], endpos[0]);
      num_f++;
      // Exclude covers overlapping this one from future consideration
      for (i = 0; i < numcovers; i++) {
        if (i !== minI && (CoverPos.at(covers, i).startpos >= startpos[0] && CoverPos.at(covers, i).startpos <= endpos[0] || CoverPos.at(covers, i).endpos >= startpos[0] && CoverPos.at(covers, i).endpos <= endpos[0] || CoverPos.at(covers, i).startpos < startpos[0] && CoverPos.at(covers, i).endpos > endpos[0])) {
          CoverPos.at(covers, i).excluded = true;
        }
      }
    } else {
      break;
    }
    // no selectable covers remain
  }
  // show the first min_words words if we have not marked anything
  if (num_f <= 0) {
    startpos[0] = curlen[0] = 0;
    endpos[0] = -1;
    for (i = 0; i < prs.curwords && curlen[0] < min_words; i++) {
      if (!((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17))) {
        curlen[0]++;
      }
      endpos[0] = i;
    }
    mark_fragment(prs, highlightall, startpos[0], endpos[0]);
  }
  pfree(covers);
}

/** Headline selector used when MaxFragments == 0 */
export function mark_hl_words(prs: HeadlineParsedText, query: TSQueryData, locations: List, highlightall: boolean, shortword: number, min_words: number, max_words: number): void {
  const nextpos = [0];
  const p = [0];
  const q = [0];
  let bestb: number = -1;
  let beste: number = -1;
  let bestlen: number = -1;
  let bestcover: boolean = false;
  let pose: number = 0;
  let posb: number = 0;
  let poslen: number = 0;
  let curlen: number = 0;
  let poscover: boolean = false;
  let i: number = 0;
  if (!highlightall) {
    // examine all covers, select a headline using the best one
    while (hlCover(prs, query, locations, nextpos, p, q)) {
      // Count words (curlen) and interesting words (poslen) within
      // cover, but stop once we reach max_words.  This step doesn't
      // consider whether that's a good stopping point.  posb and pose
      // are set to the start and end indexes of the possible headline.
      curlen = 0;
      poslen = 0;
      posb = pose = p[0];
      for (i = p[0]; i <= q[0] && curlen < max_words; i++) {
        if (!((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17))) {
          curlen++;
        }
        if (HeadlineWordEntry.at(prs.words, i).item !== null && HeadlineWordEntry.at(prs.words, i).repeated === 0) {
          poslen++;
        }
        pose = i;
      }
      if (curlen < max_words) {
        // We have room to lengthen the headline, so search forward
        // until it's full or we find a good stopping point.  We'll
        // reconsider the word at "q", then move forward.
        for (i = i - 1; i < prs.curwords && curlen < max_words; i++) {
          if (i > q[0]) {
            if (!((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17))) {
              curlen++;
            }
            if (HeadlineWordEntry.at(prs.words, i).item !== null && HeadlineWordEntry.at(prs.words, i).repeated === 0) {
              poslen++;
            }
          }
          pose = i;
          if (((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17) || (HeadlineWordEntry.at(prs.words, i).type | 0) === 7 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 8 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 20 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 21 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 22 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 14 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 23) || (HeadlineWordEntry.at(prs.words, i).len | 0) <= shortword) && !(HeadlineWordEntry.at(prs.words, i).item !== null && HeadlineWordEntry.at(prs.words, i).repeated === 0)) {
            continue;
          }
          if (curlen >= min_words) {
            break;
          }
        }
        if (curlen < min_words) {
          // Reached end of text and our headline is still shorter
          // than min_words, so try to extend it to the left.
          for (i = p[0] - 1; i >= 0; i--) {
            if (!((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17))) {
              curlen++;
            }
            if (HeadlineWordEntry.at(prs.words, i).item !== null && HeadlineWordEntry.at(prs.words, i).repeated === 0) {
              poslen++;
            }
            if (curlen >= max_words) {
              break;
            }
            if (((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17) || (HeadlineWordEntry.at(prs.words, i).type | 0) === 7 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 8 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 20 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 21 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 22 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 14 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 23) || (HeadlineWordEntry.at(prs.words, i).len | 0) <= shortword) && !(HeadlineWordEntry.at(prs.words, i).item !== null && HeadlineWordEntry.at(prs.words, i).repeated === 0)) {
              continue;
            }
            if (curlen >= min_words) {
              break;
            }
          }
          posb = i >= 0 ? i : 0;
        }
      } else {
        // Can't make headline longer, so consider making it shorter
        // if needed to avoid a bad endpoint.
        if (i > q[0]) {
          i = q[0];
        }
        for (; curlen > min_words; i--) {
          if (!(((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17) || (HeadlineWordEntry.at(prs.words, i).type | 0) === 7 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 8 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 20 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 21 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 22 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 14 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 23) || (HeadlineWordEntry.at(prs.words, i).len | 0) <= shortword) && !(HeadlineWordEntry.at(prs.words, i).item !== null && HeadlineWordEntry.at(prs.words, i).repeated === 0))) {
            break;
          }
          if (!((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17))) {
            curlen--;
          }
          if (HeadlineWordEntry.at(prs.words, i).item !== null && HeadlineWordEntry.at(prs.words, i).repeated === 0) {
            poslen--;
          }
          pose = i - 1;
        }
      }
      // Check whether the proposed headline includes the original
      // cover; it might not if we trimmed it due to max_words.
      poscover = posb <= p[0] && pose >= q[0];
      // Adopt this headline if it's better than the last one, giving
      // highest priority to headlines including the cover, then to
      // headlines with more interesting words, then to headlines with
      // good stopping points.  (Since bestlen is initially -1, we will
      // certainly adopt the first headline.)
      if (poscover > bestcover || poscover === bestcover && poslen > bestlen || poscover === bestcover && poslen === bestlen && !(((HeadlineWordEntry.at(prs.words, pose).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, pose).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, pose).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, pose).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, pose).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, pose).type | 0) === 17) || (HeadlineWordEntry.at(prs.words, pose).type | 0) === 7 || (HeadlineWordEntry.at(prs.words, pose).type | 0) === 8 || (HeadlineWordEntry.at(prs.words, pose).type | 0) === 20 || (HeadlineWordEntry.at(prs.words, pose).type | 0) === 21 || (HeadlineWordEntry.at(prs.words, pose).type | 0) === 22 || ((HeadlineWordEntry.at(prs.words, pose).type | 0) === 13 || (HeadlineWordEntry.at(prs.words, pose).type | 0) === 14 || (HeadlineWordEntry.at(prs.words, pose).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, pose).type | 0) === 23) || (HeadlineWordEntry.at(prs.words, pose).len | 0) <= shortword) && !(HeadlineWordEntry.at(prs.words, pose).item !== null && HeadlineWordEntry.at(prs.words, pose).repeated === 0)) && (((HeadlineWordEntry.at(prs.words, beste).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, beste).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, beste).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, beste).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, beste).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, beste).type | 0) === 17) || (HeadlineWordEntry.at(prs.words, beste).type | 0) === 7 || (HeadlineWordEntry.at(prs.words, beste).type | 0) === 8 || (HeadlineWordEntry.at(prs.words, beste).type | 0) === 20 || (HeadlineWordEntry.at(prs.words, beste).type | 0) === 21 || (HeadlineWordEntry.at(prs.words, beste).type | 0) === 22 || ((HeadlineWordEntry.at(prs.words, beste).type | 0) === 13 || (HeadlineWordEntry.at(prs.words, beste).type | 0) === 14 || (HeadlineWordEntry.at(prs.words, beste).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, beste).type | 0) === 23) || (HeadlineWordEntry.at(prs.words, beste).len | 0) <= shortword) && !(HeadlineWordEntry.at(prs.words, beste).item !== null && HeadlineWordEntry.at(prs.words, beste).repeated === 0))) {
        bestb = posb;
        beste = pose;
        bestlen = poslen;
        bestcover = poscover;
      }
    }
    // If we found nothing acceptable, select min_words words starting at
    // the beginning.
    if (bestlen < 0) {
      curlen = 0;
      pose = -1;
      for (i = 0; i < prs.curwords && curlen < min_words; i++) {
        if (!((HeadlineWordEntry.at(prs.words, i).type | 0) === 12 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 13 || ((HeadlineWordEntry.at(prs.words, i).type | 0) === 5 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 15 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 16 || (HeadlineWordEntry.at(prs.words, i).type | 0) === 17))) {
          curlen++;
        }
        pose = i;
      }
      bestb = 0;
      beste = pose;
    }
  } else {
    // highlightall mode: headline is whole document
    bestb = 0;
    beste = prs.curwords - 1;
  }
  mark_fragment(prs, highlightall, bestb, beste);
}

/** Default parser's prsheadline function */
export function prsd_headline(fcinfo: FunctionCallInfoBaseData): Datum {
  const prs: HeadlineParsedText = DatumGetPointer(fcinfo.args[0].value);
  const prsoptions: List = DatumGetPointer(fcinfo.args[1].value);
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[2].value);
  let locations: List = null;
  // default option values:
  let min_words: number = 15;
  let max_words: number = 35;
  let shortword: number = 3;
  let max_fragments: number = 0;
  let highlightall: boolean = false;
  let l: ListCell = null;
  let startsellen: number = 0;
  let stopsellen: number = 0;
  let fragdelimlen: number = 0;
  // Extract configuration option values
  prs.startsel = null;
  prs.stopsel = null;
  prs.fragdelim = null;
  for (let l__state = { l: prsoptions, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const defel: DefElem = l.ptr_value;
    const val: Ptr = defGetString(defel);
    if (pg_strcasecmp(defel.defname, $("MaxWords")) === 0) {
      max_words = pg_strtoint32(val);
    } else if (pg_strcasecmp(defel.defname, $("MinWords")) === 0) {
      min_words = pg_strtoint32(val);
    } else if (pg_strcasecmp(defel.defname, $("ShortWord")) === 0) {
      shortword = pg_strtoint32(val);
    } else if (pg_strcasecmp(defel.defname, $("MaxFragments")) === 0) {
      max_fragments = pg_strtoint32(val);
    } else if (pg_strcasecmp(defel.defname, $("StartSel")) === 0) {
      prs.startsel = pstrdup(val);
    } else if (pg_strcasecmp(defel.defname, $("StopSel")) === 0) {
      prs.stopsel = pstrdup(val);
    } else if (pg_strcasecmp(defel.defname, $("FragmentDelimiter")) === 0) {
      prs.fragdelim = pstrdup(val);
    } else if (pg_strcasecmp(defel.defname, $("HighlightAll")) === 0) {
      highlightall = pg_strcasecmp(val, $("1")) === 0 || pg_strcasecmp(val, $("on")) === 0 || pg_strcasecmp(val, $("true")) === 0 || pg_strcasecmp(val, $("t")) === 0 || pg_strcasecmp(val, $("y")) === 0 || pg_strcasecmp(val, $("yes")) === 0;
    } else {
      throw ereport(21, $c, 2621, 'prsd_headline')(errcode(50856066), errmsg("unrecognized headline parameter: \"%s\"", defel.defname));
    }
  }
  // in HighlightAll mode these parameters are ignored
  if (!highlightall) {
    if (min_words >= max_words) {
      throw ereport(21, $c, 2631, 'prsd_headline')(errcode(50856066), errmsg("%s must be less than %s", "MinWords", "MaxWords"));
    }
    if (min_words <= 0) {
      throw ereport(21, $c, 2635, 'prsd_headline')(errcode(50856066), errmsg("%s must be positive", "MinWords"));
    }
    if (shortword < 0) {
      throw ereport(21, $c, 2639, 'prsd_headline')(errcode(50856066), errmsg("%s must be >= 0", "ShortWord"));
    }
    if (max_fragments < 0) {
      throw ereport(21, $c, 2643, 'prsd_headline')(errcode(50856066), errmsg("%s must be >= 0", "MaxFragments"));
    }
  }
  // Locate words and phrases matching the query
  if (query.size > 0) {
    const ch = new hlCheck();
    ch.words = prs.words;
    ch.len = prs.curwords;
    locations = TS_execute_locations(QueryItem.from(query, 8), ch, TS_EXEC_EMPTY, checkcondition_HL);
  } else {
    locations = null; // empty query matches nothing
  }
  // Apply appropriate headline selector
  if (max_fragments === 0) {
    mark_hl_words(prs, query, locations, highlightall, shortword, min_words, max_words);
  } else {
    mark_hl_fragments(prs, query, locations, highlightall, shortword, min_words, max_words, max_fragments);
  }
  // Fill in default values for string options
  if (prs.startsel === null) {
    prs.startsel = pstrdup($("<b>"));
  }
  if (prs.stopsel === null) {
    prs.stopsel = pstrdup($("</b>"));
  }
  if (prs.fragdelim === null) {
    prs.fragdelim = pstrdup($(" ... "));
  }
  // Caller will need these lengths, too
  startsellen = strlen(prs.startsel);
  stopsellen = strlen(prs.stopsel);
  fragdelimlen = strlen(prs.fragdelim);
  if (startsellen > PG_INT16_MAX) {
    throw ereport(21, $c, 2682, 'prsd_headline')(errcode(50856066), errmsg("value for \"%s\" is too long", "StartSel"));
  }
  if (stopsellen > PG_INT16_MAX) {
    throw ereport(21, $c, 2686, 'prsd_headline')(errcode(50856066), errmsg("value for \"%s\" is too long", "StopSel"));
  }
  if (fragdelimlen > PG_INT16_MAX) {
    throw ereport(21, $c, 2690, 'prsd_headline')(errcode(50856066), errmsg("value for \"%s\" is too long", "FragmentDelimiter"));
  }
  prs.startsellen = toInt16(startsellen);
  prs.stopsellen = toInt16(stopsellen);
  prs.fragdelimlen = toInt16(fragdelimlen);
  return prs ?? 0;
}
