import { Arr, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { QueryOperand, WordEntryPos } from './ts_type.ts';

export const TSL_PREFIX = 2;
export const TSL_ADDPOS = 1;
export const TSL_FILTER = 4;

/** returning type for prslextype method of parser */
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

/**
 * Interface to headline generator (tsparser's prsheadline function)
 *
 * HeadlineParsedText describes the text that is to be highlighted.
 * Some fields are passed from the core code to the prsheadline function,
 * while others are output from the prsheadline function.
 *
 * The principal data is words[], an array of HeadlineWordEntry,
 * one entry per token, of length curwords.
 * The fields of HeadlineWordEntry are:
 *
 * in, selected, replace, skip: these flags are initially zero
 * and may be set by the prsheadline function.  A consecutive group
 * of tokens marked "in" form a "fragment" to be output.
 * Such tokens may additionally be marked selected, replace, or skip
 * to modify how they are shown.  (If you set more than one of those
 * bits, you get an unspecified one of those behaviors.)
 *
 * type, len, pos, word: filled by core code to describe the token.
 *
 * item: if the token matches any operand of the tsquery of interest,
 * a pointer to such an operand.  (If there are multiple matching
 * operands, we generate extra copies of the HeadlineWordEntry to hold
 * all the pointers.  The extras are marked with repeated = 1 and should
 * be ignored except for checking the item pointer.)
 */
export class HeadlineWordEntry extends Struct {
  /** token is to be highlighted */
  selected: number = 0;
  /** token is part of headline */
  in: number = 0;
  /** token is to be replaced with a space */
  replace: number = 0;
  /** duplicate entry to hold item pointer */
  repeated: number = 0;
  /** token is to be skipped (not output) */
  skip: number = 0;
  /** available bits */
  unused: number = 0;
  /** parser's token category */
  type: number = 0;
  /** length of token */
  len: number = 0;
  /** position of token */
  pos: WordEntryPos = 0;
  /** text of token (not null-terminated) */
  word: Ptr = null;
  /** a matching query operand, or NULL if none */
  item: QueryOperand = null;
  $copy(s: any): void { this.selected = s.selected; this.in = s.in; this.replace = s.replace; this.repeated = s.repeated; this.skip = s.skip; this.unused = s.unused; this.type = s.type; this.len = s.len; this.pos = s.pos; this.word = s.word; this.item = s.item; }
  $clear(): void { this.selected = 0; this.in = 0; this.replace = 0; this.repeated = 0; this.skip = 0; this.unused = 0; this.type = 0; this.len = 0; this.pos = 0; this.word = null; this.item = null; }
  static at(p: HeadlineWordEntry, i: number): HeadlineWordEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["selected", 0, "u32", 0], ["in", 0.125, "u32", 0], ["replace", 0.25, "u32", 0], ["repeated", 0.375, "u32", 0], ["skip", 0.5, "u32", 0], ["unused", 0.625, "u32", 0], ["type", 1, "u32", 0], ["len", 2, "u32", 0], ["pos", 4, "u16", 0], ["word", 8, "ptr", 0], ["item", 16, "ptr", 0]];
}

export class HeadlineParsedText extends Struct {
  words: HeadlineWordEntry = null;
  /** allocated length of words[] */
  lenwords: number = 0;
  /** current number of valid entries */
  curwords: number = 0;
  /** used by ts_parse.c in filling pos fields */
  vectorpos: number = 0;
  /** palloc'd strings */
  startsel: Ptr = null;
  stopsel: Ptr = null;
  fragdelim: Ptr = null;
  /** lengths of strings */
  startsellen: number = 0;
  stopsellen: number = 0;
  fragdelimlen: number = 0;
  $copy(s: any): void { this.words = s.words; this.lenwords = s.lenwords; this.curwords = s.curwords; this.vectorpos = s.vectorpos; this.startsel = s.startsel; this.stopsel = s.stopsel; this.fragdelim = s.fragdelim; this.startsellen = s.startsellen; this.stopsellen = s.stopsellen; this.fragdelimlen = s.fragdelimlen; }
  $clear(): void { this.words = null; this.lenwords = 0; this.curwords = 0; this.vectorpos = 0; this.startsel = null; this.stopsel = null; this.fragdelim = null; this.startsellen = 0; this.stopsellen = 0; this.fragdelimlen = 0; }
  static at(p: HeadlineParsedText, i: number): HeadlineParsedText { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["words", 0, "ptr", 0], ["lenwords", 8, "i32", 0], ["curwords", 12, "i32", 0], ["vectorpos", 16, "i32", 0], ["startsel", 24, "ptr", 0], ["stopsel", 32, "ptr", 0], ["fragdelim", 40, "ptr", 0], ["startsellen", 48, "i16", 0], ["stopsellen", 50, "i16", 0], ["fragdelimlen", 52, "i16", 0]];
}

/** Often useful stopword list management */
export class StopList extends Struct {
  len: number = 0;
  stop: Arr<Ptr> = null;
  $copy(s: any): void { this.len = s.len; this.stop = s.stop; }
  $clear(): void { this.len = 0; this.stop = null; }
  static at(p: StopList, i: number): StopList { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["len", 0, "i32", 0], ["stop", 8, "ptr", 0]];
}

/** return struct for any lexize function */
export class TSLexeme extends Struct {
  nvariant: number = 0;
  /** See flag bits below */
  flags: number = 0;
  /** C string */
  lexeme: Ptr = null;
  $copy(s: any): void { this.nvariant = s.nvariant; this.flags = s.flags; this.lexeme = s.lexeme; }
  $clear(): void { this.nvariant = 0; this.flags = 0; this.lexeme = null; }
  static at(p: TSLexeme, i: number): TSLexeme { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["nvariant", 0, "u16", 0], ["flags", 2, "u16", 0], ["lexeme", 8, "ptr", 0]];
}

/**
 * Struct for supporting complex dictionaries like thesaurus.
 * 4th argument for dictlexize method is a pointer to this
 */
export class DictSubState extends Struct {
  isend: boolean = false;
  /** out: dict wants next lexeme */
  getnext: boolean = false;
  private_state: any = null;
  $copy(s: any): void { this.isend = s.isend; this.getnext = s.getnext; this.private_state = s.private_state; }
  $clear(): void { this.isend = false; this.getnext = false; this.private_state = null; }
  static at(p: DictSubState, i: number): DictSubState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["isend", 0, "bool", 0], ["getnext", 1, "bool", 0], ["private_state", 8, "ptr", 0]];
}
