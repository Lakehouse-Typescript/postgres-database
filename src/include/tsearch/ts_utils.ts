import { Arr, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { TSQueryParserStateData } from '../../backend/utils/adt/tsquery.ts';
import type { QueryItem, QueryOperand, WordEntryPos } from './ts_type.ts';

export const P_TSQ_PLAIN = 1;
export const P_TSQ_WEB = 2;
export const TS_EXEC_EMPTY = 0;
export const TS_EXEC_PHRASE_NO_POS = 2;
export const P_TSV_OPR_IS_DELIM = 1;
export const P_TSV_IS_TSQUERY = 2;
export const P_TSV_IS_WEB = 4;
export const TSQS_SIGLEN = 64;
export const QTN_NEEDFREE = 1;
export const QTN_NOCHANGE = 2;
export const QTN_WORDFREE = 4;
export const TS_EXEC_SKIP_NOT = 1;

/** TS_execute requires ternary logic to handle NOT with phrase matches */

export const TS_NO: number = 0;
export const TS_YES: number = 1;
export const TS_MAYBE: number = 2;
export type PushFunction = (a0: any, a1: TSQueryParserStateData, a2: Ptr, a3: number, a4: number, a5: boolean) => void;
export type TSTernaryValue = number;
export type TSExecuteCallback = (a0: any, a1: QueryOperand, a2: ExecPhraseData) => TSTernaryValue;
export type TSQuerySign = bigint;

/** parse plain text and lexize words */
export class ParsedWord extends Struct {
  /** currently, only TSL_PREFIX */
  flags: number = 0;
  len: number = 0;
  nvariant: number = 0;
  alen: number = 0;
  pos: ParsedWord_pos = new ParsedWord_pos();
  word: Ptr = null;
  $copy(s: any): void { this.flags = s.flags; this.len = s.len; this.nvariant = s.nvariant; this.alen = s.alen; this.pos.$set(s.pos); this.word = s.word; }
  $clear(): void { this.flags = 0; this.len = 0; this.nvariant = 0; this.alen = 0; this.pos.$zero(); this.word = null; }
  static at(p: ParsedWord, i: number): ParsedWord { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["flags", 0, "u16", 0], ["len", 2, "u16", 0], ["nvariant", 4, "u16", 0], ["alen", 6, "u16", 0], ["pos", 8, "obj", 0, () => ParsedWord_pos], ["word", 16, "ptr", 0]];
}

export class ParsedWord_pos extends Struct {
  pos: number = 0;
  apos: Arr<number> = null;
  $copy(s: any): void { this.pos = s.pos; this.apos = s.apos; }
  $clear(): void { this.pos = 0; this.apos = null; }
  static at(p: ParsedWord_pos, i: number): ParsedWord_pos { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["pos", 0, "u16", 0], ["apos", 0, "ptr", 0]];
}

export class ParsedText extends Struct {
  words: ParsedWord = null;
  lenwords: number = 0;
  curwords: number = 0;
  pos: number = 0;
  $copy(s: any): void { this.words = s.words; this.lenwords = s.lenwords; this.curwords = s.curwords; this.pos = s.pos; }
  $clear(): void { this.words = null; this.lenwords = 0; this.curwords = 0; this.pos = 0; }
  static at(p: ParsedText, i: number): ParsedText { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["words", 0, "ptr", 0], ["lenwords", 8, "i32", 0], ["curwords", 12, "i32", 0], ["pos", 16, "i32", 0]];
}

/**
 * struct ExecPhraseData is passed to a TSExecuteCallback function if we need
 * lexeme position data (because of a phrase-match operator in the tsquery).
 * The callback should fill in position data when it returns TS_YES (success).
 * If it cannot return position data, it should leave "data" unchanged and
 * return TS_MAYBE.  The caller of TS_execute() must then arrange for a later
 * recheck with position data available.
 *
 * The reported lexeme positions must be sorted and unique.  Callers must only
 * consult the position bits of the pos array, ie, WEP_GETPOS(data->pos[i]).
 * This allows the returned "pos" to point directly to the WordEntryPos
 * portion of a tsvector value.  If "allocated" is true then the pos array
 * is palloc'd workspace and caller may free it when done.
 *
 * "negate" means that the pos array contains positions where the query does
 * not match, rather than positions where it does.  "width" is positive when
 * the match is wider than one lexeme.  Neither of these fields normally need
 * to be touched by TSExecuteCallback functions; they are used for
 * phrase-search processing within TS_execute.
 *
 * All fields of the ExecPhraseData struct are initially zeroed by caller.
 */
export class ExecPhraseData extends Struct {
  /** number of positions reported */
  npos: number = 0;
  /** pos points to palloc'd data? */
  allocated: boolean = false;
  /** positions are where query is NOT matched */
  negate: boolean = false;
  /** ordered, non-duplicate lexeme positions */
  pos: Arr<WordEntryPos> = null;
  /** width of match in lexemes, less 1 */
  width: number = 0;
  $copy(s: any): void { this.npos = s.npos; this.allocated = s.allocated; this.negate = s.negate; this.pos = s.pos; this.width = s.width; }
  $clear(): void { this.npos = 0; this.allocated = false; this.negate = false; this.pos = null; this.width = 0; }
  static at(p: ExecPhraseData, i: number): ExecPhraseData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["npos", 0, "i32", 0], ["allocated", 4, "bool", 0], ["negate", 5, "bool", 0], ["pos", 8, "ptr", 0], ["width", 16, "i32", 0]];
}

export class QTNode extends Struct {
  valnode: QueryItem = null;
  flags: number = 0;
  nchild: number = 0;
  word: Ptr = null;
  sign: number = 0;
  child: Arr<QTNode> = null;
  $copy(s: any): void { this.valnode = s.valnode; this.flags = s.flags; this.nchild = s.nchild; this.word = s.word; this.sign = s.sign; this.child = s.child; }
  $clear(): void { this.valnode = null; this.flags = 0; this.nchild = 0; this.word = null; this.sign = 0; this.child = null; }
  static at(p: QTNode, i: number): QTNode { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["valnode", 0, "ptr", 0], ["flags", 8, "u32", 0], ["nchild", 12, "i32", 0], ["word", 16, "ptr", 0], ["sign", 24, "u32", 0], ["child", 32, "ptr", 0]];
}
